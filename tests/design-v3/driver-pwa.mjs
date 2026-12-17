// V3-69: a driver signs in on the web app on a phone (390 px) and drives the whole trip: My trip screen (no sidebar),
// Start trip with Undo, check-ins at every stop, offline check-in kept on the phone and sent back online, report a problem
// and "Fixed", the menu, arrival at the destination. Screenshots of every step, light and dark.
// V3-71: app name "BTW"; location refused ("Location off", the screen still works); location shared (a position kept on the
// phone offline and sent back online, check-in by location with Undo, leaving a stop by location); "Call the office"
// after the office phone is set in Settings.
// Run on the demo build: VITE_API=mock pnpm --filter @btw/web exec vite --port 5335 --strictPort
//   node tests/design-v3/driver-pwa.mjs http://localhost:5335 <outDir> [phone] [secret]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [base = 'http://localhost:5335', out = '.', phone = '+254702750019', secret = '1234'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Africa/Nairobi', locale: 'en-GB' });
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const wait = (ms) => p.waitForTimeout(ms);
let n = 0;
async function shot(name) {
  n++; const f = `${String(n).padStart(2, '0')}-${name}`;
  await p.screenshot({ path: `${out}/${f}-light.png` });
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await wait(150);
  await p.screenshot({ path: `${out}/${f}-dark.png` });
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await wait(100);
}
const overflow = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const actionBtn = () => p.locator('footer.act button.btn-primary');
const label = async () => ((await actionBtn().count()) ? (await actionBtn().innerText()).trim() : null);
const body = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');

await p.goto(base); await p.locator('#login-user').waitFor({ timeout: 20_000 });
await p.evaluate(() => localStorage.setItem('btw-theme-2', 'light'));
await shot('sign-in');
await p.fill('#login-user', phone); await p.fill('#login-pass', secret);
await p.click('form button:has-text("Sign in")');
await p.locator('.drv').waitFor({ timeout: 15_000 });
await wait(800);
ok(!(await p.locator('aside.side').count()), 'driver: no sidebar, no office shell');
ok(!/field app/i.test(await body()), 'driver: no "use the field app" card');
ok(/My trip/.test(await body()), 'driver: My trip screen');
ok(await overflow() <= 0, `390 px: no sideways scroll (${await overflow()} px)`);
await shot('my-trip');
// a trip with an open problem starts with "Fixed, moving again"
if (/^Fixed/.test((await label()) ?? '')) { await actionBtn().click(); await wait(800); await shot('fixed'); }
const first = await label();
ok(!!first, `a big action is shown (${first})`);

// Undo once: nothing is recorded
if (first) {
  await actionBtn().click(); await wait(300);
  ok(/sending in \d s/.test(await body()), 'undo window shows');
  await shot('undo');
  await p.getByRole('button', { name: 'Undo' }).click(); await wait(300);
  ok((await label()) === first, 'after Undo the same action is back');
}

// Report a problem, then Fixed
await p.getByRole('button', { name: /Report a problem/ }).click(); await wait(400);
await p.locator('button.reason', { hasText: 'Breakdown' }).click();
await p.fill('input[placeholder="e.g. waiting for a mechanic"]', 'Flat tyre');
await shot('problem-sheet');
await p.getByRole('button', { name: 'Tell the office' }).click(); await wait(800);
ok(/Problem reported: Breakdown: Flat tyre/.test(await body()), 'problem shows on the trip');
await shot('problem-reported');
await p.getByRole('button', { name: /Fixed, moving again/ }).click(); await wait(800);
ok(!/Problem reported/.test(await body()) && !!(await label()), 'Fixed: the action is back');

