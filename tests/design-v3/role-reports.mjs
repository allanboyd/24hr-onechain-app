// V3-89 on the demo build (VITE_API=mock), headless. Usage:
//   node tests/design-v3/role-reports.mjs <outDir> [port=5354]           the role reports, light and dark, 1440 and 390 px
//   node tests/design-v3/role-reports.mjs <outDir> <port> homes <tag>    only every Home (tag: before | after), to compare
// Reports & analytics gets Purchase planner (planner, directors), Loader (loaders on their own points, planners, the
// transport manager, directors) and Driver (the office, with a driver picker). No "About these numbers" notes, no prices
// for loaders, profit by brand for the planner too (V3-91), and no Home page changes.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const [out = '/tmp/v389', port = '5354', mode = 'reports', tag = 'after'] = process.argv.slice(2);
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
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(500); };
// V3-90 (R-3): a full-page capture draws the sticky top bar, the sidebar and the phone's bottom bar where the first screen
// ended. Take what a person sees instead: one viewport screenshot per screen while scrolling (-1, -2, …, at most 8).
const shots = async (p, name, full = true) => {
  for (const t of ['light', 'dark']) {
    await theme(p, t);
    if (!full) { await p.screenshot({ path: `${out}/${name}-${t}.png` }); continue; }
    const vh = p.viewportSize().height, step = vh - (vh < 900 ? 160 : 120);
    const total = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let i = 0, y = 0; i < 8 && (i === 0 || y < total - step / 2); i++, y += step) {
      await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(350);
      await p.screenshot({ path: `${out}/${name}-${t}-${i + 1}.png` });
    }
    await p.evaluate(() => window.scrollTo(0, 0));
  }
  await theme(p, 'light');
};
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const open = async (p, hash, wait = 2500) => { await p.goto(`${base}${hash}`); await p.locator('.role-rep, .subs').first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(wait); return text(p.locator('main')); };
const noNotes = (body, who) => ok(!/About these numbers/i.test(body), `${who}: no "About these numbers" note`);
const USERS = ['daniel', 'kabonge', 'testfie', 'joel', 'asie'];

