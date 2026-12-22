// V3-87 on the demo build (VITE_API=mock), headless. Usage: node tests/design-v3/stock-card.mjs <outDir> [port=5352]
// The stock card (client sheet): warehouse managers land on it from Stock; the list of products with beginning, in,
// out, ending, average and value; a product's card (Beginning balance … Ending balance); a customer return; the month
// summary; a director closes last month and sees the profit of every warehouse. Light and dark, 1440 and 390 px.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v387', port = '5352'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log(u, 'PAGEERROR', e.message); });
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(400); };
const shots = async (p, name) => { for (const t of ['light', 'dark']) { await theme(p, t); await p.screenshot({ path: `${out}/${name}-${t}.png` }); } await theme(p, 'light'); };
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const drawer = (p) => p.locator('dialog.drawer[open]').last();
const lastMonth = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();

for (const w of [1440, 390]) {
  // ---- Asie (manager, Gisenyi and Goma): Stock opens the card; list, a product's card, a return ----------------------
  {
    const p = await as('asie', w);
    await p.goto(`${base}#/stock`); await p.waitForTimeout(3500);
    ok(p.url().includes('#/stock/card'), `Asie @${w}: Stock opens the stock card`, p.url());
    const body = await text(p.locator('main'));
    ok(/Stock card/.test(body) && /Receive/.test(body) && /Record sale/.test(body) && /Damaged/.test(body) && /Return/.test(body) && /Count \/ adjust/.test(body) && /Expenses/.test(body) && /Cash/.test(body), `Asie @${w}: the big actions`, body.slice(0, 300));
    ok(/Gross sales/.test(body) && /Cost of goods sold/.test(body) && /Net profit/.test(body), `Asie @${w}: the month summary on her own warehouse`);
    if (w > 500) ok(/Average cost/i.test(body) && /Beginning/i.test(body) && /Ending/i.test(body), `Asie @${w}: beginning, in, out, ending, average cost`);
    await shots(p, `asie-list-${w}`);
    await p.locator('table tbody tr, .dt-cards > *').first().click(); await p.waitForTimeout(2000);
    const d = drawer(p); const dt = await text(d);
    ok(/Beginning balance/.test(dt) && /Ending balance/.test(dt) && /(Purchase|Sales|Transfer|Adjusting|Opening|Damaged)/.test(dt), `Asie @${w}: a product's card, Beginning to Ending balance`, dt.slice(0, 300));
    await shots(p, `asie-card-${w}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(600);
    await p.getByRole('button', { name: 'Return' }).first().click(); await p.waitForTimeout(1500);
    const r = drawer(p);
    const sale = r.locator('select').first();
    const opts = await sale.locator('option').allInnerTexts();
    ok(opts.length > 1, `Asie @${w}: the return lists her warehouse's sales`, opts.slice(0, 3));
    if (opts.length > 1) {
      await sale.selectOption({ index: 1 }); await p.waitForTimeout(500);
      await r.locator('input[type=number]').first().fill('1'); await p.waitForTimeout(400);
      ok(/Off the client's balance: USD/.test(await text(r)), `Asie @${w}: the value off the client's balance`);
      await shots(p, `asie-return-${w}`);
      await r.getByRole('button', { name: 'Record return' }).click(); await p.waitForTimeout(1500);
      ok(!(await p.locator('dialog.drawer[open]').count()), `Asie @${w}: the return is recorded`);
    }
    await p.context().close();
  }
  // ---- Yonas (manager, Juba) ----------------------------------------------------------------------------------------
  {
    const p = await as('yonas', w);
    await p.goto(`${base}#/stock`); await p.waitForTimeout(3500);
    const body = await text(p.locator('main'));
    ok(p.url().includes('#/stock/card') && /Juba/.test(body) && /Net profit/.test(body) && !/Close month/.test(body), `Yonas @${w}: Juba's card with its profit, no Close month`);
    await shots(p, `yonas-list-${w}`);
    await p.context().close();
  }
  // ---- a director: last month, close it, profit of every warehouse --------------------------------------------------
  {
    const p = await as('michael', w);
    await p.goto(`${base}#/stock/card?month=${lastMonth}`); await p.waitForTimeout(3500);
    let body = await text(p.locator('main'));
    ok(/Close month/.test(body) && /Profit by warehouse/.test(body) && /Total/i.test(body), `director @${w}: last month, Close month and the profit of every warehouse`, body.slice(0, 200));
    await shots(p, `director-profit-${w}`);
    await p.getByRole('button', { name: 'Close month' }).first().click(); await p.waitForTimeout(800);
    await shots(p, `director-close-${w}`);
    await p.locator('dialog[open]').last().getByRole('button', { name: 'Close month' }).click(); await p.waitForTimeout(2500);
    body = await text(p.locator('main'));
    ok(/Closed/.test(body) && !/>Close month</.test(await p.locator('main').innerHTML()), `director @${w}: the month shows Closed`);
    await shots(p, `director-closed-${w}`);
    // the stock list side panel: the month's beginning balance
    await p.goto(`${base}#/stock?view=list`); await p.waitForTimeout(3500);
    await p.locator('table tbody tr, .dt-cards > *').first().click(); await p.waitForTimeout(2000);
    const dt = await text(drawer(p));
    ok(/Beginning balance \d/.test(dt) && !/Opening \(30 days ago\)/.test(dt), `director @${w}: the side panel shows the month's beginning balance`, dt.slice(0, 200));
    await shots(p, `director-panel-${w}`);
    await p.context().close();
  }
}
await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall V3-87 headless checks passed');
process.exitCode = failed ? 1 : 0;
