// V3-56 (GP-1 GP-2): Add goods: the supplier list is never cut off by the form (every option inside the viewport and on
// top: elementFromPoint at its centre is the option), and a new category and brand added through the search selects are
// saved and shown in the goods table. Run: node tests/design-v3/goods-pickers.mjs http://localhost:5323/ <outDir> [tag] (demo build)
import { chromium } from 'playwright';
const [base, out = '.', tag = 'after'] = process.argv.slice(2); let fails = 0; const ok = (c, m, x) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor();
const openAdd = async () => {
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.goto(`${base}#/master`); await p.waitForTimeout(1200); await p.getByRole('tab', { name: 'Goods' }).first().click(); await p.waitForTimeout(700);
  await p.getByRole('button', { name: 'Add goods' }).first().click(); await p.waitForTimeout(500);
};
// the demo has 4 suppliers; the human's list has 6: add two (the same as on the server)
await p.goto(`${base}#/master`); await p.waitForTimeout(1200);
for (const [code, city, country] of [['EAB', 'Arusha', 'Tanzania'], ['BRL', 'Kigali', 'Rwanda']]) {
  await p.getByRole('tab', { name: 'Suppliers' }).first().click(); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Add supplier' }).first().click(); await p.waitForTimeout(400);
  const d = p.locator('dialog[open]');
  await d.getByLabel('Code').fill(code); await d.getByLabel('Name', { exact: true }).fill(`${code} Export Section`);
  await d.locator('#sd-emails').fill(`export@${code.toLowerCase()}.example`); await d.locator('#sd-emails').press('Enter');
  await d.getByLabel('City').fill(city); await d.getByLabel('Country').fill(country);
  await d.getByRole('button', { name: 'Add supplier' }).click(); await p.waitForTimeout(600);
  ok(await p.locator('dialog[open]').count() === 0, `supplier ${code} added for the check`);
}
async function supplierList(size) {
  await p.setViewportSize(size); await openAdd();
  const dlg = p.locator('dialog[open]');
  await dlg.getByRole('combobox', { name: 'Supplier' }).click(); await p.waitForTimeout(400);
  const r = await p.evaluate(() => {
    const inp = document.querySelector('dialog[open] [role=combobox]'); const list = document.getElementById(inp.getAttribute('aria-controls'));
    const opts = [...(list?.querySelectorAll('[role=option]:not([aria-disabled=true])') ?? [])];
    return opts.map((o) => { const b = o.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2; const hit = document.elementFromPoint(x, y);
      return { text: o.textContent.trim(), inside: b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth, top: !!hit && hit.closest('[role=option]') === o }; });
  });
  const name = `${size.width}x${size.height}`;
  ok(r.length === 6, `${name}: 6 suppliers in the list (${r.length})`, r.map((o) => o.text));
  ok(r.length > 0 && r.every((o) => o.inside), `${name}: every supplier inside the viewport`, r.filter((o) => !o.inside).map((o) => o.text));
  ok(r.length > 0 && r.every((o) => o.top), `${name}: every supplier on top, not under the grid or clipped`, r.filter((o) => !o.top).map((o) => o.text));
  await p.screenshot({ path: `${out}/${tag}-suppliers-${name}.png` });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(200);
  await p.screenshot({ path: `${out}/${tag}-suppliers-${name}-dark.png` });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}
await supplierList({ width: 1440, height: 900 });
await supplierList({ width: 390, height: 844 });

