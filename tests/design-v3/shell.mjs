// V3-1 and V3-17 checks: one sidebar (no switch), Home without tabs, Reports & analytics tabs, removed pages keep access, brand.
// Run: node tests/design-v3/shell.mjs http://localhost:5173/ <outDir>   (shared stack up, demo build)
import { chromium } from 'playwright';

const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const OPS = ['Home', 'Period plans', 'Purchase orders', 'Truck desk', 'Shipments', 'Goods transfers', 'Stock', 'Warehouse expenses', 'Sales', 'Reports & analytics', 'Master data', 'Settings & alerts'];
const TOPICS = ['Business', 'Plans and orders', 'Trucks', 'Warehouses', 'Sales', 'Money', 'Records'];
const b = await chromium.launch();
async function signIn(name, width = 1440) {
  const p = await b.newPage({ viewport: { width, height: 900 } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(base); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click();
  await p.locator('aside nav a').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(500);
  return p;
}
const items = (p) => p.locator('aside nav a .lbl').allTextContents().then((xs) => xs.map((x) => x.trim()));
const topics = (p) => p.getByRole('navigation', { name: 'Reports & analytics', exact: true }).locator('a').allTextContents().then((xs) => xs.map((x) => x.trim()));
const chips = (p) => p.locator('nav.subs a').allTextContents().then((xs) => xs.map((x) => x.trim()));
const seg = (p) => p.getByRole('group', { name: 'Operations or management' });

// ---- director
const p = await signIn('Daniel');
ok(await seg(p).count() === 0, 'OS-1 director: no Operations | Management switch');
ok(await p.locator('main .tabs').count() === 0 && /^Good /.test((await p.locator('main h1').first().textContent()) ?? ''), 'OS-2 Home: the welcome, no tabs');
await p.getByText('Decisions', { exact: true }).first().waitFor({ timeout: 20_000 }).catch(() => {});
ok(await p.getByText('Decisions', { exact: true }).count() > 0, 'OS-2 Home: the overview shows');
ok(JSON.stringify(await items(p)) === JSON.stringify(OPS), `director: one menu in process order (${(await items(p)).join(', ')})`);
ok(!(await items(p)).some((x) => ['Performance', 'Selling prices', 'Transport costs'].includes(x)), 'Performance, Selling prices, Transport costs are off the menu');
await p.screenshot({ path: `${out}/shell-ops.png` });
// OS-3: Reports & analytics: topic tabs, chips inside a topic, every report one or two clicks away
await p.locator('aside nav a', { hasText: 'Reports & analytics' }).click(); await p.waitForTimeout(2500);
ok(JSON.stringify(await topics(p)) === JSON.stringify(TOPICS), `director: topic tabs (${(await topics(p)).join(', ')})`);
ok(JSON.stringify(await chips(p)) === JSON.stringify(['Business overview', 'Executive report', 'Prices and landed cost', 'Companies']), `director, Group view: Business reports (${(await chips(p)).join(', ')})`);
ok((await p.locator('main h1').first().textContent())?.trim() === 'Business overview', 'it opens on the first report');
await p.evaluate(() => { document.querySelector('main .tabs').dataset.kept = 'y'; });
await p.getByRole('navigation', { name: 'Reports & analytics', exact: true }).getByRole('link', { name: 'Money' }).click(); await p.waitForTimeout(2500);
ok(p.url().endsWith('#/management/suppliers') && (await p.locator('main h1').first().textContent())?.trim() === 'Supplier balances', 'Money opens Supplier balances');
await p.locator('nav.subs a', { hasText: 'Cash and closing' }).click(); await p.waitForTimeout(2500);
ok((await p.locator('main h1').first().textContent())?.trim() === 'Cash and closing' && await p.locator('main .tabs[data-kept=y]').count() === 1, 'a report changes without reloading the tabs');
await p.screenshot({ path: `${out}/shell-reports.png` });
// OS-4: every old address selects Reports & analytics and the right report
for (const [a, tab, h1] of [['/dashboards', 'Business', 'Business overview'], ['/dashboards/sales', 'Sales', 'Sales and clients'], ['/dashboards/fleet', 'Trucks', 'Shipments'], ['/dashboards/admin', 'Records', 'Missing records'], ['/management/plans', 'Plans and orders', 'Plans and orders'], ['/management/perf', 'Warehouses', 'Warehouse performance'], ['/overview', 'Business', null]]) {
  await p.goto(`${base}#${a}`); await p.waitForTimeout(2200);
  const cur = (await p.locator('main .tabs a[aria-current=page]').textContent())?.trim(), act = (await p.locator('aside nav a.active .lbl').allTextContents()).join();
  ok(cur === tab && act === 'Reports & analytics' && (!h1 || (await p.locator('main h1').first().textContent())?.trim() === h1), `${a} → ${tab}${h1 ? ` · ${h1}` : ''} (${cur}, ${act})`);
}
const trail = (await p.locator('nav.trail li').allTextContents()).map((x) => x.trim());
ok(JSON.stringify(trail) === JSON.stringify(['Home', 'Reports & analytics']), `breadcrumb (${trail.join(' > ')})`);
for (const r of ['/performance', '/selling-prices', '/transport-costs']) {
  await p.goto(`${base}#${r}`); await p.waitForTimeout(1500);
  ok(await p.getByText('Not available for your role').count() === 0, `director still opens ${r} by link`);
}
// V3-15: the map is on the Shipments page; old ?view=map links open it and keep Shipments current
await p.goto(`${base}#/shipments?view=map`); await p.waitForTimeout(2500);
ok(await p.locator('aside nav a', { hasText: 'Shipment map' }).count() === 0 && await p.locator('aside nav a.active', { hasText: /^Shipments$/ }).count() === 1 && await p.locator('.mapcard').count() === 1, 'one Shipments entry; an old ?view=map link opens the map');
// V3-13: Settings & alerts workspace: a left menu inside the page, one address per section; Alerts left the main sidebar
await p.locator('aside nav a', { hasText: 'Settings & alerts' }).click(); await p.waitForTimeout(2500);
ok(p.url().endsWith('#/system/alerts') && (await p.locator('main h1').first().textContent())?.trim() === 'Alerts' && await p.locator('aside nav a.active', { hasText: 'Settings & alerts' }).count() === 1, 'Settings & alerts opens Alerts and stays current');
const sys = p.getByRole('navigation', { name: 'Settings & alerts' });
ok(JSON.stringify((await sys.locator('a').allTextContents()).map((x) => x.trim())) === JSON.stringify(['Profile', 'My notifications', 'Alerts', 'Approvals', 'Exchange rates', 'Thresholds', 'Users & access', 'Audit log', 'Integrations']), 'its sections for a director, in groups');
await sys.getByRole('link', { name: 'Audit log' }).click(); await p.waitForTimeout(2000);
ok(p.url().endsWith('#/system/audit') && (await p.locator('main h1').first().textContent())?.trim() === 'Audit log' && await sys.locator('a[aria-current=page]').textContent().then((t) => t?.trim() === 'Audit log'), 'Audit log: own address, highlighted in the left menu');
await p.evaluate(() => { window.__kept = 7; });
await sys.getByRole('link', { name: 'Approvals' }).click(); await p.waitForTimeout(1500);
ok(await p.getByRole('switch', { name: 'Advance payments need director approval' }).count() === 1 && await p.evaluate(() => window.__kept) === 7, 'Approvals opens without reloading the page');
for (const [old, h1] of [['#/notifications', 'Alerts'], ['#/users', 'Users & access'], ['#/audit', 'Audit log'], ['#/integrations', 'Integrations']]) {
  await p.goto(base + old); await p.waitForTimeout(1800);
  ok((await p.locator('main h1').first().textContent())?.trim() === h1 && await p.locator('aside nav a.active', { hasText: 'Settings & alerts' }).count() === 1, `old address ${old} opens ${h1} in the workspace`);
}
await p.goto(`${base}#/system/approvals`); await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/system-settings.png` });
// brand: no subtitle lines; marks small
const brand = await p.locator('aside .brand').innerText();
ok(!/BTW · NUD · Kivu/.test(brand), 'brand: no subtitle line');
const markH = await p.locator('aside .brand .marks > *').first().evaluate((e) => e.getBoundingClientRect().height).catch(() => 0);
ok(markH > 0 && markH <= 24, `brand: company marks 24 px (${markH})`);
await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`${base}#/`); await p.waitForTimeout(1500);
// V3-6: on a phone the menu is in More, opened from the bottom bar
await p.getByRole('button', { name: 'More', exact: true }).click(); await p.waitForTimeout(500);
ok(await p.getByRole('dialog', { name: 'More' }).getByRole('link', { name: 'Reports & analytics' }).isVisible() && await seg(p).count() === 0, 'phone width: Reports & analytics is inside More, no switch');
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/shell-phone.png` });

// ---- warehouse user: no switch, removed pages still closed
const q = await signIn('Yonas');
ok((await items(q)).includes('Home') && !(await items(q)).includes('Live dashboards'), 'warehouse user: one Home entry for the dashboards');
await q.goto(`${base}#/system/alerts`); await q.waitForTimeout(2000);
ok(JSON.stringify((await q.getByRole('navigation', { name: 'Settings & alerts' }).locator('a').allTextContents()).map((x) => x.trim())) === JSON.stringify(['Profile', 'My notifications', 'Alerts']), 'warehouse user: Settings & alerts shows My account and Alerts only');
await q.goto(`${base}#/system/approvals`); await q.waitForTimeout(1500);
ok(await q.getByRole('switch', { name: 'Advance payments need director approval' }).count() === 0, 'warehouse user: Approvals does not open');
ok(await seg(q).count() === 0, 'warehouse user: no switch');
for (const r of ['/performance', '/selling-prices', '/transport-costs', '/management/cash', '/dashboards']) {
  await q.goto(`${base}#${r}`); await q.waitForTimeout(1500);
  const blocked = await q.getByText('Not available for your role').count() > 0;
  if (r === '/dashboards') ok(!blocked, 'warehouse user: #/dashboards keeps its old rule (open)');
  if (r === '/dashboards') { const tabs = await q.locator('[role=tablist] a, .tabs a').allTextContents(); ok(!tabs.map((x) => x.trim()).includes('Business') && !tabs.includes('Companies'), `warehouse user: only the tabs their role allows (${tabs.map((x) => x.trim()).join(', ')})`); }
  else ok(blocked, `warehouse user: ${r} → Not available`);
}
await b.close();
console.log(fails ? `${fails} check(s) failed` : 'all V3-1 checks passed');
process.exit(fails ? 1 : 0);
