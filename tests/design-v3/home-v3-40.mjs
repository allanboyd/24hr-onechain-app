// V3-40: Home. Each stat card agrees with the page its arrow opens (same period), the filter bar fits, the layout is 60/40.
// Run: node tests/design-v3/home-v3-40.mjs http://localhost:5271/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor();
const num = (s) => Number(String(s).replace(/[^0-9.]/g, '')); const near = (a, b2, tol = 1) => Math.abs(a - b2) <= tol;
const card = async (label) => { const c = p.locator('.stat', { has: p.locator('.lbl', { hasText: new RegExp(`^${label}$`) }) }); return { v: num(await c.locator('.vl b').innerText()), sub: await c.locator('.sb').innerText() }; };
const tile = async (label) => num(await p.locator('.tile, [class*=tile]', { hasText: label }).first().locator('.v, .value, b, strong').first().innerText().catch(() => ''));
await p.goto(`${base}#/?co=BTW`); await p.getByText('Decisions', { exact: true }).first().waitFor({ timeout: 30000 });
const y = new Date(); const first = `${y.getUTCFullYear()}-${String(y.getUTCMonth() + 1).padStart(2, '0')}-01`, today = y.toISOString().slice(0, 10);
await p.locator('.fbar label', { hasText: 'Period' }).locator('select').selectOption('custom'); await p.locator('.fbar label', { hasText: 'From' }).locator('input').fill(first); await p.locator('.fbar label', { hasText: 'From' }).locator('input').dispatchEvent('change'); await p.locator('.fbar label', { hasText: /^To/ }).locator('input').fill(today); await p.locator('.fbar label', { hasText: /^To/ }).locator('input').dispatchEvent('change'); await p.waitForTimeout(4000);
ok(await p.getByRole('heading', { name: /^(Money owed|Most sold|Purchase orders|Shipments|Expenses, sales and profit)$/ }).count() === 0, 'removed: money owed, most sold, the PO and shipment charts, expenses chart');
ok(JSON.stringify(await p.locator('.stat .lbl').allTextContents()) === JSON.stringify(['Issued POs', 'Trucks on the way', 'Transport expenses', 'Stock, incl. received', 'Warehouse expenses', 'Sales']), 'the six stats of the picture');
const H = { po: await card('Issued POs'), tr: await card('Trucks on the way'), tx: await card('Transport expenses'), st: await card('Stock, incl. received'), wx: await card('Warehouse expenses'), sa: await card('Sales') };
const profit = num(await p.locator('.profit .big').innerText()); const margin = num(await p.locator('.profit .rv').textContent());
const w = await p.evaluate(() => { const [l, r] = [...document.querySelector('.band').children]; return Math.round(100 * l.getBoundingClientRect().width / (l.getBoundingClientRect().width + r.getBoundingClientRect().width)); }); ok(w >= 58 && w <= 62, `60/40 (${w}%)`);
await p.screenshot({ path: `${out}/home40.png`, fullPage: true });
// the pages behind the arrows
await p.goto(`${base}#/pos?co=BTW`); await p.waitForTimeout(2500); const po = await p.evaluate(() => [...document.querySelectorAll('[class*=tile]')].map((t) => t.innerText)); const poOpen = po.filter((t) => /Not sent|Sent, waiting|Awaiting|Loading|On the road/.test(t)).reduce((a, t) => a + (Number((t.match(/\n(\d[\d,]*)/) ?? [0, '0'])[1].replace(/,/g, '')) || 0), 0); const road = Number((po.find((t) => /On the road/.test(t))?.match(/\n(\d[\d,]*)/) ?? [0, '0'])[1].replace(/,/g, ''));
ok(H.po.v === poOpen && new RegExp(`^${road} on the road`).test(H.po.sub), `Issued POs ${H.po.v} = open orders on Purchase orders (${poOpen}), ${road} on the road`);
await p.goto(`${base}#/warehouse-expenses?co=BTW`); await p.waitForTimeout(2500); const wx = num((await p.locator('[class*=tile]', { hasText: 'This month' }).first().innerText()).split('\n').find((l) => /USD/.test(l)));
ok(near(H.wx.v, wx, 1), `Warehouse expenses ${H.wx.v} = Warehouse expenses, this month (${wx})`);
await p.goto(`${base}#/sales?co=BTW`); await p.waitForTimeout(2000); await p.getByRole('button', { name: 'Month', exact: true }).click().catch(() => {}); await p.waitForTimeout(1500); const sold = num((await p.locator('[class*=tile]', { hasText: /^Sold/ }).first().innerText()).split('\n').find((l) => /USD/.test(l)));
ok(near(H.sa.v, sold, 1), `Sales ${H.sa.v} = Sales, this month (${sold})`);
await p.goto(`${base}#/stock?co=BTW`); await p.waitForTimeout(2500); const cases = num((await p.locator('[class*=tile]', { hasText: 'Cases on hand' }).first().innerText()).split('\n').find((l) => /^\d/.test(l.trim())));
ok(H.st.v === cases, `Stock ${H.st.v} = Stock, cases on hand (${cases})`);
await p.goto(`${base}#/transport-costs?co=BTW&tab=expenses&period=${first.slice(0, 7)}`); await p.waitForTimeout(3000); const tx = num((await p.locator('main').innerText()).match(/lines · USD ([\d,.]+)/)?.[1] ?? '');
ok(near(H.tx.v, tx, 2), `Transport expenses ${H.tx.v} = Transport costs, costs of trucks loaded this month (${tx})`);
await p.goto(`${base}#/management/perf?p=custom&from=${first}&to=${today}&co=BTW`); await p.waitForTimeout(3500); const pp = num(await p.locator('.kpi', { has: p.locator('.lbl', { hasText: /^Profit$/ }) }).first().locator('.val').innerText());
ok(near(profit, pp, 1), `Profit ${profit} (${margin}% of sales) = Reports, Performance (${pp})`);
await p.goto(`${base}#/shipments?co=BTW`); await p.waitForTimeout(2500); ok(H.tr.v >= 0 && /arrive today/.test(H.tr.sub), `Trucks on the way ${H.tr.v} · ${H.tr.sub}`);
await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`${base}#/?co=BTW`); await p.waitForTimeout(3500); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: nothing sideways'); await p.screenshot({ path: `${out}/home40-phone.png`, fullPage: true });
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
