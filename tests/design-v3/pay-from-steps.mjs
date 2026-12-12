// V3-61: "Record payment" next to "the pro-forma is not fully paid" on the order's steps opens the payment form; after
// saving, the block goes. Words: Payment, not Advance. Run: node tests/design-v3/pay-from-steps.mjs http://localhost:5327/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const turn = (p) => p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('btw-mock-v')); const d = JSON.parse(localStorage.getItem(k)); const ids = new Set(d.loadings.filter((l) => l.status === 'Pending' && l.loadingPointId === 's-kbl').map((l) => l.poId)); const bases = new Set(d.pos.filter((x) => ids.has(x.id)).map((x) => x.revisionOf ?? x.id)); for (const x of d.pos) if (bases.has(x.id)) x.steps = true; d.supplierEntries = (d.supplierEntries ?? []).filter((e) => !bases.has(e.poId)); localStorage.setItem(k, JSON.stringify(d)); const id = [...ids][0]; return id; });
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor(); await p.goto(`${base}#/pos`); await p.waitForTimeout(1500);
const id = await turn(p); await p.reload(); await p.waitForTimeout(1500); await p.goto(`${base}#/pos/${id}`); await p.waitForTimeout(2500);
const sm = p.locator('section.supplier-money'); const st = p.locator('section.steps'); const d = p.locator('dialog[open]');
await sm.getByRole('button', { name: 'Add pro-forma' }).click(); await d.waitFor(); await d.getByLabel(/^Amount/).fill('1000'); await d.getByRole('button', { name: 'Add pro-forma' }).click(); await p.waitForTimeout(1500);
ok(/not fully paid/.test(await st.innerText()), 'after the pro-forma: not fully paid');
const btn = st.getByRole('button', { name: 'Record payment' }); ok(await btn.count() === 1, 'Record payment next to the block');
await p.screenshot({ path: `${out}/steps-pay-1440-light.png` });
await btn.click(); await d.waitFor(); ok(/Record a payment/.test(await d.innerText()), 'it opens the payment form');
// V3-63: supplier credit is not used unless chosen: the box starts at 0, "Use credit" fills it and lowers "Paid now"
const credit = d.getByLabel(/^Use supplier credit/); const paid = d.getByLabel(/^Paid now/);
ok(await credit.inputValue() === '0' && await paid.inputValue() === '1000', 'credit starts at 0, the full open amount is paid now');
const use = d.getByRole('button', { name: /^Use credit/ }); ok(await use.count() === 1, '"Use credit (… available)" is offered');
await p.screenshot({ path: `${out}/credit-offered-1440-light.png` });
await use.click(); ok(Number(await credit.inputValue()) > 0 && Number(await paid.inputValue()) + Number(await credit.inputValue()) === 1000, 'Use credit moves part of the amount to supplier credit');
await d.getByRole('button', { name: 'Record payment' }).click(); await p.waitForTimeout(2000);
ok(!/not fully paid/.test(await st.innerText()), 'after the payment the block is gone');
ok(!/Advance/.test(await sm.innerText()) && /\bPaid\b/.test(await sm.innerText()), 'the card says Paid and Payment, never Advance');
await p.screenshot({ path: `${out}/after-pay-1440-light.png` });
await b.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
