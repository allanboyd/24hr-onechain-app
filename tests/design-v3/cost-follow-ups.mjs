// V3-70: a truck with no extra trip costs is marked "No extra costs" (receive dialog and cost sheet) and can be received;
// short cases are charged to the transporter ("Missing cases" on the trip statement, lower balance), damaged cases stay a
// warehouse expense. Run: node tests/design-v3/cost-follow-ups.mjs http://localhost:5336/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); };
const page = async (who) => { const p = await b.newPage({ viewport: { width: 1440, height: 950 } }); p.on('pageerror', (e) => ok(false, e.message)); p.on('dialog', (x) => x.accept()); await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await p.locator('aside nav a').first().waitFor(); return p; };
const openShipment = async (p, ref) => { await p.goto(`${base}#/shipments?show=all`); await p.waitForTimeout(2500); const s = p.locator('main input[type=search]'); if (await s.count()) { await s.first().fill(ref); await p.waitForTimeout(600); } await p.locator('main').getByText(ref, { exact: true }).first().click(); await p.waitForTimeout(800); await p.locator('main a[href*="#/shipments/"]', { hasText: 'Open shipment' }).first().click(); await p.waitForTimeout(1500); };
const REF = 'SHP-2026-0044'; // Gisenyi → Goma, on its way, no trip costs yet

const p = await page('Michael');
// ---- NX-1 receive dialog: "No extra costs", then receive with 3 short and 2 damaged ----------------------------------------
{
  await openShipment(p, REF);
  await p.getByRole('button', { name: 'Receive goods' }).click(); const d = p.locator('dialog.rcv[open]'); await d.waitFor(); await p.waitForTimeout(600);
  ok(/Trip costs are not entered yet/.test(await d.innerText()) && await d.getByRole('button', { name: 'No extra costs' }).count() === 1, 'the receive dialog offers "No extra costs" next to "Enter trip costs"');
  await shot(p, 'receive-no-extra');
  await d.getByRole('button', { name: 'No extra costs' }).click(); await p.waitForTimeout(1200);
  ok(!/Trip costs are not entered/.test(await d.innerText()) && await d.getByRole('button', { name: 'Everything arrived OK' }).isEnabled(), 'marked: the goods can be received');
  await d.getByRole('button', { name: 'Something is short or damaged' }).click(); await p.waitForTimeout(300);
  const sec = d.locator('section.adj').first();
  const exp = Number((await sec.locator('.caption').innerText()).replace(/\D/g, ''));
  await sec.getByLabel('Received').fill(String(exp - 3)); await sec.getByLabel('Damaged').fill('2'); await p.waitForTimeout(200);
  await sec.getByLabel('Why?').selectOption({ label: 'Theft/pilferage' }); await sec.getByLabel('What happened?').fill('3 missing, 2 broken');
  await d.getByRole('button', { name: 'Next' }).click(); await p.waitForTimeout(300);
  await d.getByRole('button', { name: 'Confirm receipt' }).click(); await p.waitForTimeout(1800);
  ok(await p.locator('dialog.rcv[open]').count() === 0, 'received with 3 short and 2 damaged');
}
// ---- MC-1 / MC-2 the trip: "Missing cases" lowers the balance --------------------------------------------------------------
{
  const drawer = () => p.locator('dialog.drawer[open]').first();
  const open = async () => { await p.goto(`${base}#/trucks?tab=costs&by=trips&show=all&q=${REF}`); await p.waitForTimeout(3000); await p.locator('main').getByText(REF, { exact: true }).first().click(); await p.waitForTimeout(1200); };
  await open();
  ok(/Missing cases\s*USD [\d,.]+\s*3 cases/.test(await drawer().innerText()), 'the trip shows the missing cases charged to the provider (USD, 3 cases)');
  // the agreed price, then the statement: agreed, missing cases, balance
  await drawer().getByRole('button', { name: 'Record agreed price' }).click(); await p.waitForTimeout(600);
  const cd = p.locator('dialog.sheet[open]').filter({ hasText: 'Agreed price' }).first();
  await cd.locator('input[aria-labelledby="cost-dlg-amt"]').fill('1000'); await cd.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(1500);
  await open();
  const txt = await drawer().innerText();
  const m = /Missing cases\s*3 cases\s*-([\d,.]+)\s*([\d,.]+)/.exec(txt);
  ok(!!m && Math.abs(Number(m[2].replace(/,/g, '')) - (1000 - Number(m[1].replace(/,/g, '')))) < 0.01, `the statement: agreed 1,000, missing cases -${m?.[1]}, balance ${m?.[2]}`);
  await shot(p, 'trip-missing-cases');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
}
// ---- MC-3 warehouse expense names the damaged cases only ------------------------------------------------------------------------
{
  await p.goto(`${base}#/warehouse-expenses?show=all`); await p.waitForTimeout(2500);
  const body = await p.locator('main').innerText();
  ok(/Damaged goods/.test(body) && /: 2 damaged/.test(body) && !/short\)/.test(body), 'the warehouse expense says "2 damaged" (the short cases are not in it)');
}
// ---- NX-1 cost sheet: mark another truck, the note and Undo -------------------------------------------------------------------
{
  await p.goto(`${base}#/trucks?tab=costs&show=all`); await p.waitForTimeout(3000); await p.getByRole('button', { name: 'Record costs' }).first().click(); await p.waitForTimeout(600);
  const mi = p.locator('button.opt').filter({ hasText: 'BTW Global' }); if (await mi.count()) await mi.first().click();
  const cs = p.locator('dialog.cs[open]'); await cs.waitFor(); const sel = cs.getByLabel('Truck');
  const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  let pick = '';
  for (const v of opts) { await sel.selectOption(v); await p.waitForTimeout(200); if (await cs.getByRole('button', { name: 'No extra costs' }).count()) { pick = v; break; } }
  ok(!!pick, 'a truck with no saved costs offers "No extra costs" in the cost sheet');
  if (pick) {
    await shot(p, 'cost-sheet-no-extra');
    await cs.getByRole('button', { name: 'No extra costs' }).click(); await p.waitForTimeout(1200);
    ok(await p.locator('dialog.cs[open]').count() === 0, 'marked, the sheet closes');
    await p.getByRole('button', { name: 'Record costs' }).first().click(); await p.waitForTimeout(600); if (await mi.count()) await mi.first().click();
    const cs2 = p.locator('dialog.cs[open]'); await cs2.waitFor(); await cs2.getByLabel('Truck').selectOption(pick); await p.waitForTimeout(400);
    ok(/No extra costs on this truck/.test(await cs2.innerText()) && await cs2.getByRole('button', { name: 'Undo' }).count() === 1, 'the sheet shows the mark with Undo');
    await shot(p, 'cost-sheet-marked');
    await cs2.getByRole('button', { name: 'Undo' }).click(); await p.waitForTimeout(1000);
    ok(await p.locator('dialog.cs[open]').count() === 0, 'undone');
  }
}
await p.close();
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
