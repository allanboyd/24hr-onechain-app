// V3-76: finding a shipment. One search box (the same in Split, List and Map) finds a shipment by its ref, truck plate
// (with or without the space), driver, PO, product and destination, several words in any order; the search, the tab and
// the route stay in the address. The list row shows from → to, truck, driver and cases; the phone card the same.
// Run on the demo build: node tests/design-v3/shipments-find.mjs <base> <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const errs = [];
const cx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await cx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
await p.goto(base); await p.evaluate(() => localStorage.clear()); await p.goto(base);
await p.getByRole('button', { name: 'Sign in to the web as Daniel' }).first().click(); await p.locator('aside nav a').first().waitFor({ timeout: 20_000 });

// a shipment on the road, read from the demo data
const X = await p.evaluate(() => {
  const db = JSON.parse(localStorage.getItem('btw-mock-v8') ?? '{}');
  const s = (db.shipments ?? []).find((x) => x.status !== 'Acknowledged' && x.legs.length === 1 && ['In transit', 'Delayed', 'At border'].includes(x.legs[0].status));
  const leg = s.legs[0];
  return { id: s.id, ref: s.ref, po: db.pos.find((x) => x.id === s.poId)?.ref, reg: db.trucks.find((t) => t.id === leg.truckId)?.reg,
    driver: [...db.drivers, ...(db.extraDrivers ?? [])].find((d) => d.id === leg.driverId)?.name, cases: leg.lines.reduce((a, l) => a + l.loadedQty, 0) };
});
ok(X?.ref && X.po && X.reg && X.driver, `picked ${X?.ref}: PO ${X?.po}, ${X?.reg}, ${X?.driver}`);
// the product and destination, as the shipment page shows them
await p.goto(`${base}#/shipments/${X.id}`); await p.locator('main h1').waitFor({ timeout: 20_000 }); await p.waitForTimeout(1200);
const recRow = await p.locator('section', { hasText: 'Quantity reconciliation' }).locator('tbody tr').first().locator('td').nth(1).textContent();
X.product = recRow.split(' · ')[0].trim().split(' ')[0];
X.dest = (await p.locator('main').textContent()).match(/(?:Juba|Gisenyi|Goma|Kigali)/)?.[0];
ok(X.product && X.dest, `its goods: ${X.product}, to ${X.dest}`);

const search = () => p.getByRole('searchbox', { name: 'Search shipments' });
const total = async () => { const t = (await p.locator('main').textContent()) ?? ''; const m = t.match(/of ([\d,]+) shipments/); return m ? Number(m[1].replace(/,/g, '')) : await p.locator('section.dt tbody tr').count(); };
const refsShown = async () => (await p.locator('section.dt tbody tr').allTextContents()).map((t) => t.match(/SHP-\d{4}-\d+/)?.[0]);
await p.goto(`${base}#/shipments?view=list&show=all`); await p.locator('section.dt tbody tr').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(1000);
const all = await total();
ok(await search().count() === 1, 'one search box');
async function finds(q, label) {
  await search().fill(q); await p.waitForTimeout(500);
  const n = await total();
  // the same word with the ref: only this shipment matches (each word must be found somewhere on the shipment)
  await search().fill(`${q} ${X.ref}`); await p.waitForTimeout(500);
  const one = await refsShown();
  ok(n >= 1 && n < all && one.length === 1 && one[0] === X.ref, `search by ${label} "${q}": ${all} → ${n}, with the ref only ${X.ref}`);
}
await search().fill(X.ref); await p.waitForTimeout(500);
ok((await refsShown()).join() === X.ref, `search by ref "${X.ref}" finds it alone`);
await finds(X.reg, 'truck plate');
await finds(X.reg.replace(/\s+/g, ''), 'plate without the space');
await finds(X.driver, 'driver');
await finds(X.po, 'PO');
await finds(X.product, 'product');
await finds(X.dest, 'destination');
await search().fill(`${X.ref.toLowerCase()}`); await p.waitForTimeout(400);
ok((await refsShown()).join() === X.ref, 'search ignores upper and lower case');

// the row: from → to, truck, driver, cases; Status and ETA not under the sticky actions
await search().fill(X.ref); await p.waitForTimeout(500);
const row = p.locator('section.dt tbody tr').first();
const rt = (await row.textContent()) ?? '';
ok(rt.includes('→') && rt.includes(X.dest) && rt.includes(X.reg) && rt.includes(X.driver) && rt.includes(X.cases.toLocaleString('en-US')), `the row shows from → to, truck, driver and cases (${X.cases.toLocaleString('en-US')})`);
const box = async (sel) => row.locator(sel).first().boundingBox();
const acts = await box('[role=group]'); const st = await box('td .badge');
ok(acts && st && st.x + st.width <= acts.x + 1, 'the status is not under the actions');
const eta = await row.locator('td', { hasText: /ETA|Late|On time|Early/ }).last().boundingBox();
ok(eta && acts && eta.x + eta.width <= acts.x + 1, 'the ETA is not under the actions');
await p.screenshot({ path: `${out}/find-row.png` });

// the search, the tab and the route stay in the address and survive a reload
await search().fill(X.reg); await p.waitForTimeout(400);
ok(/[?&]q=/.test(p.url()), 'the search is in the address (?q=)');
await p.reload(); await p.locator('section.dt tbody tr').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(800);
ok(await search().inputValue() === X.reg && (await refsShown()).includes(X.ref), 'after a reload the search is still there');
// the same box in Split and Map, with the same words
for (const v of ['split', 'map']) {
  await p.goto(`${base}#/shipments?show=all&view=${v}&q=${encodeURIComponent(X.reg)}`); await p.waitForTimeout(2500);
  ok(await search().count() === 1 && await search().inputValue() === X.reg, `${v}: the same search box, with the search kept`);
}
ok(await p.locator('.leaflet-marker-icon, .leaflet-interactive').count() >= 1, 'map: the found truck is on the map');
await p.screenshot({ path: `${out}/find-map.png` });

// phone: the card leads with the ref and status, then from → to, truck · driver, cases
const ph = await cx.newPage(); ph.on('pageerror', (e) => errs.push(e.message)); await ph.setViewportSize({ width: 390, height: 844 });
await ph.goto(`${base}#/shipments?show=all&q=${encodeURIComponent(X.ref)}`); await ph.waitForTimeout(3000);
const card = ph.locator('.dt-card').first();
const ct = (await card.textContent()) ?? '';
ok(await ph.getByRole('searchbox', { name: 'Search shipments' }).isVisible(), 'phone: the search box is on top');
ok(ct.includes(X.ref) && ct.includes('→') && ct.includes(X.reg) && ct.includes(X.cases.toLocaleString('en-US')), 'phone: the card shows ref, from → to, truck and cases');
ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'phone: nothing scrolls sideways');
await ph.screenshot({ path: `${out}/find-phone.png` });

ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
console.log(fails ? `${fails} check(s) failed` : 'all shipments find checks passed');
process.exit(fails ? 1 : 0);