// a new category and a new brand through the selects, saved and shown in the table
await p.setViewportSize({ width: 1440, height: 900 }); await openAdd();
const dlg = p.locator('dialog[open]');
try {
  const sup = dlg.getByRole('combobox', { name: 'Supplier' }); await sup.click(); await sup.fill('KBL'); await p.waitForTimeout(200); await p.keyboard.press('Enter');
  const cat = dlg.getByRole('combobox', { name: 'Category, row 1' }); await cat.click({ timeout: 3000 }); await cat.fill('Cider'); await p.waitForTimeout(300);
  const addCat = p.getByRole('option', { name: 'Add “Cider”' }); ok(await addCat.isVisible(), 'category: "Add “Cider”" offered');
  await p.screenshot({ path: `${out}/${tag}-category-add.png` });
  await addCat.click(); await p.waitForTimeout(200);
  ok(await cat.inputValue() === 'Cider', 'category: Cider chosen', await cat.inputValue());
  const br = dlg.getByRole('combobox', { name: 'Brand, row 1' }); await br.click(); await br.fill('tusker'); await p.waitForTimeout(300);
  const existing = await p.getByRole('listbox', { name: 'Brands' }).getByRole('option').allInnerTexts(); ok(existing.some((t) => /^Tusker/i.test(t)), 'brand: typing filters the existing brands', existing);
  await p.screenshot({ path: `${out}/${tag}-brand-filter.png` });
  await br.fill('Tusker Lite QA'); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${tag}-brand-add.png` });
  const opts = await p.getByRole('listbox', { name: 'Brands' }).getByRole('option').allInnerTexts(); ok(opts.at(-1)?.trim() === 'Add “Tusker Lite QA”', 'brand: the add option is last', opts);
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(50); // wraps from the first to the last (the add option)
  await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok(await br.inputValue() === 'Tusker Lite QA', 'brand: added with the keyboard', await br.inputValue());
  await dlg.getByLabel('Size, row 1', { exact: true }).fill('500');
  await dlg.getByLabel('Units per case, row 1').fill('24');
  await dlg.getByRole('button', { name: /^Add 1 goods item/ }).click(); await p.waitForTimeout(800);
  ok(await p.locator('dialog[open]').count() === 0, 'the goods are saved');
  await p.getByRole('searchbox', { name: 'Search products' }).fill('Tusker Lite QA'); await p.waitForTimeout(600);
  const rows = await p.locator('.dt-table tbody tr').allInnerTexts();
  ok(rows.length === 1 && /Cider/.test(rows[0]) && /Tusker Lite QA/.test(rows[0]), 'the table shows the new brand under the new category', rows);
  await p.screenshot({ path: `${out}/${tag}-table.png` });
  await p.getByRole('searchbox', { name: 'Search products' }).fill(''); await p.waitForTimeout(400);
  // the category is in the list next time, the single form shows it too
  await p.getByRole('button', { name: 'Add goods' }).first().click(); await p.waitForTimeout(400);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100); // the supplier list opens first; Esc closes only the list
  ok(await p.locator('dialog[open]').count() === 1, 'Esc in an open list closes the list, not the form');
  const cat2 = p.locator('dialog[open]').getByRole('combobox', { name: 'Category, row 1' }); await cat2.click(); await p.waitForTimeout(300);
  const cats = await p.getByRole('listbox', { name: 'Categories' }).getByRole('option').allInnerTexts(); ok(cats.map((t) => t.trim()).join('|') === 'Spirits|Beer|Wine|RTD & other|Cider', 'the new category is listed after the four', cats);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.getByRole('searchbox', { name: 'Search products' }).fill('Tusker Lite QA'); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /^Edit / }).first().click(); await p.waitForTimeout(400);
  const one = p.locator('dialog[open]');
  ok(await one.getByRole('combobox', { name: 'Category' }).inputValue() === 'Cider' && await one.getByRole('combobox', { name: 'Brand' }).inputValue() === 'Tusker Lite QA', 'the single goods form shows the category and brand');
  await one.getByRole('combobox', { name: 'Brand' }).click(); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${tag}-single-form.png` });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(200); await p.screenshot({ path: `${out}/${tag}-single-form-dark.png` });
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // paste from Excel into the Category cell: the lines become rows, the category and brand text set the values
  await openAdd(); await p.keyboard.press('Escape');
  await p.evaluate(() => { const el = document.querySelector('dialog[open] [aria-label="Category, row 1"]'); const dt = new DataTransfer(); dt.setData('text/plain', 'cider\tStrongbow QA\t330 ml\t24\nBeer\tTusker Lite QA\t500\t12\nSoft drinks\tKrest QA\t300\t24\n'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.waitForTimeout(300);
  const d2 = p.locator('dialog[open]'); const val = (n) => d2.getByRole('combobox', { name: n }).inputValue();
  const got = [await val('Category, row 1'), await val('Brand, row 1'), await val('Category, row 2'), await val('Brand, row 2'), await val('Category, row 3'), await val('Brand, row 3')];
  ok(got.join('|') === 'Cider|Strongbow QA|Beer|Tusker Lite QA|Soft drinks|Krest QA', 'paste from Excel: category and brand text set the values, a new category kept', got);
  ok(await d2.getByLabel('Units per case, row 2').inputValue() === '12', 'paste from Excel: the other columns too');
  await p.screenshot({ path: `${out}/${tag}-paste.png` });
} catch (e) { ok(false, `add a category and a brand: ${e.message.split('\n').slice(0, 4).join(' ')}`); await p.screenshot({ path: `${out}/${tag}-fail.png` }); }
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