// Drive: every action until the destination. One check-in offline on the way.
const seen = [];
let offlineDone = false;
for (let i = 0; i < 40; i++) {
  const l = await label(); if (!l) break;
  seen.push(l);
  const goOffline = !offlineDone && /^Check in at/.test(l) && seen.length > 2;
  if (goOffline) { await ctx.setOffline(true); await wait(300); }
  await actionBtn().click(); await wait(5600);
  if (goOffline) {
    const t = await body();
    ok(/Offline · 1 saved/.test(t), `offline: check-in kept on the phone (${t.match(/Offline[^A-Z]*/)?.[0] ?? 'no pill'})`);
    ok(/Leave /.test((await label()) ?? ''), 'offline: the next action shows at once');
    await shot('offline-saved');
    await p.evaluate(() => (location.hash = '#/profile/settings')); await wait(600); // V3-74: the menu moved to Settings
    ok(/Check-in/.test(await p.locator('main').innerText()), 'Settings lists the check-in waiting to send');
    await shot('menu-offline');
    await p.evaluate(() => (location.hash = '#/trip')); await wait(500);
    await ctx.setOffline(false); await p.evaluate(() => dispatchEvent(new Event('online'))); await wait(1500);
    ok(/Online/.test(await p.locator('.sync').innerText()), 'back online: sent');
    offlineDone = true;
  }
  if (seen.length === 1) await shot('on-the-road');
  if (/^Leave /.test(l) === false && seen.length === 3) await shot('at-a-stop');
}
ok(seen[0] === 'Start trip' || /^(Check in at|Leave|Arrived at) /.test(seen[0] ?? ''), `first action: ${seen[0]}`);
ok(seen.some((s) => /^Arrived at /.test(s)), `last action is "Arrived at …" (${seen.at(-1)})`);
console.log(`     actions: ${seen.join(' → ')}`);
ok(/Waiting for the receiver to sign/.test(await body()), 'at the destination: waiting for the receiver');
ok(!(await label()), 'at the destination: no more actions');
ok(/You/.test(await p.locator('.stops').innerText()), 'stops say who recorded them');
await shot('arrived');
await p.evaluate(() => (location.hash = '#/profile')); await wait(1200);
await shot('menu');
await p.getByRole('button', { name: 'Sign out' }).click(); await wait(800);
ok(await p.locator('#login-user').count() === 1, 'Sign out returns to sign-in');
ok(!errors.length, `no page errors ${errors.join(' | ')}`);

// ---- V3-71: app name
const man = await p.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); return l ? (await fetch(l.href)).json() : null; });
ok(man?.name === 'BTW' && man?.short_name === 'BTW', `manifest name "BTW" (${man?.name} / ${man?.short_name})`);
ok(await p.evaluate(() => document.querySelector('meta[name=apple-mobile-web-app-title]')?.getAttribute('content')) === 'BTW', 'iPhone home screen name "BTW"');

// ---- V3-71: location refused. The browser says no; the screen shows "Location off" and the action still works.
{
  const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Africa/Nairobi', locale: 'en-GB' });
  const q = await c2.newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await q.goto(base); await q.locator('#login-user').waitFor({ timeout: 20_000 });
  await q.fill('#login-user', '+256711000002'); await q.fill('#login-pass', secret); // Joseph Mugisha: on the road
  await q.click('form button:has-text("Sign in")'); await q.locator('.drv').waitFor({ timeout: 15_000 }); await q.waitForTimeout(800);
  ok(await q.title() === 'My trip · BTW', `tab title "My trip · BTW" (${await q.title()})`);
  const fix = q.locator('footer.act button.btn-primary');
  if (/^Fixed/.test((await fix.innerText().catch(() => '')).trim())) { await fix.click(); await q.waitForTimeout(800); }
  const share = q.getByRole('button', { name: 'Share location' });
  ok(await share.count() === 1, 'on the road: "Share location" asks first');
  await share.click(); await q.waitForTimeout(1200);
  ok(/Location off/.test(await q.locator('.trip').innerText()), 'refused: "Location off"');
  ok(!(await q.getByRole('button', { name: 'Share location' }).count()), 'refused: no button that cannot work');
  const l2 = (await fix.innerText()).trim();
  ok(/^(Check in at|Leave|Arrived at) /.test(l2), `refused: the action is still there (${l2})`);
  await q.screenshot({ path: `${out}/20-location-off-light.png` });
  await q.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await q.waitForTimeout(150);
  await q.screenshot({ path: `${out}/20-location-off-dark.png` });
  await c2.close();
}

