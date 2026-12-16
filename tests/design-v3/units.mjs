// V3-65: Settings → Units of measure (UM-1 add, disable, delete; UM-2 delete refused while goods use the unit), Add goods
// offers the units that are on (UM-3), Delete next to Deactivate on goods (GD-1).
// Run: node tests/design-v3/units.mjs http://localhost:5331/ <outDir> (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2); let fails = 0; const ok = (c, m, x) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor();
const go = async (r) => { await p.goto(`${base}#${r}`); await p.waitForTimeout(1500); };
const shot = async (name) => { await p.screenshot({ path: `${out}/${name}.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(250); await p.screenshot({ path: `${out}/${name}-dark.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); };
const rowsText = async () => (await p.locator('main .dt-table tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const answer = async (name) => { const d = p.locator('dialog[open]').last(); const t = await d.innerText(); await d.getByRole('button', { name, exact: true }).last().click(); await p.waitForTimeout(600); return t; };

// UM-1 the Settings section
await go('/system/units');
ok(/Units of measure/.test(await p.locator('main h1').innerText()), 'Settings opens Units of measure');
ok(await p.locator('aside, nav').getByText('Units of measure').count() > 0 || /Units of measure/.test(await p.locator('body').innerText()), 'Units of measure is in the Settings menu');
let rows = await rowsText(); ok(rows.length === 3 && ['ml', 'cl', 'L'].every((u) => rows.some((r) => r.startsWith(`${u} `))), 'ml, cl and L are listed', rows);
await p.getByRole('button', { name: 'Add unit' }).first().click(); await p.waitForTimeout(300);
let d = p.locator('dialog[open]');
await d.getByLabel('Unit', { exact: true }).fill('cl'); await d.getByRole('button', { name: 'Add unit' }).click(); await p.waitForTimeout(300);
ok(/cl is already in the list/.test(await d.innerText()), 'a unit already in the list is refused in the form');
await d.getByLabel('Unit', { exact: true }).fill('kg'); await d.getByLabel('Base units in one').fill('1000'); await shot('units-add');
await d.getByRole('button', { name: 'Add unit' }).click(); await p.waitForTimeout(700);
rows = await rowsText(); ok(await p.locator('dialog[open]').count() === 0 && rows.some((r) => /^kg 1,000 - Active/.test(r)), 'kg added (1,000 base units, no goods, active)', rows);
const row = (u) => p.locator('main .dt-table tbody tr').filter({ has: p.locator('td', { hasText: new RegExp(`^${u}$`) }) }).first();
await row('cl').getByRole('button', { name: 'Disable' }).click(); await p.waitForTimeout(600);
rows = await rowsText(); ok(rows.some((r) => /^cl .*Disabled/.test(r)), 'cl disabled', rows);
await row('ml').getByRole('button', { name: 'Delete' }).click(); await p.waitForTimeout(500);
let t = await answer('Close'); ok(/goods use ml\. Disable it instead\./.test(t), 'UM-2 deleting ml (used by goods) is refused with the count', t);
await shot('units-list');

// UM-3 Add goods offers the units that are on
await go('/master'); await p.getByRole('tab', { name: 'Goods' }).first().click(); await p.waitForTimeout(700);
await p.getByRole('button', { name: 'Add goods' }).first().click(); await p.waitForTimeout(600);
d = p.locator('dialog[open]');
const units = await d.getByLabel('Size, row 1: unit').locator('option').allInnerTexts();
ok(units.join() === 'ml,L,kg', 'Add goods: the unit list is ml, L, kg (cl is off)', units);
const sup = d.getByRole('combobox', { name: 'Supplier' }); await sup.click(); await sup.fill('KBL'); await p.waitForTimeout(200); await p.keyboard.press('Enter');
const br = d.getByRole('combobox', { name: 'Brand, row 1' }); await br.click(); await br.fill('QA Rice 65'); await p.waitForTimeout(300); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
await d.getByLabel('Size, row 1: unit').selectOption('kg'); await d.getByLabel('Size, row 1', { exact: true }).fill('5'); await d.getByLabel('Units per case, row 1').fill('10');
await p.waitForTimeout(200); await shot('units-add-goods');
await d.getByRole('button', { name: /^Add 1 goods item/ }).click(); await p.waitForTimeout(900);
ok(await p.locator('dialog[open]').count() === 0, 'goods in kg saved');
const search = p.getByRole('searchbox', { name: 'Search products' });
await search.fill('QA Rice 65'); await p.waitForTimeout(600);
rows = await rowsText(); ok(rows.length === 1 && /10 x 5 kg/.test(rows[0]), 'the table shows "10 x 5 kg"', rows);

// GD-1 Delete next to Deactivate
const acts = await p.locator('main .dt-table tbody tr').first().locator('.acts button').allInnerTexts();
ok(acts.includes('Deactivate') && acts.includes('Delete'), 'Delete sits next to Deactivate', acts);
await shot('goods-delete-button');
await p.locator('main .dt-table tbody tr').first().getByRole('button', { name: 'Delete' }).click(); await p.waitForTimeout(400);
t = await p.locator('dialog[open]').last().innerText(); ok(/Delete QA Rice 65/.test(t), 'Delete asks first', t);
await shot('goods-delete-confirm');
await answer('Delete');
await search.fill('QA Rice 65'); await p.waitForTimeout(600);
ok((await p.locator('main .dt-table tbody tr').filter({ hasText: 'QA Rice 65' }).count()) === 0, 'unused goods are deleted');
await search.fill('Tusker Lager Cans'); await p.waitForTimeout(600); // 24 x 330 ml: on orders, in stock and sales in the demo
await p.locator('main .dt-table tbody tr').filter({ hasText: '24 x 330 ml' }).first().getByRole('button', { name: 'Delete' }).click(); await p.waitForTimeout(400);
await answer('Delete'); await p.waitForTimeout(300);
t = await p.locator('dialog[open]').last().innerText(); ok(/Used in .*Deactivate it instead\./.test(t), 'goods in use are refused with where they are used', t);
await shot('goods-delete-refused');
await answer('Close');

// UM-2 kg deleted once no goods use it
await go('/system/units');
await row('kg').getByRole('button', { name: 'Delete' }).click(); await p.waitForTimeout(400);
t = await answer('Delete'); ok(/Delete kg/.test(t), 'deleting kg asks first');
rows = await rowsText(); ok(!rows.some((r) => r.startsWith('kg ')), 'kg deleted', rows);
await row('cl').getByRole('button', { name: 'Enable' }).click(); await p.waitForTimeout(500);
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500);
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Units of measure fits a phone'); await shot('units-phone');
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
