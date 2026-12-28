// V3-13: Settings & alerts workspace → Alerts (Open exceptions + Inbox). Run: node tests/design-v3/settings-workspace.mjs <base> <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const errs = [];
async function signIn(name) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(base); await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click(); await p.locator('aside nav a').first().waitFor();
  return p;
}
const rows = (p) => p.locator('section.dt table tbody tr');
const p = await signIn('Daniel');
// V3-15: exceptions open as cards grouped by severity, each with an Open button; type chips narrow them
await p.goto(`${base}#/system/alerts`); await p.locator('.xc').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(600);
const groupsSev = (await p.locator('.sevgrp .gh .sev').allTextContents()).map((x) => x.trim());
ok(groupsSev.length > 0 && groupsSev[0] === 'Critical' && await p.locator('.xc').first().getByRole('link', { name: /Open/ }).count() === 1, `Open exceptions as cards by severity (${groupsSev.join(', ')}), each with Open`);
const xc0 = await p.locator('.xc').count();
const firstKind = (await p.locator('.chips button').nth(1).textContent())?.trim() ?? '';
await p.locator('.chips button').nth(1).click(); await p.waitForTimeout(400);
const kinds = await p.locator('.xc .tag').allTextContents();
ok(kinds.length > 0 && kinds.length <= xc0 && kinds.every((k) => k.trim() === firstKind) && /kind=/.test(p.url()), `a type chip narrows the cards to ${firstKind} (${xc0} → ${kinds.length})`);
await p.screenshot({ path: `${out}/ws-exception-cards.png` });
// the table is one click away
await p.locator('.chips button').first().click(); await p.getByRole('button', { name: 'Table' }).click(); await rows(p).first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(800);
ok(/layout=table/.test(p.url()), 'Table keeps the choice in the address');
ok(await p.getByRole('tab', { name: /Open exceptions/ }).count() + await p.locator('.tabs a, .tabs button', { hasText: 'Open exceptions' }).count() > 0, 'Alerts: Open exceptions and Inbox views for a director');
const total = await rows(p).count();
const sevs = await p.locator('.sevs .sev').allTextContents();
ok(total > 0 && sevs.length === 4 && /Critical/.test(sevs[0]), `Open exceptions listed (${total}) with counts by severity: ${sevs.map((x) => x.trim()).join(' · ')}`);
const firstSev = (await rows(p).first().locator('.sev').textContent())?.trim();
ok(firstSev === 'Critical' || firstSev === 'High', `the most severe come first (${firstSev})`);
// filter by severity through the Filters panel
await p.getByRole('button', { name: /^Filters/ }).click(); await p.waitForTimeout(300);
const panel = p.locator('.dt-panel, [role=dialog], .filters-panel').first();
const crit = p.getByRole('checkbox', { name: /Critical/ }).first();
if (await crit.count()) { await crit.check(); await p.waitForTimeout(400); }
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
const critRows = await rows(p).locator('.sev').allTextContents();
ok(critRows.length > 0 && critRows.every((x) => x.trim() === 'Critical'), `severity filter: only Critical (${critRows.length})`);
await p.screenshot({ path: `${out}/ws-exceptions.png` });
await rows(p).first().click(); await p.waitForTimeout(1500);
ok(!/#\/system/.test(p.url()), `an exception opens its record (${p.url().split('#')[1]})`);
// inbox
await p.goto(`${base}#/system/alerts?view=inbox`); await p.reload(); await p.locator('.feed li').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(600);
const dayGroups = (await p.locator('.day .gh').allTextContents()).map((x) => x.replace(/\d+$/, '').trim());
ok(dayGroups.length > 0 && dayGroups.every((g) => ['Today', 'Yesterday', 'This week', 'Older'].includes(g)), `Inbox as activity, grouped by day (${dayGroups.join(', ')})`);
// an item's message parts are a list inside it (ul.parts), so count the items only
const unread0 = await p.locator('.feed > li.unread').count();
// on a shared database the alerts may all be read already: the unread steps need at least one
if (unread0 > 0) {
  await p.locator('.feed > li.unread').first().getByRole('button', { name: /Mark .* as read/ }).click(); await p.waitForTimeout(500);
  ok(await p.locator('.feed > li.unread').count() === unread0 - 1, 'Mark read on one item');
  await p.getByRole('button', { name: 'Unread only' }).click(); await p.waitForTimeout(300);
  ok(await p.locator('.feed > li').count() === unread0 - 1 && /unread=1/.test(p.url()), 'Unread only shows the unread ones');
  await p.getByRole('button', { name: 'Unread only' }).click(); await p.waitForTimeout(300);
} else console.log('     (no unread alert on this database: mark-read steps skipped)');
ok(unread0 === 0 || await p.getByRole('button', { name: 'Mark all read' }).isEnabled(), `Inbox: unread alerts highlighted (${unread0})`);
await p.locator('select', { has: p.locator('option[value="today"]') }).first().selectOption('30'); await p.waitForTimeout(400);
ok(/since=30/.test(p.url()), 'the date filter is kept in the address');
if (unread0 > 0) { await p.getByRole('button', { name: 'Mark all read' }).click(); await p.waitForTimeout(800); }
ok(await p.locator('.feed > li.unread').count() === 0, 'Mark all read clears the highlight');
await p.screenshot({ path: `${out}/ws-inbox.png` });
// Approvals: the business rules, read-only
await p.goto(`${base}#/system/approvals`); await p.locator('.rules dl div').first().waitFor({ timeout: 15_000 });
const rules = await p.locator('.rules dt').allTextContents();
ok(rules.includes('Loading allowance') && rules.includes('Purchase orders need director approval') && await p.locator('.rules input, .rules select').count() === 0, `Approvals: business rules shown read-only (${rules.length})`);
// V3-82: Landing cost is its own section in Rules, for directors and the administrator; Approvals no longer holds it
const menu = async (x) => (await x.locator('nav.side a').allInnerTexts()).map((t) => t.trim());
ok(await p.getByLabel('Common trip costs on each product').count() === 0 && await p.getByText('Target margin').count() === 0, 'Approvals: no landing cost card (it has its own section)');
ok((await menu(p)).includes('Landing cost'), 'director: Landing cost is in the Settings menu');
await p.locator('nav.side a', { hasText: 'Landing cost' }).click(); await p.waitForTimeout(800);
ok(/#\/system\/landing$/.test(p.url()) && (await p.locator('main h1').first().textContent())?.trim() === 'Landing cost', 'director: #/system/landing opens Landing cost');
// Exchange rates: approve a rate with a confirm step
await p.goto(`${base}#/system/rates`); await p.locator('section.dt table tbody tr').first().waitFor({ timeout: 15_000 });
const r0 = await p.locator('section.dt table tbody tr').count();
await p.getByRole('button', { name: 'Approve a rate' }).click(); await p.locator('dialog[open]').waitFor();
await p.locator('dialog[open] select').selectOption('RWF');
await p.locator('dialog[open] input[type=month]').fill('2027-01');
const nums = p.locator('dialog[open] input[type=number]');
await nums.nth(0).fill('1400'); await nums.nth(1).fill('1410');
await p.locator('dialog[open]').getByRole('button', { name: 'Review' }).click(); await p.waitForTimeout(300);
ok(await p.locator('dialog[open]', { hasText: 'Approve RWF for January 2027?' }).count() === 1, 'Exchange rates: approving asks first, naming the month and currency');
await p.locator('dialog[open]', { hasText: 'Approve RWF' }).getByRole('button', { name: 'Approve' }).click(); await p.waitForTimeout(1000);
await p.locator('input[type=search]').first().fill('2027'); await p.waitForTimeout(400);
ok(r0 > 0 && await p.locator('section.dt table tbody tr', { hasText: 'January 2027' }).count() === 1 && await p.locator('section.dt table tbody tr', { hasText: 'January 2027' }).getByText('1,400.00').count() === 1, 'Exchange rates: the new rate is listed (RWF, January 2027, 1,400)');
await p.screenshot({ path: `${out}/ws-rates.png` });
// Thresholds: Save only when changed, with a confirm step; Cancel; Reset to defaults
await p.goto(`${base}#/system/thresholds`); await p.locator('#th-pv').waitFor({ timeout: 15_000 });
const pvBlock = p.locator('section', { has: p.locator('#th-pv') });
const saveBtn = pvBlock.getByRole('button', { name: 'Save' });
ok(await saveBtn.isDisabled(), 'Thresholds: Save is off until something changes');
const behind = pvBlock.locator('input[type=number]').first();
await behind.fill('80'); await p.waitForTimeout(200);
await pvBlock.getByRole('button', { name: 'Cancel' }).click(); await p.waitForTimeout(200);
ok(await behind.inputValue() === '85', 'Thresholds: Cancel puts the saved value back (85%)');
await behind.fill('80'); await saveBtn.click(); await p.locator('dialog[open]').waitFor();
await p.locator('dialog[open]').getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(800);
await p.reload(); await p.locator('#th-pv').waitFor();
ok(await p.locator('section', { has: p.locator('#th-pv') }).locator('input[type=number]').first().inputValue() === '80', 'Thresholds: saved after a reload (80%)');
await p.locator('section', { has: p.locator('#th-pv') }).getByRole('button', { name: 'Reset to defaults' }).click();
await p.locator('section', { has: p.locator('#th-pv') }).getByRole('button', { name: 'Save' }).click(); await p.locator('dialog[open]').getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(600);
await p.screenshot({ path: `${out}/ws-thresholds.png` });
// a planner sees thresholds but cannot change them
const k = await signIn('Kabonge');
await k.goto(`${base}#/system/thresholds`); await k.locator('#th-pv').waitFor({ timeout: 15_000 });
// the planner may edit Expected days (WA-31, its own section); the thresholds are read-only for him
const thr = k.locator('section:has(input[type=number])').filter({ hasNot: k.locator('#ed-h') });
const thrIn = await thr.locator('input[type=number]').evaluateAll((xs) => xs.map((x) => x.disabled));
ok(thrIn.length >= 3 && thrIn.every(Boolean) && await thr.getByRole('button', { name: 'Save' }).count() === 0, 'planner: thresholds visible, not editable');
// a warehouse user: only the inbox
const q = await signIn('Yonas');
await q.goto(`${base}#/system/alerts`); await q.waitForTimeout(2500);
ok(await q.locator('.tabs', { hasText: 'Open exceptions' }).count() === 0 && (await q.locator('main h1').first().textContent())?.trim() === 'Alerts', 'warehouse user: Alerts shows the inbox only');
// V3-82: hidden for others (planner, warehouse user); the address shows "Not available for your role"
for (const x of [k, q]) {
  ok(!(await menu(x)).includes('Landing cost'), `${x === k ? 'planner' : 'warehouse user'}: no Landing cost in the menu`);
  await x.goto(`${base}#/system/landing`); await x.waitForTimeout(1200);
  ok(await x.getByText('Not available for your role').count() === 1 && await x.getByText('Common trip costs on each product').count() === 0, `${x === k ? 'planner' : 'warehouse user'}: #/system/landing is not available`);
}
// V3-82: the system administrator (an admin account added to the demo) sees it
{
  const a = await signIn('Michael');
  await a.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('btw-mock-v8') ?? '{}');
    db.extraUsers = [...(db.extraUsers ?? []).filter((u) => u.id !== 'u-v382-admin'), { id: 'u-v382-admin', name: 'Sam Admin', phone: '+254700000099', roles: ['admin'], entityIds: ['e-btw', 'e-nud', 'e-kivu'], allowedEntityIds: ['e-btw', 'e-nud', 'e-kivu'], canGroup: true, loadingPointIds: [], warehouseIds: [], pairs: [], routeIds: [], features: ['dashboard', 'master-data', 'master-data.static', 'users', 'integrations', 'audit'] }];
    localStorage.setItem('btw-mock-v8', JSON.stringify(db)); localStorage.setItem('btw-user', 'u-v382-admin');
  });
  await a.goto(`${base}#/system/landing`); await a.reload(); await a.locator('nav.side a').first().waitFor({ timeout: 15_000 }); await a.waitForTimeout(800);
  ok((await menu(a)).includes('Landing cost') && await a.getByRole('radio', { name: /By cases/ }).count() === 1, 'administrator: Landing cost in the menu and opens');
  await a.evaluate(() => { localStorage.setItem('btw-user', 'u-michael'); });
}
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
console.log(fails ? `${fails} check(s) failed` : 'all settings workspace checks passed');
process.exit(fails ? 1 : 0);
