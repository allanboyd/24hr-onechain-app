// V3-35: FX-1 to FX-3, FX-5, FX-6. Run: node tests/design-v3/fixes-30-nov.mjs http://localhost:5265/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor();
const go = async (r, ms = 2500) => { await p.goto(`${base}#${r}`); await p.waitForTimeout(ms); };
const dark = (on) => p.evaluate((x) => { document.documentElement.dataset.theme = x ? 'dark' : 'light'; }, on);
await go('/sales?co=BTW'); await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(700);
if (!(await p.locator('dialog[open] h3', { hasText: 'New sale' }).count())) { await p.getByRole('button', { name: /BTW/ }).last().click(); await p.waitForTimeout(1500); }
const sale = await p.locator('dialog[open]').innerText(); ok(/Record sale/.test(sale) && !/SKUs|price list|reduces automatically|terms are still/.test(sale), 'FX-1: no explanation under the sale form');
await p.screenshot({ path: `${out}/fx1.png` }); await p.keyboard.press('Escape');
await go('/reports/plans', 1500); let t = await p.locator('main').innerText();
if (!/by month \(cases\)/.test(t)) { await go('/management/plans', 3000); t = await p.locator('main').innerText(); }
const f2 = p.locator('.card', { hasText: 'Planned vs PO issued by month (cases)' }).first(); await f2.waitFor({ timeout: 8000 }).catch(() => {}); await p.waitForTimeout(2500);
const g = (await f2.count()) ? await f2.locator('.annotation').count() : -1; const cap = (await f2.count()) ? await f2.innerText() : 'missing chart';
ok(g === 0 && !/Label above|missing/.test(cap), `FX-2: no values above the bars (${g}) ${p.url().split('#')[1]}`); await p.screenshot({ path: `${out}/fx2.png` });
await go('/warehouse-expenses'); await p.getByRole('button', { name: 'Record an expense' }).click(); const f = p.getByRole('region', { name: 'New expense' }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/fx3.png` });
await f.getByText('Other', { exact: true }).click(); await p.waitForTimeout(300); await p.keyboard.type('Generator fuel');
ok(await f.getByLabel('Type the expense').inputValue() === 'Generator fuel', 'FX-3: choosing Other lets you type straight away'); await f.getByLabel('Amount').fill('40'); await p.screenshot({ path: `${out}/fx3-other.png` });
await dark(true); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/fx3-dark.png` }); await dark(false);
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(700); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'FX-3: fits a phone'); await p.screenshot({ path: `${out}/fx3-phone.png`, fullPage: true }); await p.setViewportSize({ width: 1440, height: 900 });
await f.getByRole('button', { name: 'Record expense' }).click(); await p.waitForTimeout(1500); ok(/Generator fuel/.test(await p.locator('main').innerText()), 'FX-3: the list shows the typed expense');
const side = p.locator('aside nav a', { hasText: 'Transport costs' }); ok(await side.count() === 1, 'FX-5: Transport costs is in the sidebar'); await side.click(); await p.waitForTimeout(2500); ok(/transport-costs/.test(p.url()) && /Transport costs/.test(await p.locator('main').innerText()), 'FX-5: and it opens'); await p.screenshot({ path: `${out}/fx5.png` });
await go('/master'); ok(!/Receiving compan/i.test(await p.locator('main').innerText()), 'FX-6: no Receiving companies tab'); await p.getByRole('tab', { name: 'Warehouses' }).click(); await p.waitForTimeout(1200); const m = await p.locator('main').innerText(); ok(/received by/i.test(m) && !/Receiving compan|Asie G|Yonas J/i.test(m), 'FX-6: Received by, and no person in a warehouse name'); await p.screenshot({ path: `${out}/fx6.png` });
await go('/', 3500); const per = p.locator('.fbar label', { hasText: 'Period' }).locator('select'); await per.waitFor({ timeout: 25000 }); ok(await per.evaluate((x) => x.selectedOptions[0].textContent) === 'Today', 'FX-11: Home opens on Today (a drop-down since V3-40)');
ok(await p.getByRole('button', { name: 'Clear', exact: true }).count() === 0, 'FX-11: Today is the default, nothing to clear'); await p.locator('.fbar label', { hasText: 'Product' }).waitFor({ timeout: 25000 }).catch(() => {}); const np = await p.locator('label', { hasText: 'Product' }).locator('option').count(); ok(np > 60, `FX-12: every product is in the filter (${np})`); await p.screenshot({ path: `${out}/fx11.png` });
await go('/sales'); await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(600); ok(!/Batch/.test(await p.locator('dialog[open]').innerText()), 'FX-14: no Batch on a new sale'); await p.keyboard.press('Escape');
await go('/pos/new', 3000); await p.getByRole('button', { name: /Add the first truck/ }).click(); await p.waitForTimeout(600); const dl = p.getByLabel('Delivered to, truck 1'); const opts = await dl.locator('option').allTextContents(); ok(opts.length > 1 && !opts.some((x) => /Asie|Yonas/.test(x)), `FX-9: delivered to a warehouse (${opts.join(', ')})`);
const last = opts.at(-1); await dl.selectOption({ label: last }); await p.waitForTimeout(400); const route = await p.getByLabel('Route, truck 1').evaluate((e) => e.selectedOptions[0].textContent); ok(await dl.evaluate((e) => e.selectedOptions[0].textContent) === last && new RegExp(last.split(' – ').at(-1)).test(route), `FX-9: picking ${last} picks a route that goes there (${route})`); await p.screenshot({ path: `${out}/fx9.png` });
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
