// V3-5 checks against a PRODUCTION build served by the API server (docs/23 §6).
// Run: node tests/design-v3/pwa.mjs http://localhost:3101 [rebuild-cmd]
//   rebuild-cmd (optional): a shell command that rebuilds apps/web with different code, to test the update banner.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';

const [base, rebuild] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();

// ---- office web: installable, worker active, API never cached
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  await p.goto(`${base}/`); await p.waitForTimeout(1500);
  const man = await p.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); return l ? (await fetch(l.href)).json() : null; });
  ok(man?.name === 'BTW' && man.display === 'standalone' && man.icons?.some((i) => i.sizes === '512x512'), 'web: manifest linked, standalone, 512 px icon');
  const scope = await p.evaluate(() => navigator.serviceWorker.ready.then((r) => r.scope));
  ok(scope === `${base}/`, `web: service worker active for ${scope}`);
  await p.reload(); await p.waitForTimeout(2500); // now controlled; the app calls /v1 while it loads
  const hasApi = await p.evaluate(async () => { for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (new URL(r.url).pathname.startsWith('/v1/')) return true; return false; });
  ok(!hasApi, 'web: no /v1 answer is stored in any cache (live data only)');
  const shellCached = await p.evaluate(async () => (await caches.keys()).some((k) => k.startsWith('btw-office-shell-')));
  ok(shellCached, 'web: app shell precached');
  await ctx.close();
}

// ---- V3-71: the old phone app address. /app/ goes to the web app; its worker is replaced by one that removes itself.
{
  const r = await fetch(`${base}/app/`, { redirect: 'manual' });
  ok(r.status === 302 && r.headers.get('location') === '/', `old phone app address /app/ redirects to / (${r.status} ${r.headers.get('location')})`);
  const sw = await fetch(`${base}/app/sw.js`);
  const js = await sw.text();
  ok(sw.ok && /registration\.unregister\(\)/.test(js) && /navigate\('\/'\)/.test(js), 'old phone app worker retires itself and reopens the web app');
  ok(/startsWith\('btw-shell-'\)/.test(js) && !/btw-office/.test(js), 'it clears only the phone app caches (the web app keeps its own)');
}

// ---- web on a phone: "A new version is ready" after a new build takes over
if (rebuild) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto(`${base}/`); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(800);
  await p.reload(); await p.waitForTimeout(1500); // controlled by v1 from the start
  ok(await p.evaluate(() => !!navigator.serviceWorker.controller), 'phone: page controlled by the installed worker');
  ok(await p.getByText('A new version is ready.').count() === 0, 'phone: no banner while nothing changed');
  execSync(rebuild, { stdio: 'ignore' }); // deploy "v2"
  await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  await p.getByText('A new version is ready.').waitFor({ timeout: 20_000 }).catch(() => {});
  ok(await p.getByText('A new version is ready.').count() === 1, 'phone: banner shows once the new version takes over');
  await p.getByRole('button', { name: 'Update' }).click(); await p.waitForTimeout(2000);
  ok(await p.getByText('A new version is ready.').count() === 0, 'phone: Update reloads into the new version (banner gone)');
  await ctx.close();
}

await b.close();
console.log(fails ? `${fails} check(s) failed` : 'all PWA checks passed');
process.exit(fails ? 1 : 0);
