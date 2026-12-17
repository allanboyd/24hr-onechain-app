// V3-78 QA checks on the demo build (VITE_API=mock), headless. Usage: node tests/design-v3/qa-v378.mjs <outDir> [port=5344]
// RL-390: Record loading at 390 px fits the dialog (the goods table does not scroll sideways).
// LB-1: a loader's phone bottom bar has Trucks. HC-1: role homes have no hint captions under card titles.
// RC-1: Receive shows damaged and short apart, no note about who is told.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v378', port = '5344'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(u, 'PAGEERROR', e.message));
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(400); };

// ---- RL-390 ----
for (const w of [390, 1440]) {
  const p = await as('eric', w);
  await p.goto(`${base}#/trucks`); await p.waitForTimeout(2500);
  await p.getByRole('tab', { name: /To load/ }).first().click(); await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /Record loading/ }).first().click(); await p.waitForTimeout(1500);
  const dlg = p.locator('dialog[open]').first();
  const m = await dlg.evaluate((d) => { const f = d.querySelector('.dt-frame, .dt-scroll, table')?.closest('.dt-frame') ?? d.querySelector('table')?.parentElement; const t = d.querySelector('table'); return { dlgW: d.clientWidth, dlgSW: d.scrollWidth, frameW: f?.clientWidth, frameSW: f?.scrollWidth, tableW: t?.scrollWidth, scrollers: [...d.querySelectorAll('.dt-scroll, .dt-frame')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.className).slice(0, 5) }; });
  for (const t of ['light', 'dark']) { await theme(p, t); await dlg.screenshot({ path: `${out}/record-loading-${w}-${t}.png` }); }
  ok(m.scrollers.length === 0 && m.dlgSW <= m.dlgW + 1, `RL-390 Record loading at ${w} px: nothing scrolls sideways`, m);
  await p.context().close();
}
// ---- LD-1: a loader records loading on a phone; the shipment carries the cases loaded and the desk counts move ----
{
  const p = await as('eric', 390);
  await p.goto(`${base}#/trucks`); await p.waitForTimeout(3000);
  const tiles0 = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  await p.getByRole('tab', { name: /To load/ }).first().click(); await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /Record loading/ }).first().click(); await p.waitForTimeout(1500);
  const D = p.locator('dialog[open]').first();
  const ordered = +(await D.locator('.caption.phone').first().innerText()).replace(/\D/g, '');
  await D.getByRole('spinbutton').first().fill(String(ordered - 10)); await p.waitForTimeout(400);
  await D.getByRole('button', { name: 'Confirm loading' }).click(); await p.waitForTimeout(3000);
  const sh = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  await p.screenshot({ path: `${out}/loading-done-390.png`, fullPage: true });
  ok(p.url().includes('#/shipments/') && sh.includes(`${(ordered - 10).toLocaleString('en-US')}`), 'LD-1 loading confirmed opens the shipment with the cases loaded', { url: p.url(), sh: sh.slice(0, 300), tiles0: tiles0.slice(0, 200) });
  await p.goto(`${base}#/trucks`); await p.waitForTimeout(3000);
  const t = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  ok(/Loaded today\s*1/.test(t) && /Trucks waiting\s*2/.test(t), 'LD-1 truck desk: loaded today 1, one truck fewer waiting', t.slice(0, 300));
  await p.context().close();
}

// ---- NS-1: New sale lines fit the dialog at 1440 and 390 ----
for (const w of [1440, 390]) {
  const p = await as('yonas', w);
  await p.goto(`${base}#/sales`); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(1500);
  const dlg = p.locator('dialog[open]').first();
  const m = await dlg.evaluate((d) => ({ sc: [...d.querySelectorAll('.dt-scroll')].map((e) => [e.scrollWidth, e.clientWidth]), d: [d.scrollWidth, d.clientWidth] }));
  for (const t of ['light', 'dark']) { await theme(p, t); await dlg.screenshot({ path: `${out}/new-sale-${w}-${t}.png` }); }
  ok(m.sc.every(([a, b]) => a <= b + 1) && m.d[0] <= m.d[1] + 1, `NS-1 New sale at ${w} px: the lines do not scroll sideways`, m);
  if (w === 390) { // the sale still records on a phone and the stock goes down by the cases sold
    const before = +(await dlg.locator('.av-phone').first().innerText()).replace(/\D/g, '');
    await dlg.getByRole('spinbutton', { name: 'Qty' }).first().fill('10');
    await dlg.getByRole('button', { name: 'Record sale' }).click(); await p.waitForTimeout(2000);
    await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(1500);
    const after = +(await p.locator('dialog[open] .av-phone').first().innerText()).replace(/\D/g, '');
    ok(after === before - 10, 'NS-1 a sale of 10 cases on a phone takes 10 cases off the stock', { before, after });
  }
  await p.context().close();
}

