// V3-67: landing cost per product. The cost sheet has a Common section and Product costs per product on a truck with two
// products or more, with the landing cost per case of each; receiving waits for the trip costs; the split is a setting;
// the sale form suggests a price. V3-72: by cases by default, the totals show the formula per case. Run: node tests/design-v3/landing-cost.mjs http://localhost:5333/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); };
const page = async (who) => { const p = await b.newPage({ viewport: { width: 1440, height: 950 } }); p.on('pageerror', (e) => ok(false, e.message)); p.on('dialog', (x) => x.accept()); await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await p.locator('aside nav a').first().waitFor(); return p; };
const openShipment = async (p, ref) => { await p.goto(`${base}#/shipments?show=all`); await p.waitForTimeout(2500); const s = p.locator('main input[type=search]'); if (await s.count()) { await s.first().fill(ref); await p.waitForTimeout(600); } await p.locator('main').getByText(ref, { exact: true }).first().click(); await p.waitForTimeout(800); await p.locator('main a[href*="#/shipments/"]', { hasText: 'Open shipment' }).first().click(); await p.waitForTimeout(1500); };
const REF = 'SHP-2026-0044'; // Gisenyi → Goma, on its way, no trip costs yet

// ---- the receiver: no receipt before the trip costs --------------------------------------------------------------------
{
  const p = await page('Asie'); await openShipment(p, REF);
  await p.getByRole('button', { name: 'Receive goods' }).click(); const d = p.locator('dialog.rcv[open]'); await d.waitFor(); await p.waitForTimeout(500);
  const t = await d.innerText();
  ok(/Trip costs are not entered yet\. Ask the transport manager to enter them\./.test(t), 'the receiver reads why and who to ask');
  ok(await d.getByRole('button', { name: 'Everything arrived OK' }).isDisabled() && await d.getByRole('button', { name: 'Something is short or damaged' }).isDisabled(), 'receiving is off until the costs are entered');
  ok(await d.getByRole('button', { name: 'Enter trip costs' }).count() === 0, 'the receiver has no button to enter them');
  await shot(p, 'receive-gate'); await p.close();
}
// ---- a director: enter the costs from the receive dialog, then receive ---------------------------------------------------
{
  const p = await page('Michael'); await openShipment(p, REF);
  await p.getByRole('button', { name: 'Receive goods' }).click(); const d = p.locator('dialog.rcv[open]'); await d.waitFor(); await p.waitForTimeout(500);
  await d.getByRole('button', { name: 'Enter trip costs' }).click(); const cs0 = p.locator('dialog.cs[open]'); await cs0.waitFor(); await p.waitForTimeout(400);
  const first = cs0.locator('.ln:not(.hd):not(.grp)').first(); await first.locator('input.it').fill('Entry cards'); await first.locator('input.num').nth(1).fill('25');
  await shot(p, 'receive-enter-costs');
  await cs0.getByRole('button', { name: 'Save costs' }).click(); await p.waitForTimeout(1500);
  ok(await p.locator('dialog.cs[open]').count() === 0 && !/Trip costs are not entered/.test(await d.innerText()) && await d.getByRole('button', { name: 'Everything arrived OK' }).isEnabled(), 'after saving the costs the director can receive');
  await d.getByRole('button', { name: 'Everything arrived OK' }).click(); await p.waitForTimeout(300); await d.getByRole('button', { name: 'Confirm receipt' }).click(); await p.waitForTimeout(1500);
  ok(await p.locator('dialog.rcv[open]').count() === 0, 'received');

  // ---- the cost sheet of a truck with two products: Common and Product costs, landing per case per product --------------
  await p.goto(`${base}#/transport-costs?co=BTW&show=all`); await p.waitForTimeout(3000); await p.getByRole('button', { name: 'Record costs' }).first().click(); await p.waitForTimeout(600);
  const mi = p.locator('button.opt').filter({ hasText: 'BTW Global' }); if (await mi.count()) await mi.first().click();
  const cs = p.locator('dialog.cs[open]'); await cs.waitFor(); const sel = cs.getByLabel('Truck');
  const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  let found = false;
  for (const v of opts) { await sel.selectOption(v); await p.waitForTimeout(250); if (await cs.locator('.ln.grp').count() >= 3 && await cs.locator('.sum .lc').count() >= 2) { found = true; break; } }
  ok(found, 'a truck with two products shows Common and a section per product');
  if (found) {
    const groups = await cs.locator('.ln.grp').allInnerTexts(); ok(groups[0].trim() === 'Common' && groups.slice(1).every((g) => /cases/.test(g)), `sections: ${groups.map((g) => g.trim().replace(/\s+/g, ' ')).join(' | ')}`);
    const lc0 = await cs.locator('.sum .lc').allInnerTexts();
    // a cost for the first product only: its landing per case goes up, the other stays
    await cs.getByRole('button', { name: /^Add a cost for / }).first().click(); await p.waitForTimeout(200);
    const rows = cs.locator('.ln:not(.hd):not(.grp)'); const last = rows.nth(await rows.count() - 1);
    // the new row is the last of the first product's section
    const sec = cs.locator('.ln.grp').nth(1); const name = (await sec.innerText()).split('·')[0].trim();
    const mine = cs.locator(`.ln.grp:has-text("${name}") ~ .ln`).first(); await mine.locator('input.it').fill('Tax on this product'); await mine.locator('input.num').nth(0).fill('1'); await mine.locator('input.num').nth(1).fill('5000');
    await p.waitForTimeout(300); const lc1 = await cs.locator('.sum .lc').allInnerTexts();
    const val = (s) => Number(s.trim().split(/\s+/).at(-1).replace(/,/g, '')); // V3-72: the last cell, landing per case
    const i = lc1.findIndex((x) => x.includes(name));
    ok(i >= 0 && val(lc1[i]) > val(lc0[i]) && lc1.every((x, k) => k === i || val(x) === val(lc0[k])), `a product cost moves only that product's landing per case (${lc0.map(val)} → ${lc1.map(val)})`);
    // V3-72: the parts of the formula per case: price + common costs + product costs = landing cost
    const heads = (await cs.locator('.lcs th').allInnerTexts()).map((x) => x.trim());
    ok(heads.join('|') === 'Per case (USD)|Price|Common costs|Product costs|Landing cost', `the totals show the formula per case (${heads.join(', ')})`);
    const cells = await cs.locator('.lcs tr.lc').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => Number(td.textContent.replace(/,/g, '')) || 0)));
    ok(cells.length >= 2 && cells.every((c) => Math.abs(c[1] + c[2] + c[3] - c[4]) < 0.02), 'each row: price + common + product costs = landing cost', cells);
    ok(new Set(cells.map((c) => c[2].toFixed(2))).size === 1, 'by cases: the common costs per case are the same for every product', cells.map((c) => c[2]));
    void last; await shot(p, 'cost-sheet-products');
    await cs.getByRole('button', { name: 'Cancel' }).click();
  }

  // ---- Settings → Landing cost (V3-82: its own section): how common costs are shared, and the target margin -------------
  await p.goto(`${base}#/system/approvals`); await p.waitForTimeout(1000);
  ok(await p.getByRole('radio').count() === 0 && await p.getByText('Target margin').count() === 0, 'Approvals no longer holds the landing cost');
  await p.goto(`${base}#/system/landing`); await p.waitForTimeout(1000);
  const tiles = p.getByRole('radiogroup', { name: 'Common trip costs on each product' }); await tiles.waitFor({ timeout: 10000 });
  const radios = tiles.getByRole('radio'); const checked = async () => (await radios.evaluateAll((xs) => xs.filter((x) => x.checked).map((x) => x.value))).join();
  ok(await checked() === 'cases', 'Settings → Landing cost: common trip costs, by cases by default (V3-72)');
  const tileText = (await tiles.locator('label').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
  ok(tileText.map((x) => x.replace(/ USD.*/, '')).join() === 'By cases,Full on each product,By value,Equally', 'the four ways, by cases first', tileText);
  ok(tileText.join('|') === 'By cases USD 11.40|Full on each product USD 12.20|By value USD 11.29|Equally USD 11.20', 'each way shows the landing cost per case of the example', tileText);
  const worked = async () => (await p.getByLabel('Example').innerText()).replace(/\s+/g, ' ').trim();
  ok(await worked() === 'Example PO price 10.00 + (common 300 + transport 900) / 1,000 cases + product costs 120 / 600 cases = USD 11.40 a case', 'one worked line: PO price + (common + transport) / all cases + product costs / product cases', await worked());
  const margin = p.getByLabel('Target margin for suggested prices (%)');
  ok(await margin.inputValue() === '20' && /Suggested price at USD 11\.40\s*USD 14\.25/.test(await p.locator('.sug').innerText()), 'target margin 20% by default, suggested price of the example USD 14.25');
  await shot(p, 'settings-landing');
  await p.setViewportSize({ width: 390, height: 900 }); await p.waitForTimeout(500); await shot(p, 'settings-landing-390'); await p.setViewportSize({ width: 1440, height: 950 });
  await tiles.getByText('Full on each product').click(); await p.waitForTimeout(800);
  ok(/\/ 600 cases \+ product costs 120 \/ 600 cases = USD 12\.20 a case$/.test(await worked()), 'the worked line follows the choice (full: common over the product\'s cases)', await worked());
  await margin.fill('25'); await margin.press('Tab'); await p.waitForTimeout(800);
  await p.reload(); await p.waitForTimeout(2000);
  ok(await checked() === 'full' && await p.getByLabel('Target margin for suggested prices (%)').inputValue() === '25', 'the choice and the margin are kept');
  ok(/USD 16\.27/.test(await p.locator('.sug').innerText()), 'the suggested price follows the margin (12.20 / 0.75 = 16.27)');
  await p.goto(`${base}#/system/audit`); await p.waitForTimeout(2000);
  const audit = await p.locator('main').innerText();
  ok(/Common trip costs on each product: full on each product/.test(audit) && /Target margin: 25%/.test(audit), 'both changes are in the audit log');
  await p.goto(`${base}#/system/landing`); await p.waitForTimeout(1200);
  await p.getByRole('radiogroup').getByText('By cases').click(); await p.waitForTimeout(600);
  await p.getByLabel('Target margin for suggested prices (%)').fill('20'); await p.getByLabel('Target margin for suggested prices (%)').press('Tab'); await p.waitForTimeout(600);
  await p.close();
}
// ---- the person selling sees a suggested price next to the price ----------------------------------------------------------
{
  const p = await page('Yonas'); await p.goto(`${base}#/sales`); await p.waitForTimeout(2500);
  await p.getByRole('button', { name: /New sale|Record sale/ }).first().click(); await p.waitForTimeout(500); const menu = p.getByRole('menuitem'); if (await menu.count()) { await menu.first().click(); }
  await p.waitForTimeout(1200); const d = p.locator('dialog[open]');
  const sug = await d.locator('.sug').allInnerTexts();
  // V3-83 (SW): a price under the suggested one reads as a warning, "Below the suggested USD x"
  ok(sug.length >= 1 && sug.every((x) => /^(Suggested|Below the suggested) USD [\d,]+\.\d\d$/.test(x.trim())), `"Suggested USD x" (or the below warning) next to the price (${sug.join(', ')})`);
  await shot(p, 'sale-suggested'); await p.close();
}
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
