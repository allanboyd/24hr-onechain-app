// V3-41: problems and results of the purchase order form show in a modal with Close (demo build).
import { chromium } from 'playwright';
const [out, port = '5273'] = process.argv.slice(2); const base = `http://localhost:${port}/`; const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Daniel' }).first().click(); await p.locator('aside nav a').first().waitFor();
await p.goto(`${base}#/pos?co=BTW`); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Create purchase order' }).first().click(); await p.waitForTimeout(800);
{ const o = p.locator('button.opt').filter({ hasText: 'BTW' }); if (await o.count()) { await o.first().click(); await p.waitForTimeout(1500); } }
const m = p.locator('dialog.pofm[open]'); await m.waitFor();
console.log('texts gone:', !(await m.innerText()).includes('approved at once') && !(await m.innerText()).includes('One row per brand'));
await m.getByRole('button', { name: 'Create purchase order' }).click(); await p.waitForTimeout(600);
const a = p.locator('dialog.ask[open]'); console.log('error modal:', (await a.innerText()).replace(/\s+/g, ' '));
await p.screenshot({ path: `${out}/po-msg-error.png` }); await a.getByRole('button', { name: 'Close' }).first().click(); await p.waitForTimeout(400);
console.log('closed, form still open:', await p.locator('dialog.ask[open]').count() === 0 && await m.count() === 1);
await m.getByLabel('Order name').fill('Message test'); await m.getByRole('button', { name: /Add (the first )?truck/ }).first().click(); await p.waitForTimeout(400); await m.locator('input.qty').first().fill('1500');
await m.getByRole('button', { name: 'Create purchase order' }).click(); await p.waitForTimeout(1200);
console.log('success modal:', (await a.innerText()).replace(/\s+/g, ' ')); await p.screenshot({ path: `${out}/po-msg-ok.png` });
await a.getByRole('button', { name: 'Open the order' }).click(); await p.waitForTimeout(1200); console.log('then the order:', p.url().split('#')[1]); await b.close();
