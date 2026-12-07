// V3-44 Truck desk clean-up, headed so the reviewer can watch (WSLg: DISPLAY=:0). Read only: opens dialogs and closes
// them, never saves. Checks the tabs per role, tiles = lanes, the filter bar, the Costs tab (transport money only here),
// the #/transport-costs redirect, 390 px and dark mode, and takes screenshots.
// Usage: node tests/design-v3/truck-desk-clean.mjs [outDir] [port=5277] [mode=after|before] [users=testfie,kabonge,eric,michael,accounts,financeonly]
//   mode=before only takes the matching screenshots (for the V3-43 build on :5276), no checks.
// "accounts" and "financeonly" have no account in the shared database: the script signs in as michael and replaces the
// signed-in user's roles and features in the sign-in answer (the screens decide from those; nothing is written).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/claude-1000/s/877201047252/scratchpad/truckdesk-after', port = '5277', mode = 'after', users = 'testfie,kabonge,eric,michael,accounts,financeonly'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
const PAUSE = Number(process.env.PAUSE ?? 2500);
const before = mode === 'before';
const b = await chromium.launch({ headless: process.env.HEADED !== '1', slowMo: process.env.HEADED === '1' ? 250 : 0 }); // hidden unless HEADED=1
const log = (...a) => console.log(...a);
let fails = 0, checks = 0;
const ok = (c, m, d) => { checks++; if (!c) { fails++; log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else log('ok  ', m); };

const ACCOUNTS = ['dashboard', 'period-plans', 'purchase-orders', 'planned-vs-actual', 'logistics', 'loading', 'inventory', 'sales', 'finance', 'reports'];
const FAKE = { accounts: { roles: ['accounts'], features: ACCOUNTS, name: 'Accounts (test)' }, financeonly: { roles: ['accounts'], features: ['finance'], name: 'Finance only (test)' } };
// expected tabs (after)
const TABS = { testfie: 'Board,Queues,Costs', kabonge: 'Board,Queues', eric: '', michael: 'Board,Queues,Costs', accounts: 'Queues,Costs', financeonly: '' };

async function signIn(p, u) {
  const fake = FAKE[u];
  if (fake) await p.route('**/v1/auth/login', async (route) => { const r = await route.fetch(); const j = await r.json(); j.user = { ...j.user, ...fake }; await route.fulfill({ response: r, json: j }); });
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(fake ? 'michael' : u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.locator('aside nav a:has-text("Truck desk")').first().waitFor({ timeout: 20000 }).catch(() => log(u, 'no Truck desk in the menu'));
  await p.waitForTimeout(1500);
}
const shot = async (p, name, full = true) => { await p.screenshot({ path: `${out}/${name}.png`, fullPage: full }); log('  shot', `${out}/${name}.png`); };
const go = async (p, hash, wait = 2500) => { await p.goto(`${base}#${hash}`); await p.waitForTimeout(wait); };
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); localStorage.setItem('btw-theme', t); }, t); await p.waitForTimeout(600); };
const closeTop = async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(400); for (const n of ['Cancel', 'Close']) { const c = p.locator(`dialog[open] button:has-text("${n}")`).first(); if (await c.isVisible().catch(() => false)) { await c.click(); await p.waitForTimeout(300); } } };
const deskTabs = (p) => p.locator('.tabs[aria-label="Truck desk"] [role=tab]');
const tabNames = async (p) => (await deskTabs(p).allInnerTexts().catch(() => [])).map((s) => s.replace(/\s*\d+$/, '').trim());
const tabCount = async (p, name) => Number(((await p.locator(`.tabs[aria-label="Truck desk"] [role=tab]:has-text("${name}") .n`).innerText().catch(() => '')) || 'NaN').replace(/,/g, ''));
const openTab = async (p, name) => { await p.locator(`.tabs[aria-label="Truck desk"] [role=tab]:has-text("${name}")`).first().click(); await p.waitForTimeout(2000); };
const num = (s) => Number(String(s).replace(/[^0-9.-]/g, '') || 'NaN');

