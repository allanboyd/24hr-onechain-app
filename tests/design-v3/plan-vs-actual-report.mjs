// V3-58: Plan vs actual is a report in Reports & analytics (Plans and orders), not a tab of Period plans; the old address
// opens the report. Run: node tests/design-v3/plan-vs-actual-report.mjs http://localhost:5324/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Kabonge' }).first().click(); await p.locator('aside nav a').first().waitFor();
await p.goto(`${base}#/period-plans`); await p.waitForTimeout(1500);
ok(await p.getByRole('tab', { name: 'Plan vs actual' }).count() === 0, 'Period plans has no Plan vs actual tab');
await p.screenshot({ path: `${out}/period-plans-1440-light.png` });
await p.goto(`${base}#/dashboards/plan-vs-actual`); await p.waitForTimeout(2500);
ok(await p.locator('nav.subs a[aria-current=page]', { hasText: 'Plan vs actual' }).count() === 1, 'Reports: Plan vs actual chip selected under Plans and orders');
ok(await p.locator('.pva').count() === 1, 'the report is shown');
await p.screenshot({ path: `${out}/report-1440-light.png`, fullPage: false });
await p.goto(`${base}#/period-plans?tab=actual`); await p.waitForTimeout(2500);
ok(p.url().includes('#/dashboards/plan-vs-actual'), 'the old address opens the report');
await b.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
