// QA review of the Truck desk (#/trucks), headed so the reviewer can watch. Read only: opens forms and closes them,
// never saves. Usage: node tests/design-v3/qa-truck-desk.mjs <outDir> [users=kabonge,testfie,eric,michael,asie] [port=5173]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/claude-1000/s/877201047252/scratchpad/truckdesk', users = 'kabonge,testfie,eric,michael,asie', port = '5173'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
const PAUSE = 2500;
const b = await chromium.launch({ headless: process.env.HEADED !== '1', slowMo: process.env.HEADED === '1' ? 250 : 0 }); // hidden unless HEADED=1
const log = (...a) => console.log(...a);

async function signIn(p, u) {
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.locator('aside nav a').first().waitFor({ timeout: 20000 }).catch(() => log(u, 'no web menu'));
  await p.waitForTimeout(2000);
}
const shot = async (p, name, full = true) => { await p.screenshot({ path: `${out}/${name}.png`, fullPage: full }); log('  shot', name); };
const text = async (p, sel = 'main') => (await p.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
const go = async (p, hash, wait = 2500) => { await p.goto(`${base}#${hash}`); await p.waitForTimeout(wait); };
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(600); };
async function closeTop(p) {
  // a dialog/drawer: press Escape, then any visible Cancel/Close
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  for (const n of ['Cancel', 'Close']) { const c = p.locator(`dialog[open] button:has-text("${n}")`).first(); if (await c.isVisible().catch(() => false)) { await c.click(); await p.waitForTimeout(400); } }
}
const sideTabs = async (p) => (await p.locator('nav.side a').allInnerTexts().catch(() => [])).map((s) => s.replace(/\s+/g, ' '));

