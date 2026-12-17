// V3-83 checks on the demo build (VITE_API=mock), headless. Usage: node tests/design-v3/meeting-fixes.mjs <outDir> [port=5348]
// SW: New sale warns on a line below the suggested price and asks once before saving (the sale is not refused).
// LH: each loader's Home reads like the Truck desk (no "No truck ready" while trucks are ready to load).
// PH: the planner's Home counts the cases and lines still to order; "Order next" when nothing is due this week.
// LG: report legends are legends (swatches and symbols), no "Click a stage" or "Change in Settings & alerts" notes.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v383', port = '5348'] = process.argv.slice(2);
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
const both = async (p, name, el) => { for (const t of ['light', 'dark']) { await theme(p, t); await (el ?? p).screenshot({ path: `${out}/${name}-${t}.png`, ...(el ? {} : { fullPage: true }) }); } await theme(p, 'light'); };
const text = async (p, sel = 'body') => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ');

// ---- SW: New sale below the suggested price ----
for (const w of [1440, 390]) {
  const p = await as('yonas', w);
  await p.goto(`${base}#/sales`); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(1500);
  const dlg = p.locator('dialog[open]').first();
  const price = +(await dlg.getByRole('spinbutton', { name: 'Price' }).first().inputValue());
  const line = await text(p, 'dialog[open]');
  const m = line.match(/Below the suggested USD ([\d.,]+)/);
  ok(m && price < +m[1].replace(/,/g, ''), `SW ${w}: the default price USD ${price} shows "Below the suggested USD ${m?.[1]}"`, line.slice(0, 400));
  const color = await dlg.locator('.below').first().evaluate((e) => [getComputedStyle(e).color, getComputedStyle(document.documentElement).getPropertyValue('--warning').trim()]);
  ok(!!color[0], `SW ${w}: the warning is in the warning colour`, color);
  ok(!/landing|landed/i.test(line), `SW ${w}: no landing cost in the form`);
  await dlg.getByRole('spinbutton', { name: 'Qty' }).first().fill('2'); await p.waitForTimeout(300);
  await both(p, `sw-line-${w}`, dlg);
  await dlg.getByRole('button', { name: 'Record sale' }).click(); await p.waitForTimeout(800);
  const ask = await text(p, 'dialog[open]');
  ok(/1 line is below the suggested price/.test(ask) && (await dlg.getByRole('button', { name: 'Record sale anyway' }).count()) === 1 && (await p.locator('dialog[open]').count()) === 1, `SW ${w}: Save asks once, listing the line`, ask.slice(-300));
  await both(p, `sw-confirm-${w}`, dlg);
  await dlg.getByRole('button', { name: 'Record sale anyway' }).click(); await p.waitForTimeout(2000);
  ok((await p.locator('dialog[open]').count()) === 0, `SW ${w}: "Record sale anyway" records the sale`);
  await p.context().close();
}
{ // a director types a price at or over the suggested price: no warning, no question
  const p = await as('daniel', 1440);
  await p.goto(`${base}#/sales`); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(1500);
  // Group view: pick the company first (NUD sells at Juba in the demo), the form then opens
  const pick = p.getByRole('button', { name: /Nihna Unique/ }).first();
  if (await pick.count()) { await pick.click(); await p.waitForTimeout(2500); }
  if (!(await p.locator('dialog[open] form').count())) { await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(1500); }
  const dlg = p.locator('dialog[open]').first();
  const juba = await dlg.locator('select').first().evaluate((s) => [...s.options].find((o) => /Juba/.test(o.text))?.value);
  if (juba) { await dlg.locator('select').first().selectOption(juba); await p.waitForTimeout(600); }
  const sug = (await text(p, 'dialog[open]')).match(/(?:Below the suggested|Suggested) USD ([\d.,]+)/)?.[1];
  ok(!!sug, 'SW director: a suggested price shows at Juba', sug);
  await dlg.getByRole('spinbutton', { name: 'Price' }).first().fill(String(+sug.replace(/,/g, '') + 1)); await p.waitForTimeout(300);
  ok(!/Below the suggested/.test(await text(p, 'dialog[open]')), 'SW director: over the suggested price, no warning');
  await dlg.getByRole('spinbutton', { name: 'Price' }).first().fill(String(+sug.replace(/,/g, '') - 1)); await p.waitForTimeout(300);
  ok(/Below the suggested/.test(await text(p, 'dialog[open]')), 'SW director: typed under the suggested price, the warning shows');
  await p.context().close();
}

