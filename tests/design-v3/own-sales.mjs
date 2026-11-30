// V3-24: warehouse managers sell from their own warehouses (web) and keep driver papers.
// Run: node tests/design-v3/own-sales.mjs http://localhost:5260/ http://localhost:5261/ <outDir> (demo builds: web, phone)
import { chromium } from 'playwright';
const [base, phone, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
{
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
  await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: 'Sign in to the web as Yonas' }).first().click(); await p.locator('aside nav a').first().waitFor();
  ok(await p.locator('aside nav a[href="#/sales"]').count() === 1, 'Sales is in the sidebar');
  await p.goto(`${base}#/sales`); await p.waitForTimeout(2500); const t = await p.locator('main').innerText();
  ok(/Sold/.test(t) && !/not available|No access|scope/i.test(t), 'the sales page opens'); ok(!/Gisenyi|Goma/.test(t), 'no other warehouse on it');
  await p.screenshot({ path: `${out}/own-sales-web.png` });
  const btn = p.getByRole('button', { name: /New sale|Record sale/ }).first(); ok(await btn.count() === 1, 'New sale is offered'); await btn.click(); await p.waitForTimeout(500);
  const menu = p.getByRole('menuitem'); if (await menu.count()) { await menu.first().click(); await p.waitForTimeout(1500); }
  await p.screenshot({ path: `${out}/own-sales-form.png` });
  const form = await p.locator('main').innerText(); ok(!/SKUs|price list/.test(form) && await p.locator('dialog[open] input[step="0.01"]').first().isDisabled(), 'the price is fixed (FX-1: no text under the form)'); ok(!/Batch/.test(await p.locator('select').allInnerTexts().then((x) => x.join(' '))), 'no batch sale');
  await p.goto(`${base}#/master?tab=drivers`); await p.waitForTimeout(2500);
  const pb = p.getByRole('button', { name: /^Papers of / }).first(); ok(await pb.count() === 1, 'Papers column on Drivers'); ok(await p.getByRole('button', { name: 'Add driver' }).count() === 0, 'but no driver editing');
  await pb.click(); const d = p.locator('dialog[open]'); await d.locator('input[type=file]').setInputFiles({ name: 'licence.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await d.getByLabel('Valid to').fill('2026-01-01'); await d.getByRole('button', { name: 'Add paper' }).click(); await p.waitForTimeout(1500);
  ok(/licence\.png/.test(await d.innerText()) && /Expired/.test(await d.innerText()), 'a paper is added and shows as expired'); await p.screenshot({ path: `${out}/driver-papers.png` });
  await d.getByRole('button', { name: 'Close' }).click(); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.screenshot({ path: `${out}/drivers-dark.png` });
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'drivers fit a phone'); await p.goto(`${base}#/sales`); await p.waitForTimeout(1500); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sales fit a phone');
  await p.close();
}
if (phone) {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', (e) => ok(false, e.message));
  await p.goto(phone); await p.waitForTimeout(1500); await p.locator('text=Yonas').first().locator('xpath=ancestor::*[.//button][1]').getByRole('button', { name: /App|as Yonas/ }).first().click(); await p.waitForTimeout(1000); await p.getByRole('button', { name: /close|dismiss|not now/i }).first().click({ timeout: 2000 }).catch(() => {});
  for (const k of '1234') await p.getByRole('button', { name: k, exact: true }).click(); await p.waitForTimeout(3500);
  await p.screenshot({ path: `${out}/phone-home.png` });
  await p.getByRole('button', { name: 'Sales', exact: true }).click(); await p.getByRole('button', { name: 'New sale' }).waitFor(); await p.waitForTimeout(800); await p.screenshot({ path: `${out}/phone-sales.png` });
  await p.getByRole('button', { name: 'New sale' }).click(); await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/phone-new-sale.png` });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: fits');
}
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all own-sales checks passed'); process.exit(fails ? 1 : 0);
