// V3-62 (TS-2): a truck loads once its own share of the pro-forma is paid. The order's steps say what is paid and what the
// next truck needs; the Truck desk and the loader's phone block only the trucks not covered.
// Run: node tests/design-v3/truck-share.mjs http://localhost:5328/ http://localhost:5329/ <outDir> (demo builds: web, phone)
import { chromium } from 'playwright';
const [base, phone, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
// one order at s-kbl with two or more trucks to load: it follows the steps, a pro-forma of the order's value, and a payment
// that covers the trucks loaded so far and the cheapest truck to load
const turn = (p) => p.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith('btw-mock-v')); const d = JSON.parse(localStorage.getItem(k));
  const pend = d.loadings.filter((l) => l.status === 'Pending' && l.loadingPointId === 's-kbl');
  const poId = [...new Set(pend.map((l) => l.poId))].find((id) => pend.filter((l) => l.poId === id).length >= 2);
  const po = d.pos.find((x) => x.id === poId), base = d.pos.find((x) => x.id === (po.revisionOf ?? po.id));
  base.steps = true; delete base.loadOverride;
  const lines = d.plans.find((x) => x.id === po.planId).lines, val = {};
  for (const l of lines) val[l.truckNo] = (val[l.truckNo] ?? 0) + l.qty * l.price;
  const total = Object.values(val).reduce((a, v) => a + v, 0), nos = pend.filter((l) => l.poId === poId).map((l) => l.truckNo);
  const ids = d.pos.filter((x) => x.id === base.id || x.revisionOf === base.id).map((x) => x.id);
  const loaded = d.loadings.filter((l) => ids.includes(l.poId) && l.status === 'Loaded').reduce((a, l) => a + (val[l.truckNo] ?? 0), 0);
  const cheap = loaded + Math.min(...nos.map((n) => val[n] ?? 0)); // the trucks loaded so far and the cheapest one to load
  const e = (kind, amount) => ({ id: `se-ts-${kind}`, entityId: base.entityId, supplierId: base.supplierId, poId: base.id, kind, amount, currency: base.currency, fxRate: 1, amountUsd: amount, date: new Date().toISOString().slice(0, 10), status: 'Recorded', byUserId: 'u-daniel', at: new Date().toISOString() });
  d.supplierEntries = [...(d.supplierEntries ?? []).filter((x) => x.poId !== base.id), e('proforma', total), e('advance', cheap)];
  localStorage.setItem(k, JSON.stringify(d)); return { poId, trucks: nos.length };
});
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor(); await p.goto(`${base}#/pos`); await p.waitForTimeout(1500);
const { poId, trucks } = await turn(p); await p.reload(); await p.waitForTimeout(1500); await p.goto(`${base}#/pos/${poId}`); await p.waitForTimeout(2500);
const st = p.locator('section.steps'); const t = await st.innerText();
ok(/Paid \w{3} [\d,]+\.\d\d of \w{3} [\d,]+\.\d\d · trucks? [\d, and]+ can load · truck \d+ needs \w{3} [\d,]+\.\d\d more/.test(t), `the steps say what is paid, which trucks can load and what the next needs (${trucks} trucks)`);
ok(/Truck \d+ cannot be loaded yet: the pro-forma is not fully paid/.test(t) && await st.getByRole('button', { name: 'Record payment' }).count() === 1, 'the next truck\'s block, with Record payment');
await st.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/steps-1440-light.png` });
await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/steps-1440-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone'); await st.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/steps-390-light.png` }); await p.setViewportSize({ width: 1440, height: 900 });
await p.goto(`${base}#/trucks?tab=queues&lp=s-kbl`); await p.waitForTimeout(3000); await p.getByRole('tab', { name: /To load/ }).or(p.getByRole('button', { name: /^To load/ })).first().click(); await p.waitForTimeout(800);
const main = await p.locator('main').innerText();
ok((main.match(/Pro-forma not paid/g) ?? []).length === trucks - 1 && /Record loading|Recorded by the loader/.test(main), 'the Truck desk blocks only the trucks not covered');
await p.screenshot({ path: `${out}/truck-desk-1440-light.png` });
await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/truck-desk-1440-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
if (phone) {
  const q = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); q.on('pageerror', (e) => ok(false, e.message));
  const sign = async () => { await q.locator('text=Joel').first().locator('xpath=ancestor::*[.//button][1]').getByRole('button', { name: /App|as Joel/ }).first().click(); await q.waitForTimeout(1500); await q.getByRole('button', { name: /close|dismiss|not now/i }).first().click({ timeout: 2000 }).catch(() => {}); if (await q.getByRole('button', { name: '1', exact: true }).count()) for (const k of '1234') await q.getByRole('button', { name: k, exact: true }).click(); await q.waitForTimeout(3500); };
  await q.goto(phone); await q.waitForTimeout(1500); await sign(); await turn(q); await q.reload(); await q.waitForTimeout(3500); if (await q.locator('text=Joel').count() && await q.getByText('Sign in').count()) await sign();
  const body = await q.locator('body').innerText();
  ok(!/\d{2,},\d{3}/.test(body.split('Not to be loaded yet')[1] ?? ''), 'no amounts in the loader\'s words');
  await q.screenshot({ path: `${out}/phone-390-light.png` });
  await q.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await q.waitForTimeout(300); await q.screenshot({ path: `${out}/phone-390-dark.png` });
}
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all truck share checks passed'); process.exit(fails ? 1 : 0);
