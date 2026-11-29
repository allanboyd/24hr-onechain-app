// V3-19: nothing on Home is repeated in the person's reports, one map, alerts and providers in one place. Demo build.
// Run: node tests/design-v3/no-repeats.mjs http://localhost:5253/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
async function signIn(name) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, `${name}: page error ${e.message}`));
  await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click();
  await p.locator('aside nav a').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(500); return p;
}
const go = async (p, r, ms = 2600) => { await p.goto(`${base}#${r}`); await p.waitForTimeout(ms); };
const cards = (p) => p.locator('main .dash-panel h3').allTextContents().then((x) => x.map((t) => t.trim()).filter(Boolean));
for (const name of ['Asie', 'Yonas', 'Testfie', 'Kabonge', 'Joel']) {
  const p = await signIn(name); await go(p, '/', 3000);
  const home = await cards(p), maps = await p.locator('main .leaflet-container').count();
  ok(home.length > 0 && home.length <= 6, `${name}: a short Home (${home.join(', ')})`);
  await p.screenshot({ path: `${out}/home-${name}.png` });
  await go(p, '/dashboards', 2500);
  const top = await p.locator('nav[aria-label="Reports & analytics"] a').evaluateAll((a) => a.map((x) => x.getAttribute('href'))).catch(() => []);
  const seen = new Set(); let mapPages = maps ? 1 : 0; const twice = [];
  for (const t of top.length ? top : ['#/dashboards']) { await go(p, t.slice(1), 1200);
    for (const h of [t, ...await p.locator('nav.subs a').evaluateAll((a) => a.map((x) => x.getAttribute('href')))]) { if (seen.has(h)) continue; seen.add(h); await go(p, h.slice(1), 2200);
      twice.push(...(await cards(p)).filter((c) => home.includes(c)).map((c) => `${h}: ${c}`)); if (await p.locator('main .leaflet-container').count()) mapPages++;
      ok(!/Nothing to show/.test(await p.locator('main').innerText()) , `${name} ${h}: has something to show`); } }
  ok(!twice.length, `${name}: ${seen.size} reports, no card of Home repeated${twice.length ? ` (${twice.join(' ; ')})` : ''}`);
  ok(mapPages <= 1, `${name}: at most one map across Home and reports (${mapPages})`);
  ok(!(await p.locator('main').innerText()).includes('Alerts centre'), `${name}: no alerts centre in the reports`);
  await p.close();
}
const p = await signIn('Daniel');
for (const [a, h1] of [['/dashboards/sales', 'Sales and clients'], ['/dashboards/business', 'Prices and landed cost'], ['/dashboards/admin', 'Missing records']]) { await go(p, a); ok((await p.locator('main h1').first().innerText()).trim() === h1, `director ${a} → ${await p.locator('main h1').first().innerText()}`); }
await go(p, '/trucks?tab=providers'); ok(/#\/master\?tab=providers/.test(p.url()) && await p.getByText('ETS Sabrina Ltd').count() > 0, `Truck desk providers address opens Master data (${p.url().split('#')[1]})`);
await go(p, '/trucks'); ok(await p.getByRole('navigation', { name: 'Truck desk' }).getByText('Providers & trucks').count() === 0, 'Truck desk: no Providers & trucks');
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all no-repeats checks passed'); process.exit(fails ? 1 : 0);