for (const u of users.split(',')) {
  log(`\n===== ${u}`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log(u, 'PAGEERROR', e.message));
  p.on('console', (m) => { if (m.type() === 'error') log(u, 'CONSOLE', m.text().slice(0, 200)); });
  p.on('requestfailed', (r) => log(u, 'REQFAIL', r.method(), r.url(), r.failure()?.errorText));
  p.on('response', (r) => { if (r.status() >= 400) log(u, 'HTTP', r.status(), r.request().method(), r.url()); });
  await signIn(p, u);
  const menu = (await p.locator('aside nav a').allInnerTexts().catch(() => [])).map((s) => s.trim()).filter(Boolean);
  log('menu:', menu.join(' | '));
  await go(p, '/trucks', 3500);
  log('url:', p.url());
  log('side tabs:', (await sideTabs(p)).join(' || '));
  log('main:', await text(p));
  await shot(p, `${u}-01-landing`);
  await p.waitForTimeout(PAUSE);

  const tabs = (await sideTabs(p)).length;
  const has = async (label) => (await p.locator(`nav.side a:has-text("${label}")`).count()) > 0;
  const open = async (label) => { await p.locator(`nav.side a:has-text("${label}")`).first().click(); await p.waitForTimeout(2200); };

  // ---- Board ----
  if (await has('Board')) {
    await open('Board');
    await shot(p, `${u}-02-board-lanes`); await p.waitForTimeout(PAUSE);
    const card = p.locator('button.tc').first();
    if (await card.isVisible().catch(() => false)) {
      await card.click(); await p.waitForTimeout(1500);
      log('drawer:', await text(p, '[role=dialog], dialog[open], aside.drawer, .drawer'));
      await shot(p, `${u}-03-board-drawer`, false); await p.waitForTimeout(PAUSE);
      await closeTop(p);
    }
    await p.getByRole('button', { name: 'With map' }).click(); await p.waitForTimeout(3000);
    await shot(p, `${u}-04-board-map`, false); await p.waitForTimeout(PAUSE);
    await p.getByRole('button', { name: 'Table' }).click(); await p.waitForTimeout(2000);
    log('table:', await text(p));
    await shot(p, `${u}-05-board-table`); await p.waitForTimeout(PAUSE);
    // a summary tile as filter
    const delayed = p.locator('button:has-text("Delayed")').first();
    if (await delayed.isVisible().catch(() => false)) { await delayed.click(); await p.waitForTimeout(1500); log('delayed filter url:', p.url()); log('after delayed:', (await text(p)).slice(0, 300)); await shot(p, `${u}-06-board-table-delayed`); await delayed.click(); await p.waitForTimeout(800); }
    const idleBtn = p.locator('button:has-text("idle truck")').first();
    if (await idleBtn.isVisible().catch(() => false)) { log('idle button:', await idleBtn.innerText()); }
    await p.getByRole('button', { name: 'Lanes' }).click(); await p.waitForTimeout(800);
  }

  // ---- Queues ----
  if (await has('Queues') || tabs === 0) {
    if (tabs) await open('Queues');
    log('queues:', await text(p));
    await shot(p, `${u}-07-queues-waiting`); await p.waitForTimeout(PAUSE);
    const add = p.getByRole('button', { name: 'Add truck to queue' }).first();
    if (await add.isVisible().catch(() => false)) {
      await add.click(); await p.waitForTimeout(1200); await shot(p, `${u}-08-queues-add-dialog`, false);
      const market = p.getByRole('radio', { name: 'New market truck' });
      if (await market.isVisible().catch(() => false)) { await market.click(); await p.waitForTimeout(800); await shot(p, `${u}-08b-queues-add-market`, false); }
      await p.waitForTimeout(PAUSE); await closeTop(p);
    } else log('no Add truck to queue button');
    const rm = p.locator('button[aria-label^="Remove"][aria-label$="from queue"]').first();
    if (await rm.isVisible().catch(() => false)) { await rm.click(); await p.waitForTimeout(1000); await shot(p, `${u}-09-queues-remove-dialog`, false); await p.waitForTimeout(1500); await closeTop(p); }
    for (const [key, label] of [['load', 'To load'], ['done', 'Recently loaded']]) {
      const t = p.getByRole('tab', { name: new RegExp(label) }).first();
      if (await t.isVisible().catch(() => false)) { await t.click(); await p.waitForTimeout(1500); log(`queues ${key}:`, (await text(p)).slice(0, 400)); await shot(p, `${u}-10-queues-${key}`); await p.waitForTimeout(1500); }
      if (key === 'load') {
        const rec = p.getByRole('button', { name: 'Record loading' }).first();
        if (await rec.isVisible().catch(() => false)) { await rec.click(); await p.waitForTimeout(1500); await shot(p, `${u}-11-record-loading-dialog`, false); await p.waitForTimeout(PAUSE); await closeTop(p); }
      }
    }
    // other loading points
    const chips = p.locator('[aria-label="Loading point"] button, [aria-label="Loading point"] [role=radio]');
    log('loading point chips:', (await chips.allInnerTexts().catch(() => [])).join(' | '));
  }

  // ---- Providers ----
  if (await has('Providers')) { await open('Providers'); log('providers:', (await text(p)).slice(0, 300)); await shot(p, `${u}-12-providers`); await p.waitForTimeout(PAUSE); }

  // ---- Costs ----
  if (await has('Costs')) {
    await open('Costs');
    log('costs:', (await text(p)).slice(0, 500));
    await shot(p, `${u}-13-costs-provider`); await p.waitForTimeout(PAUSE);
    for (const [k, label] of [['truck', 'By truck'], ['trip', 'By trip']]) {
      await p.getByRole('tab', { name: new RegExp(label) }).first().click(); await p.waitForTimeout(1500);
      await shot(p, `${u}-14-costs-${k}`); await p.waitForTimeout(1200);
    }
    const st = p.locator('button[aria-label^="Statement of"]').first();
    if (await st.isVisible().catch(() => false)) { await st.click(); await p.waitForTimeout(1500); await shot(p, `${u}-15-costs-trip-statement`, false); await p.waitForTimeout(PAUSE); await closeTop(p); }
    const rc = p.getByRole('button', { name: 'Record costs' }).first();
    if (await rc.isVisible().catch(() => false)) { await rc.click(); await p.waitForTimeout(1500); await shot(p, `${u}-16-costs-record-costs`, false); await p.waitForTimeout(PAUSE); await closeTop(p); }
    const ap = p.getByRole('button', { name: 'Record agreed price' }).first();
    if (await ap.isVisible().catch(() => false)) { await ap.click(); await p.waitForTimeout(1200); await shot(p, `${u}-17-costs-agreed-price`, false); await p.waitForTimeout(PAUSE); await closeTop(p); }
  }

  // ---- dark, 1280, 390 (landing tab and each tab once) ----
  if (tabs || (await p.locator('main').innerText().catch(() => '')).includes('Truck')) {
    await go(p, '/trucks');
    await theme(p, 'dark'); await shot(p, `${u}-20-dark-landing`); await p.waitForTimeout(PAUSE);
    for (const l of ['Queues', 'Costs']) if (await has(l)) { await open(l); await shot(p, `${u}-21-dark-${l.toLowerCase()}`); await p.waitForTimeout(1200); }
    if (await has('Board')) { await open('Board'); const c = p.locator('button.tc').first(); if (await c.isVisible().catch(() => false)) { await c.click(); await p.waitForTimeout(1200); await shot(p, `${u}-22-dark-drawer`, false); await closeTop(p); } }
    await theme(p, 'light');
    await p.setViewportSize({ width: 1280, height: 900 }); await go(p, '/trucks'); await shot(p, `${u}-30-w1280-landing`); await p.waitForTimeout(1500);
    if (await has('Board')) { await p.getByRole('button', { name: 'Table' }).click().catch(() => {}); await p.waitForTimeout(1200); await shot(p, `${u}-31-w1280-table`); await p.getByRole('button', { name: 'Lanes' }).click().catch(() => {}); }
    await p.setViewportSize({ width: 390, height: 844 }); await go(p, '/trucks'); await shot(p, `${u}-40-w390-landing`); await p.waitForTimeout(PAUSE);
    const ow = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    log('390 overflow:', JSON.stringify(ow));
    for (const l of ['Queues', 'Costs']) if (await has(l)) { await open(l); await shot(p, `${u}-41-w390-${l.toLowerCase()}`); const o = await p.evaluate(() => document.documentElement.scrollWidth); log(`390 ${l} scrollWidth`, o); await p.waitForTimeout(1200); }
    if (await has('Board')) { await open('Board'); await p.getByRole('button', { name: 'Table' }).click().catch(() => {}); await p.waitForTimeout(1200); await shot(p, `${u}-42-w390-table`); await p.getByRole('button', { name: 'Lanes' }).click().catch(() => {}); }
    await theme(p, 'dark'); await go(p, '/trucks'); await shot(p, `${u}-43-w390-dark`); await theme(p, 'light');
  }
  await ctx.close();
}
await b.close();
