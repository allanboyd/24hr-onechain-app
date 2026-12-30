// V3-85: a goods transfer as one guided flow, for every person who works on it, at 1440 and 390 px, light and dark.
// Raised (with the new prices at the receiving warehouse) → truck assigned → loaded → on the road → trip costs → received
// (the new prices apply). Load is on the page and on every To load row for the people who load (directors, the
// transport manager, the sending warehouse's managers and loaders); Trip costs for directors and the officer; the landing,
// for information, for them and the managers of either warehouse; loaders see no prices.
// Run on the demo build: node tests/design-v3/transfer-load.mjs http://localhost:5350/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0;
const ok = (c, m, d) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && d !== undefined ? ' ' + JSON.stringify(d) : ''}`); if (!c) fails++; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
const P = await ctx.newPage(); P.on('pageerror', (e) => ok(false, `page error: ${e.message}`)); P.on('dialog', (x) => x.accept());
const shot = async (name, el) => {
  const t = el ?? P; await t.screenshot({ path: `${out}/${name}.png` });
  await P.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await P.waitForTimeout(250);
  await t.screenshot({ path: `${out}/${name}-dark.png` }); await P.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
};
const size = (w) => P.setViewportSize(w < 500 ? { width: w, height: 844 } : { width: w, height: 950 });
async function as(who, w = 1440) {
  await size(1440); await P.goto(base); await P.waitForTimeout(1000);
  const o = P.getByRole('button', { name: 'Sign out' }); if (await o.count()) { await o.first().click(); await P.waitForTimeout(700); }
  await P.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await P.locator('aside nav a').first().waitFor();
  await size(w);
}
const go = async (hash, wait = 2000) => { await P.goto(`${base}${hash}`); await P.waitForTimeout(wait); };
const main = () => P.locator('main');
const loadBtn = () => main().locator('.page-head, header.ph').getByRole('button', { name: 'Load on a truck' });
const stepState = async (key) => (await main().locator(`li[data-step="${key}"]`).getAttribute('class')) ?? '';
const inView = async (loc) => { const bx = await loc.first().boundingBox(); const vh = P.viewportSize().height; return !!bx && bx.y >= 0 && bx.y + bx.height <= vh; };
const heads = async () => (await main().locator('.tp th').allTextContents()).map((x) => x.trim().replace(/\s+/g, ' '));

// ---- 1. Daniel (Group view) raises a transfer Gisenyi → Juba without a truck ------------------------------------------------------
await as('Daniel');
await go('#/re-exports');
await main().getByRole('button', { name: 'New goods transfer' }).click();
let d = P.locator('dialog.nt[open]'); await d.waitFor(); await P.waitForTimeout(500);
await d.locator('label:has(> span:text-is("From")) select').selectOption({ label: 'Asie Gisenyi' }).catch(() => {});
await P.waitForTimeout(200);
const toSel = d.locator('label:has(> span:text-is("To")) select'); await toSel.selectOption(await toSel.locator('option', { hasText: 'Juba' }).first().getAttribute('value'));
ok(await d.getByRole('region', { name: 'Truck' }).count() === 1 || await d.locator('section[aria-label="Truck"]').count() === 1, 'the new transfer form has a Truck section (truck now, or later)');
await d.locator('.gl:not(.hd) input[aria-label^="Cases of"]').first().fill('40'); await P.waitForTimeout(1200);
const priceIn = d.locator('.gl:not(.hd) input[aria-label^="New price of"]').first();
ok(await priceIn.count() === 1, 'each product has its new price at Juba');
const pre = await priceIn.inputValue();
ok(pre === '', `V3-94: the price is not prefilled (typed from the landing cost): '${pre}'`);
const info = (await d.locator('[data-info]').first().innerText()).replace(/\s+/g, ' ');
ok(/Landing at .*Gisenyi/.test(info) && !/estimated/.test(info) && !/Price there now/.test(info), `V3-94: only the sending warehouse's landing is shown: ${info}`);
const baseTxt = info.match(/Landing at [^\d]*([\d.,]+)/)?.[1] ?? '-';
if (baseTxt !== '-') {
  await priceIn.fill('0.5'); await P.waitForTimeout(200);
  ok(await d.locator('.low').count() === 1 && /Below the landing cost/.test(await d.locator('.low').innerText()), 'a price below the landing cost shows a warning');
  await shot('01b-new-transfer-low-price', d);
}
await priceIn.fill(''); await d.getByRole('button', { name: 'Raise transfer' }).click(); await P.waitForTimeout(400);
ok(/Enter the new price at/.test(await d.locator('[role=alert]').innerText().catch(() => '')), 'the price is required');
await priceIn.fill('36'); await P.waitForTimeout(200);
await shot('01-new-transfer-director-1440', d);
await size(390); await P.waitForTimeout(400); await d.locator('section.goods').scrollIntoViewIfNeeded();
ok(await P.evaluate(() => { const x = document.querySelector('dialog.nt[open]'); return !!x && x.scrollWidth <= x.clientWidth + 2; }), 'the raise form fits 390 px');
await shot('01-new-transfer-director-390', d);
await size(1440); await P.waitForTimeout(300);
await d.getByRole('button', { name: 'Raise transfer' }).click(); await P.waitForTimeout(1800);
ok(/#\/re-exports\/rx/.test(P.url()), 'raised: the transfer page opens', P.url());
const rxUrl = P.url().replace(base, '').replace(/\?.*$/, '');
ok(await loadBtn().count() === 1 && await inView(loadBtn()), 'director: "Load on a truck" in the header, on screen');
ok(await main().getByRole('region', { name: 'Steps' }).count() === 1 || await main().locator('section.steps').count() === 1, 'the steps card is there');
ok(/done/.test(await stepState('raised')) && /now/.test(await stepState('truck')), 'steps: raised done, truck assigned is next');
ok(await main().locator('li[data-step="truck"]').getByRole('button', { name: 'Assign truck' }).count() === 1, 'the next step has its button: Assign truck');
ok((await main().locator('ol li[data-step]').count()) === 6, 'six steps: raised, truck, loaded, on the road, trip costs, received (no prices step)');
ok(await main().locator('.tp input.price').first().inputValue() === '36', 'the transfer keeps the new price; Daniel may still change it before loading');
await main().locator('.tp input.price').first().fill('37'); await main().getByRole('button', { name: 'Save prices' }).click(); await P.waitForTimeout(1200);
ok(await main().locator('.tp input.price').first().inputValue() === '37', 'changed before loading');
await shot('02-raised-director-1440');
await size(390); await P.waitForTimeout(400);
ok(await inView(loadBtn()), 'director 390: Load on a truck visible without scrolling');
ok(await P.evaluate(() => document.documentElement.scrollWidth <= 392), 'director 390: no sideways scroll');
await shot('02-raised-director-390');
await size(1440);

// assign the truck
await main().locator('li[data-step="truck"]').getByRole('button', { name: 'Assign truck' }).click();
d = P.locator('dialog.at[open]'); await d.waitFor(); await P.waitForTimeout(600);
const opts = await d.locator('label:has(> span:text-is("Truck")) select option:not([disabled])').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
ok(opts.length > 0, 'free trucks to pick');
const disabledTrip = await d.locator('label:has(> span:text-is("Truck")) select option[disabled]').count();
ok(disabledTrip > 0, `trucks on a trip can't be picked (${disabledTrip})`);
await d.locator('label:has(> span:text-is("Truck")) select').selectOption(opts[0]); await P.waitForTimeout(200);
if (!(await d.locator('label:has(> span:text-is("Driver")) select').inputValue())) await d.locator('label:has(> span:text-is("Driver")) select').selectOption({ index: 1 });
await shot('03-assign-truck', d);
await d.getByRole('button', { name: 'Assign truck' }).click(); await P.waitForTimeout(1200);
ok(/done/.test(await stepState('truck')) && /now/.test(await stepState('loaded')), 'truck assigned: done, Loaded is next');
const reg = (await main().locator('li[data-step="truck"] .caption').innerText()).split(' · ')[0];
ok(!!reg && (await main().locator('.facts').innerText()).includes(reg), `the truck shows on the transfer (${reg})`);

// ---- 2. Testfie: list, raise allowed, Load, landing figures ------------------------------------------------------------------------
for (const w of [1440, 390]) {
  await as('Testfie', w); await go('#/re-exports');
  ok(await main().getByRole('button', { name: 'New goods transfer' }).count() === 1, `Testfie ${w}: may raise (New goods transfer)`);
  ok(/To load/.test(await main().locator('[role=tab][aria-selected=true]').innerText()), `Testfie ${w}: the list opens on To load`);
  const rows = main().locator('tbody tr, .dt-card'); const n = await rows.count();
  let withLoad = 0; for (let i = 0; i < n; i++) if (await rows.nth(i).getByRole('button', { name: /^Load .* on a truck$/ }).count()) withLoad++;
  ok(n > 0 && withLoad === n, `Testfie ${w}: every To load row has Load (${withLoad}/${n})`);
  await shot(`04-list-testfie-${w}`);
  await go(`#${rxUrl.replace(/^#/, '')}`);
  ok(await loadBtn().count() === 1 && await inView(loadBtn()), `Testfie ${w}: Load on a truck on screen`);
  await shot(`05-transfer-testfie-${w}`);
}
await size(1440);
await loadBtn().click(); d = P.locator('dialog.ld[open]'); await d.waitFor(); await P.waitForTimeout(600);
ok((await d.locator('label:has(> span:text-is("Truck")) select').inputValue()) !== '', 'the load form starts with the assigned truck');
await shot('06-load-testfie', d);
await d.getByRole('button', { name: 'Loaded, create the shipment' }).click(); await P.waitForTimeout(1800);
ok(await P.locator('dialog.ld[open]').count() === 0 && /done/.test(await stepState('loaded')), 'loaded by Testfie');
ok(await main().locator('li[data-step="costs"]').getByRole('button', { name: /trip costs/i }).count() === 1, 'Testfie: the trip costs step has its button');
ok(await main().getByRole('button', { name: 'Trip costs' }).count() >= 1, 'Testfie: Trip costs in the header');
let h = await heads();
ok(h.some((x) => /^Landing at/.test(x)) && h.includes('Landing here, estimated') && h.includes('New price') && h.includes('Difference'), `Testfie: landing estimated until the trip costs are in, next to the new price (${h.join(', ')})`);
const shipHref = await main().locator('a', { hasText: 'Open shipment' }).getAttribute('href');
await shot('07-loaded-testfie');
// trip costs from the steps card
await main().locator('li[data-step="costs"]').getByRole('button', { name: /trip costs/i }).click();
const cs = P.locator('dialog.cs[open]'); await cs.waitFor(); await P.waitForTimeout(500);
ok(await cs.locator('table[aria-label="Landing cost per case"]').count() === 1, 'Testfie: the cost sheet shows the landing per case');
const first = cs.locator('.ln:not(.hd):not(.grp)').first(); await first.locator('input.it').fill('Entry cards'); await first.locator('input.num').nth(1).fill('90');
await shot('08-trip-costs-testfie', cs);
await cs.getByRole('button', { name: 'Save costs' }).click(); await P.waitForTimeout(1500);
await P.keyboard.press('Escape'); await P.waitForTimeout(300);
await go(`#${rxUrl.replace(/^#/, '')}`);
ok(/done/.test(await stepState('costs')), 'trip costs entered: done');
h = await heads();
ok(h.includes('Landing here') && !h.includes('Landing here, estimated'), `after the trip costs: the actual landing (${h.join(', ')})`);
await shot('08b-actual-landing-testfie');
// the shipment carries the truck, and its page opens the sheet
await go(shipHref);
ok((await main().innerText()).includes(reg), `the shipment shows the truck ${reg}`);
ok(await main().getByRole('button', { name: 'Trip costs' }).count() === 1, 'the transfer\'s shipment: Trip costs opens the sheet');
await main().getByRole('button', { name: 'Trip costs' }).click(); await P.locator('dialog.cs[open]').waitFor(); await P.keyboard.press('Escape');
await shot('09-shipment-testfie');

// the truck leaves Gisenyi: the officer checks it in from the On the road step
await go(`#${rxUrl.replace(/^#/, '')}`);
await main().locator('li[data-step="road"]').getByRole('link', { name: 'Check in' }).click(); await P.waitForTimeout(2000);
await main().getByRole('button', { name: 'Check in' }).first().click(); await P.waitForTimeout(1500);
await go(`#${rxUrl.replace(/^#/, '')}`);
ok(/done/.test(await stepState('road')), 'on the road: done after the check-in');

// ---- 3. Yonas (Juba, the receiving warehouse): the new price and the landing, for information; nothing to set ----------------------
for (const w of [1440, 390]) {
  await as('Yonas', w); await go(`#${rxUrl.replace(/^#/, '')}`);
  ok(await loadBtn().count() === 0 && await main().getByRole('button', { name: /trip costs/i }).count() === 0, `Yonas ${w}: no Load, no Trip costs`);
  await shot(`10-on-the-way-yonas-${w}`);
}
await size(1440);
h = await heads();
ok(h.some((x) => /^Landing here/.test(x)) && h.includes('New price') && h.includes('Difference'), `Yonas sees the landing and the new price (${h.join(', ')})`);
ok(await main().locator('.tp input.price').count() === 0 && await main().getByRole('button', { name: /prices/i }).count() === 0, 'Yonas: nothing to set on the transfer');
ok(/USD 37/.test(await main().locator('.tp').innerText()), 'the price set when raised is shown');
await shot('11-prices-yonas');

// ---- 4. Asie (Gisenyi, the sending side; works in one company): the Kivu transfer to load is in her list ---------------------------
for (const w of [1440, 390]) {
  await as('Asie', w); await go('#/re-exports');
  ok(/To load/.test(await main().locator('[role=tab][aria-selected=true]').innerText()), `Asie ${w}: the list opens on To load`);
  const kivu = main().locator('tbody tr, .dt-card').filter({ hasText: 'Kivu' }).filter({ has: P.getByRole('button', { name: /^Load / }) });
  ok(await kivu.count() >= 1, `Asie ${w}: a transfer of another company is listed with Load`);
  await shot(`12-list-asie-${w}`);
}
await size(1440);
await go('#/re-exports');
await main().locator('tbody tr').filter({ hasText: 'Kivu' }).getByRole('button', { name: /^Load / }).first().click(); await P.waitForTimeout(2500);
ok(/#\/re-exports\/rx/.test(P.url()) && await P.locator('dialog.ld[open]').count() === 1, 'Asie: Load on another company\'s row switches to it and opens the load form', P.url());
await shot('13-load-asie-other-company');
await P.keyboard.press('Escape'); await P.waitForTimeout(300);
await go(`#${rxUrl.replace(/^#/, '')}?co=group`);
h = await heads();
ok(h.some((x) => /^Landing here/.test(x)) && h.some((x) => /^Landing at/.test(x)), `Asie (sending side, her warehouse): the landing too (${h.join(', ')})`);
ok(await main().getByRole('button', { name: /trip costs/i }).count() === 0, 'Asie: no Trip costs');
// Asie raises one for the loader
await go('#/re-exports');
await main().getByRole('button', { name: 'New goods transfer' }).click(); d = P.locator('dialog.nt[open]'); await d.waitFor(); await P.waitForTimeout(500);
const to2 = d.locator('label:has(> span:text-is("To")) select'); await to2.selectOption(await to2.locator('option', { hasText: 'Juba' }).first().getAttribute('value'));
await d.locator('.gl:not(.hd) input[aria-label^="Cases of"]').first().fill('30'); await P.waitForTimeout(1000);
if (!(await d.locator('.gl:not(.hd) input[aria-label^="New price of"]').first().inputValue())) await d.locator('.gl:not(.hd) input[aria-label^="New price of"]').first().fill('35');
await d.getByRole('button', { name: 'Raise transfer' }).click(); await P.waitForTimeout(1800);
const rx2 = P.url().replace(base, '').replace(/\?.*$/, '');
ok(await loadBtn().count() === 1, 'Asie: Load on a truck after raising');

// ---- 5. Gisenyi loader: loads, raises nothing, sees no prices -------------------------------------------------------------------
for (const w of [1440, 390]) {
  await as('Gisenyi loader', w); await go('#/re-exports');
  ok(await main().getByRole('button', { name: 'New goods transfer' }).count() === 0, `loader ${w}: no New goods transfer`);
  const rows = main().locator('tbody tr, .dt-card'); const n = await rows.count();
  let withLoad = 0; for (let i = 0; i < n; i++) if (await rows.nth(i).getByRole('button', { name: /^Load .* on a truck$/ }).count()) withLoad++;
  ok(n > 0 && withLoad === n, `loader ${w}: every To load row has Load (${withLoad}/${n})`);
  await shot(`14-list-loader-${w}`);
  await go(`#${rx2.replace(/^#/, '')}`);
  ok(await loadBtn().count() === 1 && await inView(loadBtn()), `loader ${w}: Load on a truck on screen`);
  ok(await main().locator('li[data-step="truck"]').getByRole('button').count() === 0, `loader ${w}: no Assign truck (planning is not his)`);
  ok(await main().locator('.tp').count() === 0 && !/USD|New price/.test(await main().innerText()), `loader ${w}: no prices`);
  await shot(`15-transfer-loader-${w}`);
}
await size(1440);
await loadBtn().click(); d = P.locator('dialog.ld[open]'); await d.waitFor(); await P.waitForTimeout(1500);
ok(await d.locator('label:has(> span:text-is("Truck")) select option[disabled]').count() > 0, 'the load form: trucks on a trip can\'t be picked');
const lo = await d.locator('label:has(> span:text-is("Truck")) select option:not([disabled])').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
await d.locator('label:has(> span:text-is("Truck")) select').selectOption(lo[0]); await P.waitForTimeout(200);
if (!(await d.locator('label:has(> span:text-is("Driver")) select').inputValue())) await d.locator('label:has(> span:text-is("Driver")) select').selectOption({ index: 1 });
await d.getByRole('button', { name: 'Loaded, create the shipment' }).click(); await P.waitForTimeout(1800);
ok(await P.locator('dialog.ld[open]').count() === 0 && /done/.test(await stepState('loaded')), 'the loader loaded it');
h = await heads();
ok(!h.includes('Landing here') && !h.includes('Base') && await main().getByRole('button', { name: /trip costs/i }).count() === 0, `loader: no landing figures, no Trip costs (${h.join(', ')})`);
await shot('16-loaded-loader');

// ---- 6. Yonas receives the first one: no price step; the price set when raised applies -------------------------------------------
await as('Yonas'); await go(`${shipHref}?receive=1`, 2500);
const rd = P.locator('dialog.rcv[open]');
if (await rd.count()) {
  await rd.getByRole('button', { name: 'Everything arrived OK' }).click(); await P.waitForTimeout(300);
  await rd.getByRole('button', { name: 'Confirm receipt' }).click(); await P.waitForTimeout(2000);
  ok(await P.locator('dialog.rcv[open]').count() === 0, 'received; no price step');
} else ok(false, 'the receive form opens from the Receive step link');
await go(`#${rxUrl.replace(/^#/, '')}`);
ok((await main().locator('ol li[data-step].done').count()) === 6, 'all six steps done');
ok(await main().locator('.tp svg[aria-label="in force"]').count() >= 1, 'the new price is in force at Juba');
await shot('17-all-done-yonas');

// ---- 7. Michael sees the whole flow done: the price set, the actual landing and the difference --------------------------------------
await as('Michael'); await go(`#${rxUrl.replace(/^#/, '')}`);
h = await heads();
ok(/^Product\|Cases\|Landing at .*Gisenyi\|Landing here\|New price\|Difference$/.test(h.join('|')), `director: landing there → landing here (actual) → new price → difference (${h.join(', ')})`);
await go('#/selling-prices?show=all', 2500);
ok(/Juba[\s\S]*37\.00|37\.00[\s\S]*Juba/.test(await main().innerText()), 'Selling prices: the price from the transfer is in force at Juba');
await go(`#${rxUrl.replace(/^#/, '')}`);
await shot('18-done-director-1440');
await size(390); await P.waitForTimeout(300); await shot('18-done-director-390');

await b.close();
console.log(fails ? `\n${fails} FAILED` : '\nall transfer load checks passed');
process.exitCode = fails ? 1 : 0;