if (mode === 'homes') {
  // every Home, to prove V3-89 did not change it (run once on design-v3 as "before", once on the branch as "after")
  const words = {};
  for (const w of [1440, 390]) for (const u of USERS) {
    const p = await as(u, w);
    await p.goto(`${base}#/`); await p.waitForTimeout(4000);
    // the parts of a Home that are layout, not live numbers: headings, card titles, buttons and tabs
    words[`${u}-${w}`] = await p.locator('main').evaluate((m) => [...m.querySelectorAll('h1,h2,h3,[role=tab],nav a,button')].map((x) => x.textContent.replace(/[\d,.:%$]+/g, '#').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '));
    await shots(p, `home-${tag}-${u}-${w}`, false);
    await p.context().close();
  }
  writeFileSync(`${out}/home-${tag}.json`, JSON.stringify(words, null, 1));
  console.log(`homes written: ${out}/home-${tag}.json`);
  await b.close(); process.exit(failed ? 1 : 0);
}

for (const w of [1440, 390]) {
  // ---- Daniel (director): every role report ----------------------------------------------------------------------------
  {
    const p = await as('daniel', w);
    let body = await open(p, '#/dashboards/planner');
    ok(/Purchase planner/i.test(body) && /Planned purchases/i.test(body) && /Purchase orders issued/i.test(body) && /Plan used against plan due/i.test(body) && /of the full year/i.test(body), `Daniel @${w}: planner plan-year tiles`, body.slice(0, 300));
    ok(/Cases planned and ordered/i.test(body) && /By supplier/i.test(body) && /By category/i.test(body), `Daniel @${w}: planned vs ordered by month, supplier, category`);
    noNotes(body, `Daniel @${w} planner`);
    await p.getByRole('button', { name: 'Cases', exact: true }).click(); await p.waitForTimeout(800);
    ok(await p.getByRole('button', { name: 'Cases', exact: true }).getAttribute('aria-pressed') === 'true', `Daniel @${w}: Value / Cases switch`);
    await shots(p, `planner-plan-director-${w}`);
    body = await open(p, '#/dashboards/planner?view=suppliers');
    ok(/Money placed with suppliers/i.test(body) && /Purchase orders by month and supplier/i.test(body) && /Bank credit to repay/i.test(body) && /Due in the next 14 days/i.test(body) && /Overdue/i.test(body) && /Credit notes from suppliers/i.test(body) && /Orders in transit/i.test(body), `Daniel @${w}: suppliers section`, body.slice(0, 400));
    await shots(p, `planner-suppliers-director-${w}`);
    body = await open(p, '#/dashboards/planner?view=brands');
    ok(/Price per case/i.test(body) && /Supplier price change/i.test(body) && /Price watch/i.test(body) && /Where the brand comes from and goes/i.test(body), `Daniel @${w}: brand sourcing`);
    ok(/Most profit/i.test(body) && /Least profit/i.test(body) && /Where the top brands sell/i.test(body) && /All brands, most to least profit/i.test(body) && (w < 500 || /Warehouse/i.test(body)), `Daniel @${w}: profit by brand with a warehouse filter`);
    await shots(p, `planner-brands-director-${w}`);
    body = await open(p, '#/dashboards/planner?view=stock');
    ok(/Running out soonest/i.test(body) && /Stock cover by brand/i.test(body) && /Months of cover/i.test(body), `Daniel @${w}: stock cover in months with status`);
    await shots(p, `planner-stock-director-${w}`);
    body = await open(p, '#/dashboards/loader');
    ok(/Cases loaded/i.test(body) && /Cases ordered/i.test(body) && /Loaded against ordered/i.test(body) && /Loadings/i.test(body) && /Trucks loaded/i.test(body) && /Loads on the road/i.test(body), `Daniel @${w}: loader report`, body.slice(0, 300));
    noNotes(body, `Daniel @${w} loader`);
    await shots(p, `loader-director-${w}`);
    body = await open(p, '#/dashboards/driver');
    ok(/Driver/i.test(body) && /Trips on time/i.test(body) && /Average days late/i.test(body) && /Trucks driven/i.test(body) && /Days late by trip/i.test(body) && /Stops on trips/i.test(body), `Daniel @${w}: driver report`, body.slice(0, 300));
    ok(/On time/i.test(body) && /1 day late/i.test(body) && /2 or more days late/i.test(body), `Daniel @${w}: days late legend`);
    ok(!/\d{4}-\d{2}-\d{2}/i.test(body), `Daniel @${w}: dates in our format, not 2026-11-03`);
    // V3-95: on a phone the filters open from the Filters button (a bottom sheet), as the other report tabs
    if (w < 500) { await p.getByRole('button', { name: /^Filters/ }).click(); await p.waitForTimeout(500); }
    const sel = p.locator('[aria-label="Report filters"] select').first();
    const opts = await sel.locator('option').allInnerTexts();
    ok(opts.length > 1, `Daniel @${w}: driver picker`, opts.slice(0, 3));
    if (opts.length > 1) { await sel.selectOption({ index: 1 }); await p.waitForTimeout(2500); if (w < 500) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); } ok((await text(p.locator('.role-rep .hd'))).includes(opts[1].split(' · ')[0]), `Daniel @${w}: picking a driver shows them`); }
    await shots(p, `driver-director-${w}`);
    if (w < 500) { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= 392, `Daniel @390: no page-wide sideways scroll`, sw); }
    await p.context().close();
  }
  // ---- Kabonge (planner): planner (with profit by brand, V3-91) and loader, no driver ----------------------------------
  {
    const p = await as('kabonge', w);
    let body = await open(p, '#/dashboards/planner');
    ok(/Planned purchases/i.test(body), `Kabonge @${w}: the planner report`);
    await shots(p, `planner-plan-planner-${w}`);
    body = await open(p, '#/dashboards/planner?view=brands');
    ok(/Price per case/i.test(body) && /Most profit/i.test(body) && /All brands, most to least profit/i.test(body), `Kabonge @${w}: brand prices and profit by brand (V3-91)`);
    await shots(p, `planner-brands-planner-${w}`);
    body = await open(p, '#/dashboards');
    const chips = await p.locator('.subs a, nav.tabs a').allInnerTexts();
    ok(!chips.some((c) => c.trim() === 'Driver'), `Kabonge @${w}: no Driver report`, chips);
    await p.context().close();
  }
  // ---- Joel (loader, KBL): his loading point only, no prices -------------------------------------------------------------
  {
    const p = await as('joel', w);
    const body = await open(p, '#/dashboards/loader');
    ok(/Cases loaded/i.test(body) && /Trucks loaded/i.test(body), `Joel @${w}: the loader report`);
    ok(!/USD|\$/i.test(body), `Joel @${w}: no prices`);
    ok(!/\bUBL\b|\bGBI\b|\bSBL\b/i.test(body), `Joel @${w}: only his loading point (KBL)`);
    noNotes(body, `Joel @${w}`);
    await shots(p, `loader-loader-${w}`);
    await open(p, '#/dashboards');
    const chips = await p.locator('.subs a, nav.tabs a').allInnerTexts();
    ok(!chips.some((c) => /Purchase planner|^Driver$/.test(c.trim())), `Joel @${w}: no planner or driver report`, chips);
    await p.context().close();
  }
  // ---- Testfie (transport manager): driver report with the picker --------------------------------------------------------
  {
    const p = await as('testfie', w);
    const body = await open(p, '#/dashboards/driver');
    ok(/Trips on time/i.test(body) && /Trucks driven/i.test(body), `Testfie @${w}: the driver report`);
    ok(!/USD/i.test(body), `Testfie @${w}: no prices on the driver report`);
    await shots(p, `driver-transport-${w}`);
    await p.context().close();
  }
}
await b.close();
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
