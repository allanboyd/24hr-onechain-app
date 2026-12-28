// V3-91 on the demo build (VITE_API=mock), headless, light and dark, 1440 and 390 px. Usage:
//   node tests/design-v3/report-decisions.mjs <outDir> [port=5356]
// "Repay by" on a payment with bank credit (asked for, shown on the PO, changed later); the Purchase planner report's
// bank credit from it (an old credit without one says estimated); the plan year January to December; the purchase
// planner sees profit by brand.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v391', port = '5356'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const dmy = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep');
const Y = new Date().getUTCFullYear();
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log(u, 'PAGEERROR', e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) console.log(u, 'console error:', m.text()); });
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(400); };
const shots = async (p, name, full = false) => { for (const t of ['light', 'dark']) { await theme(p, t); await p.screenshot({ path: `${out}/${name}-${t}.png`, fullPage: full }); } await theme(p, 'light'); };
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const store = (p, fn, arg) => p.evaluate(([src, arg]) => { const k = Object.keys(localStorage).find((x) => x.startsWith('btw-mock-v')); const d = JSON.parse(localStorage.getItem(k)); const r = new Function('d', 'arg', src)(d, arg); localStorage.setItem(k, JSON.stringify(d)); return r; }, [fn, arg]);

for (const w of [1440, 390]) {
  // ---- Daniel (director): a payment with bank credit, Repay by, changed later -----------------------------------------
  {
    const p = await as('daniel', w);
    // a USD order of BTW with nothing recorded yet, and an old bank credit (no Repay by) on another one
    const id = await store(p, `
      const free = d.pos.filter((x) => x.entityId === 'e-btw' && x.currency === 'USD' && x.status === 'Issued' && !x.revisionOf && !x.supersededById && !(d.supplierEntries ?? []).some((e) => e.poId === x.id));
      const [a, o] = free; const old = new Date(Date.now() - 80 * 864e5).toISOString().slice(0, 10);
      (d.supplierEntries ??= []).push({ id: 'se-old-91', entityId: o.entityId, supplierId: o.supplierId, poId: o.id, poRef: o.ref, kind: 'bank-credit', amount: 800, currency: 'USD', fxRate: 1, amountUsd: 800, date: old, bank: 'KCB', status: 'Recorded', byUserId: 'u-daniel', at: old + 'T09:00:00Z' });
      return a.id;`);
    await p.reload(); await p.waitForTimeout(2000);
    await p.goto(`${base}#/pos/${id}`); await p.locator('section.supplier-money').waitFor({ timeout: 15000 }); await p.waitForTimeout(1500);
    const sm = p.locator('section.supplier-money'), d = p.locator('dialog[open]');
    await sm.getByRole('button', { name: 'Add pro-forma' }).click(); await d.waitFor(); await d.getByLabel(/^Amount/).fill('1000'); await d.getByRole('button', { name: 'Add pro-forma' }).click(); await p.waitForTimeout(1500);
    await sm.getByRole('button', { name: 'Record payment' }).click(); await d.waitFor();
    ok(await d.getByLabel('Repay by').count() === 0, `@${w}: no Repay by until part is bank credit`);
    await d.getByLabel(/^Paid now/).fill('400'); await d.getByLabel(/^Bank credit/).fill('600'); await d.getByLabel(/^Bank$/).fill('Equity Bank');
    const rb = d.getByLabel('Repay by');
    ok(await rb.count() === 1 && await rb.getAttribute('required') !== null && await rb.getAttribute('type') === 'date', `@${w}: Repay by appears with bank credit, a required date`);
    await d.getByRole('button', { name: 'Record payment' }).click(); await p.waitForTimeout(800);
    ok(await d.count() === 1 && await rb.evaluate((el) => !el.validity.valid), `@${w}: without Repay by the form does not save`);
    await rb.fill(day(30)); await d.getByLabel('Reference').fill('LC-91');
    await d.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shots(p, `payment-repay-by-${w}`);
    await d.getByRole('button', { name: 'Record payment' }).click(); await p.waitForTimeout(2000);
    let card = await text(sm);
    ok(card.includes(`Repay by ${dmy(day(30))}`), `@${w}: the bank credit row and the tile show Repay by ${dmy(day(30))}`, card.slice(0, 400));
    ok((card.match(new RegExp(`Repay by ${dmy(day(30))}`, 'g')) ?? []).length >= 2, `@${w}: on the row and under Bank credit owed`);
    await sm.getByRole('button', { name: 'Change' }).click(); await d.waitFor();
    ok(/Repay by/.test(await d.locator('h3').innerText()) && await d.getByLabel('Repay by').inputValue() === day(30), `@${w}: Change opens Repay by with the date`);
    await d.getByLabel('Repay by').fill(day(45)); await shots(p, `repay-by-change-${w}`);
    await d.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(1500);
    card = await text(sm);
    ok(card.includes(`Repay by ${dmy(day(45))}`) && !card.includes(`Repay by ${dmy(day(30))}`), `@${w}: the new date shows`);
    await sm.evaluate((el) => el.scrollIntoView({ block: 'start' })); await p.waitForTimeout(300);
    await shots(p, `po-bank-credit-repay-by-${w}`);
    const audit = await store(p, `return (d.audit ?? []).filter((a) => /repay-by/.test(a.path)).map((a) => [a.before, a.after]);`);
    ok(audit.length === 1 && audit[0][0].repayBy === day(30) && audit[0][1].repayBy === day(45), `@${w}: the change is in the audit log`, audit);

    // ---- the report: bank credit to repay, calendar year -------------------------------------------------------------
    await p.goto(`${base}#/dashboards/planner?view=suppliers`); await p.locator('.role-rep').waitFor({ timeout: 15000 }); await p.waitForTimeout(2500);
    const body = await text(p.locator('main'));
    ok(body.includes(`Plan year ${Y}`) && !/\d{4}\/\d{2}/.test(body), `@${w}: plan year ${Y} (no May to April year)`);
    const years = await p.locator('.fbar select').first().locator('option').allInnerTexts();
    ok(years.join() === `${Y + 1},${Y},${Y - 1}`, `@${w}: the plan year picker shows ${Y + 1}, ${Y}, ${Y - 1}`, years);
    const bank = p.locator('section[aria-labelledby="bank-h"]');
    const bt = await text(bank);
    ok(/repay by/i.test(bt) && bt.includes(dmy(day(45))) && /estimated/.test(bt), `@${w}: Bank credit to repay: the Repay by column, the date, and the old credit estimated`, bt.slice(0, 500));
    await bank.evaluate((el) => el.scrollIntoView({ block: 'start' })); await p.waitForTimeout(400);
    await shots(p, `planner-bank-credit-${w}`);
    await p.goto(`${base}#/dashboards/planner`); await p.waitForTimeout(2500);
    const plan = await text(p.locator('main'));
    ok(/Jan/.test(plan) && /Dec/.test(plan), `@${w}: the monthly chart runs January to December`);
    await shots(p, `planner-plan-calendar-year-${w}`);
    await p.context().close();
  }
  // ---- Kabonge (purchase planner): profit by brand -------------------------------------------------------------------
  {
    const p = await as('kabonge', w);
    await p.goto(`${base}#/dashboards/planner?view=brands`); await p.locator('.role-rep').waitFor({ timeout: 15000 });
    await p.getByText('All brands, most to least profit').first().waitFor({ timeout: 20000 }).catch(() => {}); await p.waitForTimeout(1500);
    const body = await text(p.locator('main'));
    ok(/Most profit/.test(body) && /Least profit/.test(body) && /Where the top brands sell/.test(body) && /All brands, most to least profit/.test(body) && /margin/i.test(body), `Kabonge @${w}: profit by brand, where the top brands sell, all brands with margin`, body.slice(0, 300));
    const most = p.getByRole('heading', { name: 'Most profit' }).first();
    await most.evaluate((el) => el.scrollIntoView({ block: 'start' })); await p.waitForTimeout(400);
    await shots(p, `planner-brand-profit-planner-${w}`);
    await p.goto(`${base}#/sales`); await p.waitForTimeout(2000);
    ok(!/#\/sales/.test(p.url()) || /not part of your work|not available|Not found/i.test(await text(p.locator('main'))), `Kabonge @${w}: Sales stays closed`, p.url());
    await p.context().close();
  }
  // ---- Joel (loader): no purchase planner report ---------------------------------------------------------------------
  if (w === 1440) {
    const p = await as('joel', w);
    await p.goto(`${base}#/dashboards/planner?view=brands`); await p.waitForTimeout(2500);
    ok(!/Most profit/.test(await text(p.locator('body'))), 'Joel: no brand profit');
    await p.context().close();
  }
}
await b.close();
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
