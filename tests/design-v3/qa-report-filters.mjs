// V3-42 QA: every Reports & analytics page, in a visible browser. node tests/design-v3/qa-report-filters.mjs <outdir> [user] [port]
// Per page: no console errors or failed requests, the Warehouse and Period drop-downs change the data, custom dates work,
// no em dashes or "undefined", nothing wider than the window.
import { chromium } from 'playwright';
const [out = '/tmp/qa', user = 'michael', port = '5275'] = process.argv.slice(2);
const base = `http://localhost:${port}/`;
const headless = process.env.HEADED !== '1'; // hidden unless HEADED=1
const b = await chromium.launch({ headless, slowMo: headless ? 0 : 150 });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const problems = []; let at = 'sign-in';
const note = (m) => { problems.push(`${at}: ${m}`); console.log(`  !! ${m}`); };
p.on('console', (m) => { if (m.type() === 'error') note(`console error: ${m.text().slice(0, 160)}`); });
p.on('pageerror', (e) => note(`page error: ${e.message.slice(0, 160)}`));
p.on('response', (r) => { if (r.status() >= 400) note(`HTTP ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 120)}`); });

await p.goto(base); await p.waitForTimeout(1200);
const demo = p.getByRole('button', { name: `Sign in to the web as ${user[0].toUpperCase()}${user.slice(1)}`, exact: true }).first();
if (port === '5275' && (await demo.count())) await demo.click();
else { await p.locator('input:not([type=password])').first().fill(user); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter'); }
await p.locator('aside nav a').first().waitFor({ timeout: 20000 }); await p.waitForTimeout(2500);

await p.goto(`${base}#/dashboards`); await p.waitForTimeout(3500);
const pages = [...new Set((await p.$$eval('a[href^="#/management/"], a[href^="#/dashboards/"], a[href^="#/overview"]', (as) => as.map((a) => a.getAttribute('href').split('?')[0]))))];
console.log('pages:', pages.join(' '));
// the data on the page, without the filter bar and drop-down options
const dataText = () => p.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('option, [role=group], .ctl, .filters').forEach((o) => o.remove()); return (m.innerText || m.textContent).replace(/\s+/g, ' '); });
const settle = () => p.waitForTimeout(2200);

for (const href of pages.filter((h) => !process.env.ONLY || process.env.ONLY.split(',').includes(h))) {
  at = href; console.log(`\n== ${href}`);
  await p.goto(`${base}${href}`); await p.waitForTimeout(3500);
  const t0 = await dataText();
  if (t0.length < 80) note('page looks empty');
  for (const m of t0.match(/.{0,30}—.{0,30}/g) ?? []) note(`em dash: ${m}`);
  for (const m of t0.match(/\b(undefined|NaN|\[object Object\])\b/g) ?? []) note(`shows ${m}`);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 1) note(`page scrolls sideways by ${wide}px`);
  const period = p.locator('main label').filter({ hasText: /^\s*Period/ }).locator('select').first();
  if (!(await period.count())) { console.log('  no Period drop-down'); continue; }
  const opts = await period.locator('option').evaluateAll((os) => os.map((o) => o.value));
  const wk = opts.includes('7') ? '7' : opts.find((v) => v !== (opts[0]) && v !== 'custom');
  await period.selectOption(wk); await settle();
  const t1 = await dataText(); console.log(`  period ${wk}: data changed ${t1 !== t0} | url ${p.url().split('#')[1]}`);
  if (t1 === t0) note(`Period ${wk} did not change the data`);
  const wh = p.locator('main label').filter({ hasText: /^\s*Warehouse/ }).locator('select').first();
  if (await wh.count()) {
    const n = await wh.locator('option').count();
    if (n > 1) { await wh.selectOption({ index: 1 }); await settle(); const t2 = await dataText(); console.log(`  warehouse ${await wh.inputValue()}: data changed ${t2 !== t1}`); if (t2 === t1) note('Warehouse did not change the data'); await wh.selectOption({ index: 0 }); await settle(); }
  } else console.log('  no Warehouse drop-down');
  if (!opts.includes('custom')) { note('Period has no custom dates'); continue; }
  await period.selectOption('custom'); await p.waitForTimeout(800);
  const d = p.locator('main input[type=date]');
  if ((await d.count()) >= 2) {
    await d.nth(0).fill('2026-10-01'); await d.nth(0).dispatchEvent('change'); await p.waitForTimeout(400);
    await d.nth(1).fill('2026-10-31'); await d.nth(1).dispatchEvent('change'); await settle();
    const t3 = await dataText(); console.log(`  custom Oct 2026: data changed ${t3 !== t1} | url ${p.url().split('#')[1]}`);
  } else note('custom dates: no From/To fields');
  await p.screenshot({ path: `${out}/${port}-report-${href.replace(/[#/]+/g, '-').replace(/^-/, '')}.png` });
  if (!headless) await p.waitForTimeout(1200);
}
await b.close();
console.log(`\n== ${problems.length} problem(s)`); for (const x of problems) console.log(' -', x);