// ---- LH: loader Home = Truck desk ----
for (const [u, widths] of [['eric', [390, 1440]], ['joel', [1440]], ['moses', [1440]], ['sbl-loader', [1440]]]) {
  for (const w of widths) {
    const p = await as(u, w);
    await p.goto(`${base}#/trucks?tab=queues`); await p.waitForTimeout(5000);
    const desk = await text(p);
    const toLoad = +(desk.match(/Trucks to load\s*(\d+)/)?.[1] ?? NaN);
    const readyDesk = /all ready to load/.test(desk) ? toLoad : +(desk.match(/(\d+) ready to load/)?.[1] ?? 0);
    await p.goto(base); await p.waitForTimeout(3500);
    const home = await text(p);
    const readyHome = +(home.match(/Ready to load\s*(\d+)/)?.[1] ?? NaN);
    ok(readyHome === readyDesk, `LH ${u} ${w}: Home "Ready to load ${readyHome}" = Truck desk ${readyDesk} of ${toLoad}`, { home: home.slice(0, 300), desk: desk.slice(0, 300) });
    ok(!(readyDesk > 0 && /No truck ready|Nothing ready to load/.test(home)), `LH ${u} ${w}: no "No truck ready" while trucks can load`);
    ok(!/Waiting for a truck|Orders without a truck/.test(home), `LH ${u} ${w}: no "waiting for a truck" (the truck is picked at loading)`);
    if (u === 'eric') await both(p, `lh-eric-home-${w}`);
    await p.context().close();
  }
}

// ---- PH: planner Home ----
{
  const p = await as('kabonge', 1440);
  await p.waitForTimeout(2000);
  const home = await text(p);
  const m = home.match(/Plan not ordered yet\s*([\d,]+) cases not ordered · (\d+) lines?\s*\w+\s*(\d+)/);
  ok(m && +m[2] === +m[3] && +m[1].replace(/,/g, '') > 0, 'PH planner Home: "Plan not ordered yet" counts lines and cases still to order', home.match(/Plan not ordered yet.{0,80}/)?.[0]);
  ok(!/Plan lines not ordered yet/.test(home), 'PH the old "Plan lines not ordered yet" (nothing ordered only) is gone');
  ok(/Order this week\s*(Suggested before stock runs low|Nothing due this week)/.test(home), 'PH "Order this week" says plainly when nothing is due', home.match(/Order this week.{0,80}/)?.[0]);
  await both(p, 'ph-planner-home-1440');
  await p.goto(`${base}#/dashboards/plan-vs-actual`); await p.waitForTimeout(4000);
  const pva = await text(p);
  const tile = +(pva.match(/Not ordered yet\s*([\d,]+)/i)?.[1]?.replace(/,/g, '') ?? NaN);
  ok(m && tile === +m[1].replace(/,/g, ''), `PH Plan vs actual "Not ordered yet ${tile}" = planner Home ${m?.[1]}`);
  await p.context().close();
}

// ---- LG: legends ----
{
  const p = await as('daniel', 1440);
  await p.goto(`${base}#/dashboards/plan-vs-actual`); await p.waitForTimeout(4000);
  let t = await text(p);
  ok(!/Change in Settings/.test(t), 'LG Plan vs actual: no "Change in Settings & alerts" link');
  ok(await p.locator('ul.legend[aria-label="Flags"] li').count() === 2 && /Behind plan: under \d+% of expected/.test(t), 'LG Plan vs actual: flag thresholds as a legend');
  ok(/Planned \(running\).*PO issued \(running\).*Today/.test(t) && !/dotted line = today/.test(t), 'LG running total: legend with Today, no "dotted line = today" note');
  ok(/On track.*Behind plan.*Over plan.*Not in the plan.*Expected by today/.test(t), 'LG plan used by brand: colour legend');
  await both(p, 'lg-plan-vs-actual-1440');
  await p.goto(`${base}#/dashboards/purchasing`); await p.waitForTimeout(4500);
  t = await text(p);
  ok(/Share lost from the stage before/.test(t) && !/▼ = share lost|Click a stage/.test(t), 'LG Purchase orders: pipeline legend "▼ Share lost from the stage before", no instruction');
  const due = t.match(/Overdue\s*(\d+).*?This week\s*(\d+)/);
  if (due && +due[1] === 0 && +due[2] === 0) ok(/Order next/.test(t) && /Nothing due this week\. Next: order by/.test(t), 'PH (H5) Purchase orders: nothing due this week says so, then "Order next"');
  else ok(/Order this week/.test(t), 'PH (H5) Purchase orders: lines due this week keep "Order this week"');
  await both(p, 'lg-purchasing-1440');
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(1200);
  await both(p, 'lg-purchasing-390');
  await p.context().close();
}

await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall V3-83 checks passed');
process.exitCode = failed ? 1 : 0;
