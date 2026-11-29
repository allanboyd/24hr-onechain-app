// V3-20: Plan vs actual across the page, Create purchase order in steps, what was sold in a day / week / month / year.
// Run: node tests/design-v3/forms-sales.mjs http://localhost:5254/ <outDir>   (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
async function signIn(name) { const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, `${name}: page error ${e.message}`));
  await p.goto(base); await p.waitForTimeout(1200); await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click(); await p.locator('aside nav a').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(600); return p; }
const go = async (p, r, ms = 2200) => { await p.goto(`${base}#${r}`); await p.waitForTimeout(ms); };
const num = (s) => Number((s ?? '').replace(/[^\d.]/g, ''));
// WA-24
const k = await signIn('Kabonge'); await go(k, '/period-plans'); await k.getByRole('button', { name: 'Plan vs actual' }).click(); await k.waitForTimeout(2500);
const w = await k.locator('aside[aria-label="Plan detail"]').evaluate((e) => [Math.round(e.getBoundingClientRect().width), e.scrollWidth - e.clientWidth]);
ok(w[0] > 1000 && w[1] <= 0, `WA-24: Plan vs actual uses the page (${w[0]} px, nothing cut)`); await k.screenshot({ path: `${out}/plan-actual.png`, fullPage: true });
await k.getByRole('button', { name: 'Back to the year' }).click().catch(() => {}); ok(await k.getByRole('list', { name: /Months in/ }).count() === 1, 'WA-24: back to the year');
// WA-25
await go(k, '/pos/new', 3000);
const steps = (await k.locator('.step h3').allTextContents()).map((x) => x.trim());
ok(JSON.stringify(steps) === JSON.stringify(['Who is ordering, and from whom', 'Name and dates', 'Note to the supplier', 'Trucks and goods']), `WA-25: four steps (${steps.join(' | ')})`);
await k.screenshot({ path: `${out}/po-new.png`, fullPage: true });
await k.getByLabel('Order name').fill('V3-20 check'); await k.getByRole('button', { name: /Add (the first )?truck/ }).first().click(); await k.waitForTimeout(600);
await k.locator('input.qty').first().fill('500'); await k.locator('.end').getByRole('button', { name: 'Create purchase order' }).click(); await k.waitForTimeout(3000);
ok(/#\/pos\/(?!new)/.test(k.url()), `WA-25: the order is created from the end of the form (${k.url().split('#')[1]})`);
await go(k, '/pos/new', 2500); await k.setViewportSize({ width: 390, height: 844 }); await k.waitForTimeout(800); ok(await k.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'WA-25: phone, nothing sideways'); await k.screenshot({ path: `${out}/po-phone.png` });
// WA-26: the figure is the sum of the sales of that day (the list), then a wider span is never smaller
const p = await signIn('Daniel'); await go(p, '/sales', 3500);
ok(await p.getByRole('group', { name: 'Sold in' }).getByRole('button').count() === 5 && await p.getByText('Sold today').count() > 0, 'WA-26: opens on what was sold today');
const tile = async () => { await p.waitForTimeout(1500); return p.locator('[aria-label="Sales summary"] >> text=/^Sold/').first().locator('xpath=ancestor::*[self::button or self::a or self::div][1]').innerText(); };
const at = await p.evaluate(() => 0); void at;
const firstDate = await p.locator('.dt-table tbody tr[data-dt-row]').first().innerText(); console.log('     latest sale:', firstDate.replace(/\s+/g, ' ').slice(0, 80));
const vals = {};
for (const s of ['Day', 'Week', 'Month', 'Year']) { await p.getByRole('group', { name: 'Sold in' }).getByRole('button', { name: s }).click(); const t = await tile(); vals[s] = num(t.match(/USD ([\d,]+)/)?.[1]); }
ok(vals.Year > 0 && vals.Year >= vals.Month && vals.Month >= vals.Day && vals.Week >= vals.Day, `WA-26: day ${vals.Day}, week ${vals.Week}, month ${vals.Month}, year ${vals.Year}`);
// a day with sales: yesterday back to a week
let day = null; await p.getByRole('group', { name: 'Sold in' }).getByRole('button', { name: 'Day' }).click();
for (let i = 1; i < 12 && !day; i++) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); await p.locator('.spans input').first().fill(d); const t = await tile(); if (num(t.match(/USD ([\d,]+)/)?.[1]) > 0) day = { d, v: num(t.match(/USD ([\d,]+)/)[1]), n: num(t.match(/([\d,]+) sales/)?.[1]) }; }
ok(!!day, `WA-26: a day with sales was found (${day?.d}, USD ${day?.v}, ${day?.n} sales)`);
await p.screenshot({ path: `${out}/sales-day.png` });
await p.locator('[aria-label="Sales summary"] >> text=/^Sold/').first().click(); await p.waitForTimeout(1200);
const amounts = await p.locator('.dt-table tbody tr[data-dt-row]').evaluateAll((rs) => rs.length); ok(amounts > 0 && /show=sold/.test(p.url()), `WA-26: the figure filters the list to that day (${amounts} rows on this page)`);
await p.getByRole('group', { name: 'Sold in' }).getByRole('button', { name: 'Custom' }).click(); await p.locator('.spans input').nth(0).fill(day.d); await p.locator('.spans input').nth(1).fill(day.d); const c = num((await tile()).match(/USD ([\d,]+)/)?.[1]); ok(c === day.v, `WA-26: custom, same day, same figure (${c})`);
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(800); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'WA-26: phone, nothing sideways');
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all forms and sales checks passed'); process.exit(fails ? 1 : 0);
