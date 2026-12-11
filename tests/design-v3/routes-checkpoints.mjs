// V3-51: routes and checkpoints added and edited, the location picker (no Google key: free map + pasted link), places
// without a pin, supplier emails as chips, a PO sent to several addresses.
// Run: node tests/design-v3/routes-checkpoints.mjs http://localhost:5311/ <outDir> [light|dark|phone] (demo build)
import { chromium } from 'playwright';
const [base, out = '.', only] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();

async function run(mode) {
  const phone = mode === 'phone', dark = mode === 'dark';
  const ctx = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 950 } });
  const p = await ctx.newPage(); p.on('pageerror', (e) => ok(false, `${mode}: ${e.message}`));
  const shot = async (n, full = false) => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${n}-${mode}.png`, fullPage: full }); };
  const theme = async () => { if (dark) await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); };
  const login = async (who) => {
    await p.goto(base); await p.waitForTimeout(1200);
    await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1200);
    await p.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await p.waitForTimeout(1500); await theme();
  };
  const dlg = () => p.locator('dialog[open]').last();
  const fits = async (n) => { if (phone) ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${mode}: ${n} fits the phone`); };

  await login('Kabonge');
  await p.goto(`${base}#/master?tab=routes`); await p.waitForTimeout(1500); await theme();
  ok(await p.getByRole('button', { name: 'New route' }).count() === 1, `${mode}: New route button on the Routes tab`);
  await shot('01-routes-tab'); await fits('routes tab');

  // ---- new route with an inline new checkpoint ----
  await p.getByRole('button', { name: 'New route' }).click(); await p.waitForTimeout(800);
  const d = dlg();
  await d.getByLabel('Route name').fill('Nairobi to Goma by Busia');
  await d.getByLabel('Distance (km)').fill('1650');
  const addStop = async (q) => { await d.getByPlaceholder('Search name, code or country').fill(q); await p.waitForTimeout(300); await d.locator('.match').first().click(); await p.waitForTimeout(200); };
  await addStop('KBL'); await addStop('Malaba');
  // inline: a checkpoint that does not exist yet
  await d.getByPlaceholder('Search name, code or country').fill('Busia');
  await d.getByRole('button', { name: 'New checkpoint' }).click(); await p.waitForTimeout(700);
  const c = dlg();
  ok(await c.getByLabel('Name').inputValue() === 'Busia', `${mode}: the search text becomes the new checkpoint name`);
  await c.getByLabel('Type').selectOption('border'); await c.getByLabel('Country').fill('Kenya');
  ok(await c.getByText('No location yet. Trucks are marked here by check-in or SMS until a pin is added.').count() >= 1, `${mode}: quiet note when there is no pin`);
  await shot('02-checkpoint-no-location');
  await c.getByRole('button', { name: 'Pick on the map' }).click(); await p.waitForTimeout(900);
  // V3-52 (MD-1): coordinates and the pasted link are behind "Enter coordinates"
  await c.getByRole('button', { name: 'Enter coordinates' }).click(); await p.waitForTimeout(200);
  await c.getByLabel('Paste a Google Maps link or "lat, lng"').fill('https://www.google.com/maps/place/Busia/@0.46,34.09,14z/data=!3m1!4b1!4m6!3m5!8m2!3d0.4608!4d34.0921');
  await p.waitForTimeout(1500);
  ok(await c.getByLabel('Latitude').inputValue() === '0.4608' && await c.getByLabel('Longitude').inputValue() === '34.0921', `${mode}: a pasted Google Maps link places the pin`);
  await c.getByLabel('Paste a Google Maps link or "lat, lng"').fill('https://maps.app.goo.gl/abc'); await p.waitForTimeout(300);
  ok(await c.getByText(/Short links \(maps.app.goo.gl\) cannot be read here/).count() === 1, `${mode}: a short link is explained`);
  await c.getByLabel('Paste a Google Maps link or "lat, lng"').fill('0.4608, 34.0921'); await p.waitForTimeout(1500);
  await shot('03-checkpoint-map');
  await c.getByRole('button', { name: 'Add checkpoint' }).click(); await p.waitForTimeout(800);
  ok(await d.locator('.stop').count() === 3, `${mode}: the new checkpoint is added to the route`);
  await addStop('Goma');
  const hours = d.locator('.stop input[aria-label^="Hours to"]');
  await hours.nth(0).fill('20'); await hours.nth(1).fill('30'); await hours.nth(2).fill('70');
  const dwell = d.locator('.stop input[aria-label^="Hours at"]'); await dwell.nth(0).fill('2'); await dwell.nth(1).fill('6'); await dwell.nth(2).fill('4');
  await hours.nth(1).fill('10'); await d.getByRole('button', { name: 'Add route' }).click(); await p.waitForTimeout(400);
  ok(await d.getByText(/Planned hours must increase/).count() === 1, `${mode}: live message when the hours go back`);
  await shot('04-route-hours-message');
  await hours.nth(1).fill('30'); await p.waitForTimeout(1500);
  ok(await d.locator('.map').count() === 1, `${mode}: the small map of the route`);
  await shot('05-new-route-filled');
  await d.getByRole('button', { name: 'Add route' }).click(); await p.waitForTimeout(1000);
  ok(await p.locator('dialog[open]').count() === 0 && await p.locator('.timings h3').first().innerText() === 'Nairobi to Goma by Busia', `${mode}: route saved and shown with its timings`);
  await shot('06-route-saved', true);

  // ---- refused stop change on a route with a truck on it ----
  await p.locator('main input[type=search]').first().fill('Nairobi'); await p.waitForTimeout(500);
  const rows = p.locator('.dt-table tbody tr, li.dt-card[data-dt-row]');
  let refused = false;
  for (let i = 0; i < await rows.count() && !refused; i++) {
    await rows.nth(i).click(); await p.waitForTimeout(300);
    await p.getByRole('button', { name: 'Edit route' }).click(); await p.waitForTimeout(500);
    const e = dlg(); if (await e.locator('.stop').count() < 3) { await e.getByRole('button', { name: 'Cancel' }).click(); continue; }
    await e.locator('.stop').nth(1).getByRole('button', { name: /^Remove/ }).click(); await p.waitForTimeout(200);
    await e.getByRole('button', { name: 'Save route' }).click(); await p.waitForTimeout(800);
    if (await p.locator('dialog[open]').count() === 0) continue; // nobody on that one: saved
    if (await e.getByText(/on this route now/).count()) { refused = true; await shot('07-refused'); await fits('refused'); }
    await e.getByRole('button', { name: 'Cancel' }).click(); await p.waitForTimeout(300);
  }
  ok(refused, `${mode}: a stop change is refused while a truck is on the route`);
  await p.locator('main input[type=search]').first().fill('');

  // ---- checkpoints list: no location filter ----
  await p.goto(`${base}#/master?tab=checkpoints`); await p.waitForTimeout(1200); await theme();
  await p.getByRole('button', { name: /^Edit Busia/ }).first().click(); await p.waitForTimeout(800);
  await dlg().getByRole('button', { name: 'Remove the pin' }).click(); await dlg().getByRole('button', { name: 'Save checkpoint' }).click(); await p.waitForTimeout(800);
  await p.goto(`${base}#/master?tab=checkpoints&loc=none`); await p.reload(); await p.waitForTimeout(1500); await theme();
  const cps = await p.locator('.dt-table tbody tr, li.dt-card[data-dt-row]').allInnerTexts();
  ok(cps.length >= 1 && cps.some((x) => /Busia/.test(x)), `${mode}: "No location" filter lists Busia (${cps.length})`);
  await shot('08-checkpoints-no-location'); await fits('checkpoints');

  // ---- the new route on a purchase order line ----
  await p.goto(`${base}#/pos`); await p.waitForTimeout(1500); await theme();
  await p.getByRole('button', { name: 'Create purchase order' }).first().click(); await p.waitForTimeout(800);
  const co = p.locator('button.opt').filter({ hasText: 'BTW' }); if (await co.count()) { await co.first().click(); await p.waitForTimeout(2000); }
  const f = p.locator('dialog.pofm[open]'); await f.waitFor({ timeout: 10000 }); await theme();
  const sup = f.getByLabel('Supplier', { exact: false }).first();
  if (await sup.count() && await sup.evaluate((x) => x.tagName === 'SELECT')) { const o = await sup.locator('option').allInnerTexts(); const k = o.find((x) => /KBL/.test(x)); if (k) await sup.selectOption({ label: k }); await p.waitForTimeout(600); }
  await f.getByLabel('Order name').fill('Busia route test');
  await f.getByRole('button', { name: /Add (the first )?truck/ }).first().click(); await p.waitForTimeout(600);
  const rsel = f.locator('select[aria-label^="Route, truck"]').first();
  const opts = await rsel.locator('option').allInnerTexts();
  ok(opts.includes('Nairobi to Goma by Busia'), `${mode}: the new route is offered on a PO line`);
  await rsel.selectOption({ label: 'Nairobi to Goma by Busia' }); await p.waitForTimeout(400);
  await shot('09-po-line-new-route');
  await f.getByRole('button', { name: 'Cancel' }).first().click().catch(() => p.keyboard.press('Escape')); await p.waitForTimeout(400);
  const leave = p.locator('dialog[open]').getByRole('button', { name: /Discard|Leave|Close without/ }); if (await leave.count()) await leave.first().click();

  // ---- supplier emails as chips ----
  await p.goto(`${base}#/master?tab=suppliers`); await p.waitForTimeout(1200); await theme();
  await p.getByRole('button', { name: 'Edit KBL' }).click(); await p.waitForTimeout(700);
  const s = dlg(); const em = s.locator('#sd-emails');
  await em.fill('orders@kbl.example, logistics@kbl.example'); await em.press('Enter');
  await em.fill('accounts@kbl.example'); await em.press('Enter'); await p.waitForTimeout(300);
  ok(await s.locator('.chip').count() === 4, `${mode}: emails as chips (pasted list split)`);
  await s.getByRole('button', { name: 'Remove accounts@kbl.example' }).click();
  await s.getByRole('button', { name: 'Make orders@kbl.example the main address' }).click(); await p.waitForTimeout(300);
  await shot('10-supplier-emails');
  await s.getByRole('button', { name: /^Save/ }).click(); await p.waitForTimeout(800);
  ok(await p.locator('dialog[open]').count() === 0, `${mode}: supplier saved with three addresses`);

  // ---- send a PO to several addresses ----
  await p.goto(`${base}#/pos`); await p.waitForTimeout(1500); await theme();
  const send = p.getByRole('button', { name: /^Send$/ }).first();
  if (await send.count()) {
    await send.click(); await p.waitForTimeout(900);
    const sd = dlg();
    const to = sd.locator('#spd-to');
    await to.fill('buyer@partner.example'); await to.press('Enter');
    await sd.getByRole('button', { name: 'Add a copy (CC)' }).click(); await sd.locator('#spd-cc').fill('daniel@btw.example'); await sd.locator('#spd-cc').press('Enter'); await p.waitForTimeout(300);
    ok(await sd.locator('.chip').count() >= 4, `${mode}: send dialog: supplier addresses, one more, a copy`);
    await shot('11-send-po');
    await sd.getByRole('button', { name: /Mark as sent|Email to/ }).click(); await p.waitForTimeout(800);
    ok(await p.locator('dialog[open]').count() === 0, `${mode}: PO recorded as sent`);
  } else ok(false, `${mode}: a PO to send`);

  // ---- warehouse form (director) with the picker ----
  await login('Michael');
  await p.goto(`${base}#/master`); await p.waitForTimeout(1200); await p.getByRole('tab', { name: 'Warehouses' }).click(); await p.waitForTimeout(800); await theme();
  await p.getByRole('button', { name: 'Add warehouse' }).click(); await p.waitForTimeout(700);
  ok(await dlg().getByRole('button', { name: 'Pick on the map' }).count() === 1, `${mode}: warehouse form: location optional`);
  await shot('12-warehouse-no-location');
  await ctx.close();
}
for (const m of only ? [only] : ['light', 'dark', 'phone']) await run(m);
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
