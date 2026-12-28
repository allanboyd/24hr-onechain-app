// V3-88: Truck desk · Goods transfers (the 4th tab), as Testfie (transport manager) and a director, 1440 and 390 px, light
// and dark. Tiles, To load grouped "Waiting to load at <warehouse>", Assign truck (the truck then shows as waiting to load),
// Load with the agreed price, On the road, Trip costs with Agreed price and Pay, the Costs filter "Goods transfers", the
// page action New goods transfer, and Testfie's Home decisions. Run on the demo build:
//   node tests/design-v3/desk-transfers.mjs http://localhost:5353/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0;
const ok = (c, m, d) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && d !== undefined ? ' ' + JSON.stringify(d) : ''}`); if (!c) fails++; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
const P = await ctx.newPage(); P.on('pageerror', (e) => ok(false, `page error: ${e.message}`)); P.on('dialog', (x) => x.accept());
const shot = async (name, el) => {
  const t = el ?? P; await t.screenshot({ path: `${out}/${name}.png`, fullPage: !el });
  await P.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await P.waitForTimeout(250);
  await t.screenshot({ path: `${out}/${name}-dark.png`, fullPage: !el }); await P.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
};
const size = (w) => P.setViewportSize(w < 500 ? { width: w, height: 844 } : { width: w, height: 950 });
async function as(who, w = 1440) {
  await size(1440); await P.goto(base); await P.waitForTimeout(1000);
  const o = P.getByRole('button', { name: 'Sign out' }); if (await o.count()) { await o.first().click(); await P.waitForTimeout(700); }
  await P.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await P.locator('aside nav a').first().waitFor();
  await size(w);
}
const go = async (hash, wait = 2200, sel = 'main [role=tab]') => { await P.goto(`${base}${hash}`); await P.locator(sel).first().waitFor({ timeout: 45000 }).catch(() => {}); await P.waitForTimeout(wait); };
const main = () => P.locator('main');
const tabNames = async () => (await main().getByRole('tab').allTextContents()).map((x) => x.replace(/\d+/g, '').trim());

// ---- 1. Testfie: the tab, tiles, To load per warehouse ---------------------------------------------------------------------
await as('Testfie');
await go('#/trucks');
const desk = await tabNames();
ok(desk.slice(0, 4).join() === 'Board,Queues,Costs,Goods transfers', `Truck desk tabs: ${desk.join(', ')}`);
await go('#/trucks?tab=transfers');
const tiles = (await main().locator('[aria-label="Goods transfers"] button, [aria-label="Goods transfers"] [role=button]').allTextContents()).join(' | ');
ok(/To load/.test(tiles) && /On the road/.test(tiles) && /Trip costs missing/.test(tiles) && /Unpaid/.test(tiles), `four tiles: ${tiles.replace(/\s+/g, ' ').slice(0, 200)}`);
ok(await main().getByRole('button', { name: 'New goods transfer' }).count() === 1 || await P.getByRole('button', { name: 'New goods transfer' }).count() === 1, 'the page action is New goods transfer');
// raise two transfers Gisenyi → Juba with the page action (the Goods transfers screen's form)
async function raise(n) {
  await P.getByRole('button', { name: 'New goods transfer' }).click({ timeout: 8000 });
  const d = P.locator('dialog.nt[open]'); await d.waitFor(); await P.waitForTimeout(600);
  const from = d.locator('label:has(> span:text-is("From")) select');
  await from.selectOption(await from.locator('option', { hasText: 'Gisenyi' }).first().getAttribute('value')).catch(() => {}); await P.waitForTimeout(300);
  const to = d.locator('label:has(> span:text-is("To")) select'); await to.selectOption(await to.locator('option', { hasText: 'Juba' }).first().getAttribute('value'));
  await d.locator('.gl:not(.hd) input[aria-label^="Cases of"]').first().fill('30'); await P.waitForTimeout(900);
  await d.locator('.gl:not(.hd) input[aria-label^="New price of"]').first().fill('36');
  if (n === 1) await shot('00-new-transfer-testfie', d);
  await d.getByRole('button', { name: 'Raise transfer' }).click(); await P.waitForTimeout(1800);
  ok(!(await P.locator('dialog.nt[open]').count()), `New goods transfer ${n} raised from the desk`);
}
await raise(1); await raise(2);
await go('#/trucks?tab=transfers');
const groups = await main().locator('section.wq h3').allTextContents();
ok(groups.length > 0 && groups.every((g) => /Waiting to load at/.test(g)), `To load grouped per warehouse: ${groups.map((g) => g.replace(/\s+/g, ' ')).join(' / ')}`);
await shot('01-transfers-to-load-testfie-1440');

// Assign truck on the first row that needs one
const assignBtn = main().getByRole('button', { name: /^Assign truck for/ }).first();
if (await assignBtn.count()) {
  await assignBtn.click(); const d = P.locator('dialog.at[open]'); await d.waitFor(); await P.waitForTimeout(800);
  const opt = await d.locator('select').first().locator('option:not([disabled]):not([value=""])').first().getAttribute('value');
  await d.locator('select').first().selectOption(opt); await P.waitForTimeout(200);
  await shot('02-assign-truck-testfie', d);
  await d.getByRole('button', { name: 'Assign truck' }).click(); await P.waitForTimeout(1500);
  ok(!(await P.locator('dialog.at[open]').count()), 'Testfie assigns a truck from the desk');
  // the truck now waits to load: another transfer's picker marks it
  const again = main().getByRole('button', { name: /^Assign truck for/ }).first();
  if (await again.count()) {
    await again.click(); const d2 = P.locator('dialog.at[open]'); await d2.waitFor(); await P.waitForTimeout(800);
    const marked = await d2.locator(`select option[value="${opt}"]`).evaluate((o) => ({ disabled: o.disabled, text: o.textContent }));
    ok(marked.disabled && /waiting to load at/.test(marked.text), `that truck is busy for the next transfer: ${marked.text}`);
    await d2.getByRole('button', { name: 'Cancel' }).click(); await P.waitForTimeout(300);
  }
} else ok(false, 'a transfer that needs a truck in the demo');

// Load with the agreed price
const loadBtn = main().getByRole('button', { name: /^Load .* on a truck$/ }).first();
await loadBtn.click(); const ld = P.locator('dialog.ld[open]'); await ld.waitFor(); await P.waitForTimeout(800);
ok(await ld.getByLabel('Agreed transport price (optional)').count() === 1, 'Testfie can give the agreed transport price in the load form');
const tsel = ld.locator('label:has(> span:text-is("Truck")) select');
if (!(await tsel.inputValue())) { await tsel.selectOption(await tsel.locator('option:not([disabled]):not([value=""])').first().getAttribute('value')); await P.waitForTimeout(200); }
const dsel = ld.locator('label:has(> span:text-is("Driver")) select'); if (!(await dsel.inputValue())) await dsel.selectOption({ index: 1 });
await ld.getByLabel('Agreed transport price (optional)').fill('420');
await shot('03-load-with-price-testfie', ld);
await ld.getByRole('button', { name: 'Loaded, create the shipment' }).click(); await P.waitForTimeout(1800);
ok(!(await P.locator('dialog.ld[open]').count()), 'loaded from the desk');

// On the road
await main().getByRole('tab', { name: /On the road/ }).click(); await P.waitForTimeout(800);
const heads = (await main().locator('thead th').allTextContents()).map((x) => x.replace(/[▲▼].*$/, '').trim());
ok(heads.includes('Where now') && heads.includes('Truck · driver'), `On the road columns: ${heads.join(', ')}`);
ok(await main().getByRole('button', { name: /Trip costs/ }).count() > 0, 'rows carry Trip costs');
await shot('04-transfers-road-testfie-1440');

// Trip costs: agreed price and pay
await main().getByRole('tab', { name: /Trip costs/ }).click(); await P.waitForTimeout(800);
ok(await main().getByRole('button', { name: /^Pay the transporter of/ }).count() > 0, 'Testfie can pay a transfer trip from the desk');
ok(await main().getByRole('button', { name: /Agreed price|Correct price/ }).count() > 0 || await main().getByRole('button', { name: /Enter trip costs/ }).count() > 0, 'rows carry Agreed price or Enter trip costs');
await shot('05-transfers-costs-testfie-1440');
await main().getByRole('button', { name: /^Pay the transporter of/ }).first().click(); await P.waitForTimeout(800);
const pay = P.locator('dialog[open]').last();
ok(await pay.count() === 1, 'Pay opens the payment dialog');
await shot('06-pay-transfer-testfie', pay);
await P.keyboard.press('Escape'); await P.waitForTimeout(300);

// 390
await size(390); await P.waitForTimeout(400);
await go('#/trucks?tab=transfers');
ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), 'the tab fits 390 px');
await shot('07-transfers-to-load-testfie-390');

// Costs filter
await size(1440);
await go('#/trucks?tab=costs&trip=transfer');
const sel = main().getByRole('combobox', { name: 'Trips' });
ok(await sel.count() === 1 && (await sel.inputValue()) === 'transfer', 'Costs · Fees has the Goods transfers filter');
const refs = await main().locator('tbody tr').allInnerTexts();
ok(refs.length > 0 && refs.every((x) => /goods transfer/.test(x)), `only goods transfer trips listed (${refs.length})`, refs.slice(0, 2));
await shot('08-costs-goods-transfers-testfie-1440');

// Home
await go('#/', 1500, 'text=Goods transfers to load');
const dec = (await main().innerText()).replace(/\s+/g, ' ');
ok(/Goods transfers to load/.test(dec) && /Transfer trip costs missing/.test(dec), 'Testfie\'s Home has the transfer decisions');
await shot('09-home-testfie-1440');

// ---- 2. a director ---------------------------------------------------------------------------------------------------------
await as('Daniel');
await go('#/trucks?tab=transfers');
ok((await tabNames()).includes('Goods transfers'), 'a director has the tab');
await shot('10-transfers-director-1440');
await main().getByRole('tab', { name: /Received/ }).click(); await P.waitForTimeout(800);
await shot('11-transfers-received-director-1440');
await size(390); await P.waitForTimeout(300); await go('#/trucks?tab=transfers&list=road');
await shot('12-transfers-road-director-390');

// ---- 3. a loader keeps the screen, no tab ----------------------------------------------------------------------------------
await as('Eric');
await go('#/trucks');
ok(!(await tabNames()).includes('Goods transfers'), 'a loader has no Goods transfers tab');

await b.close();
console.log(fails ? `\n${fails} FAILED` : '\nall desk transfers checks passed');
process.exitCode = fails ? 1 : 0;
