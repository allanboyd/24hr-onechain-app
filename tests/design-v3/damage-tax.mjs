// V3-68 on the demo build: Asie receives a truck with damaged and short cases and the Damaged goods expense shows in
// Warehouse expenses (USD, reference = the shipment, no Edit for her); a new expense with Tax % shows net, tax and total
// and the list shows the total and the tax; 101% is refused. Light, dark and 390 px screenshots.
// Run: node tests/design-v3/damage-tax.mjs http://localhost:5334/ <outDir> [phone app http://localhost:5354/]   (VITE_API=mock vite)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [base = 'http://localhost:5334/', out = '/tmp/claude-1000/s/447276282026/scratchpad/fix/V3-68', phone = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
let fails = 0; const ok = (c, m, d) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && d !== undefined ? ` ${JSON.stringify(d)}` : ''}`); if (!c) fails++; };
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage(); p.on('pageerror', (e) => ok(false, `page error: ${e.message}`));
const shot = (n) => p.screenshot({ path: `${out}/${n}.png`, fullPage: true });
const dark = async (on) => { await p.evaluate((on) => { document.documentElement.dataset.theme = on ? 'dark' : 'light'; }, on); await p.waitForTimeout(300); };
const as = async (name) => {
  await p.goto(base); await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (!k.startsWith('btw-mock')) localStorage.removeItem(k); sessionStorage.clear(); });
  await p.goto('about:blank'); await p.goto(base); await p.waitForTimeout(1500);
  const btn = p.getByRole('button', { name: `Sign in to the web as ${name}` }).first();
  if (!(await btn.count())) { await p.getByRole('button', { name: /sign out|log out/i }).first().click(); await p.waitForTimeout(1500); }
  await btn.click(); await p.locator('aside nav a').first().waitFor();
};

// a fresh demo
await p.goto(base); await p.evaluate(() => localStorage.clear());
await as('Asie');
// a truck on its way to one of Asie's warehouses (read from the demo data)
const target = await p.evaluate(() => {
  const db = JSON.parse(localStorage.getItem('btw-mock-v8') ?? '{}');
  const whCps = { 'cp-gisenyi-wh': 1, 'cp-goma-wh': 1 };
  for (const s of db.shipments ?? []) for (const l of s.legs) if (!['Acknowledged', 'Cancelled', 'Planned', 'Loaded'].includes(l.status) && (whCps[l.toId] || /gisenyi|goma/i.test(l.toId)) && l.lines.some((x) => x.loadedQty > 10)) return { id: s.id, ref: s.ref, lines: l.lines.length };
  return null;
});
ok(!!target, 'a truck on its way to Gisenyi or Goma', target);
if (target) {
  await p.goto(`${base}#/shipments/${target.id}`); await p.waitForTimeout(2500);
  await p.getByRole('button', { name: 'Receive goods' }).first().click(); await p.waitForTimeout(800);
  const d = p.locator('dialog[open]');
  await d.getByRole('button', { name: 'Something is short or damaged' }).click(); await p.waitForTimeout(400);
  const rec = d.getByLabel('Received').first(); const exp = Number(await rec.inputValue());
  await rec.fill(String(exp - 2)); await d.getByLabel('Damaged').first().fill('3'); await p.waitForTimeout(300);
  await d.getByLabel('Why?').first().selectOption('Breakage in transit'); await d.getByLabel('What happened?').first().fill('3 crushed, 2 missing');
  await d.getByRole('button', { name: 'Next' }).click(); await p.waitForTimeout(400);
  await d.getByLabel('Your name').fill('Asie QA');
  await d.getByRole('button', { name: 'Confirm receipt' }).click(); await p.waitForTimeout(2000);
  await p.goto(`${base}#/warehouse-expenses?cat=Damaged%20goods&show=all`); await p.waitForTimeout(2500);
  const row = p.locator('.dt-table tbody tr', { hasText: target.ref }).first();
  ok(await row.count() === 1, 'the Damaged goods expense is in Warehouse expenses with the shipment as reference');
  const t = await row.innerText().catch(() => '');
  ok(/Damaged goods/.test(t) && /USD/.test(t) && /: 3 damaged/.test(t) && !/short/.test(t), "USD, with the damaged cases (V3-70: the 2 short are the transporter's)", t);
  ok(await row.getByRole('button', { name: 'Edit' }).count() === 0, 'Asie cannot change it (directors do)');
  await shot('damage-expense-light'); await dark(true); await shot('damage-expense-dark'); await dark(false);
}

// tax on a new expense
await p.goto(`${base}#/warehouse-expenses`); await p.waitForTimeout(2000);
await p.getByRole('button', { name: 'Record an expense' }).click();
const f = p.getByRole('region', { name: 'New expense' });
await f.getByText('Utilities', { exact: true }).click();
await f.getByLabel('Amount', { exact: true }).fill('1000'); await f.getByLabel('Tax %').fill('18'); await p.waitForTimeout(300);
const sums = await f.getByLabel('Total with tax').innerText();
ok(/Net\s*USD 1,000\.00/.test(sums) && /Tax\s*USD 180\.00/.test(sums) && /Total\s*USD 1,180\.00/.test(sums), 'the form shows net, tax and total', sums);
await shot('tax-form-light'); await dark(true); await shot('tax-form-dark'); await dark(false);
await f.getByLabel('Tax %').fill('101'); await f.getByRole('button', { name: 'Record expense' }).click(); await p.waitForTimeout(400);
ok(/Tax must be between 0 and 100%/.test(await f.innerText()), '101% is refused');
await f.getByLabel('Tax %').fill('18'); await f.getByRole('button', { name: 'Record expense' }).click(); await p.waitForTimeout(1500);
const tr = p.locator('.dt-table tbody tr', { hasText: 'USD 1,180.00' }).first();
ok(await tr.count() === 1 && /USD 180\.00/.test(await tr.innerText()) && /18%/.test(await tr.innerText()), 'the list shows the total and the tax', await tr.innerText().catch(() => ''));
await shot('tax-list-light'); await dark(true); await shot('tax-list-dark'); await dark(false);
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600);
await p.getByRole('button', { name: 'Record an expense' }).click(); await p.waitForTimeout(400);
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the form fits a phone'); await shot('tax-form-390');

// the phone app: Asie's expense sheet has Tax % and the total
if (phone) {
  const q = await b.newPage({ viewport: { width: 390, height: 844 } }); q.on('pageerror', (e) => ok(false, `phone page error: ${e.message}`));
  await q.goto(phone); await q.evaluate(() => localStorage.clear()); await q.goto(phone); await q.waitForTimeout(2500);
  await q.getByRole('button', { name: /^Asie/ }).first().click(); await q.waitForTimeout(1200);
  for (const k of '1234') { await q.getByRole('button', { name: k, exact: true }).click(); await q.waitForTimeout(120); }
  await q.getByRole('button', { name: 'Expense', exact: true }).click(); await q.waitForTimeout(1200);
  await q.getByLabel('Amount', { exact: true }).fill('500'); await q.getByLabel('Tax %').fill('16'); await q.waitForTimeout(300);
  const t = await q.getByLabel('Total with tax').innerText();
  ok(/580/.test(t) && /Net 500/.test(t) && /Tax 80/.test(t), 'phone: Tax % gives the total (500 + 16% = 580)', t);
  await q.screenshot({ path: `${out}/phone-tax-light.png` });
  await q.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await q.waitForTimeout(300); await q.screenshot({ path: `${out}/phone-tax-dark.png` });
  ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: the sheet fits');
}

await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all V3-68 checks passed'); process.exit(fails ? 1 : 0);
