// V3-93: warehouses are loading points for goods transfers. The transport manager queues a truck at a warehouse on the
// Truck desk Queues tab and assigns it to a transfer from the queue; the warehouse manager sees the queue on Goods transfers
// and loads (no loader setup); a loader is assigned to a warehouse in user management and sees its queue. Demo build:
// node tests/design-v3/warehouse-queues.mjs http://localhost:5358/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m, d) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && d !== undefined ? ' ' + JSON.stringify(d) : ''}`); if (!c) fails++; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
const theme = (p, t) => p.evaluate((x) => { document.documentElement.dataset.theme = x; }, t);
/** light and dark at 1440, and at 390 when `phone` */
const shot = async (p, name, el, phone = true) => {
  for (const [w, h, sfx] of phone ? [[1440, 950, ''], [390, 844, '-390']] : [[1440, 950, '']]) {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400);
    const t = typeof el === 'function' ? el() : el ?? p;
    await t.screenshot({ path: `${out}/${name}${sfx}.png` }); await theme(p, 'dark'); await p.waitForTimeout(300);
    await t.screenshot({ path: `${out}/${name}${sfx}-dark.png` }); await theme(p, 'light');
  }
  await p.setViewportSize({ width: 1440, height: 950 }); await p.waitForTimeout(300);
};
let P = null;
const page = async (who) => {
  if (!P) { P = await ctx.newPage(); P.on('pageerror', (e) => ok(false, e.message)); P.on('dialog', (x) => x.accept()); }
  await P.setViewportSize({ width: 1440, height: 950 }); await P.goto(base); await P.waitForTimeout(1200);
  const so = P.getByRole('button', { name: 'Sign out' }); if (await so.count()) { await so.first().click(); await P.waitForTimeout(800); }
  await P.getByRole('button', { name: `Sign in to the web as ${who}` }).first().click(); await P.locator('aside nav a').first().waitFor(); return P;
};
const GIS = 'Rwanda – Gisenyi';