for (const u of users.split(',')) {
  log(`\n===== ${u}`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log(u, 'PAGEERROR', e.message));
  p.on('console', (m) => { if (m.type() === 'error') log(u, 'CONSOLE', m.text().slice(0, 200)); });
  await signIn(p, u);
  const menu = (await p.locator('aside nav a').allInnerTexts().catch(() => [])).map((s) => s.trim()).filter(Boolean);
  log('menu:', menu.join(' | '));

  if (before) {
    // the same places, for comparison with V3-43
    await go(p, '/trucks', 3500); await shot(p, `${u}-01-landing`);
    await go(p, '/trucks?tab=queues', 3000); await shot(p, `${u}-02-queues`);
    await go(p, '/trucks?tab=costs', 3000); await shot(p, `${u}-03-costs`);
    await go(p, '/transport-costs', 3000); await shot(p, `${u}-04-transport-costs`);
    await go(p, '/trucks', 2500); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(800); await shot(p, `${u}-05-w390`);
    await p.setViewportSize({ width: 1440, height: 900 }); await theme(p, 'dark'); await go(p, '/trucks', 2500); await shot(p, `${u}-06-dark`);
    await ctx.close(); continue;
  }

  ok(!menu.includes('Transport costs'), `${u}: no Transport costs in the menu`, menu);
  ok(menu.includes('Truck desk'), `${u}: Truck desk in the menu`, menu);
  await go(p, '/trucks', 3500);
  const names = await tabNames(p);
  ok(names.join(',') === TABS[u], `${u}: tabs ${TABS[u] || '(none, one part only)'}`, names);
  ok(!(await p.locator('nav.side').count()), `${u}: no card side menu`);
  ok(!(await p.locator('.ph .overline').count()), `${u}: no overline over the title`);
  const desc = await p.locator('.ph .desc').innerText().catch(() => '');
  log('description:', desc);
  if (u === 'eric') ok(/Trucks waiting and loading at KBL/.test(desc), 'eric: the loader line names his loading point', desc);
  if (u === 'financeonly') ok(/transport costs/i.test(desc) && (await p.locator('.strip').first().innerText()).includes('Open balance'), 'finance-only: opens on Costs alone', desc);
  await shot(p, `${u}-01-landing`); await p.waitForTimeout(PAUSE);

  // ---- Board ----
  const boardPlace = {};
  if (names.includes('Board')) {
    for (const c of await p.locator('.lane.wait button.tc').allInnerTexts()) { const m = c.match(/^(\S+ \S+)[\s\S]*\(#(\d+)\)/); if (m) boardPlace[m[1]] = m[2]; }
    const tiles = await p.locator('.strip[aria-label="Trucks by lane"] .tile').allInnerTexts();
    const lanes = await p.locator('.lane h3').allInnerTexts();
    const tv = tiles.map((t) => num(t.split('\n')[1])), lv = lanes.map((t) => num(t.split('\n').at(-1)));
    ok(tiles.length === 4 && lanes.length === 4 && tv.every((v, i) => v === lv[i]), `${u}: four tiles equal the four lanes`, { tiles: tv, lanes: lv });
    ok((await tabCount(p, 'Board')) === lv.reduce((a, x) => a + x, 0), `${u}: Board tab count = trucks in the lanes`, { tab: await tabCount(p, 'Board'), lanes: lv });
    ok(!(await p.getByText(/^All trucks/).count()), `${u}: no lone "All trucks" chip row`);
    ok((await p.locator('summary:has-text("Export")').count()) === 1, `${u}: one Export`);
    ok(!(await p.getByText('Papers missing').count()), `${u}: no "Papers missing" where papers are not tracked`);
    const lp = await p.locator('label.field:has-text("Loading point") select').evaluate((s) => s.options[s.selectedIndex]?.text ?? '');
    ok(lp === 'All', `${u}: the loading point shows "All"`, lp);
    const txt = await p.locator('main').innerText();
    ok(!/—/.test(txt) && !/\d d 24 h/.test(txt) && !/\S·/.test(txt.replace(/·\s/g, '')), `${u}: no em dash, no "24 h", no "x·" on the board`);
    // a tile filters the lanes; the counts still agree
    await p.locator('.strip[aria-label="Trucks by lane"] .tile button:has-text("Delayed")').click(); await p.waitForTimeout(900);
    const one = await p.locator('.lane h3').allInnerTexts();
    ok(one.length === 1 && num(one[0].split('\n').at(-1)) === tv[2], `${u}: the Delayed tile shows its lane alone`, one);
    await shot(p, `${u}-10-board-delayed`); await p.waitForTimeout(PAUSE);
    await p.locator('.strip[aria-label="Trucks by lane"] .tile button:has-text("Delayed")').click(); await p.waitForTimeout(600);
    // search and provider narrow tiles and lanes together
    await p.locator('.fb input[type=search]').fill('SSD'); await p.waitForTimeout(900);
    const t2 = (await p.locator('.strip[aria-label="Trucks by lane"] .tile').allInnerTexts()).map((t) => num(t.split('\n')[1])), l2 = (await p.locator('.lane h3').allInnerTexts()).map((t) => num(t.split('\n').at(-1)));
    ok(t2.join() === l2.join(), `${u}: search "SSD" narrows tiles and lanes alike`, { t2, l2 });
    await p.locator('.fb input[type=search]').fill(''); await p.waitForTimeout(500);
    if (u === 'michael') {
      await p.locator('label.field:has-text("Provider") select').selectOption({ index: 1 }); await p.waitForTimeout(800);
      await shot(p, `${u}-11-board-provider`); await p.locator('label.field:has-text("Provider") select').selectOption(''); await p.waitForTimeout(500);
    }
    await p.locator('label.idle input').check(); await p.waitForTimeout(800);
    ok((await p.locator('.lane h3:has-text("Idle")').count()) === 1, `${u}: "Show idle trucks" adds an Idle lane`);
    await p.locator('label.idle input').uncheck(); await p.waitForTimeout(500);
    const card = p.locator('button.tc').first();
    if (await card.isVisible().catch(() => false)) {
      await card.click(); await p.waitForTimeout(1500);
      const d = await p.locator('[role=dialog]').last().innerText().catch(() => '');
      ok(!/—/.test(d) && !/USD 0\.00/.test(d), `${u}: drawer has "-" for empty values and no zero money line`);
      await shot(p, `${u}-12-board-drawer`, false); await p.waitForTimeout(PAUSE);
      await closeTop(p);
    }
    for (const [lay, n] of [['Map', '13-board-map'], ['Table', '14-board-table']]) {
      await p.locator(`.lay button:has-text("${lay}")`).click(); await p.waitForTimeout(lay === 'Map' ? 3000 : 1500);
      ok((await p.locator('.fb .lay').count()) === 1, `${u}: the layout switch sits on the filter bar (${lay})`);
      await shot(p, `${u}-${n}`, lay !== 'Map'); await p.waitForTimeout(PAUSE);
    }
    const late = await p.locator('table').first().innerText().catch(() => '');
    ok(!/Late \d{3,} h/.test(late), `${u}: late time over 48 h reads in days in the table`);
    await p.locator('.lay button:has-text("Lanes")').click(); await p.waitForTimeout(600);
  }

  // ---- Queues ----
  if (names.includes('Queues') || u === 'eric') {
    if (names.includes('Queues')) await openTab(p, 'Queues');
    const chips = await p.locator('.points button, .points [role=radio]').allInnerTexts().catch(() => []);
    log('points:', chips.join(' | '));
    // the Queues part remembers its last sub-tab: count on Waiting trucks
    await p.getByRole('tab', { name: /^Waiting trucks/ }).first().click().catch(() => {}); await p.waitForTimeout(500);
    const waitingTile = num((await p.locator('.strip .tile').first().innerText()).split('\n')[1]);
    const rows = await p.locator('table.table tbody tr').count();
    const empty = await p.locator('table.table tbody td.empty').count();
    ok(rows - empty === waitingTile, `${u}: the waiting list has the tile's trucks`, { rows, waitingTile });
    if (names.includes('Queues')) ok((await tabCount(p, 'Queues')) >= waitingTile, `${u}: Queues tab count covers the points`);
    ok(!(await p.locator('.qwrap h3').count()), `${u}: no card title repeating the tab`);
    // one queue place: the list's number is the board's number for the same truck (the order in the live queue; the
    // shared API shows 1, 2, 3 once the server change is merged, the demo build below checks that)
    const placeRows = await p.locator('table.table tbody tr').evaluateAll((trs) => trs.map((tr) => [tr.querySelector('td:nth-child(2) strong')?.textContent?.trim(), tr.querySelector('td.num strong')?.textContent?.trim()]).filter((x) => x[0]));
    const mism = placeRows.filter(([reg, n]) => boardPlace[reg] && boardPlace[reg] !== n);
    ok(!mism.length, `${u}: the queue place in the list is the board's place`, { placeRows, boardPlace });
    await shot(p, `${u}-20-queues`); await p.waitForTimeout(PAUSE);
    await p.locator('.tabs[aria-label="Queue lists"] [role=tab]:has-text("To load")').click(); await p.waitForTimeout(1200);
    const toLoad = await p.locator('.qwrap').innerText();
    ok(!/cannot be loaded yet/.test(toLoad), `${u}: blocked lines show a short badge, not the sentence`);
    await shot(p, `${u}-21-queues-to-load`); await p.waitForTimeout(PAUSE);
    const rec = p.locator('button:has-text("Record loading")').first();
    if (await rec.isVisible().catch(() => false)) {
      await rec.click(); await p.waitForTimeout(1200);
      const dlg = await p.locator('dialog[open]').innerText();
      ok((dlg.match(/Item missing\?/g) ?? []).length === 1, `${u}: one "Item missing?" entry in Record loading`);
      ok(!/—/.test(dlg), `${u}: no em dash in Record loading`);
      await shot(p, `${u}-22-record-loading`, false); await p.waitForTimeout(PAUSE); await closeTop(p);
    }
    await p.locator('.tabs[aria-label="Queue lists"] [role=tab]:has-text("Recently loaded")').click(); await p.waitForTimeout(1200);
    ok((await p.locator('.qwrap table').count()) === 1, `${u}: Recently loaded is a table`);
    await shot(p, `${u}-23-queues-loaded`); await p.waitForTimeout(PAUSE);
  }

  // ---- Costs ----
  if (names.includes('Costs') || u === 'financeonly') {
    if (names.includes('Costs')) await openTab(p, 'Costs');
    const strip = await p.locator('.strip').first().innerText();
    ok(/Open balance/.test(strip) && /USD [\d,]+/.test(strip) && !/\$\d|K\b/.test(strip), `${u}: the strip uses "USD 8,940"`, strip.slice(0, 120));
    const subs = (await p.locator('.tabs[aria-label="Transport costs lists"] [role=tab]').allInnerTexts().catch(() => [])).map((s) => s.replace(/\s*\d+$/, '').trim());
    log('costs lists:', subs.join(' | '));
    ok(subs.includes('Other costs') && subs.includes('By provider') && !subs.includes('By trip'), `${u}: Costs lists use the Transport costs words, no duplicate By trip`, subs);
    await shot(p, `${u}-30-costs`); await p.waitForTimeout(PAUSE);
    for (const s of subs.slice(1)) {
      await p.locator(`.tabs[aria-label="Transport costs lists"] [role=tab]:has-text("${s}")`).click(); await p.waitForTimeout(1200);
      await shot(p, `${u}-31-costs-${s.toLowerCase().replace(/\s+/g, '-')}`); await p.waitForTimeout(800);
    }
    const agreed = p.locator('.ph button:has-text("Record agreed price")').first();
    if (await agreed.isVisible().catch(() => false)) {
      await agreed.click(); await p.waitForTimeout(1000);
      const dlg = p.locator('dialog[open]');
      if (await dlg.count()) {
        const t = await dlg.innerText();
        ok(/Agreed price/.test(t) && (await dlg.locator('.cur-amt select').count()) === 1, `${u}: agreed price dialog, currency and amount on one row with a label`);
        await shot(p, `${u}-32-agreed-price`, false); await p.waitForTimeout(PAUSE); await closeTop(p);
      } else { await shot(p, `${u}-32-which-company`, false); log('  Group view: the action asks which company first'); await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
    }
    const pay = p.locator('.ph button:has-text("Record payment")').first();
    if (await pay.isVisible().catch(() => false)) { await pay.click(); await p.waitForTimeout(900); await shot(p, `${u}-33-record-payment`, false); await closeTop(p); await p.keyboard.press('Escape'); }
    // the old address lands here
    await go(p, '/transport-costs?tab=trips', 3000);
    ok(/#\/trucks\?tab=costs/.test(p.url()), `${u}: #/transport-costs redirects to the Costs tab`, p.url());
    await shot(p, `${u}-34-transport-costs-redirect`);
  } else {
    await go(p, '/transport-costs', 2500);
    const t = await p.locator('main').innerText();
    ok(!/Open balance|Record payment/.test(t), `${u}: no transport money after the redirect`);
    if (/Not available/.test(t)) ok(!/truck_planner|receiver|loader,|planner,/.test(t), `${u}: role labels in "Not available"`, t.slice(0, 200));
  }

  // ---- 390 px and dark ----
  await go(p, '/trucks', 2500);
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(900);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(over <= 1, `${u}: no sideways scroll at 390 px`, over);
  await shot(p, `${u}-40-w390`); await p.waitForTimeout(PAUSE);
  if (names.includes('Queues') || u === 'eric') {
    if (names.includes('Queues')) await openTab(p, 'Queues');
    const cut = await p.evaluate(() => [...document.querySelectorAll('table.table tbody .acts .btn')].some((b) => b.getBoundingClientRect().right > innerWidth + 1));
    ok(!cut, `${u}: queue row buttons fit at 390 px`);
    await shot(p, `${u}-41-w390-queues`);
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  await theme(p, 'dark'); await go(p, '/trucks', 2500);
  await shot(p, `${u}-50-dark`); await p.waitForTimeout(PAUSE);
  if (names.includes('Costs')) { await openTab(p, 'Costs'); await shot(p, `${u}-51-dark-costs`); }
  await ctx.close();
}
// ---- the demo build (mock client, with the queue fix): places read 1, 2, 3 in the list, the board and Record loading ----
if (!before && process.env.DEMO_PORT !== '0') {
  const demo = `http://localhost:${process.env.DEMO_PORT ?? '5278'}/`;
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(demo); await p.waitForTimeout(1500);
  const btn = p.locator('button[aria-label="Sign in to the web as Testfie"]').first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click(); await p.waitForTimeout(2500);
    await p.goto(`${demo}#/trucks?tab=queues&lp=s-kbl`); await p.waitForTimeout(2500);
    const places = await p.locator('table.table tbody tr td.num strong').allInnerTexts();
    ok(places.length > 0 && places.every((x, i) => x === String(i + 1)), 'demo: queue places 1, 2, 3 at KBL', places);
    await shot(p, 'demo-queues-kbl'); await p.waitForTimeout(PAUSE);
    await p.goto(`${demo}#/trucks`); await p.waitForTimeout(2500);
    const cards = (await p.locator('.lane.wait button.tc').allInnerTexts()).join(' ');
    ok(/\(#1\)/.test(cards) && !/\(#0\)/.test(cards), 'demo: the board shows the same places', cards.slice(0, 200));
    await shot(p, 'demo-board'); await p.waitForTimeout(PAUSE);
  } else log('demo build not reachable, skipped');
  await ctx.close();
}
await b.close();
if (!before) { log(`\n${checks - fails} / ${checks} checks`); if (fails) { log(`${fails} FAILED`); process.exitCode = 1; } }
