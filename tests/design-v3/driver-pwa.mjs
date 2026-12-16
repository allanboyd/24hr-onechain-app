// V3-69: a driver signs in on the web app on a phone (390 px) and drives the whole trip: My trip screen (no sidebar),
// Start trip with Undo, check-ins at every stop, offline check-in kept on the phone and sent back online, report a problem
// and "Fixed", the menu, arrival at the destination. Screenshots of every step, light and dark.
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
ok(!/Use the BTW field app/.test(await body()), 'driver: no "use the field app" card');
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
    await p.locator('button[aria-label="Menu"]').click(); await wait(400);
    ok(/Check-in/.test(await p.locator('[role=dialog]').innerText()), 'menu lists the check-in waiting to send');
    await shot('menu-offline');
    await p.keyboard.press('Escape'); await wait(300);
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
await p.locator('button[aria-label="Menu"]').click(); await wait(400);
await shot('menu');
await p.getByRole('button', { name: 'Sign out' }).click(); await wait(800);
ok(await p.locator('#login-user').count() === 1, 'Sign out returns to sign-in');
ok(!errors.length, `no page errors ${errors.join(' | ')}`);
await b.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nall driver PWA checks passed'); process.exit(fails ? 1 : 0);
