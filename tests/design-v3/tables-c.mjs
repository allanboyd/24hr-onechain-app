// V3-43 (tables C): screenshots of the small tables moved onto DataTable (costs, queues, PO form, PO page, shipment,
// master data routes, page kit), light and dark. Read only: forms are opened, typed in and cancelled, nothing is saved.
// node tests/design-v3/tables-c.mjs <out dir> <label: before|after> [base] [user]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/tables-c', label = 'shot', base = 'http://localhost:5276/', user = 'michael'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 950 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(base); await p.waitForTimeout(1500);
await p.locator('input:not([type=password])').first().fill(user); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
await p.locator('aside nav a').first().waitFor({ timeout: 20000 });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const go = async (hash) => { await p.goto(`${base}#${hash}`); await p.waitForTimeout(2500); };
const theme = async (t) => { await p.evaluate((x) => document.documentElement.setAttribute('data-theme', x), t); await p.waitForTimeout(300); };
async function shot(name, loc) {
  for (const t of ['light', 'dark']) {
    await theme(t);
    try { await loc.scrollIntoViewIfNeeded(); await loc.screenshot({ path: `${out}/${name}-${label}-${t}.png` }); console.log('ok', name, t); }
    catch (e) { console.log('FAIL', name, t, e.message.split('\n')[0]); }
  }
  await theme('light');
}
const run = async (name, fn) => { if (only && !only.includes(name)) return; try { await fn(); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); } };

await run('trips-provider', async () => {
  await go('/transport-costs?tab=trips'); const d = p.locator('details.prov'); await d.locator('summary').click(); await p.waitForTimeout(400); await shot('trips-provider', d);
});
await run('trip-drawer', async () => {
  await go('/transport-costs?tab=trips'); await p.locator('main table tbody tr').first().click(); await p.waitForTimeout(1500);
  const dr = p.locator('.drawer, [role=dialog]').filter({ hasText: 'Transport statement' }).last(); await shot('trip-drawer', dr);
});
await run('expenses', async () => { await go('/transport-costs?tab=expenses'); await shot('expenses', p.locator('main')); });
await run('queues', async () => {
  await go('/trucks?tab=queues&lp=s-kbl'); await shot('queue-waiting', p.locator('.qwrap'));
  await p.getByRole('tab', { name: /To load/ }).click(); await p.waitForTimeout(800); await shot('queue-load', p.locator('.qwrap'));
  const rec = p.getByRole('button', { name: 'Record loading' }).first();
  if (await rec.count()) {
    await rec.click(); await p.waitForTimeout(800); const dl = p.locator('dialog.sheet[open]');
    const inp = dl.locator('input[type=number]').first(); await inp.fill('123'); await p.waitForTimeout(200); await inp.press('End'); await inp.type('4');
    console.log('record loading typed:', await inp.inputValue(), '| focused still:', await inp.evaluate((e) => e === document.activeElement));
    await shot('record-loading', dl); await dl.getByRole('button', { name: 'Cancel' }).last().click();
  } else console.log('no Record loading button');
});
await run('po-form', async () => {
  await go('/pos?co=BTW'); await p.getByRole('button', { name: 'Create purchase order' }).first().click(); await p.waitForTimeout(800);
  { const o = p.locator('button.opt').filter({ hasText: 'BTW' }); if (await o.count()) { await o.first().click(); await p.waitForTimeout(1500); } }
  const m = p.locator('dialog.pofm[open]'); await m.waitFor({ timeout: 10000 });
  await shot('po-form-empty', m.locator('.lines-col'));
  await m.getByRole('button', { name: /Add (the first )?truck/ }).first().click(); await p.waitForTimeout(400);
  await m.getByRole('button', { name: 'Add truck' }).first().click(); await p.waitForTimeout(400);
  await m.getByRole('button', { name: /Add brand to truck 1/ }).first().click(); await p.waitForTimeout(400);
  const q = m.locator('input.qty'); await q.first().click(); await p.keyboard.type('1200'); await p.keyboard.press('Tab');
  const focus1 = await p.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
  await q.nth(1).click(); await p.keyboard.type('300');
  const still = await q.nth(1).evaluate((e) => e === document.activeElement);
  await q.nth(2).fill('900');
  console.log('po form qty:', await q.first().inputValue(), await q.nth(1).inputValue(), await q.nth(2).inputValue(), '| tab from qty 1 goes to:', focus1, '| focus kept while typing:', still);
  console.log('po form sum:', (await m.locator('.sum').innerText()).replace(/\s+/g, ' '));
  await shot('po-form-lines', m.locator('.lines-col'));
  await m.getByRole('button', { name: 'Remove line' }).nth(1).click(); await p.waitForTimeout(300);
  console.log('after remove line 2, qty:', await q.count(), await q.first().inputValue(), await q.nth(1).inputValue());
  await m.getByRole('button', { name: 'Cancel' }).first().click(); await p.waitForTimeout(500);
});
let poHash = '';
await run('po-view', async () => {
  await go('/pos'); await p.locator('main table tbody tr').first().click(); await p.waitForTimeout(2500); poHash = p.url().split('#')[1];
  console.log('po page', poHash);
  await shot('po-letter', p.locator('article.letter table, article.letter .dt').first());
  const sm = p.locator('section.supplier-money'); if (await sm.count()) await shot('supplier-money', sm);
  const v = p.getByRole('button', { name: /Compare|versions/i }); void v;
  const side = p.locator('.cmp'); if (await side.count()) await shot('po-compare', side);
  const edit = p.getByRole('button', { name: 'Edit trucks and goods' });
  if (await edit.count()) {
    await edit.click(); await p.waitForTimeout(2000); const m = p.locator('dialog.pofm[open]');
    await shot('po-form-edit', m.locator('.lines-col'));
    await m.getByRole('button', { name: 'Cancel' }).first().click(); await p.waitForTimeout(400);
  } else console.log('no Edit trucks and goods');
});
await run('shipment', async () => {
  await go('/shipments'); await p.getByRole('button', { name: 'List', exact: true }).click(); await p.waitForTimeout(1200); await p.locator('main table tbody tr').first().click(); await p.waitForTimeout(2500);
  await shot('shipment-recon', p.locator('section.card').filter({ hasText: 'Quantity reconciliation' }));
});
await run('master-routes', async () => {
  await go('/master'); await p.getByRole('tab', { name: 'Routes & checkpoints' }).click(); await p.waitForTimeout(1200);
  await shot('master-timings', p.locator('.timings'));
});
await run('page-kit', async () => { await go('/dev/page-kit'); await shot('page-kit', p.locator('main')); });
await b.close();
