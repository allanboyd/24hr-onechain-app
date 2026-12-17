// V3-80 (PB-1, PB-2): Truck desk → Costs has one "Record payment" button; its dialog switches between "One truck" and
// "Several trucks" (oldest first). The truck follow-up officer (Testfie) records payments, one truck and several.
// Headless. Run on the demo build: node tests/design-v3/pay-button.mjs http://localhost:5346/ <outDir>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [base = 'http://localhost:5346/', out = '.'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const theme = async (p, t) => { await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, t); await p.waitForTimeout(250); };
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}.png` }); await theme(p, 'dark'); await p.screenshot({ path: `${out}/${name}-dark.png` }); await theme(p, 'light'); };
async function page(user) {
  const p = await b.newPage({ viewport: { width: 1440, height: 950 } });
  p.on('pageerror', (e) => ok(false, `${user}: ${e.message}`));
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(user);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.locator('aside nav a').first().waitFor({ timeout: 20000 }); await p.waitForTimeout(800);
  return p;
}
const costs = async (p) => { await p.goto(`${base}#/trucks?tab=costs`); await p.locator('.desk-head button', { hasText: 'Record payment' }).first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1500); };
const head = (p) => p.locator('.desk-head');
const single = (p) => p.locator('dialog.sheet[open]').filter({ has: p.locator('#cost-dlg-title') });
const several = (p) => p.locator('dialog.pm[open]');
async function openPay(p) {
  await head(p).getByRole('button', { name: 'Record payment', exact: true }).click(); await p.waitForTimeout(500);
  const pick = p.locator('.aic .menu button.opt').first(); // Group view: which company first
  if (await pick.count()) { await pick.click(); await p.waitForTimeout(2500); }
  await single(p).waitFor({ timeout: 5000 });
}

// ---- PB-1 one button, the switch both ways (a director) ------------------------------------------------------------------------
{
  const p = await page('michael');
  await costs(p);
  const h = head(p);
  ok(await h.getByRole('button', { name: 'Record payments' }).count() === 0, 'no "Record payments" button any more');
  { const n = await h.getByRole('button', { name: 'Record payment', exact: true }).count(); ok(n === 1, `one "Record payment" button (${n})`); }
  await shot(p, 'pb1-costs-header-1440');
  await openPay(p);
  const seg = single(p).getByRole('group', { name: 'Trucks to pay' });
  ok(await seg.getByRole('button', { name: 'One truck' }).getAttribute('aria-pressed') === 'true', 'the dialog opens on "One truck"');
  await shot(p, 'pb1-one-truck-1440');
  await seg.getByRole('button', { name: 'Several trucks' }).click(); await p.waitForTimeout(600);
  ok(await several(p).count() === 1 && await single(p).count() === 0, '"Several trucks" opens the several-trucks dialog and closes the other');
  ok(await several(p).getByRole('button', { name: 'Several trucks' }).getAttribute('aria-pressed') === 'true' && /Record payment\b/.test(await several(p).locator('h3').innerText()), 'same title, "Several trucks" chosen');
  await shot(p, 'pb1-several-trucks-1440');
  await several(p).getByRole('button', { name: 'One truck' }).click(); await p.waitForTimeout(600);
  ok(await single(p).count() === 1 && await several(p).count() === 0, '"One truck" goes back');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // the per-trip button in the trip drawer opens the single dialog on that trip, without the switch
  await costs(p);
  const payRow = p.getByRole('button', { name: 'Pay', exact: true }).first();
  await payRow.waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(500);
  if (await payRow.count()) {
    await payRow.click(); await p.waitForTimeout(600);
    ok(await single(p).count() === 1 && await single(p).getByRole('group', { name: 'Trucks to pay' }).count() === 0, 'a payment on one trip (row action) has no switch');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  } else ok(true, 'no row to pay (skipped)');
  // 390 px
  await p.setViewportSize({ width: 390, height: 844 }); await costs(p);
  ok(await head(p).getByRole('button', { name: 'Record payment', exact: true }).isVisible(), '390 px: the button is shown');
  await shot(p, 'pb1-costs-header-390');
  await openPay(p);
  const box = await single(p).getByRole('group', { name: 'Trucks to pay' }).boundingBox();
  ok(!!box && box.x >= 0 && box.x + box.width <= 390, '390 px: the switch fits');
  await shot(p, 'pb1-one-truck-390');
  await single(p).getByRole('button', { name: 'Several trucks' }).click(); await p.waitForTimeout(600);
  const sw = await several(p).getByRole('group', { name: 'Trucks to pay' }).boundingBox();
  ok(!!sw && sw.x >= 0 && sw.x + sw.width <= 390, '390 px: the several-trucks switch fits');
  await shot(p, 'pb1-several-trucks-390');
  await p.close();
}

// ---- PB-2 the truck follow-up officer pays (Testfie) -------------------------------------------------------------------------------
{
  const p = await page('testfie');
  await costs(p);
  ok(await head(p).getByRole('button', { name: 'Record payment', exact: true }).count() === 1, 'Testfie: "Record payment" on Costs');
  await shot(p, 'pb2-testfie-costs-1440');
  // one truck
  await openPay(p);
  const d = single(p);
  const trip = d.getByLabel('Trip');
  const first = await trip.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean)[0]);
  ok(!!first, 'Testfie: trips to pay are listed');
  await trip.selectOption(first); await p.waitForTimeout(300);
  await d.getByLabel('Amount').fill('120');
  await d.locator('input[placeholder="M-Pesa / bank ref"]').fill('QA V380 ONE');
  await shot(p, 'pb2-testfie-one-truck-1440');
  await d.getByRole('button', { name: 'Save payment' }).click(); await p.waitForTimeout(1500);
  const t1 = await p.locator('body').innerText();
  ok(await single(p).count() === 0 && /Payment recorded|sent to a director/.test(t1), 'Testfie records a payment on one truck');
  // several trucks
  await openPay(p);
  await single(p).getByRole('button', { name: 'Several trucks' }).click(); await p.waitForTimeout(600);
  const m = several(p);
  await m.getByRole('combobox', { name: 'Transport provider' }).first().click().catch(() => {}); await p.waitForTimeout(300);
  const opt = p.locator('[role=option]').first(); await opt.click(); await p.waitForTimeout(400);
  const bal = await m.locator('.tr:not(.th) .bal').evaluateAll((xs) => xs.map((x) => Number((x.firstChild?.textContent ?? '0').replace(/,/g, ''))));
  ok(bal.length >= 1, `Testfie: the provider's trucks are listed (${bal.length})`);
  const amt = Math.round(((bal[0] ?? 0) + Math.min(10, (bal[1] ?? 0) / 2)) * 100) / 100;
  await m.getByLabel(/^Amount paid/).fill(String(amt)); await p.waitForTimeout(300);
  await m.locator('input[placeholder="M-Pesa / bank ref"]').fill('QA V380 MANY');
  await shot(p, 'pb2-testfie-several-trucks-1440');
  const save = m.locator('.fw-foot button.btn-primary');
  ok(await save.isEnabled(), `Testfie: save enabled (${await save.innerText()})`);
  await save.click(); await p.waitForTimeout(1800);
  const t2 = await p.locator('body').innerText();
  ok(await several(p).count() === 0 && /payments? recorded/.test(t2), 'Testfie records several payments at once');
  await p.setViewportSize({ width: 390, height: 844 }); await costs(p);
  await shot(p, 'pb2-testfie-costs-390');
  await p.close();
}

await b.close();
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
