// V3-74: the driver app walk-through at 390 px. A driver signs in, starts the trip, turns location on and drives the whole
// route with the phone's position moved by Playwright (geolocation), so check-ins and departures by location really happen:
// arriving by location with Undo, leaving by location and by the button, a border wait, a problem and "Fixed", a check-in
// with no signal, arrival and waiting for the receiver. Then the tabs: Map during the trip, My trips, a past trip with its
// stops and who recorded each one, Profile and Settings. Screenshots numbered in order (light; dark for the key ones).
// Demo build: VITE_API=mock pnpm --filter @btw/web exec vite --port 5340 --strictPort
//   node tests/design-v3/driver-app.mjs http://localhost:5340 <outDir> [phone] [secret]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [base = 'http://localhost:5340', out = '.', phone = '+254702750019', secret = '1234'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Africa/Nairobi', locale: 'en-GB' });
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const wait = (ms) => p.waitForTimeout(ms);
const shots = [];
let n = 0;
async function shot(name, caption, dark = false) {
  n++; const f = `${String(n).padStart(2, '0')}-${name}`;
  await wait(250);
  await p.screenshot({ path: `${out}/${f}-light.png` }); shots.push(`${f}-light.png  ${caption}`);
  if (dark) {
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await wait(200);
    await p.screenshot({ path: `${out}/${f}-dark.png` }); shots.push(`${f}-dark.png  ${caption} (dark)`);
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await wait(100);
  }
}
const overflow = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const act = () => p.locator('footer.act button.btn-primary');
const label = async () => ((await act().count()) ? (await act().innerText()).trim() : null);
const body = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
const go = async (hash) => { await p.evaluate((h) => (location.hash = h), hash); await wait(700); };
const at = async (s, dLat = 0, dLng = 0) => { await ctx.setGeolocation({ latitude: s.lat + dLat, longitude: s.lng + dLng, accuracy: 20 }); await wait(1300); };
const mid = (a, c) => ({ lat: (a.lat + c.lat) / 2, lng: (a.lng + c.lng) / 2 });
const undoShown = async (re) => re.test(await body());
const settle = () => wait(5800); // the 5 s Undo, then the write

