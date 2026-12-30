// V3-92 on the demo build (VITE_API=mock), headless. Usage:
//   node tests/design-v3/tm-wm-reports.mjs <outDir> [port=5357]           the two reports, light and dark, 1440 and 390 px
//   node tests/design-v3/tm-wm-reports.mjs <outDir> <port> homes <tag>    only every Home (tag: before | after), to compare
// Reports & analytics gets Transport manager (Trucks: the transport manager, directors) and Warehouse manager
// (Warehouses: warehouse managers on their own warehouses, directors). No notes, no trip costs for warehouse managers,
// no Home page changes.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const [out = '/tmp/v392', port = '5357', mode = 'reports', tag = 'after'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log(u, 'PAGEERROR', e.message); });
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(500); };
// V3-90 (R-3): a full-page capture draws the sticky top bar, the sidebar and the phone's bottom bar where the first screen
// ended. Take what a person sees instead: one viewport screenshot per screen while scrolling (-1, -2, …, at most 8).
const shots = async (p, name, full = true) => {
  for (const t of ['light', 'dark']) {
    await theme(p, t);
    if (!full) { await p.screenshot({ path: `${out}/${name}-${t}.png` }); continue; }
    const vh = p.viewportSize().height, step = vh - (vh < 900 ? 160 : 120);
    const total = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let i = 0, y = 0; i < 8 && (i === 0 || y < total - step / 2); i++, y += step) {
      await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(350);
      await p.screenshot({ path: `${out}/${name}-${t}-${i + 1}.png` });
    }
    await p.evaluate(() => window.scrollTo(0, 0));
  }
  await theme(p, 'light');
};
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const open = async (p, hash, wait = 2500) => { await p.goto(`${base}${hash}`); await p.locator('.role-rep, .subs').first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(wait); return text(p.locator('main')); };
const noNotes = (body, who) => ok(!/About these numbers/i.test(body), `${who}: no "About these numbers" note`);
const USERS = ['daniel', 'kabonge', 'testfie', 'joel', 'asie', 'yonas'];

