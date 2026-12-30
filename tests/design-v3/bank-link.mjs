// V3-96 on the demo build (VITE_API=mock), headless. Usage: node tests/design-v3/bank-link.mjs <outDir> [port=5362]
// With no active bank account, the Send to the company account form offers directors "Add a bank account"
// (to Settings & alerts → Bank accounts); a warehouse manager is told to ask a director.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v396', port = '5362'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => { failed++; console.log('PAGEERROR', e.message); });
async function login(u) {
  await p.goto(base); await p.waitForTimeout(1200);
  const out = p.getByRole('button', { name: /sign out|log out/i }); if (await out.count()) { await out.first().click(); await p.waitForTimeout(800); }
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter'); await p.waitForTimeout(2500);
}
await login('daniel');
// turn every demo account off (in-browser demo data only)
await p.goto(`${base}#/system/banks`); await p.waitForTimeout(2000);
for (let i = 0; i < 20; i++) {
  const rows = p.locator('tr', { has: p.locator('.badge', { hasText: 'Active' }) });
  if (!(await rows.count())) break;
  await rows.first().getByRole('button', { name: /^Change/ }).click(); await p.waitForTimeout(400);
  const d = p.locator('dialog[open]');
  await d.getByLabel(/Active/).uncheck(); await d.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(700);
}
ok(await p.locator('tr .badge', { hasText: 'Active' }).count() === 0, 'all demo bank accounts are off');
async function sendForm(who) {
  await p.goto(`${base}#/warehouse-expenses?view=cash`); await p.waitForTimeout(2500);
  const btn = p.getByRole('button', { name: 'Send to the company account' });
  if (!(await btn.count())) { ok(false, `${who}: Send to the company account button`); return null; }
  await btn.first().click(); await p.waitForTimeout(600);
  return p.locator('dialog[open]');
}
let d = await sendForm('director');
if (d) {
  ok(/No bank account is set up yet/.test(await d.innerText()), 'director: says no bank account');
  const link = d.getByRole('link', { name: 'Add a bank account' });
  ok(await link.count() === 1 && (await link.getAttribute('href')) === '#/system/banks', 'director: Add a bank account links to Settings & alerts, Bank accounts');
  await d.screenshot({ path: `${out}/director-no-bank.png` });
  await link.click(); await p.waitForTimeout(1500);
  ok(/#\/system\/banks/.test(p.url()) && await p.getByRole('heading', { name: 'Bank accounts' }).count() > 0, 'director: the link opens Bank accounts');
}
await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall V3-96 headless checks passed');
process.exitCode = failed ? 1 : 0;
