// V3-64: a payment may be part bank credit (a bank paid the supplier on credit). It counts as paid, so the steps no longer
// say "not fully paid"; the card shows "Bank credit owed" and "Pay bank credit", which pays the bank back.
// Run: node tests/design-v3/bank-credit.mjs http://localhost:5330/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const turn = (p) => p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('btw-mock-v')); const d = JSON.parse(localStorage.getItem(k)); const ids = new Set(d.loadings.filter((l) => l.status === 'Pending' && l.loadingPointId === 's-kbl').map((l) => l.poId)); const bases = new Set(d.pos.filter((x) => ids.has(x.id)).map((x) => x.revisionOf ?? x.id)); for (const x of d.pos) if (bases.has(x.id)) x.steps = true; d.supplierEntries = (d.supplierEntries ?? []).filter((e) => !bases.has(e.poId)); localStorage.setItem(k, JSON.stringify(d)); return [...ids][0]; });
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}-light.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); };
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor(); await p.goto(`${base}#/pos`); await p.waitForTimeout(1500);
const id = await turn(p); await p.reload(); await p.waitForTimeout(1500); await p.goto(`${base}#/pos/${id}`); await p.waitForTimeout(2500);
const sm = p.locator('section.supplier-money'); const st = p.locator('section.steps'); const d = p.locator('dialog[open]');
await sm.getByRole('button', { name: 'Add pro-forma' }).click(); await d.waitFor(); await d.getByLabel(/^Amount/).fill('1000'); await d.getByRole('button', { name: 'Add pro-forma' }).click(); await p.waitForTimeout(1500);
ok(/not fully paid/.test(await st.innerText()), 'after the pro-forma: not fully paid');
ok(await sm.getByRole('button', { name: 'Pay bank credit' }).count() === 0, 'no Pay bank credit while nothing is owed to a bank');
await sm.getByRole('button', { name: 'Record payment' }).click(); await d.waitFor();
const paid = d.getByLabel(/^Paid now/), bank = d.getByLabel(/^Bank credit/), name = d.getByLabel(/^Bank$/);
ok(await bank.count() === 1 && await name.count() === 1, 'the payment form has Bank credit and Bank');
await paid.fill('400'); await bank.fill('600'); await name.fill('Equity Bank'); await d.getByLabel('Repay by').fill(new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10)); await d.getByLabel('Reference').fill('LC-1'); // V3-91: Repay by is asked for with bank credit
await shot(p, 'bank-credit-form-1440');
await d.getByRole('button', { name: 'Record payment' }).click(); await p.waitForTimeout(2000);
ok(!/not fully paid/.test(await st.innerText()), 'paid now + bank credit cover the pro-forma: the steps no longer say not fully paid');
const card = await sm.innerText();
ok(/Bank credit owed\s*USD 600\.00/.test(card), 'the card shows Bank credit owed USD 600.00');
ok(/Paid with bank credit · Equity Bank/.test(card), 'the row reads "Paid with bank credit · Equity Bank"');
const pay = sm.getByRole('button', { name: 'Pay bank credit' }); ok(await pay.count() === 1, 'Pay bank credit next to the other buttons');
await shot(p, 'bank-credit-owed-1440');
await pay.click(); await d.waitFor();
ok(/Pay bank credit/.test(await d.locator('h3').innerText()) && await d.getByLabel(/^Paid to the bank/).inputValue() === '600', 'the form starts at what is owed');
await d.getByLabel(/^Paid to the bank/).fill('700'); await d.getByRole('button', { name: 'Pay bank credit' }).click(); await p.waitForTimeout(1200);
ok(/owed on this order is 600\.00/.test(await d.innerText()), 'more than owed is refused');
await d.getByLabel(/^Paid to the bank/).fill('600'); await shot(p, 'bank-credit-settle-1440');
await d.getByRole('button', { name: 'Pay bank credit' }).click(); await p.waitForTimeout(2000);
const after = await sm.innerText();
ok(!/Bank credit owed/.test(after) && await sm.getByRole('button', { name: 'Pay bank credit' }).count() === 0, 'settled: nothing owed, the button is gone');
ok(/Bank credit paid/.test(after) && !/not fully paid/.test(await st.innerText()), 'the row reads "Bank credit paid"; the order stays paid');
await shot(p, 'bank-credit-settled-1440');
await b.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
