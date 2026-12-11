// V3-56 (GP-1): pickers inside dialogs are never cut off: the route form's "Add a stop" list and the PO form's product
// list sit on top (elementFromPoint at each visible option's centre is the option) and inside the viewport.
// Run: node tests/design-v3/pickers-in-dialogs.mjs http://localhost:5323/ <outDir> [tag] (demo build)
import { chromium } from 'playwright';
const [base, out = '.', tag = 'after'] = process.argv.slice(2); let fails = 0; const ok = (c, m, x) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => ok(false, e.message));
await p.goto(base); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Sign in to the web as Michael' }).first().click(); await p.locator('aside nav a').first().waitFor();
const onTop = (name) => p.evaluate(() => {
  const inp = document.activeElement; const list = document.getElementById(inp?.getAttribute('aria-controls') ?? '');
  if (!list) return null;
  const lb = list.getBoundingClientRect();
  return [...list.querySelectorAll('[role=option]')].filter((o) => { const r = o.getBoundingClientRect(); return r.bottom > lb.top + 2 && r.top < lb.bottom - 2; }).map((o) => {
    const r = o.getBoundingClientRect(); const x = r.left + r.width / 2, y = Math.max(r.top, lb.top) + Math.min(r.height, lb.bottom - Math.max(r.top, lb.top)) / 2; const hit = document.elementFromPoint(x, y);
    return { t: o.textContent.trim().slice(0, 30), inside: r.left >= 0 && r.right <= innerWidth && lb.bottom <= innerHeight && lb.top >= 0, top: !!hit && (hit === o || o.contains(hit)) };
  });
});
const check = async (name) => { const r = await onTop(name); ok(r && r.length > 0 && r.every((o) => o.top && o.inside), `${name}: the list is on top and inside the screen (${r?.length ?? 0} options seen)`, r?.filter((o) => !o.top || !o.inside)); await p.screenshot({ path: `${out}/${tag}-${name.replace(/\W+/g, '-').toLowerCase()}.png` }); };
for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  await p.setViewportSize(size); const s = `${size.width}`;
  // route form: Add a stop
  await p.goto(`${base}#/master`); await p.waitForTimeout(1200); await p.getByRole('tab', { name: 'Routes & checkpoints' }).first().click(); await p.waitForTimeout(700);
  await p.getByRole('button', { name: /^Add route/ }).first().click(); await p.waitForTimeout(500);
  const from = p.locator('dialog[open]').getByRole('combobox', { name: 'From' }); await from.click(); await p.waitForTimeout(300);
  await check(`route from ${s}`);
  await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  const to = p.locator('dialog[open]').getByRole('combobox', { name: 'To' }); await to.click(); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  const stop = p.locator('dialog[open]').getByRole('combobox', { name: 'Add a stop' });
  if (await stop.count()) { await stop.scrollIntoViewIfNeeded(); await stop.click(); await p.waitForTimeout(300); await check(`route stop ${s}`); }
  else ok(false, `route stop ${s}: no stop picker`);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // PO form: a product line
  await p.goto(`${base}#/pos`); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: /Create purchase order/ }).first().click(); await p.waitForTimeout(400);
  const btw = p.getByText('BTW Global Distributors Ltd').locator('visible=true').first(); if (await btw.count()) { await btw.click(); await p.waitForTimeout(900); }
  const dp = p.locator('dialog[open]');
  if (!(await dp.locator('[placeholder="Choose a product"]').count())) {
    const sel = dp.locator('label.field', { hasText: 'Supplier' }).locator('select');
    if (await sel.count()) { const v = await sel.locator('option:not([disabled])').first().getAttribute('value'); if (v) await sel.selectOption(v); }
    await p.waitForTimeout(200); const add = dp.getByRole('button', { name: 'Add truck' }); if (await add.isEnabled().catch(() => false)) await add.click(); await p.waitForTimeout(300);
  }
  const prod = dp.locator('[placeholder="Choose a product"]').last();
  if (await prod.count()) { await prod.scrollIntoViewIfNeeded(); await prod.click(); await p.waitForTimeout(300); await check(`po product ${s}`); }
  else ok(false, `po product ${s}: no product picker found`);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
}
console.log(fails ? `${fails} failed` : 'all passed'); await b.close(); process.exit(fails ? 1 : 0);