// ---- V3-71: the office sets its phone number (Settings), then location shared on a fresh phone
{
  const c3 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Africa/Nairobi', locale: 'en-GB', permissions: ['geolocation'] });
  const q = await c3.newPage(); q.on('pageerror', (e) => errors.push(e.message));
  const qwait = (ms) => q.waitForTimeout(ms);
  const qbody = async () => (await q.locator('body').innerText()).replace(/\s+/g, ' ');
  const qshot = async (name) => {
    await q.screenshot({ path: `${out}/${name}-light.png` });
    await q.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await qwait(150);
    await q.screenshot({ path: `${out}/${name}-dark.png` });
    await q.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await qwait(100);
  };
  await q.goto(base); await q.locator('#login-user').waitFor({ timeout: 20_000 });
  await q.evaluate(() => localStorage.setItem('btw-theme-2', 'light'));
  await q.fill('#login-user', 'daniel'); await q.fill('#login-pass', 'demo1234');
  await q.click('form button:has-text("Sign in")'); await q.locator('aside.side').waitFor({ state: 'attached', timeout: 15_000 });
  await q.evaluate(() => (location.hash = '/system/office')); await q.locator('#op-phone').waitFor({ timeout: 10_000 });
  await q.fill('#op-phone', '07'); await q.getByRole('button', { name: 'Save' }).click(); await qwait(500);
  ok(/7 to 15 digits/.test(await qbody()), 'Settings: a wrong phone number is refused');
  await q.fill('#op-phone', '+254 700 123 456'); await q.getByRole('button', { name: 'Save' }).click(); await qwait(600);
  ok(await q.inputValue('#op-phone') === '+254700123456', 'Settings: office phone saved');
  ok(await q.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'Settings at 390 px: no sideways scroll');
  await qshot('21-settings-office-phone');
  await q.evaluate(() => localStorage.removeItem('btw-user')); await q.reload(); // signed out (demo session), demo data kept
  await q.locator('#login-user').waitFor({ timeout: 15_000 });

  await q.fill('#login-user', phone); await q.fill('#login-pass', secret);
  await q.click('form button:has-text("Sign in")'); await q.locator('.drv').waitFor({ timeout: 15_000 }); await qwait(800);
  const act = q.locator('footer.act button.btn-primary');
  const qlabel = async () => ((await act.count()) ? (await act.innerText()).trim() : null);
  if (/^Fixed/.test((await qlabel()) ?? '')) { await act.click(); await qwait(800); }
  // drive until the trip is on the road and the next stop has a place on the map
  const nextPinned = async () => q.evaluate(() => { const li = document.querySelector('.stops li.next[data-lat], .stops li.here[data-lat]'); return li ? { id: li.getAttribute('data-cp'), lat: Number(li.getAttribute('data-lat')), lng: Number(li.getAttribute('data-lng')), here: li.classList.contains('here') } : null; });
  for (let i = 0; i < 3 && /^Start trip$/.test((await qlabel()) ?? ''); i++) { await act.click(); await qwait(5800); }
  ok(/Location on/.test(await q.locator('.trip').innerText()), 'permission given: "Location on" while on the road');
  ok(await q.locator('.trip-map').count() === 1, 'the trip map shows');
  // a position with no signal is kept on the phone, then sent
  await c3.setOffline(true); await q.evaluate(() => dispatchEvent(new Event('offline'))); await qwait(200);
  await c3.setGeolocation({ latitude: -1.2921, longitude: 36.8219 }); await qwait(1200);
  await q.evaluate(() => (location.hash = '#/profile/settings')); await qwait(600);
  const menuText = await q.locator('main').innerText();
  ok(/Location/.test(menuText), 'offline: the position waits to be sent');
  ok(/Call the office/.test(menuText) && await q.locator('main a[href="tel:+254700123456"]').count() === 1, 'Settings: Call the office (tel: link)');
  await qshot('22-menu-location-call');
  await q.evaluate(() => (location.hash = '#/trip')); await qwait(500);
  ok(!/Offline · \d+ saved/.test(await q.locator('.sync').innerText()), 'a waiting position is not counted as a saved check-in');
  await c3.setOffline(false); await q.evaluate(() => dispatchEvent(new Event('online'))); await qwait(1500);
  await q.evaluate(() => (location.hash = '#/profile/settings')); await qwait(600);
  ok(/Nothing waiting/.test(await q.locator('main').innerText()), 'back online: the position was sent');
  await q.evaluate(() => (location.hash = '#/trip')); await qwait(500);

  // check-in by location: at the next stop the Undo starts by itself; Undo cancels and it is not offered again there
  let stop = await nextPinned();
  if (stop?.here) { await act.click(); await qwait(5800); stop = await nextPinned(); } // at a stop: leave it first
  ok(!!stop && !stop.here, `next stop with a place: ${stop?.id}`);
  const before = await qlabel();
  await c3.setGeolocation({ latitude: stop.lat, longitude: stop.lng }); await qwait(1200);
  ok(/by location · sending in \d s/.test(await qbody()), 'at the stop: check-in by location with Undo');
  await qshot('23-check-in-by-location');
  await q.getByRole('button', { name: 'Undo' }).click(); await qwait(400);
  ok((await qlabel()) === before, 'Undo: nothing recorded, same action');
  await c3.setGeolocation({ latitude: stop.lat + 0.0001, longitude: stop.lng }); await qwait(1200);
  ok(!/by location/.test(await qbody()), 'undone: not offered again at that stop');
  // check in by hand, then drive away: leaving is recorded by location
  await act.click(); await qwait(5800);
  ok(/^(Leave) /.test((await qlabel()) ?? ''), `checked in by hand: ${await qlabel()}`);
  await c3.setGeolocation({ latitude: stop.lat + 0.5, longitude: stop.lng }); await qwait(1200);
  ok(/by location · sending in/.test(await qbody()), 'driving away: leaving by location with Undo');
  await qwait(5800);
  ok(!/^Leave /.test((await qlabel()) ?? ''), `left by location: next action ${await qlabel()}`);
  await qshot('24-left-by-location');
  // the next stop: checked in by location (no Undo tapped), the stop list says so
  const stop2 = await nextPinned();
  await c3.setGeolocation({ latitude: stop2.lat, longitude: stop2.lng }); await qwait(1200);
  ok(/by location · sending in/.test(await qbody()), `at ${stop2.id}: check-in by location`);
  await qwait(5800);
  ok(/^Leave /.test((await qlabel()) ?? ''), `checked in by location: ${await qlabel()}`);
  const src = await q.locator(`.stops li[data-cp="${stop2.id}"] .caption`).innerText();
  ok(/Location/.test(src), `the stop says it was recorded by location (${src})`);
  await qshot('25-checked-in-by-location');
  // the problem sheet has Call the office
  await q.getByRole('button', { name: /Report a problem/ }).click(); await qwait(400);
  ok(await q.locator('[role=dialog] a[href="tel:+254700123456"]').count() === 1, 'problem sheet: Call the office');
  await qshot('26-problem-call');
  await q.keyboard.press('Escape');
  ok(await q.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, '390 px with the map: no sideways scroll');
  await c3.close();
}
ok(!errors.length, `no page errors (location) ${errors.join(' | ')}`);
await b.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nall driver PWA checks passed'); process.exit(fails ? 1 : 0);
