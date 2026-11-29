// V3-21: the goods transfer form asks From and To. Run: node tests/design-v3/transfers.mjs http://localhost:5257/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
for (const [name, from, to, nTo] of [['Asie', 'Congo – Goma', 'South Sudan – Juba', 2], ['Yonas', 'South Sudan – Juba', 'Rwanda – Gisenyi', 2]]) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
  await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click(); await p.locator('aside nav a').first().waitFor();
  await p.goto(`${base}#/re-exports`); await p.waitForTimeout(2500); await p.getByRole('button', { name: 'New goods transfer' }).click();
  const f = p.getByRole('region', { name: 'New goods transfer' }); await f.locator('select').nth(0).selectOption({ label: from });
  ok(await f.locator('select').nth(1).locator('option').count() === nTo + 1, `${name}: every other warehouse can be picked`);
  await f.getByLabel('Cases').fill('5'); await f.getByRole('button', { name: 'Raise order' }).click(); ok(/Pick the warehouse/.test(await f.innerText()), `${name}: asks where to`);
  await f.locator('select').nth(1).selectOption({ label: to }); await p.waitForTimeout(300); ok(/about \d+ hours, estimated/.test(await f.innerText()), `${name}: says the road and that the time is estimated`); await p.screenshot({ path: `${out}/transfer-${name}.png` });
  await f.getByRole('button', { name: 'Raise order' }).click(); await p.waitForTimeout(1500); const t = await p.locator('.dt-table tbody').innerText(); ok(t.replace(/\s+/g, ' ').includes(`${from} → ${to}`), `${name}: ${from} → ${to} raised`);
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: phone width, nothing sideways`); await p.close();
}
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all transfer checks passed'); process.exit(fails ? 1 : 0);