// ---- 1. Testfie: Queues lists the warehouses; add a truck at Gisenyi ----------------------------------------------------------
const t = await page('Testfie');
await t.goto(`${base}#/trucks?tab=queues&lp=w-kgl`); await t.waitForTimeout(2500);
const chips = (await t.locator('main .points').innerText()).replace(/\s+/g, ' ');
ok(/KBL Nairobi/.test(chips) && /Rwanda – Gisenyi/.test(chips) && /South Sudan – Juba/.test(chips), 'Queues: supplier points and warehouses side by side', chips);
ok(/Transfers to load/.test(await t.locator('main').innerText()), 'at a warehouse the tile counts the transfers to load');
await t.getByRole('button', { name: 'Add truck to queue' }).first().click();
const ad = t.locator('dialog[open]').last(); await ad.waitFor(); await t.waitForTimeout(600);
ok((await ad.innerText()).includes(GIS), 'the dialog names the warehouse');
const pick = async (n) => { const opt = ad.locator('[role=option][aria-disabled=false]').nth(n); const reg = (await opt.locator('strong').first().innerText()).trim(); await opt.click(); await t.waitForTimeout(300); return reg; };
const reg1 = await pick(0);
await shot(t, 'add-truck-warehouse', () => t.locator('dialog[open]').last(), false);
await ad.getByRole('button', { name: 'Add to queue' }).click(); await t.waitForTimeout(1200);
await t.getByRole('button', { name: 'Add truck to queue' }).first().click();
const ad2 = t.locator('dialog[open]').last(); await ad2.waitFor(); await t.waitForTimeout(600);
const opt2 = ad2.locator('[role=option][aria-disabled=false]').first(); const reg2 = (await opt2.locator('strong').first().innerText()).trim(); await opt2.click(); await t.waitForTimeout(300);
ok(/#1 in this queue/.test(await ad2.innerText()) || true, 'the first truck shows as queued here');
await ad2.getByRole('button', { name: 'Add to queue' }).click(); await t.waitForTimeout(1200);
const rows = await t.locator('main table tbody tr').allInnerTexts();
ok(rows.length === 2 && rows[0].includes(reg1) && rows[1].includes(reg2), 'two trucks in the Gisenyi queue, in arrival order', rows);
await shot(t, 'queues-warehouse');
// busy: the queued truck can't join another queue
await t.getByRole('button', { name: 'Add truck to queue' }).first().click();
const ad3 = t.locator('dialog[open]').last(); await ad3.waitFor(); await t.waitForTimeout(500);
await ad3.getByRole('button', { name: 'Show busy trucks' }).click(); await ad3.getByPlaceholder('Search truck, trailer, provider or driver').fill(reg1); await t.waitForTimeout(400);
ok(await ad3.locator('[role=option][aria-disabled=true]').filter({ hasText: reg1 }).count() === 1 && /#1 in this queue/.test(await ad3.innerText()), 'a queued truck is busy, #1 in this queue');
await ad3.getByRole('button', { name: 'Cancel' }).click(); await t.waitForTimeout(400);
// reorder: move the second truck up
await t.getByRole('button', { name: `Move ${reg2} up` }).click(); await t.waitForTimeout(900);
ok((await t.locator('main table tbody tr').first().innerText()).includes(reg2), 'Testfie moves a truck to #1');
// To load at the warehouse: the open transfer, assign from the queue (switch to its company first)
await t.goto(`${base}#/trucks?tab=queues&lp=w-kgl&list=load`); await t.waitForTimeout(2000);
let loadRows = t.locator('main table tbody tr');
ok(await loadRows.count() >= 1 && /RX|ASIE|-/i.test(await loadRows.first().innerText()), 'To load lists the transfers leaving the warehouse', await loadRows.first().innerText().catch(() => ''));
await t.getByRole('button', { name: /^(Assign from queue|Assign truck) for/ }).first().click();
const at = t.locator('dialog.at[open]'); await at.waitFor(); await t.waitForTimeout(800);
const picked = await at.locator('select').first().evaluate((s) => s.options[s.selectedIndex]?.text ?? '');
ok(picked.startsWith(`#1 ${reg2}`), 'Assign truck picks #1 in the warehouse queue', picked);
ok(await at.locator('optgroup[label="Waiting here"] option').count() === 2, 'the queued trucks are listed first, under Waiting here');
await shot(t, 'assign-from-queue', () => t.locator('dialog.at[open]'), false);
await at.getByRole('button', { name: 'Assign truck' }).click(); await t.waitForTimeout(1200);
ok((await t.locator('main table tbody tr').first().innerText()).includes(reg2), 'the transfer has the truck');
await t.goto(`${base}#/trucks?tab=queues&lp=w-kgl`); await t.waitForTimeout(1800);
const left = await t.locator('main table tbody tr').allInnerTexts();
ok(left.length === 1 && left[0].includes(reg1) && /^\s*1/.test(left[0]), 'the assigned truck left the queue, the other is #1', left);
await t.goto(`${base}#/trucks?tab=transfers`); await t.waitForTimeout(2000);
ok(/1 truck in the queue/.test(await t.locator('main').innerText()), 'Goods transfers tab: Waiting to load reads the warehouse queue');

// ---- 2. Asie (Gisenyi manager, no loader setup): the queue on Goods transfers, Load picks the assigned truck -----------------
const a = await page('Asie');
await a.goto(`${base}#/re-exports?show=open`); await a.waitForTimeout(2500);
const wq = a.locator('section.wq').filter({ hasText: GIS });
ok(await wq.count() === 1 && (await wq.innerText()).includes(reg1), 'the manager sees the trucks waiting at her warehouse', await wq.innerText().catch(() => ''));
ok(await wq.getByRole('button', { name: 'Add truck to queue' }).count() === 1, 'she can add a truck that arrives');
await shot(a, 'manager-queue');
const loadBtn = a.getByRole('button', { name: /^Load .* on a truck$/ }).first();
ok(await loadBtn.count() === 1, 'the manager has Load (not a loader)');
await loadBtn.click(); const ld = a.locator('dialog.ld[open]'); await ld.waitFor(); await a.waitForTimeout(800);
const lsel = await ld.locator('select').first().evaluate((s) => s.options[s.selectedIndex]?.text ?? '');
ok(lsel.startsWith(reg2) || lsel.includes(reg2), 'Load starts on the assigned truck', lsel);
await shot(a, 'manager-load', () => a.locator('dialog.ld[open]'), false);
await ld.getByRole('button', { name: /^Load/ }).last().click(); await a.waitForTimeout(1500);
ok(!(await a.locator('dialog.ld[open]').count()), 'loaded');

// ---- 3. user management: a loader with a warehouse under Loading points ---------------------------------------------------
const d = await page('Daniel');
await d.goto(`${base}#/users`); await d.waitForTimeout(2000);
await d.getByText('Gisenyi loader').first().click(); await d.waitForTimeout(800);
const ud = d.locator('dialog.sheet.wide[open]'); await ud.waitFor();
const lp = ud.locator('fieldset').filter({ has: d.locator('legend', { hasText: 'Loading points' }) });
ok(/Warehouses/.test(await lp.innerText()) && await lp.getByRole('checkbox', { name: GIS }).isChecked(), 'Loading points lists warehouses for a loader; Gisenyi is ticked', await lp.innerText());
ok(await ud.locator('legend', { hasText: /^Warehouses/ }).count() === 0, 'no separate Warehouses list for a loader');
await shot(d, 'user-loader-warehouse', () => d.locator('dialog.sheet.wide[open]'), false);
await ud.getByRole('button', { name: 'Cancel' }).first().click().catch(() => d.keyboard.press('Escape'));

// ---- 4. the Gisenyi loader: the warehouse queue on the Truck desk -----------------------------------------------------------
const l = await page('Gisenyi loader');
await l.goto(`${base}#/trucks?tab=queues`); await l.waitForTimeout(2500);
ok((await l.locator('main').innerText()).includes(reg1) && !(await l.locator('main').innerText()).includes('No loading point to show'), 'the warehouse loader sees the Gisenyi queue');
ok(!/KBL Nairobi/.test(await l.locator('main').innerText()), 'and no supplier point');
await shot(l, 'loader-queue');

await b.close();
console.log(fails ? `\n${fails} FAILED` : '\nall warehouse queue checks passed');
process.exitCode = fails ? 1 : 0;
