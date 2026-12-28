// V3-21: the goods transfer form asks From and To. Run: node tests/design-v3/transfers.mjs http://localhost:5257/ <outDir> (demo build)
// V3-90: the form is the New goods transfer dialog (V3-85): From, To, the road and its estimated time, the goods with the
// new price; raising opens the transfer page, and the list shows From and To.
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
for (const [name, from, to, nTo] of [['Asie', 'Congo – Goma', 'South Sudan – Juba', 2], ['Yonas', 'South Sudan – Juba', 'Rwanda – Gisenyi', 2]]) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
  await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click(); await p.locator('aside nav a').first().waitFor();
  await p.goto(`${base}#/re-exports`); await p.waitForTimeout(2500); await p.locator('main').getByRole('button', { name: 'New goods transfer' }).click();
  const f = p.locator('dialog.nt[open]'); await f.waitFor(); await p.waitForTimeout(400);
  const fromSel = f.locator('label:has(> span:text-is("From")) select'), toSel = f.locator('label:has(> span:text-is("To")) select');
  if (await fromSel.count()) await fromSel.selectOption({ label: from }); // one warehouse only: From is fixed
  await p.waitForTimeout(200);
  ok(await toSel.locator('option').count() === nTo + 1, `${name}: every other warehouse can be picked`);
  await f.getByRole('button', { name: 'Raise transfer' }).click(); await p.waitForTimeout(300);
  ok(/Pick the warehouse/.test(await f.locator('[role=alert]').innerText().catch(() => '')), `${name}: asks where to`);
  await toSel.selectOption({ label: to }); await p.waitForTimeout(400);
  ok(/about \d+ hours, estimated/.test(await f.innerText()), `${name}: says the road and that the time is estimated`);
  await f.locator('.gl:not(.hd) input[aria-label^="Cases of"]').first().fill('5'); await p.waitForTimeout(600);
  const price = f.locator('.gl:not(.hd) input[aria-label^="New price of"]').first(); if (!(await price.inputValue())) await price.fill('30');
  await p.screenshot({ path: `${out}/transfer-${name}.png` });
  await f.getByRole('button', { name: 'Raise transfer' }).click(); await p.waitForTimeout(1800);
  ok(/#\/re-exports\/rx/.test(p.url()), `${name}: raised, the transfer page opens`);
  await p.goto(`${base}#/re-exports`); await p.waitForTimeout(2000);
  const row = (await p.locator('.dt-table tbody tr').first().innerText()).replace(/\s+/g, ' ');
  ok(row.includes(from) && row.includes(to) && row.indexOf(from) < row.indexOf(to), `${name}: ${from} → ${to} raised`);
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: phone width, nothing sideways`); await p.close();
}
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all transfer checks passed'); process.exit(fails ? 1 : 0);
