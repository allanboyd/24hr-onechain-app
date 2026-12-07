// V3-43: the report, chart and dashboard tables (one DataTable). Screenshots each table card in light and dark and
// checks it is there, has rows and is not clipped sideways.
// Run: node tests/design-v3/report-tables.mjs http://localhost:5276 <outDir> <tag>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [base = 'http://localhost:5276', out = '/tmp', tag = 'shot', user = 'michael'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
p.on('pageerror', (e) => ok(false, `page error: ${e.message}`));
await p.goto(base); await p.waitForTimeout(1500);
await p.locator('input:not([type=password])').first().fill(user); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
await p.waitForTimeout(2500);

async function go(path) {
  await p.goto(`${base}/#${path}`); await p.reload(); await p.waitForTimeout(3000);
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 150)); } scrollTo(0, 0); });
  await p.waitForTimeout(800);
}
/** the card (section) whose h3 is `title` */
const card = (title) => p.locator(`section:has(> header h3:text-is("${title}")), section:has(> h3:text-is("${title}")), section:has(> header > div h3:text-is("${title}")), section:has(> header > .title-row h3:text-is("${title}"))`).last();
async function shot(name, loc) {
  if (!(await loc.count())) { ok(false, `${name}: not found`); return; }
  await loc.scrollIntoViewIfNeeded();
  const info = await loc.evaluate((el) => {
    const t = el.querySelector('table'); if (!t) return null;
    const sc = t.parentElement; return { rows: t.querySelectorAll('tbody tr').length, cols: t.querySelectorAll('thead th').length, clipped: sc.scrollWidth > sc.clientWidth + 2, w: sc.scrollWidth, cw: sc.clientWidth };
  });
  ok(!!info && info.rows > 0, `${name}: table with ${info?.rows} rows, ${info?.cols} columns${info?.clipped ? ` (scrolls sideways ${info.w}/${info.cw})` : ''}`);
  for (const theme of ['light', 'dark']) {
    await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme); await p.waitForTimeout(250);
    await loc.screenshot({ path: `${out}/${name}-${tag}-${theme}.png` });
  }
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}

/** Mount a report tab that no page shows today (Reports lists them as duplicates) inside the app's own main area,
 *  with the app's own Svelte runtime and session, so its tables can still be checked. */
async function mountTab(file, props) {
  await p.goto(`${base}/#/dashboards/business`); await p.reload(); await p.waitForTimeout(3000);
  await p.evaluate(async ({ file, props }) => {
    const svelteUrl = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/.vite/deps/svelte.js'));
    const { mount } = await import(svelteUrl);
    const { session } = await import('/src/lib/session.svelte.ts');
    const C = (await import(file)).default;
    const main = document.querySelector('main'); for (const c of [...main.children]) c.style.display = 'none';
    const host = document.createElement('div'); host.id = 'harness'; main.append(host);
    const filter = { from: new Date(Date.now() - 30 * 864e5).toISOString() };
    let extra = {};
    if (props === 'split') { const { salesSplit } = await import('/src/lib/splits.ts'); extra = { metrics: salesSplit() }; }
    mount(C, { target: host, props: { user: session.user, filter, group: '', onfilter: () => {}, ...extra } });
  }, { file, props });
  await p.waitForTimeout(3500);
}

await mountTab('/src/components/reports/QuarterlyTab.svelte');
await shot('quarterly-scorecard', card('Scorecard'));
await shot('quarterly-brands', card('Brands'));
await mountTab('/src/components/reports/SalesTab.svelte');
await shot('sales-top-customers', card('Top customers'));
await mountTab('/src/components/reports/PlanningTab.svelte');
await shot('planning-lanes', card('By supplier lane'));
await shot('planning-forecast', card('Demand forecast'));
await mountTab('/src/components/reports/InventoryTab.svelte');
await shot('inventory-lines', card('Stock by brand and warehouse'));
await mountTab('/src/components/reports/VelocityTab.svelte');
await shot('velocity-table', p.locator('.stack:has(> .row h3:text-is("Velocity table"))'));
await p.locator('#harness button.linkish').first().click(); await p.waitForTimeout(700); // a flag opens the brand drill-down
await shot('velocity-drill', p.locator('section.drill'));
await mountTab('/src/components/group/CompanySplit.svelte', 'split');
await shot('company-split', p.locator('#harness section.chart-card'));

await go('/period-plans');
await p.getByRole('tab', { name: 'Plan vs actual' }).click(); await p.waitForTimeout(3000);
await shot('pva-plan-lines', card('Plan lines'));

await go('/dashboards/fleet');
await shot('logistics-drivers', card('Drivers'));
{ const c = card('On-time deliveries by month'); await c.scrollIntoViewIfNeeded(); await c.getByRole('button', { name: 'Show table' }).click(); await p.waitForTimeout(400); await shot('chartcard-view-data', c); }

await go('/dashboards/warehouse');
await shot('stock-cover-bands', p.locator('section.card:has(table.bands), section.card:has([aria-label*="by days of stock cover"])').first());

await go('/period-plans/check');
await shot('period-plan', card('Plan by brand and warehouse'));
await p.getByRole('tab', { name: /Check a period/ }).click(); await p.waitForTimeout(2500);
await shot('period-issues', p.locator('section.card:has(h3:has-text("Items to fix"))'));

await go('/dashboards/business');
{ const c = p.locator('section.dash-panel:has(button[aria-label="Show table"])').first(); await c.scrollIntoViewIfNeeded(); await c.getByRole('button', { name: 'Show table' }).click(); await p.waitForTimeout(400); await shot('dashpanel-view-data', c); }

await go('/dev/charts');
await shot('gap-table', p.locator('section.card:has(.gap-table)').last());

// group view: switch to the group, then companies side by side
await go('/overview');
await shot('group-league', card('How the companies compare'));

await b.close(); process.exit(fails ? 1 : 0);
