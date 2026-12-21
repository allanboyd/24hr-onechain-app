// V3-75: goods transfers. The list (tabs with counts, progress per row), the new transfer and load wide dialogs, the
// transfer page (progress, prices), receiving at the other warehouse asks its manager for the prices with a recommended
// price; directors see base → transfer costs → landing → recommended. Run on the demo build:
// node tests/design-v3/transfer-landing.mjs http://localhost:5341/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m, d) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && d !== undefined ? ' ' + JSON.stringify(d) : ''}`); if (!c) fails++; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } }); // one browser profile: the demo data is shared by the people
const shot = async (p, name, el) => { const t = el ?? p; await t.screenshot({ path: `${out}/${name}.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(300); await t.screenshot({ path: `${out}/${name}-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); };
let P = null; // one tab: the demo keeps one signed-in person, so each person signs out the one before
const page = async (who) => {
  if (!P) { P = await ctx.newPage(); P.on('pageerror', (e) => ok(false, e.message)); P.on('dialog', (x) => x.accept()); }
  await P.setViewportSize({ width: 1440, height: 950 }); await P.goto(base); await P.waitForTimeout(1200);
  const out = P.getByRole('button', { name: 'Sign out' }); if (await out.count()) { await out.first().click(); await P.waitForTimeout(800); }
  await P.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await P.locator('aside nav a').first().waitFor(); return P;
};
const num = (s) => Number(String(s).replace(/[^0-9.]/g, ''));

// ---- Asie (Gisenyi): the list, a new transfer to Juba, load it ----------------------------------------------------------------
const asie = await page('Asie');
await asie.goto(`${base}#/re-exports`); await asie.waitForTimeout(2500);
const tabs = (await asie.locator('main [role=tablist] [role=tab]').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
ok(tabs.length >= 5 && /^All ?\d+$/.test(tabs[0]) && tabs.some((t) => /^To load/.test(t)) && tabs.some((t) => /^On the road/.test(t)) && tabs.some((t) => /^Received/.test(t)) && tabs.some((t) => /^Prices to set/.test(t)), `tabs with counts: ${tabs.join(' | ')}`);
ok(await asie.locator('main .overline').count() === 0, 'title first, no overline');
ok(await asie.locator('main tbody tr .steps').count() >= 1, 'each row shows its progress');
await shot(asie, 'after-list');
await asie.getByRole('button', { name: 'New goods transfer' }).click();
const nd = asie.locator('dialog.nt[open]'); await nd.waitFor(); await asie.waitForTimeout(400);
const toSel = nd.locator('label:has(> span:text-is("To")) select'); const juba = await toSel.locator('option', { hasText: 'Juba' }).first().getAttribute('value'); await toSel.selectOption(juba);
const held = num(await nd.locator('.gl:not(.hd) .held').first().innerText());
await nd.locator('.gl:not(.hd) input.num').first().fill(String(held + 5)); await asie.waitForTimeout(200);
ok(await nd.locator('input.invalid').count() === 1, 'more cases than in stock is marked');
await nd.locator('.gl:not(.hd) input.num').first().fill('60'); await asie.waitForTimeout(300);
ok(/Total\s*60\s*cases/.test(await nd.locator('.gfoot').innerText()), 'total cases shown');
ok(await nd.locator('.road').count() === 1 && !(await nd.locator('.road.bad').count()), 'the route between the warehouses is shown');
await shot(asie, 'after-new', nd);
await nd.getByRole('button', { name: 'Raise transfer' }).click(); await asie.waitForTimeout(1500);
ok(/#\/re-exports\/rx/.test(asie.url()), 'raised: the transfer page opens', asie.url());
const rxUrl = asie.url();
ok(await asie.locator('main h1').innerText().then((t) => /RX-/.test(t)), 'title is the transfer ref');
ok((await asie.locator('ol li[data-step]').count()) === 7 && (await asie.locator('ol li[data-step].done').count()) === 1, 'steps (V3-85): raised done, six to go');
await shot(asie, 'after-detail-open');
await asie.getByRole('button', { name: 'Load on a truck' }).first().click();
const ld = asie.locator('dialog.ld[open]'); await ld.waitFor(); await asie.waitForTimeout(300);
await ld.getByText('Market truck').click();
await ld.getByLabel('Truck registration').fill('RAD 375T'); await ld.getByLabel('Transporter').fill('Rubavu Movers'); await ld.getByLabel('Driver name').fill('Eric Nkusi');
await shot(asie, 'after-load', ld);
await ld.getByRole('button', { name: 'Loaded, create the shipment' }).click(); await asie.waitForTimeout(1500);
ok(await asie.locator('dialog.ld[open]').count() === 0 && /done/.test(await asie.locator('li[data-step="loaded"]').getAttribute('class')), 'loaded: the Loaded step is done');
const shipHref = await asie.locator('main a', { hasText: 'Open shipment' }).getAttribute('href');
ok(!!shipHref, 'the shipment is linked', shipHref);
await asie.goto(`${base}${shipHref}`); await asie.waitForTimeout(2000);
await asie.getByRole('button', { name: 'Check in' }).first().click(); await asie.waitForTimeout(1200); // the truck leaves Gisenyi
await asie.goto(rxUrl); await asie.waitForTimeout(2000);
ok(/done/.test(await asie.locator('li[data-step="road"]').getAttribute('class')), 'on the road: done');

// ---- a director enters the transfer's trip costs, and sees how the price at Juba is built -------------------------------------
const mike = await page('Michael');
await mike.goto(`${base}${shipHref}`); await mike.waitForTimeout(2000);
await mike.getByRole('button', { name: 'Receive goods' }).click(); const rd = mike.locator('dialog.rcv[open]'); await rd.waitFor(); await mike.waitForTimeout(600);
await rd.getByRole('button', { name: 'Enter trip costs' }).click(); const cs = mike.locator('dialog.cs[open]'); await cs.waitFor(); await mike.waitForTimeout(400);
const first = cs.locator('.ln:not(.hd):not(.grp)').first(); await first.locator('input.it').fill('Entry cards'); await first.locator('input.num').nth(1).fill('120');
await cs.getByRole('button', { name: 'Save costs' }).click(); await mike.waitForTimeout(1200);
await mike.keyboard.press('Escape'); await mike.waitForTimeout(400);
await mike.goto(rxUrl); await mike.waitForTimeout(2500);
const heads = (await mike.locator('main .tp th').allTextContents()).map((x) => x.trim().replace(/\s+/g, ' '));
ok(heads.join('|').startsWith('Product|Cases|Base|Transfer costs|Landing here|Recommended (20 %)'), `director: base → transfer costs → landing → recommended (${heads.join(', ')})`);
const cells = async (p) => (await p.locator('main .tp tbody tr').first().locator('td').allInnerTexts()).map((x) => x.trim());
let c = await cells(mike);
const [baseC, costC, landC, recC] = [num(c[2]), num(c[3]), num(c[4]), num(c[5])];
ok(Math.abs(baseC + costC - landC) < 0.02 && costC > 0 && Math.abs(landC / 0.8 - recC) < 0.02, `landing at Juba = base + transfer costs; recommended = landing ÷ 0.8 (${c.slice(2, 6).join(' / ')})`, c);
await shot(mike, 'after-detail-director');

// ---- Yonas (Juba) receives: he is asked for the price at Juba, with the recommended price --------------------------------------
const yon = await page('Yonas');
await yon.goto(`${base}${shipHref}`); await yon.waitForTimeout(2000);
await yon.getByRole('button', { name: 'Receive goods' }).click(); const yd = yon.locator('dialog.rcv[open]'); await yd.waitFor(); await yon.waitForTimeout(800);
await yd.getByRole('button', { name: 'Everything arrived OK' }).click(); await yon.waitForTimeout(300);
await yd.getByRole('button', { name: 'Confirm receipt' }).click(); await yon.waitForTimeout(2000);
ok(/Set prices at .*Juba/.test(await yd.locator('h3').innerText()), 'after receiving, the manager is asked for the prices at Juba');
const yh = (await yd.locator('.tp th').allTextContents()).map((x) => x.trim().replace(/\s+/g, ' '));
ok(yh.join('|') === 'Product|Cases|Landing here|Recommended (20 %)|Price at South Sudan – Juba', `V3-85: the manager sees the landing here and the recommended price, not the trip costs (${yh.join(', ')})`);
ok(num(await yd.locator('.tp input.price').first().inputValue()) === recC, 'the price starts at the recommended price');
await shot(yon, 'after-receive-price', yd);
await yd.getByRole('button', { name: 'Later' }).click(); await yon.waitForTimeout(800);
await yon.goto(`${base}#/re-exports`); await yon.waitForTimeout(2500);
ok(/Prices to set ?1/.test((await yon.locator('main [role=tab][aria-selected=true]').innerText()).replace(/\s+/g, ' ')), 'the list opens on Prices to set (1)');
await shot(yon, 'after-list-to-price');
await yon.goto(rxUrl); await yon.waitForTimeout(2500);
ok(/done/.test(await yon.locator('li[data-step="received"]').getAttribute('class')), 'received: done');
const own = recC + 0.75;
await yon.locator('main .tp input.price').first().fill(String(own));
ok(await yon.locator('main .tp button.use').count() === 1, 'a typed price can go back to the recommended one');
await shot(yon, 'after-detail-manager');
await yon.getByRole('button', { name: 'Save prices' }).click(); await yon.waitForTimeout(1500);
c = await cells(yon); c[4] = await yon.locator('main .tp input.price').first().inputValue();
ok(num(c[4]) === own && /Price set by Yonas/.test(c[0]), `the price in force at Juba is Yonas's (${c.join(' / ')})`, c);

// ---- the director sees who set it --------------------------------------------------------------------------------------------------
await page('Michael'); await mike.goto(rxUrl); await mike.waitForTimeout(2500);
c = await cells(mike); c[6] = await mike.locator('main .tp input.price').first().inputValue();
ok(num(c[6]) === own && /Price set by Yonas/.test(c[0]), 'directors see the price and "Price set by Yonas"', c);
await shot(mike, 'after-detail-director-priced');

// ---- phone width ---------------------------------------------------------------------------------------------------------------------
await yon.setViewportSize({ width: 390, height: 844 }); await yon.goto(rxUrl); await yon.waitForTimeout(2000);
ok(await yon.evaluate(() => document.documentElement.scrollWidth <= 392), 'no sideways scroll at 390 px');
await shot(yon, 'after-detail-390');

await b.close();
console.log(fails ? `\n${fails} FAILED` : '\nall goods transfer checks passed');
process.exitCode = fails ? 1 : 0;
