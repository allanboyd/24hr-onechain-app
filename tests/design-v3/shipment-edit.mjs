// V3-66: Shipments with state tabs (like Purchase orders), action buttons on the rows, the map panel and the open
// shipment, and Edit: truck, driver, route. Rerouting a truck bound for Gisenyi to Juba shows Juba as the destination.
// Testfie (truck follow-up) works the shipments; Yonas (warehouse manager) only views.
// Run on the demo build: node tests/design-v3/shipment-edit.mjs <base> <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const errs = [];
const cx = await b.newContext({ viewport: { width: 1440, height: 900 } }); // one context: Yonas sees the same demo data
const p = await cx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
await p.goto(base); await p.evaluate(() => localStorage.clear()); await p.goto(base);
await p.getByRole('button', { name: 'Sign in to the web as Testfie' }).first().click(); await p.waitForTimeout(3000);
const shot = async (name) => {
  await p.screenshot({ path: `${out}/${name}.png` });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${name}-dark.png` });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
};

// ---- SE-1 tabs with counts ----------------------------------------------------------------------------------------
await p.goto(`${base}#/shipments?view=list&show=all`); await p.locator('section.dt table tbody tr').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(1500);
const tabs = p.locator('[aria-label="Shipments by state"] [role=tab]');
const names = (await tabs.allTextContents()).map((x) => x.replace(/\d+$/, '').trim());
ok(names.join('|') === 'All|Loading|On the road|At a border|Delayed|No check-in|Arrived|Received', `the states are tabs (${names.join(', ')})`);
const count = async (name) => Number(await p.locator('[aria-label="Shipments by state"] [role=tab]', { hasText: name }).locator('.n').textContent());
const rows = async () => { const t = (await p.locator('section.dt').textContent()) ?? ''; const m = t.match(/Showing [\d,]+–[\d,]+ of ([\d,]+) shipments/); return m ? Number(m[1].replace(/,/g, '')) : await p.locator('section.dt table tbody tr').count(); };
ok(await p.locator('[aria-label="Shipments by state"] [aria-selected=true]').textContent().then((t) => t.startsWith('All')) && await count('All') === await rows(), `All is chosen and its count is the rows (${await count('All')})`);
ok(await p.locator('select[aria-label="Show"]').count() === 0, 'the old Show list is gone (the tabs do it)');
await tabs.filter({ hasText: 'Received' }).click(); await p.waitForTimeout(600);
const nRec = await count('Received');
ok(/show=delivered/.test(p.url()) && nRec > 0 && await rows() === nRec && (await p.locator('section.dt tbody tr .badge').allTextContents()).some((t) => /Acknowledged|Received|Delivered/i.test(t)), `Received shows the received shipments (${nRec}), kept in the address`);
ok(await p.locator('section.dt tbody tr').first().getByRole('button', { name: /^Edit / }).count() === 0, 'a received shipment has no Edit');
await tabs.filter({ hasText: 'On the road' }).click(); await p.waitForTimeout(600);
ok(await rows() === await count('On the road'), 'On the road: rows match the count');
await shot('se-tabs');

// ---- SE-2 row actions --------------------------------------------------------------------------------------------
const row0 = p.locator('section.dt tbody tr').first();
// V3-76: the ref opens the shipment (the row too); the eye button is gone
ok(await row0.getByRole('link', { name: /^SHP-/ }).count() === 1 && await row0.getByRole('button', { name: /^Edit / }).count() === 1 && await row0.getByRole('link', { name: /on the map$/ }).count() === 1 && await row0.getByRole('link', { name: /^Trip costs/ }).count() === 1, 'each row: the ref opens it, Edit, Map, Trip costs');
ok(await p.locator('section.dt tbody tr').getByRole('button', { name: 'Check in' }).count() > 0, 'a truck on the road has Check in on its row');

// ---- SE-3 reroute Gisenyi to Juba ---------------------------------------------------------------------------------
await p.goto(`${base}#/shipments?view=list&show=road`); await p.waitForTimeout(1200);
// V3-76: the Route filter above the list picks the trucks on the Gisenyi route
await p.getByRole('combobox', { name: 'Route' }).selectOption({ label: 'Nairobi → Rwanda (Gisenyi)' }); await p.waitForTimeout(600);
ok(/[?&]route=/.test(p.url()), 'the route is kept in the address');
const gis = p.locator('section.dt tbody tr');
let picked = null;
for (let i = 0; i < await gis.count() && !picked; i++) {
  await gis.nth(i).getByRole('button', { name: /^Edit / }).click();
  const d = p.locator('dialog.esd[open]'); await d.waitFor(); await p.waitForTimeout(600);
  if ((await d.locator('select[name=route] option').allTextContents()).includes('Nairobi → Juba')) picked = (await d.locator('#esd-title').textContent()).replace('Edit shipment ', '').trim();
  else await d.getByRole('button', { name: 'Cancel' }).click();
}
ok(picked, `a truck bound for Gisenyi can take the Juba route (${picked})`);
const d = p.locator('dialog.esd[open]');
ok(await d.locator('.dest strong').textContent().then((t) => /Gisenyi/.test(t)), 'the dialog shows the destination, Gisenyi');
await d.locator('select[name=route]').selectOption({ label: 'Nairobi → Juba' }); await p.waitForTimeout(300);
ok(/Juba/.test(await d.locator('.dest strong').textContent()) && /was .*Gisenyi/.test(await d.locator('.dest').textContent()) && await d.getByRole('button', { name: 'Reroute shipment' }).count() === 1, 'picking the Juba route shows the new destination and Reroute shipment');
// V3-72 ES-1: the usual capacity no longer stops a truck; only the cases limit (Settings, default 5,000) does
const carry = Number(((await d.locator('.caption').first().textContent()).match(/([\d,]+) cases/) ?? [])[1]?.replace(/,/g, '') ?? 0);
const optInfo = await d.locator('select[name=truck] option').evaluateAll((os) => os.map((o) => ({ t: o.textContent, dis: o.disabled })));
ok(optInfo.every((o) => !/too small/.test(o.t)), 'V3-72 no truck is marked too small by its capacity');
const smaller = optInfo.filter((o) => !/\(/.test(o.t) && Number((o.t.match(/· ([\d,]+) cases/) ?? [])[1]?.replace(/,/g, '')) < carry);
ok(smaller.every((o) => !o.dis), `V3-72 free trucks of a smaller usual capacity can be picked (${smaller.length} below ${carry})`);
const busyOpt = await d.locator('select[name=truck] option[disabled]').count();
await d.locator('select[name=truck]').evaluate((el) => { el.size = 9; el.style.height = 'auto'; }); // the list open, for the screenshot only
await p.screenshot({ path: `${out}/se-trucks-capacity.png` });
await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/se-trucks-capacity-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await d.locator('select[name=truck]').evaluate((el) => { el.size = 0; el.style.height = ''; });
ok(busyOpt > 0, `trucks on another trip are offered but cannot be picked (${busyOpt})`);
await p.screenshot({ path: `${out}/se-edit-dialog.png` });
await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/se-edit-dialog-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await d.getByRole('button', { name: 'Reroute shipment' }).click(); await p.waitForTimeout(1500);
ok(await p.locator('dialog.esd[open]').count() === 0, 'the dialog closes after saving');
await p.getByRole('combobox', { name: 'Route' }).selectOption(''); await p.waitForTimeout(600);
const row = p.locator('section.dt tbody tr', { hasText: picked });
ok(/Nairobi → Juba/.test(await row.textContent()), 'the row shows it goes from Nairobi to Juba');

// ---- the open shipment and the map panel ---------------------------------------------------------------------------
await row.getByRole('link', { name: /^SHP-/ }).click(); await p.waitForTimeout(1800);
ok(/→ .*Juba/.test(await p.locator('.page-head').textContent()), 'the open shipment says it goes to Juba');
const head = p.locator('.page-head');
ok(await head.getByRole('button', { name: 'Edit' }).count() === 1 && await head.getByRole('link', { name: 'Map' }).count() === 1 && await head.getByRole('button', { name: 'Check in' }).count() === 1 && await head.getByRole('link', { name: 'Trip costs' }).count() === 1, 'the open shipment: Map, Trip costs, Edit and Check in, in one group');
ok((await head.getByRole('link', { name: 'Trip costs' }).getAttribute('href')).includes('q=SHP-'), 'Trip costs opens the costs of this shipment');
// V3-76 (SC-5): the key facts at the top, before the journey
const facts = p.getByRole('region', { name: 'Shipment facts' });
const ft = (await facts.textContent()) ?? '';
ok(['Now', 'Next stop', 'ETA', 'Truck · driver', 'Goods', 'Costs', 'Receipt'].every((w) => ft.includes(w)) && /[\d,]+ cases/.test(ft), 'the facts: now, next stop, ETA, truck and driver, goods, costs, receipt');
const fy = (await facts.boundingBox()).y, jy = (await p.getByRole('region', { name: 'Journey' }).boundingBox()).y;
ok(fy < jy && fy < 400, `the facts are at the top (y ${Math.round(fy)}), above the journey`);
ok(/Nairobi → Juba/.test(await p.locator('.card .overline', { hasText: 'Leg 1' }).textContent()), 'the leg shows the new route');
await shot('se-detail');
await head.getByRole('link', { name: 'Map' }).click(); await p.waitForTimeout(2500);
const panel = p.locator('.panel');
ok(await panel.count() === 1 && /Nairobi → Juba/.test(await panel.textContent()), 'Map opens the map with its journey panel');
ok(await panel.getByRole('link', { name: /Open shipment/ }).count() === 1 && await panel.getByRole('button', { name: 'Edit' }).count() === 1 && await panel.getByRole('button', { name: 'Check in' }).count() === 1 && await panel.getByRole('link', { name: 'Trip costs' }).count() === 1, 'the map panel: Open shipment, Check in, Edit, Trip costs');
await shot('se-map-panel');
// a check-in from the map panel (asks first)
await panel.getByRole('button', { name: 'Check in' }).click(); await p.waitForTimeout(400);
const q = p.getByRole('dialog').filter({ hasText: 'recorded by the office now' });
ok(await q.count() === 1, 'Check in asks before recording');
await q.getByRole('button', { name: 'Check in' }).click(); await p.waitForTimeout(1200);
ok(/(Arrival|Departure) recorded|dispatched/.test(await p.locator('body').textContent()), 'the check-in is recorded');

// ---- a warehouse manager: no Edit --------------------------------------------------------------------------------
await p.getByRole('button', { name: 'Sign out' }).first().click(); await p.waitForTimeout(1000); await p.close();
const y = await cx.newPage(); y.on('pageerror', (e) => errs.push(e.message));
await y.goto(base); await y.getByRole('button', { name: 'Sign in to the web as Yonas' }).first().click(); await y.waitForTimeout(1500);
await y.goto(`${base}#/shipments?view=list&show=all`); await y.locator('section.dt tbody tr', { hasText: picked }).first().waitFor({ timeout: 15_000 }).catch(() => {}); await y.waitForTimeout(500);
await y.screenshot({ path: `${out}/se-yonas.png` });
const yn = await y.locator('section.dt tbody tr', { hasText: picked }).count();
ok(yn >= 1, `Yonas now sees the rerouted shipment (${yn})`);
ok(await y.locator('section.dt tbody').getByRole('button', { name: /^Edit / }).count() === 0, 'Yonas (warehouse manager) has no Edit');
// V3-76 (SC-6): a warehouse manager has no Trip costs on the shipment (he can't open them)
await y.locator('section.dt tbody tr', { hasText: picked }).first().getByRole('link', { name: /^SHP-/ }).click(); await y.waitForTimeout(1800);
ok(await y.locator('.page-head').getByRole('link', { name: 'Trip costs' }).count() === 0 && /Receipt/.test(await y.getByRole('region', { name: 'Shipment facts' }).textContent()) && !/Costs/.test(await y.getByRole('region', { name: 'Shipment facts' }).textContent()), 'Yonas: no Trip costs and no Costs fact, the receipt is there');

// ---- V3-72 ES-1: a director sets the cases limit; a truck over it is marked and the server refuses it ----------------
await y.getByRole('button', { name: 'Sign out' }).first().click(); await y.waitForTimeout(1000); await y.close();
const mk = await cx.newPage(); mk.on('pageerror', (e) => errs.push(e.message));
await mk.goto(base); await mk.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await mk.waitForTimeout(1500);
const setMax = async (n) => {
  await mk.goto(`${base}#/system/thresholds`); await mk.waitForTimeout(1500);
  await mk.getByLabel('Maximum cases per truck').fill(String(n)); await mk.getByLabel('Minimum cases per truck').fill('');
  await mk.locator('section[aria-labelledby=th-truck]').getByRole('button', { name: 'Save', exact: true }).click(); await mk.waitForTimeout(300);
  await mk.locator('dialog[open]').getByRole('button', { name: 'Save', exact: true }).click(); await mk.waitForTimeout(800);
};
await setMax(1000);
await mk.goto(`${base}#/shipments?view=list&show=road`); await mk.locator('section.dt tbody tr').first().waitFor({ timeout: 15_000 }); await mk.waitForTimeout(800);
await mk.locator('section.dt tbody tr').first().getByRole('button', { name: /^Edit / }).click();
const md = mk.locator('dialog.esd[open]'); await md.waitFor(); await mk.waitForTimeout(800);
const lim = await md.locator('select[name=truck] option').evaluateAll((os) => os.map((o) => ({ t: o.textContent, dis: o.disabled })));
const over = lim.filter((o) => /over the 1,000-case limit/.test(o.t));
ok(over.length > 0 && over.every((o) => o.dis), `V3-72 with a 1,000-case limit, trucks over it are marked and cannot be picked (${over.length})`);
await md.locator('select[name=truck]').evaluate((el) => { el.size = 9; el.style.height = 'auto'; }); // the list open, for the screenshot only
await mk.screenshot({ path: `${out}/se-limit-dialog.png` });
await mk.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await mk.waitForTimeout(300); await mk.screenshot({ path: `${out}/se-limit-dialog-dark.png` }); await mk.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await md.getByRole('button', { name: 'Cancel' }).click();
await setMax(5000);

ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
console.log(fails ? `${fails} check(s) failed` : 'all shipment edit checks passed');
process.exit(fails ? 1 : 0);
