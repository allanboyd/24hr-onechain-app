// V3-41: Settings & alerts → Thresholds → Maximum cases per truck, then a purchase order above it (demo build).
import { chromium } from 'playwright';
const [out, port = '5273'] = process.argv.slice(2); const base = `http://localhost:${port}/`; const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 950 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Daniel' }).first().click(); await p.locator('aside nav a').first().waitFor();
await p.goto(`${base}#/system/thresholds`); await p.waitForTimeout(1500);
const f = p.getByLabel('Maximum cases per truck'); console.log('setting shown, empty = no limit:', await f.inputValue() === '');
await f.fill('2000'); await p.getByRole('button', { name: 'Save' }).first().click(); await p.locator('dialog[open]').getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/truck-max-setting.png`, clip: { x: 248, y: 0, width: 1192, height: 420 } });
await p.goto(`${base}#/pos?co=BTW`); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Create purchase order' }).first().click(); await p.waitForTimeout(800); { const o = p.locator('button.opt').filter({ hasText: 'BTW' }); if (await o.count()) { await o.first().click(); await p.waitForTimeout(1500); } }
const m = p.locator('dialog.pofm[open]'); await m.waitFor(); await m.getByLabel('Order name').fill('Limit test');
await m.getByRole('button', { name: /Add (the first )?truck/ }).first().click(); await p.waitForTimeout(400); await m.locator('input.qty').first().fill('2500'); await p.waitForTimeout(300);
await m.getByRole('button', { name: 'Create purchase order' }).click(); await p.waitForTimeout(700);
console.log('form refuses:', (await m.locator('.probs').innerText().catch(() => '')).replace(/\s+/g, ' '));
console.log('truck marked:', await m.locator('.over').first().innerText().catch(() => 'no'));
await p.screenshot({ path: `${out}/truck-max-po.png` });
await m.locator('input.qty').first().fill('2000'); await p.waitForTimeout(300); await m.getByRole('button', { name: 'Create purchase order' }).click(); await p.waitForTimeout(1500);
console.log('at 2,000 it is created:', p.url().split('#')[1]); await b.close();