// ---- ST-1: on a phone a chosen summary tile shows its whole figure (expenses, stock) ----
for (const [u, path] of [['yonas', '/warehouse-expenses'], ['daniel', '/stock']]) {
  const p = await as(u, 390);
  await p.goto(`${base}#${path}`); await p.waitForTimeout(4000);
  const cut = await p.evaluate(() => [...document.querySelectorAll('.val')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  await p.screenshot({ path: `${out}/tiles-390-${u}.png` });
  ok(cut.length === 0, `ST-1 ${path} at 390 px: no summary figure is cut`, cut);
  await p.context().close();
}

// ---- LB-1, HC-1 ----
{
  const p = await as('eric', 390);
  const bar = (await p.locator('nav[aria-label="Main places"]').innerText()).replace(/\s+/g, ' ');
  ok(/Trucks/.test(bar) && /Shipments/.test(bar), 'LB-1 loader bottom bar has Trucks and Shipments', bar);
  await p.locator('nav[aria-label="Main places"] a', { hasText: 'Trucks' }).click(); await p.waitForTimeout(2000);
  ok(p.url().includes('#/trucks'), 'LB-1 Trucks opens the truck desk', p.url());
  await p.goto(base); await p.waitForTimeout(3000);
  const home = await p.locator('main').innerText();
  ok(!/In this order|First in line at the top/.test(home), 'HC-1 loader home: no hint captions');
  await p.context().close();
}
for (const u of ['daniel', 'kabonge', 'testfie', 'asie']) {
  const p = await as(u, 1440);
  await p.waitForTimeout(2500);
  const home = await p.locator('main').innerText();
  ok(!/Yours to clear|Six things to clear|Press a truck to see its order|Press an order to see its truck|Where they are now|Records and master data|Services the platform runs on/.test(home), `HC-1 ${u} home: no hint captions`);
  await p.context().close();
}
// ---- RC-1 ----
{
  const p = await as('asie', 390);
  await p.goto(`${base}#/shipments`); await p.waitForTimeout(3000);
  await p.getByRole('tab', { name: /Arrived/ }).first().click(); await p.waitForTimeout(1500);
  await p.getByText(/SHP-2026-\d+/).first().click(); await p.waitForTimeout(2500);
  if (!(await p.locator('dialog[open]').count())) await p.getByRole('button', { name: /Receive goods/ }).first().click();
  await p.waitForTimeout(2000);
  const D = p.locator('dialog[open]').first();
  await D.getByRole('button', { name: /Something is short/ }).click(); await p.waitForTimeout(600);
  const exp = +(await D.locator('.adj .caption').first().innerText()).replace(/\D/g, '');
  const nums = D.locator('input[type=number]');
  await nums.nth(0).fill(String(exp - 4)); await nums.nth(1).fill('6');
  await D.locator('select').first().selectOption({ index: 1 }); await D.locator('.adj input:not([type=number])').first().fill('crushed');
  await D.getByRole('button', { name: 'Next' }).click(); await p.waitForTimeout(600);
  const t = (await D.innerText()).replace(/\s+/g, ' ');
  for (const th of ['light', 'dark']) { await theme(p, th); await D.screenshot({ path: `${out}/receive-sign-390-${th}.png` }); }
  ok(t.includes(`${(exp - 10).toLocaleString('en-US')} cases in good condition`) && t.includes('6 damaged · 4 short') && !/discrepancy notice/.test(t), 'RC-1 receive: good, damaged and short add up to what was loaded', t.slice(0, 300));
  await p.context().close();
}
await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall V3-78 checks passed');
if (failed) process.exit(1);
