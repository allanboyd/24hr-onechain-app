// V3-42 QA: walk the role Homes in a visible browser. node tests/design-v3/qa-role-homes.mjs <outdir> [users] [port]
// Logs console errors and failed requests, checks overflow at 1440 / 1280 / 390, the Home filters, one link per
// section, the text rules, and takes light + dark screenshots.
import { chromium } from 'playwright';
const [out = '/tmp/qa', users = 'testfie,yonas,asie,eric,moses,joel,michael,kabonge', port = '5274'] = process.argv.slice(2);
const base = `http://localhost:${port}/`;
const headless = process.env.HEADED !== '1'; // hidden unless HEADED=1
const b = await chromium.launch({ headless, slowMo: headless ? 0 : 250 });
const hold = (p, ms = 2500) => (headless ? Promise.resolve() : p.waitForTimeout(ms));
const problems = [];
const note = (u, m) => { problems.push(`${u}: ${m}`); console.log(`  !! ${u}: ${m}`); };

async function signIn(p, u) {
  await p.goto(base); await p.waitForTimeout(1000);
  const demo = p.getByRole('button', { name: `Sign in to the web as ${u[0].toUpperCase()}${u.slice(1)}`, exact: true }).first();
  if (port === '5275' && (await demo.count())) { await demo.click(); await p.locator('aside nav a, nav a').first().waitFor({ timeout: 20000 }); await p.waitForTimeout(3000); return; }
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.locator('aside nav a, nav a').first().waitFor({ timeout: 20000 });
  await p.waitForTimeout(3000);
}
async function overflow(p) {
  return p.evaluate(() => {
    const vw = document.documentElement.clientWidth; const bad = [];
    if (document.documentElement.scrollWidth > vw + 1) bad.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
    for (const el of document.querySelectorAll('main *')) {
      const r = el.getBoundingClientRect(); if (!r.width || getComputedStyle(el).position === 'fixed') continue;
      if (r.right > vw + 1 && !el.closest('[style*="overflow"], .scroll, table, .tbl, svg, .leaflet-container')) { bad.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} right=${Math.round(r.right)}`); if (bad.length > 4) break; }
      if (el.scrollWidth > el.clientWidth + 2 && ['B', 'SPAN', 'H3', 'P', 'A', 'STRONG'].includes(el.tagName) && getComputedStyle(el).overflow === 'hidden' && getComputedStyle(el).textOverflow !== 'ellipsis') bad.push(`clipped text: ${el.textContent.trim().slice(0, 40)}`);
    }
    return bad;
  });
}
const textRules = (t) => {
  const bad = [];
  for (const m of t.match(/.{0,30}—.{0,30}/g) ?? []) bad.push(`em dash: ${m}`);
  for (const m of t.match(/\b(undefined|NaN|null|\[object Object\])\b/g) ?? []) bad.push(`shows "${m}"`);
  for (const m of t.match(/\b(V3-\d+|WA-\d+|C-0\d|UI-\d)\b/g) ?? []) bad.push(`spec code ${m}`);
  return bad;
};

for (const u of users.split(',')) {
  console.log(`\n== ${u}`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') note(u, `console error: ${m.text().slice(0, 160)}`); });
  p.on('pageerror', (e) => note(u, `page error: ${e.message.slice(0, 160)}`));
  p.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) note(u, `HTTP ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 120)}`); });
  p.on('requestfailed', (r) => { const f = r.failure()?.errorText ?? ''; if (!f.includes('ERR_ABORTED')) note(u, `request failed ${f} ${r.url().slice(0, 100)}`); });
  try { await signIn(p, u); } catch { note(u, 'sign-in failed'); await ctx.close(); continue; }
  await p.goto(`${base}#/`); await p.waitForTimeout(3500);
  // text outside drop-down options (product names come from the catalogue)
  const main = (await p.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('option').forEach((o) => o.remove()); return m.innerText ?? m.textContent; })).replace(/\s+/g, ' ');
  console.log('  home:', main.slice(0, 260));
  for (const x of textRules(main)) note(u, `text: ${x}`);
  const ov = await overflow(p); if (ov.length) note(u, `1440 overflow: ${ov.join(' | ')}`);
  // layout: side + right columns side by side
  const band = await p.evaluate(() => { const s = document.querySelector('.hb-side, .band > .side'), r = document.querySelector('.hb-right, .band > .right, .band > :last-child'); if (!s || !r) return null; const a = s.getBoundingClientRect(), c = r.getBoundingClientRect(); return { side: [Math.round(a.left), Math.round(a.width), Math.round(a.height)], right: [Math.round(c.left), Math.round(c.width), Math.round(c.height)] }; });
  console.log('  band:', JSON.stringify(band));
  await p.screenshot({ path: `${out}/${port}-${u}-1440-light.png`, fullPage: true }); await hold(p);

  // filters: warehouse and period change the data
  const period = p.getByLabel('Period').first();
  if (await period.count()) {
    const dataText = async () => (await p.locator('.hb-band, .band').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const before = await dataText();
    await period.selectOption('30'); await p.waitForTimeout(2500);
    const after30 = await dataText();
    console.log('  period 30 days changes data:', before !== after30);
    const wh = p.getByLabel('Warehouse').first();
    const opts = await wh.locator('option').allInnerTexts();
    console.log('  warehouse options:', opts.join(' / '));
    if (opts.length > 1) { await wh.selectOption({ index: 1 }); await p.waitForTimeout(2500); const afterWh = await dataText(); console.log('  warehouse changes data:', afterWh !== after30); await wh.selectOption({ index: 0 }); await p.waitForTimeout(1500); }
    await period.selectOption('custom'); await p.waitForTimeout(600);
    const from = p.locator('main input[type=date]').nth(0), to = p.locator('main input[type=date]').nth(1);
    if (await from.count()) { await from.fill('2026-11-01'); await from.dispatchEvent('change'); await to.fill('2026-11-30'); await to.dispatchEvent('change'); await p.waitForTimeout(2500); console.log('  custom dates ok, text:', (await p.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 120)); await p.screenshot({ path: `${out}/${port}-${u}-custom.png` }); await hold(p, 1500); }
    else note(u, 'custom dates: no From/To fields');
    await period.selectOption('today'); await p.waitForTimeout(2000);
  } else console.log('  no filter bar on Home');

  // links: first decision row, first lane item, first stat
  for (const [name, sel] of [['decision', '.hb-right .tc a[href^="#/"], .band .right .tc a[href^="#/"]'], ['lane', '.lanes a.po, .lanes header a'], ['stat', '.hb-stats a, .stats a']]) {
    const a = p.locator(sel).first();
    if (!(await a.count())) { console.log(`  ${name}: no link`); continue; }
    const href = await a.getAttribute('href');
    await a.click(); await p.waitForTimeout(2500);
    const t = (await p.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const ok = t.length > 60 && !/not found|page not found|404/i.test(t.slice(0, 200));
    console.log(`  ${name} ${href} -> ${p.url().split('#')[1]} : ${ok ? 'ok' : 'BLANK?'} | ${t.slice(0, 90)}`);
    if (!ok) note(u, `${name} link ${href} lands on an empty page`);
    await hold(p, 1200);
    await p.goto(`${base}#/`); await p.waitForTimeout(3000);
  }

  // dark
  const tog = p.getByRole('button', { name: 'Toggle theme' });
  if (await tog.count()) { await tog.click(); await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/${port}-${u}-1440-dark.png`, fullPage: true }); await hold(p); await tog.click(); await p.waitForTimeout(500); }
  // 1280
  await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForTimeout(1200);
  const ov2 = await overflow(p); if (ov2.length) note(u, `1280 overflow: ${ov2.join(' | ')}`);
  await p.screenshot({ path: `${out}/${port}-${u}-1280.png`, fullPage: true }); await hold(p, 1500);
  // 390
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(1500);
  const ov3 = await overflow(p); if (ov3.length) note(u, `390 overflow: ${ov3.join(' | ')}`);
  await p.screenshot({ path: `${out}/${port}-${u}-390.png`, fullPage: true }); await hold(p, 2000);
  await ctx.close();
}
await b.close();
console.log(`\n== ${problems.length} problem(s)`); for (const x of problems) console.log(' -', x);
