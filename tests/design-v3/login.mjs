// V3-6 / V3-16: the web sign-in: the form first (with a show / hide eye), the demo accounts below it; a brand panel on wide
// screens; nothing sideways on a phone. Run: node tests/design-v3/login.mjs <base> <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark' })).newPage();  // V3-16: light even on a dark device
  await p.goto(base); await p.locator('#login-user').waitFor({ timeout: 15_000 });
  const formY = (await p.locator('#login-user').boundingBox())?.y ?? 9e9;
  const demoY = (await p.getByRole('button', { name: /Sign in to the web as/ }).first().boundingBox())?.y ?? 0;
  ok(formY < demoY && formY < h, `${w} px: the sign-in form comes first, on the first screen`);
  await p.locator('#login-pass').fill('x'); await p.getByRole('button', { name: 'Show the password' }).click();
  ok(await p.locator('#login-pass').getAttribute('type') === 'text', `${w} px: the eye shows the password`);
  ok(!(await p.locator('main').innerText()).includes('—'), `${w} px: no em dash`);
  ok(await p.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', `${w} px: light by default on a dark-mode device`);
  if (w === 1440) ok(await p.locator('aside.side .hero').isVisible() && await p.locator('aside.side .trk').isVisible(), 'wide: the blue brand panel and the truck card');
  else ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'phone: nothing sideways');
  await p.screenshot({ path: `${out}/login-${w}.png` });
  await p.close();
}
// V3-29: the truck scene: goods in the trailer, the route, one clock with the card's line, still when asked, never over the text
for (const [w, h] of [[1440, 900], [1024, 700], [1280, 720], [1920, 1080], [390, 844]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' })).newPage(); p.on('pageerror', (e) => ok(false, e.message));
  await p.goto(base); await p.locator('.scene').waitFor({ timeout: 15_000 });
  const r = await p.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); const hero = q('.hero'), truck = q('.scene .truck'), trail = q('.scene .curtain'), cab = q('.scene .cab'), bl = document.querySelector('.bl'), text = (getComputedStyle(bl).display === 'none' ? q('.bh') : q('.bl')), card = q('.trk'), tyre = q('.scene .tyre');
    return { cases: document.querySelectorAll('.scene .case').length, inside: trail.left >= hero.left && cab.right <= hero.right, clear: q('.scene .frame').top > text.bottom, road: tyre.bottom <= card.top + 2, signs: [...document.querySelectorAll('.scene .st')].map((x) => x.textContent), moving: document.querySelector('.scene').getAnimations({ subtree: true }).length, sideways: document.documentElement.scrollWidth - innerWidth }; });
  ok(r.cases >= 40 && ['Loading point', 'Border', 'Warehouse'].every((x) => r.signs.includes(x)), `${w}x${h}: the truck carries ${r.cases} cases past ${[...new Set(r.signs)].join(', ')}`);
  ok(r.inside && r.clear && r.road && r.sideways <= 0, `${w}x${h}: whole truck inside the panel, clear of the text and of the card (${JSON.stringify({ i: r.inside, c: r.clear, r: r.road })})`);
  ok(r.moving === 0, `${w}x${h}: stands still with less motion`); await p.close();
}
{ const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage(); await p.goto(base); await p.locator('.scene').waitFor(); await p.evaluate(() => (document.documentElement.dataset.theme = 'dark')); await p.waitForTimeout(400);
  const c = await p.evaluate(() => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const rgb = (v) => { x.clearRect(0, 0, 1, 1); x.fillStyle = v; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); }; const g = (s) => rgb(getComputedStyle(document.querySelector(s)).fill); return { road: g('.scene .road'), cab: g('.scene .cab') }; });
  ok(c.road[2] > c.road[0] && c.cab[0] > 200 && c.cab[0] - c.road[0] > 120, `dark theme: the panel stays blue, the orange cab stands out (${c.road} / ${c.cab})`); await p.screenshot({ path: `${out}/login-dark.png` }); await p.close(); }
{ const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' })).newPage(); await p.goto(base); await p.locator('.scene').waitFor(); await p.waitForTimeout(400);
  const at = (ms) => p.evaluate((ms) => { for (const a of document.getAnimations()) if (['pass', 'go', 'fill'].some((n) => a.animationName?.endsWith(n))) { a.pause(); a.currentTime = ms; } const m = new DOMMatrix(getComputedStyle(document.querySelector('.scene .pass')).transform).m41, l = document.querySelector('.lane').getBoundingClientRect(), g = document.querySelector('.lane .go').getBoundingClientRect(); return [Math.round(m), Math.round(((g.left + g.width / 2 - l.left) / l.width) * 100)]; }, ms);
  const [s0, g0] = await at(28000 * .1), [s1, g1] = await at(28000 * .45), [s2, g2] = await at(28000 * .8);
  ok(s0 === 0 && g0 === 0 && Math.abs(s1 + 480) < 3 && Math.abs(g1 - 50) < 2 && Math.abs(s2 + 960) < 3 && Math.abs(g2 - 100) < 2, `scene and progress run together: loading ${s0}/${g0}%, border ${s1}/${g1}%, warehouse ${s2}/${g2}%`);
  // V3-32: the truck works at each stop, and the card says it
  const see = async (f) => p.evaluate((ms) => { for (const a of document.getAnimations()) if (a.animationName && !/pulse|ride/.test(a.animationName)) { a.pause(); a.currentTime = ms; } const vis = (q) => [...document.querySelectorAll(q)].filter((e) => +getComputedStyle(e).opacity > .5).length; const m = new DOMMatrix(getComputedStyle(document.querySelector('.barrier')).transform); return { load: vis('.case.load'), done: vis('.dock.done'), wait: vis('.dock.wait'), up: Math.round(Math.atan2(m.b, m.a) * 57.3), says: [...document.querySelectorAll('.say')].filter((e) => +getComputedStyle(e).opacity > .5).map((e) => e.querySelector('strong').textContent).join('|') }; }, 28000 * f);
  const a0 = await see(.002), a1 = await see(.15), a2 = await see(.43), a3 = await see(.5), a4 = await see(.6), a5 = await see(.75), a6 = await see(.9);
  ok(a0.load === 0 && a0.wait === 24 && a1.load >= 44 && a1.says === 'Loading at the supplier', `cases go on at the loading point (${a0.load} to ${a1.load}), from the dock (${a0.wait} to ${a1.wait})`);
  ok(a2.up === 0 && a3.up === -78 && a2.says === 'At the border', `the barrier lifts at the border (${a2.up} to ${a3.up})`);
  ok(a5.load >= 44 && a6.load === 0 && a5.done === 0 && a6.done === 0 === false && a5.says === 'Unloading at the warehouse' && a4.says === 'On the road', `cases come off at the warehouse (${a5.load} to ${a6.load}, stacked ${a6.done})`);
  for (const [f, n] of [[.08, 'load'], [.45, 'border'], [.85, 'unload']]) { await see(f); await p.screenshot({ path: `${out}/scene-${n}.png` }); }
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.wrap')).backgroundColor !== getComputedStyle(document.querySelector('.panel')).backgroundColor), 'a white card on the page grey'); ok(await p.evaluate(() => document.querySelector('.tx .sr-only').getBoundingClientRect().width < 2), 'the spoken text is not on screen'); await p.close(); }
await b.close();
console.log(fails ? `${fails} check(s) failed` : 'all login checks passed');
process.exit(fails ? 1 : 0);