if (mode === 'homes') {
  // every Home, to prove V3-89 did not change it (run once on design-v3 as "before", once on the branch as "after")
  const words = {};
  for (const w of [1440, 390]) for (const u of USERS) {
    const p = await as(u, w);
    await p.goto(`${base}#/`); await p.waitForTimeout(4000);
    // the parts of a Home that are layout, not live numbers: headings, card titles, buttons and tabs
    words[`${u}-${w}`] = await p.locator('main').evaluate((m) => [...m.querySelectorAll('h1,h2,h3,[role=tab],nav a,button')].map((x) => x.textContent.replace(/[\d,.:%$]+/g, '#').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '));
    await shots(p, `home-${tag}-${u}-${w}`, false);
    await p.context().close();
  }
  writeFileSync(`${out}/home-${tag}.json`, JSON.stringify(words, null, 1));
  console.log(`homes written: ${out}/home-${tag}.json`);
  await b.close(); process.exit(failed ? 1 : 0);
}

const noExplain = (body, who) => ok(!/Green: half a day|managers keep part|showing this warehouse until|Full battery is|About these numbers/i.test(body), `${who}: no explanatory notes`);
const sec = async (p, hash, name) => { const body = await open(p, hash); await shots(p, name); return body; };
const chipsOf = async (p) => { await open(p, '#/dashboards'); const out = []; for (const t of await p.locator('nav.tabs a, [role=tab]').all()) out.push((await t.innerText()).trim()); await p.goto(`${base}#/dashboards/warehouse`); await p.waitForTimeout(1500); out.push(...(await p.locator('.subs a').allInnerTexts())); await p.goto(`${base}#/dashboards/loading`); await p.waitForTimeout(1500); out.push(...(await p.locator('.subs a').allInnerTexts())); return out.map((x) => x.trim()); };

for (const w of [1440, 390]) {
  // ---- Testfie (transport manager): the transport report, with balances ------------------------------------------------
  {
    const p = await as('testfie', w);
    let body = await sec(p, '#/dashboards/transport', `transport-trips-testfie-${w}`);
    ok(/Transport manager/i.test(body) && /Trips on time/i.test(body) && /Transport spend/i.test(body) && /Cost per case/i.test(body), `Testfie @${w}: tiles`, body.slice(0, 300));
    ok(/Trips by month/i.test(body) && /Average delay/i.test(body), `Testfie @${w}: trips and delays`);
    // V3-95: the fields are in the Filters sheet on a phone
    if (w < 500) { await p.getByRole('button', { name: /^Filters/ }).click(); await p.waitForTimeout(500); }
    const bar = await text(p.locator('[aria-label="Report filters"]:visible').first());
    if (w < 500) { await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    ok(/Warehouse/.test(bar) && /Supplier/.test(bar) && /Product/.test(bar) && /From/.test(bar) && /To/.test(bar), `Testfie @${w}: filter bar (warehouse, supplier, product, from, to)`, bar);
    noExplain(body, `Testfie @${w}`);
    ok(!/\d{4}-\d{2}-\d{2}/.test(body), `Testfie @${w}: dates in our format`);
    body = await sec(p, '#/dashboards/transport?view=routes', `transport-routes-testfie-${w}`);
    ok(/Trips by route/i.test(body) && /Transport cost per case/i.test(body) && /Route each truck uses most/i.test(body) && /All trips/i.test(body), `Testfie @${w}: routes and cost`);
    body = await sec(p, '#/dashboards/transport?view=bills', `transport-bills-testfie-${w}`);
    ok(/Transport spend/i.test(body) && /Transport bills/i.test(body) && /Transport payments/i.test(body), `Testfie @${w}: bills and providers`);
    body = await sec(p, '#/dashboards/transport?view=balances', `transport-balances-testfie-${w}`);
    ok(/Owed to truck suppliers/i.test(body) && /Unpaid over 60 days/i.test(body) && /Transport fees paid so far/i.test(body) && /Balance owed to each truck supplier/i.test(body) && /charged, paid and owing/i.test(body) && /Unpaid transport fees, largest first/i.test(body), `Testfie @${w}: balances`, body.slice(0, 400));
    body = await sec(p, '#/dashboards/transport?view=trucks', `transport-trucks-testfie-${w}`);
    ok(/Trucks on the road now/i.test(body) && /Truck problems/i.test(body), `Testfie @${w}: trucks`);
    if (w < 500) { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= 392, `Testfie @390: no page-wide sideways scroll`, sw); }
    const chips = await chipsOf(p);
    ok(chips.includes('Transport manager') && !chips.includes('Warehouse manager'), `Testfie @${w}: Transport manager under Trucks, no Warehouse manager`, chips);
    await p.context().close();
  }
  // ---- Asie (warehouse manager, Gisenyi and Goma): own warehouses, no transport bills or trip costs ----------------------
  {
    const p = await as('asie', w);
    let body = await sec(p, '#/dashboards/warehouse-manager', `warehouse-cash-asie-${w}`);
    ok(/Warehouse manager/i.test(body) && /Statement for this period/i.test(body) && /Stock: opening to closing/i.test(body) && /Client balances: opening to closing/i.test(body) && /collected and still to collect/i.test(body) && /Cash in hand/i.test(body) && /Cash in and cash sent/i.test(body), `Asie @${w}: cash and opening to closing`, body.slice(0, 500));
    ok(!/Transport bills/i.test(body) && !/Transport bills paid/i.test(body), `Asie @${w}: no transport bills`);
    // V3-95: all her warehouses combined first, then one of them
    ok(/All my warehouses/i.test(await text(p.locator('.role-rep .hd'))), `Asie @${w}: All my warehouses as the page context`);
    noExplain(body, `Asie @${w}`);
    if (w < 500) { await p.getByRole('button', { name: /^Filters/ }).click(); await p.waitForTimeout(500); }
    const whSel = p.locator('[aria-label="Report filters"] label', { hasText: 'Warehouse' }).locator('select');
    const opts = await whSel.locator('option').allInnerTexts();
    ok(opts.length === 3 && opts[0] === 'All my warehouses' && !opts.some((o) => /All warehouses|Juba/i.test(o)), `Asie @${w}: picker is All my warehouses and her two warehouses`, opts);
    await whSel.selectOption({ index: 1 }); await p.waitForTimeout(2000);
    if (w < 500) await p.keyboard.press('Escape');
    ok(/Gisenyi|Goma/i.test(await text(p.locator('.role-rep .hd'))) && !/All my warehouses/i.test(await text(p.locator('.role-rep .hd'))), `Asie @${w}: picking one of her warehouses`);
    body = await sec(p, '#/dashboards/warehouse-manager?view=sales', `warehouse-sales-asie-${w}`);
    ok(/Total sales/i.test(body) && /Paid in cash/i.test(body) && /Sold on credit/i.test(body) && /Cases sold/i.test(body) && /Net profit/i.test(body) && /top 12 products/i.test(body) && /Landed cost/i.test(body), `Asie @${w}: sales and profit`);
    body = await sec(p, '#/dashboards/warehouse-manager?view=stock', `warehouse-stock-asie-${w}`);
    ok(/Opening stock/i.test(body) && /Goods received/i.test(body) && /Closing stock/i.test(body) && /Cases in stock/i.test(body) && /Stock by category/i.test(body) && /Brands running out soonest/i.test(body) && /Goods on the way/i.test(body), `Asie @${w}: stock`);
    body = await sec(p, '#/dashboards/warehouse-manager?view=clients', `warehouse-clients-asie-${w}`);
    ok(/How clients pay/i.test(body) && /Client balances/i.test(body) && /most to least frequent/i.test(body) && /Money owed by clients/i.test(body), `Asie @${w}: clients`);
    ok(!/credit limit/i.test(body), `Asie @${w}: no credit limit card (no limits recorded)`);
    if (w < 500) { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= 392, `Asie @390: no page-wide sideways scroll`, sw); }
    const chips = await chipsOf(p);
    ok(chips.includes('Warehouse manager') && !chips.includes('Transport manager'), `Asie @${w}: Warehouse manager under Warehouses, no Transport manager`, chips);
    await p.context().close();
  }
  // ---- Daniel (director): both, every warehouse, transport bills ---------------------------------------------------------
  {
    const p = await as('daniel', w);
    let body = await sec(p, '#/dashboards/warehouse-manager', `warehouse-cash-director-${w}`);
    ok(/Transport bills: opening to closing/i.test(body) && /All warehouses/i.test(body), `Daniel @${w}: warehouse report with transport bills, all warehouses`);
    for (const v of ['sales', 'stock', 'clients']) await sec(p, `#/dashboards/warehouse-manager?view=${v}`, `warehouse-${v}-director-${w}`);
    body = await sec(p, '#/dashboards/transport', `transport-trips-director-${w}`);
    ok(/Trips on time/i.test(body), `Daniel @${w}: the transport report`);
    await sec(p, '#/dashboards/transport?view=balances', `transport-balances-director-${w}`);
    await p.context().close();
  }
  // ---- Joel (loader): neither report ------------------------------------------------------------------------------------
  {
    const p = await as('joel', w);
    const chips = await chipsOf(p);
    ok(!chips.includes('Transport manager') && !chips.includes('Warehouse manager'), `Joel @${w}: neither report`, chips);
    await p.context().close();
  }
}
await b.close();
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
