// V3-77: QA pass on purchasing and money (demo build). Run: node tests/design-v3/qa-purchasing.mjs http://localhost:5343/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const as = async (name, w = 1440) => {
  const p = await (await b.newContext({ viewport: { width: w, height: w < 500 ? 844 : 900 } })).newPage(); p.on('pageerror', (e) => ok(false, e.message));
  await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click(); await p.locator('aside nav a, nav a').first().waitFor({ timeout: 20_000 }); return p;
};
const go = async (p, r, wait = 'main') => { await p.goto(`${base}#${r}`); await p.locator(wait).first().waitFor({ timeout: 25_000 }); await p.waitForTimeout(1500); };
const main = (p) => p.locator('main').innerText();

{ // Q77-1 Q77-3 Q77-5: the PO letter and the supplier money card
  const p = await as('Kabonge'); await go(p, '/pos/po-6', '.sign');
  ok(/Prepared by\s*\n?\s*Kabonge\s*\n?\s*Purchase planner/i.test(await p.locator('.sign').innerText()) && !/Operations officer/.test(await main(p)), 'PO letter: Prepared by Kabonge, Purchase planner');
  const pay = p.locator('.supplier-money').getByRole('button', { name: 'Record payment', exact: true });
  ok(await pay.isDisabled() && (await pay.getAttribute('title')) === 'Add the pro-forma first', 'Record payment is off until the pro-forma is added, and says why');
  const gap = await p.evaluate(() => { const a = document.querySelector('.supplier-money')?.getBoundingClientRect(), v = document.querySelector('.versions')?.getBoundingClientRect(); return a && v ? v.top - a.bottom : -1; });
  ok(gap >= 8, `Supplier money and Versions are apart (${gap}px)`);
  await p.screenshot({ path: `${out}/q77-po-letter.png`, fullPage: true });
}
{ // Q77-4: the PO letter on a phone keeps the stamp inside the page
  const p = await as('Kabonge', 390); await go(p, '/pos/po-6', '.sign');
  const inside = await p.evaluate(() => { const s = document.querySelector('.sign .stamp')?.getBoundingClientRect(), l = document.querySelector('.letter')?.getBoundingClientRect(); return !!s && !!l && s.right <= l.right + 1 && s.left >= l.left - 1; });
  ok(inside, 'phone: the PO letter stamp stays inside the letter');
  await p.locator('.sign').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/q77-po-letter-390.png` });
}
{ // Q77-2: the order name message uses the label's words
  const p = await as('Kabonge'); await go(p, '/pos/new', 'dialog[open]');
  await p.locator('dialog[open]').getByRole('button', { name: 'Create purchase order' }).click(); await p.waitForTimeout(800);
  const t = await p.locator('body').innerText(); ok(/Add an order name/.test(t) && !/Add a title/.test(t), 'PO form: "Add an order name" (the field is Order name)');
}
{ // Q77-6 Q77-7: new period plan, no how-it-works panel, dates in words
  const p = await as('Kabonge'); await go(p, '/period-plans/new', 'form');
  const t = await main(p);
  ok(!/How period plans work/i.test(t), 'New period plan: no "How period plans work" panel');
  ok(/\d{1,2} \w+ \d{4} to \d{1,2} \w+ \d{4} · \d+ months?/.test(t) && !/\d{4}-\d{2}-\d{2}/.test(t) && !/month\(s\)/.test(t), 'New period plan: the period reads "1 January 2027 to 31 March 2027 · 3 months"');
  await p.screenshot({ path: `${out}/q77-period-plan-new.png`, fullPage: true });
}
{ // Q77-8 Q77-9 Q77-10: the reports
  const p = await as('Michael');
  await go(p, '/dashboards/plan-vs-actual', 'table tbody tr'); await p.waitForTimeout(1500);
  const plans = await p.locator('table tbody tr td:nth-child(3)').allInnerTexts(); ok(plans.length > 0 && !plans.some((x) => x.trim() === 'none'), 'Plan vs actual: a line with no plan shows "-"');
  await go(p, '/dashboards/purchasing'); await p.getByText('Order this week').first().waitFor({ timeout: 25_000 }); await p.waitForTimeout(1000);
  ok(!/T\d{2}:\d{2}:\d{2}/.test(await main(p)), 'Purchase orders report: order-by dates read as dates, not timestamps');
  await p.screenshot({ path: `${out}/q77-purchasing-report.png`, fullPage: true });
  await go(p, '/dashboards/fees'); await p.getByText('Expenses per truck').first().waitFor({ timeout: 25_000 }); await p.waitForTimeout(1000);
  ok(!/trips\.\d/.test(await main(p)), 'Fees & expenses: a space after "trips."');
}
{ // Q77-11: the planner home counts only delayed trucks as delayed (arrived ones are not)
  const p = await as('Kabonge'); await go(p, '/', '.leaflet-container'); await p.waitForTimeout(2000);
  const card = ((await main(p)).match(/Trucks on the way[\s\S]{0,60}?(\d+ delayed|All on time)/) ?? ['', ''])[1];
  const titles = await p.locator('.leaflet-marker-icon').evaluateAll((ms) => ms.map((m) => m.getAttribute('title') ?? ''));
  const delayed = Number((card.match(/(\d+) delayed/) ?? [0, 0])[1]), late = titles.filter((t) => t.endsWith(', Delayed')).length;
  ok(delayed === late, `planner home: "${delayed} delayed" matches the delayed pins on the map (${late} of ${titles.length})`);
}
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all purchasing QA checks passed'); process.exit(fails ? 1 : 0);
