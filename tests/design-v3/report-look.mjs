// V3-95 on the demo build (VITE_API=mock), headless. Usage:
//   node tests/design-v3/report-look.mjs <outDir> [port=5361] [shots=1]
// Every tab of the five role reports and the live tabs next to them, as Daniel (director), Asie (warehouse manager) and
// Testfie (transport manager), 1440 and 390 px (1024 measured only), light and dark (full page). Also measures what makes a report look
// unfinished: filter bars that differ from the dash bar, tiles of uneven height in a row, values that wrap, cards wider
// than the page, rows of cards of uneven height, empty half rows. Writes <outDir>/audit.json; exits 1 on a finding.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const [out = '/tmp/v395', port = '5361', withShots = '1'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log(u, 'PAGEERROR', e.message); });
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(400); };
const ROLE = {
  planner: ['', '?view=suppliers', '?view=brands', '?view=stock'],
  loader: [''], driver: [''],
  transport: ['', '?view=routes', '?view=bills', '?view=balances', '?view=trucks'],
  'warehouse-manager': ['', '?view=sales', '?view=stock', '?view=clients'],
};
const LIVE = { warehouse: '#/dashboards/warehouse', deliveries: '#/dashboards/deliveries', fleet: '#/dashboards/fleet', perf: '#/management/perf' };
const WHO = {
  daniel: [...Object.keys(ROLE), 'warehouse', 'fleet', 'perf'],
  asie: ['warehouse-manager', 'warehouse', 'deliveries'],
  testfie: ['transport', 'loader', 'driver', 'fleet'],
};
// what a page looks like, measured in the browser
const measure = (p) => p.evaluate(() => {
  const m = document.querySelector('main'); const W = document.documentElement.clientWidth;
  const r = (e) => e.getBoundingClientRect();
  // inside a box that scrolls sideways on its own (DataTable): the page itself does not move
  const scrolls = (x) => { for (let e = x.parentElement; e && e !== m; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowX)) return true; return false; };
  const bar = m.querySelector('.fbar');
  const fbar = bar && { card: getComputedStyle(bar).backgroundColor !== 'rgba(0, 0, 0, 0)', h: Math.round(r(bar).height), labelPx: getComputedStyle(bar.querySelector('label > span') ?? bar).fontSize, fieldH: Math.round(r(bar.querySelector('select') ?? bar).height), lastIsBtn: !!bar.querySelector('.btn') && [...bar.querySelectorAll('label, .btn')].at(-1)?.classList.contains('btn') };
  const pbar = !!m.querySelector('.pbar');
  // tiles in one row of a grid with different heights; values that wrap onto a second line
  const unevenTiles = [], wrapped = [];
  for (const g of m.querySelectorAll('.tiles')) {
    const rows = new Map(); for (const t of g.children) { const y = Math.round(r(t).top); rows.set(y, [...(rows.get(y) ?? []), Math.round(r(t).height)]); }
    for (const hs of rows.values()) if (Math.max(...hs) - Math.min(...hs) > 2) unevenTiles.push(hs);
  }
  for (const v of m.querySelectorAll('.tile .value, .kpi .value')) { const lh = parseFloat(getComputedStyle(v).lineHeight) || 34; if (r(v).height > lh * 1.4 || v.scrollWidth > v.clientWidth + 1) wrapped.push(v.textContent.trim()); }
  // cards in one grid row with different heights (charts-grid, g2)
  const unevenCards = [], halfRows = [];
  for (const g of m.querySelectorAll('.charts-grid, .g2, .grid-2')) {
    const kids = [...g.children].filter((x) => r(x).height > 0); const rows = new Map();
    for (const t of kids) { const y = Math.round(r(t).top); rows.set(y, [...(rows.get(y) ?? []), t]); }
    const cols = getComputedStyle(g).gridTemplateColumns.split(' ').length;
    for (const xs of rows.values()) {
      const hs = xs.map((x) => Math.round(r(x).height)); if (Math.max(...hs) - Math.min(...hs) > 4) unevenCards.push({ hs, titles: xs.map((x) => (x.querySelector('h2,h3')?.textContent ?? '').trim().slice(0, 40)) });
      const w = xs.reduce((a, x) => a + r(x).width, 0); if (cols > 1 && W > 700 && w < r(g).width * 0.7) halfRows.push((xs[0].querySelector('h2,h3')?.textContent ?? '').trim().slice(0, 40));
    }
  }
  const wide = [...m.querySelectorAll('.card, section, table')].filter((x) => r(x).right > W + 1 && !scrolls(x)).map((x) => (x.querySelector('h2,h3')?.textContent ?? x.className).trim().slice(0, 40)).slice(0, 5);
  const heads = [...m.querySelectorAll('h1, h2, h3')].filter((h) => r(h).height).map((h) => `${h.tagName}:${getComputedStyle(h).fontSize}`);
  const tabs = !!m.querySelector('.tabs, [role=tablist]');
  return { loaded: !m.querySelector('.skeleton') && !!m.querySelector('.tile, .chart-card, .block'), fbar, pbar, unevenTiles, wrapped, unevenCards, halfRows, wide, sw: document.documentElement.scrollWidth, W, heads: [...new Set(heads)], tabs };
});
const audit = {};
for (const w of [1440, 1024, 390]) for (const [u, list] of Object.entries(WHO)) {
  const p = await as(u, w);
  for (const k of list) {
    const pages = ROLE[k] ? ROLE[k].map((q) => [`#/dashboards/${k}${q}`, `${k}${q ? '-' + q.split('=')[1] : ''}`]) : [[LIVE[k], `live-${k}`]];
    for (const [hash, name] of pages) {
      await p.goto(`${base}${hash}`); await p.locator('.role-rep, .subs, .hd').first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1500);
      // wait for the data, not a fixed time (a busy machine can take longer than the skeletons)
      await p.waitForFunction(() => !document.querySelector('main .skeleton'), null, { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(900);
      const id = `${u}-${w}-${name}`;
      const mx = await measure(p); audit[id] = mx;
      if (ROLE[k]) {
        const where = `${id}`;
        ok(mx.loaded, `${where}: the report loads its data`);
        ok(!mx.wrapped.length, `${where}: no tile value wraps`, mx.wrapped);
        ok(!mx.unevenTiles.length, `${where}: tiles in a row are the same height`, mx.unevenTiles);
        ok(!mx.wide.length && mx.sw <= w + 1, `${where}: nothing wider than the page`, { wide: mx.wide, sw: mx.sw });
        ok(!mx.unevenCards.length, `${where}: cards side by side are the same height`, mx.unevenCards);
        ok(!mx.halfRows.length, `${where}: no half-empty rows`, mx.halfRows);
        if (w > 500) ok(mx.fbar && mx.fbar.card && mx.fbar.labelPx === '11px' && mx.fbar.fieldH === 32 && (w < 1400 || mx.fbar.h <= 72), `${where}: filter bar is the dash bar (card, 11 px labels, 32 px fields, one row)`, mx.fbar);
        else ok(mx.pbar, `${where}: phone filter button, as the other tabs`, mx);
      } else if (name === 'live-warehouse') {
        ok(!mx.unevenCards.length, `${id}: cards side by side are the same height`, mx.unevenCards);
        ok(!mx.halfRows.length, `${id}: no half-empty rows`, mx.halfRows);
      }
      if (withShots === '1' && w !== 1024) for (const t of ['light', 'dark']) { await theme(p, t); await p.screenshot({ path: `${out}/${id}-${t}.png`, fullPage: true }); }
      await theme(p, 'light');
    }
  }
  await p.context().close();
}
writeFileSync(`${out}/audit.json`, JSON.stringify(audit, null, 1));
await b.close();
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