// 1. sign in
await p.goto(base); await p.locator('#login-user').waitFor({ timeout: 20_000 });
await p.evaluate(() => localStorage.setItem('btw-theme-2', 'light'));
await shot('sign-in', 'Sign in (phone and PIN)', true);
await p.fill('#login-user', phone); await p.fill('#login-pass', secret);
await p.click('form button:has-text("Sign in")');
await p.locator('.drv').waitFor({ timeout: 15_000 });
// demo data: the driver's current trip as loaded, not started yet (the route starts in 10 minutes)
await p.evaluate((ph) => {
  const k = Object.keys(localStorage).find((x) => x.startsWith('btw-mock-')); const db = JSON.parse(localStorage.getItem(k));
  const d = db.drivers.find((x) => x.phone === ph);
  for (const s of db.shipments) for (const l of s.legs) {
    if (l.driverId !== d.id || ['Acknowledged', 'Cancelled'].includes(l.status)) continue;
    const shift = Date.now() + 10 * 60_000 - Date.parse(l.passes[0].plannedAt);
    for (const x of l.passes) { delete x.arrivedAt; delete x.departedAt; delete x.source; x.plannedAt = new Date(Date.parse(x.plannedAt) + shift).toISOString(); }
    l.plannedArrival = new Date(Date.parse(l.plannedArrival) + shift).toISOString();
    l.status = 'Loaded'; delete l.departedAt; delete l.lastPing; l.issues = [];
  }
  db.moneySettings = { ...(db.moneySettings ?? {}), officePhone: '+254700123456' }; // Settings → Office phone, set by a director
  localStorage.setItem(k, JSON.stringify(db));
}, phone);
await p.reload(); await p.locator('.drv').waitFor({ timeout: 15_000 }); await wait(1200);
ok(/#\/trip$/.test(p.url()), `opens on #/trip (${p.url()})`);
ok(await p.locator('nav.tabbar a').count() === 4, 'four tabs: Trip, My trips, Map, Profile');
ok((await p.locator('nav.tabbar').innerText()).replace(/\s+/g, ' ').trim() === 'Trip My trips Map Profile', 'tab names');
ok(!(await p.locator('button[aria-label="Menu"]').count()), 'no menu button: its items moved to Profile and Settings');
ok(await overflow() <= 0, '390 px: no sideways scroll');
const stops = await p.evaluate(() => [...document.querySelectorAll('.stops li[data-cp]')].map((li) => ({ id: li.getAttribute('data-cp'), name: li.querySelector('.nm')?.firstChild?.textContent?.trim(), lat: Number(li.getAttribute('data-lat')), lng: Number(li.getAttribute('data-lng')), pin: li.hasAttribute('data-lat') })));
ok(stops.length >= 5 && stops.every((s) => s.pin), `the route has ${stops.length} stops with a place`);
ok((await label()) === 'Start trip', `before the start: "Start trip" (${await label()})`);
await shot('trip-before-start', 'Trip tab before the start: route, truck, cases, stops, Start trip', true);

// 2. Start trip (button, Undo)
await act().click(); await wait(400);
ok(await undoShown(/On the road\. Safe journey · sending in \d s/), 'Start trip: Undo shows');
await shot('start-trip-undo', 'Start trip tapped: 5 s Undo');
await settle();
ok(/^Check in at /.test((await label()) ?? ''), `on the road: ${await label()}`);

// 3. location: asked, then on
const share = p.getByRole('button', { name: 'Share location' });
ok(await share.count() === 1, 'on the road: "Share location" asks first');
await shot('location-asked', 'On the road: Share location asked', true);
await ctx.grantPermissions(['geolocation'], { origin: new URL(base).origin });
await ctx.setGeolocation({ latitude: stops[0].lat + 0.05, longitude: stops[0].lng + 0.05, accuracy: 20 });
await wait(600); if (await share.count()) await share.click(); await wait(1800);
ok(/Location on/.test(await p.locator('.trip').innerText()), 'Location on');
await shot('location-on', 'Location on: the map shows the route, the truck and you', true);

// 4. arrive at the next stop by location (Undo), then checked in
const s1 = stops[1];
await at(s1);
ok(await undoShown(new RegExp(`Checked in at .* by location · sending in \\d s`)), `at ${s1.name}: check-in by location with Undo`);
await shot('arrive-by-location-undo', `Arrived at ${s1.name} by location: Undo shown`, true);
await settle();
ok(/^Leave /.test((await label()) ?? ''), `checked in: ${await label()}`);
ok(/Location/.test(await p.locator(`.stops li[data-cp="${s1.id}"] .caption`).innerText()), 'the stop says "Location"');
await shot('checked-in', `Checked in at ${s1.name}: Here, Leave button, recorded by Location`);

// 5. leave by location
await at(mid(s1, stops[2]));
ok(await undoShown(/Left .* by location · sending in/), 'driving away: leaving by location with Undo');
await shot('leave-by-location-undo', `Driving away from ${s1.name}: left by location, Undo shown`);
await settle();

// 6. next stop
ok(/Next: /.test(await body()), 'next stop with its expected time');
await shot('next-stop', `Next stop: ${stops[2].name}, expected time`, true);

// 7. arrive by location, leave by the button
await at(stops[2]); await settle();
ok(/^Leave /.test((await label()) ?? ''), `at ${stops[2].name}: ${await label()}`);
await act().click(); await wait(400);
ok(await undoShown(/Left .* · sending in/), 'Leave by the button: Undo');
await shot('leave-by-button', `Leave ${stops[2].name} by the button: Undo`);
await settle();

// drive on, by location, to the first border (or the stop before the destination)
let k = 3;
const border = await p.evaluate(() => [...document.querySelectorAll('.stops li[data-cp]')].map((li) => li.getAttribute('data-cp')));
const isBorder = (s) => /malaba|busia|katuna|gatuna|nimule|border/i.test(`${s.id} ${s.name}`);
while (k < stops.length - 1 && !isBorder(stops[k])) {
  await at(stops[k]); await settle();
  await at(mid(stops[k], stops[k + 1])); await settle();
  k++;
}
ok(border.length && k < stops.length - 1, `drove by location to ${stops[k].name}`);

// 8. a border wait
await at(stops[k]); await settle();
ok(/At the border for/.test(await body()), `at ${stops[k].name}: border wait shows`);
await shot('border-wait', `At the border (${stops[k].name}): time waited and usual wait`, true);

// 9. report a problem, then fixed
await p.getByRole('button', { name: /Report a problem/ }).click(); await wait(500);
await p.locator('button.reason', { hasText: 'Border or documents' }).click();
await p.fill('input[placeholder="e.g. waiting for a mechanic"]', 'Papers checked again');
await shot('problem-sheet', 'Report a problem: reason, note, new arrival time', true);
await p.getByRole('button', { name: 'Tell the office' }).click(); await wait(900);
ok(/Problem reported: Border or documents: Papers checked again/.test(await body()), 'problem shows on the trip');
await shot('problem-reported', 'Problem reported: the office is told, Fixed, moving again');
await p.getByRole('button', { name: /Fixed, moving again/ }).click(); await wait(900);
ok(!/Problem reported/.test(await body()) && /^Leave /.test((await label()) ?? ''), 'Fixed: the action is back');
await shot('problem-fixed', 'Fixed: back to Leave the border');

// 10. Map tab during the trip
await go('#/map'); await wait(1500);
ok(await p.locator('.trip-map.tall').count() === 1, 'Map tab: full-screen map');
ok(/Location on/.test(await p.locator('.over').innerText()), 'Map tab: location state');
ok(await p.locator('footer.act button.btn-primary').count() === 1, 'Map tab: the one big action stays');
await shot('map-tab', 'Map tab: route, passed and next stops, truck, you; the action stays', true);
await go('#/trip');

// leave the border by location, drive to the stop before the destination
await at(mid(stops[k], stops[k + 1])); await settle(); k++;
while (k < stops.length - 2) { await at(stops[k]); await settle(); await at(mid(stops[k], stops[k + 1])); await settle(); k++; }

// 11. no signal: a check-in waits on the phone
await ctx.setOffline(true); await p.evaluate(() => dispatchEvent(new Event('offline'))); await wait(300);
await at(stops[k]); await settle();
ok(/Offline · 1 saved/.test(await p.locator('.sync').innerText()), 'offline: the check-in is kept on the phone');
ok(/^Leave /.test((await label()) ?? ''), 'offline: the next action shows at once');
await shot('offline-saved', `No signal: checked in at ${stops[k].name}, kept on the phone`, true);
await p.locator('a.sync').click(); await wait(900);
ok(/#\/profile\/settings$/.test(p.url()) && /Check-in/.test(await p.locator('main').innerText()), 'the status opens Settings with the check-in waiting');
if (process.env.SMS) ok(/No data\? SMS/.test(await p.locator('main').innerText()), 'Settings: SMS help with the message to send');
await shot('offline-settings-waiting', 'Settings: data waiting to send, Send now waits for signal', true);
await ctx.setOffline(false); await p.evaluate(() => dispatchEvent(new Event('online'))); await wait(1800);
ok(/Nothing waiting/.test(await p.locator('main').innerText()), 'back online: sent');
await go('#/trip');
await act().click(); await settle(); k++; // leave by the button

// 12. arrived at the destination
ok(/^Arrived at /.test((await label()) ?? ''), `last action: ${await label()}`);
await act().click(); await wait(400);
await shot('arrived-undo', `Arrived at ${stops.at(-1).name}: Undo`);
await settle();
ok(/Waiting for the receiver to sign/.test(await body()), 'at the destination: waiting for the receiver');
ok(!(await label()), 'no more actions');
await shot('waiting-for-receiver', 'At the destination: waiting for the receiver to sign', true);

// 13. My trips
await p.locator('nav.tabbar a', { hasText: 'My trips' }).click(); await wait(1500);
ok(/#\/trips$/.test(p.url()), 'My trips tab: #/trips');
const rows = p.locator('a.trip');
ok(await rows.count() >= 10, `every trip he drove (${await rows.count()})`);
ok(await p.locator('a.trip.now').count() === 1 && /Now/.test(await p.locator('h2.sec').first().innerText()), 'the current trip first');
ok(/Done/.test(await rows.nth(1).innerText()), 'then finished trips');
ok(await overflow() <= 0, 'My trips at 390 px: no sideways scroll');
await shot('my-trips', 'My trips: the trip now, then every trip by month (ref, route, truck, dates, cases, status)', true);
await p.getByRole('radio', { name: 'This month' }).click(); await wait(300);
const month = await rows.count();
await p.getByRole('radio', { name: 'Done' }).click(); await wait(300);
ok(!(await p.locator('a.trip.now').count()), 'filter Done: no trip on the road');
await shot('my-trips-done', `My trips, Done filter (${month} this month)`);
await p.getByRole('radio', { name: 'All' }).click(); await wait(300);

// 14. one past trip
await rows.nth(1).click(); await wait(1200);
ok(/#\/trips\/[^/]+$/.test(p.url()), `a past trip opens on its own route (${p.url().split('#')[1]})`);
const det = await p.locator('main').innerText();
ok(/Received/.test(det) && /Damaged/.test(det) && /Short/.test(det) && /Signed by/.test(det), 'receipt: received, damaged, short, signed by');
ok(/On the road/.test(det) && /Stops/.test(det), 'time on the road and stops');
const srcs = await p.locator('.stops .by').allInnerTexts();
ok(srcs.length > 0 && srcs.every((s) => ['You', 'Location', 'Office', 'SMS', 'GPS'].includes(s.trim())), `each stop says who recorded it (${[...new Set(srcs)].join(', ')})`);
ok(!(await p.locator('footer.act').count()), 'read-only: no action on a past trip');
await shot('past-trip', 'A past trip: status, route, truck, cases, left, arrived, time on the road, receipt', true);
await p.locator('.stops').scrollIntoViewIfNeeded(); await wait(300);
await shot('past-trip-stops', 'A past trip: stops with In and Out times and who recorded each one', true);
await p.getByRole('button', { name: 'Back' }).click(); await wait(800);
ok(/#\/trips$/.test(p.url()), 'Back returns to My trips');
await p.goForward(); await wait(600);
ok(/#\/trips\/[^/]+$/.test(p.url()), 'browser history: forward opens the trip again');
await p.goBack(); await wait(600);
ok(/#\/trips$/.test(p.url()), 'the phone back button returns to My trips');
await go('#/trips');

// 15. Profile, Settings
await p.locator('nav.tabbar a', { hasText: 'Profile' }).click(); await wait(1200);
const prof = await p.locator('main').innerText();
ok(/Trips done/.test(prof) && /This month/.test(prof) && /Usual truck/.test(prof) && /Compan/.test(prof) && /Sign out/.test(prof), 'Profile: totals, companies, usual truck, sign out');
ok(/Call the office/.test(prof), 'Profile: Call the office');
ok(await p.locator('nav.tabbar .count').count() === 1, 'Profile tab: count of new notices');
await shot('profile', 'Profile: name, phone, trips done, this month, company, usual truck, Settings, sign out', true);
ok(/Notices/.test(prof), 'Profile: Notices');
await p.getByRole('link', { name: /Notices/ }).click(); await wait(1000);
ok(/#\/profile\/notices$/.test(p.url()) && /Loaded, trip assigned/.test(await p.locator('main').innerText()) && /tap Start trip when you leave/.test(await p.locator('main').innerText()), 'Notices: the trip notice in the web app words');
await shot('notices', 'Profile → Notices: what the office sent', true);
await p.getByRole('button', { name: 'Back' }).click(); await wait(700);
await p.getByRole('link', { name: /Settings/ }).click(); await wait(900);
const set = await p.locator('main').innerText();
ok(/Theme/.test(set) && /Location/.test(set) && /Waiting to send/.test(set) && /Version/.test(set), 'Settings: theme, location, waiting to send, version');
ok(await p.locator('main a[href="tel:+254700123456"]').count() === 1, 'Settings: Call the office');
ok(/On/.test(await p.locator('section[aria-label=Location]').innerText()), 'Settings: location On');
await shot('settings', 'Settings: theme, location, waiting to send, version', true);
await p.getByRole('radio', { name: 'Dark' }).click(); await wait(400);
ok(await p.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'dark', 'theme switch: Dark');
await p.getByRole('radio', { name: 'Light' }).click(); await wait(300);
await p.getByRole('button', { name: 'Back' }).click(); await wait(600);
ok(/#\/profile$/.test(p.url()), 'Settings → Back to Profile');
await p.getByRole('button', { name: 'Sign out' }).click(); await wait(900);
ok(await p.locator('#login-user').count() === 1, 'Sign out returns to sign-in');
ok(!errors.length, `no page errors ${errors.join(' | ')}`);

// Map tab with no trip on the go: the last trip (Kanyike E has only finished trips)
{
  const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await q.goto(base); await q.locator('#login-user').waitFor({ timeout: 20_000 });
  await q.fill('#login-user', '+254701811686'); await q.fill('#login-pass', secret);
  await q.click('form button:has-text("Sign in")'); await q.locator('.drv').waitFor({ timeout: 15_000 }); await q.waitForTimeout(800);
  ok(/No trip right now/.test(await q.locator('main').innerText()), 'no trip: empty Trip tab');
  await q.evaluate(() => (location.hash = '#/map')); await q.waitForTimeout(2000);
  ok(/Last trip/.test(await q.locator('.over').innerText()) && /Done/.test(await q.locator('.over').innerText()), 'Map tab with no trip: the last trip');
  n++; await q.screenshot({ path: `${out}/${String(n).padStart(2, '0')}-map-last-trip-light.png` }); shots.push(`${String(n).padStart(2, '0')}-map-last-trip-light.png  Map tab with no trip on the go: the last trip`);
  await q.close();
}
await b.close();
console.log('\nScreenshots:'); for (const s of shots) console.log(`  ${s}`);
console.log(fails ? `\n${fails} check(s) failed` : '\nall driver app checks passed'); process.exit(fails ? 1 : 0);
