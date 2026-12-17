// V3-43: screenshots of the small tables on dashboards, management reports, drawers and dialogs (before / after moving them
// onto DataTable plain). Run: node tests/design-v3/tables-dash-mgmt.mjs http://localhost:5276 <outDir> [only]
import { chromium } from 'playwright';
const [base = 'http://localhost:5276', out = '/tmp', only = ''] = process.argv.slice(2);
const click = (sel) => async (p) => { await p.locator(sel).first().click(); await p.waitForTimeout(900); };
const T = [
  { name: 'purchasing-order', path: '/', th: 'Order by', user: 'kabonge' },
  { name: 'purchasing-open', path: '/dashboards/purchasing', th: 'Waiting' },
  { name: 'fees-payments', path: '/dashboards/fees', th: 'Paid of agreed' },
  { name: 'fleet-delayed', path: '/dashboards/fleet', th: 'Days late' },
  { name: 'fleet-issues', path: '/dashboards/fleet', th: 'What · where' },
  { name: 'today-trucks', path: '/', th: 'Standing', prep: async (p) => { await p.locator('.tc', { has: p.locator('h3', { hasText: /^Trucks$/ }) }).locator('button[aria-label="Show table"]').first().click().catch(() => p.locator('button[aria-label="Show table"]').first().click()); await p.waitForTimeout(600); } },
  { name: 'today-decisions', path: '/', th: 'Owner', prep: async (p) => { await p.locator('.tc.attention button[aria-label="Show table"]').first().click(); await p.waitForTimeout(600); } },
  { name: 'mgmt-clients-terms', path: '/management/clients', th: 'Credit days' },
  { name: 'mgmt-exec', path: '/management/exec', th: 'Profit per case' },
  { name: 'mgmt-cash-wh', path: '/management/cash', th: 'Received' },
  { name: 'mgmt-cash-transfers', path: '/management/cash', th: 'Bank slip' },
  { name: 'perf-products', path: '/performance?tab=products', th: 'Cost of sold' },
  { name: 'perf-trucks', path: '/performance?tab=trucks', th: 'Good cases' },
  { name: 'audit-diff', path: '/audit', th: 'Before', prep: click('button:has-text("Before → after")') },
  { name: 'prices', path: '/selling-prices?show=all', th: 'Landed per case' },
  { name: 'prices-history', path: '/selling-prices?show=all', th: 'Set by', prep: async (p) => { await p.evaluate(() => [...document.querySelectorAll('tr')].find((r) => /\d/.test(r.cells[2]?.textContent ?? '') && r.querySelector('button'))?.querySelector('button')?.click()); await p.waitForTimeout(900); } },
  { name: 'sales-pay', path: '/sales', th: 'Paid before', prep: async (p) => {
    const bs = p.locator('button:has-text("Record payment")');
    for (let i = 0; i < Math.min(12, await bs.count()); i++) {
      await bs.nth(i).click(); await p.waitForTimeout(800);
      if (await p.locator('dialog[open] th', { hasText: 'Paid before' }).count()) return;
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    }
  } },
  { name: 'sales-new', path: '/sales', th: 'Available', prep: async (p) => { await p.getByRole('button', { name: 'New sale' }).first().click(); await p.waitForTimeout(500); await p.getByText('BTW Global Distributors Ltd').click().catch(() => {}); await p.waitForTimeout(2500); await p.locator('dialog[open] button:has-text("Add line")').click().catch(() => {}); await p.waitForTimeout(300); } },
  { name: 'stock-ledger', path: '/stock', th: 'Movement', prep: async (p) => { await p.locator('tr[data-dt-row]').first().click(); await p.waitForTimeout(1800); } },
];
const b = await chromium.launch();
let p, who = '';
async function as(user) {
  if (who === user) return;
  await p?.context().close(); who = user;
  p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('page error', e.message));
  await p.goto(base); await p.waitForTimeout(1500);
  await p.locator('input:not([type=password])').first().fill(user); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
}
for (const t of T.filter((x) => !only || x.name.includes(only))) {
  await as(t.user ?? 'michael');
  await p.goto(`${base}/#${t.path}`); await p.waitForTimeout(2500);
  if (t.prep) await t.prep(p).catch((e) => console.log(t.name, 'prep failed', e.message.split('\n')[0]));
  for (const theme of ['light', 'dark']) {
    await p.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme); await p.waitForTimeout(300);
    const box = await p.evaluate((txt) => {
      const th = [...document.querySelectorAll('th')].find((e) => e.textContent.trim().startsWith(txt) && e.getClientRects().length);
      if (!th) return null;
      const host = th.closest('dialog[open] .body, dialog[open], .tc, .dash-panel, .card:not(.dt-frame), section:not(.dt)') ?? th.closest('table');
      host.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80);
      const r = host.getBoundingClientRect();
      return { x: Math.max(0, r.x - 4), y: Math.max(0, r.y - 4), width: Math.min(r.width + 8, 1440), height: Math.min(r.height + 8, 900 - Math.max(0, r.y - 4)) };
    }, t.th);
    if (!box) { console.log(t.name.padEnd(22), theme, 'NO TABLE'); continue; }
    await p.screenshot({ path: `${out}/${t.name}-${theme}.png`, clip: box });
    console.log(t.name.padEnd(22), theme, 'ok', Math.round(box.width), 'x', Math.round(box.height));
  }
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await p.keyboard.press('Escape');
}
await b.close();
