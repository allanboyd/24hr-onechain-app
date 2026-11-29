// BUG-6: the phone PIN pad takes 4 to 6 digits. The API is answered here: no demo accounts (as in production), PIN 123456 or 4321.
// Run: node tests/design-v3/phone-pin.mjs <field base, built or served with VITE_API=http VITE_API_URL=/v1> <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
const sent = [];
await ctx.route('**/v1/**', async (r) => {
  const u = r.request().url();
  if (u.endsWith('/auth/demo-users')) return r.fulfill({ status: 404, json: { title: 'Not available' } });
  if (u.endsWith('/auth/login')) { sent.push(r.request().postDataJSON().pin); return r.fulfill({ status: 401, json: { title: 'Wrong phone number or PIN' } }); }
  return r.fulfill({ status: 404, json: { title: 'x' } });
});
const type = async (s) => { for (const d of s) await p.getByRole('button', { name: d, exact: true }).click(); };
await p.goto(base); await p.locator('input[type=tel]').waitFor({ timeout: 20_000 });
ok(await p.getByText('demo1234').count() === 0, 'no demo text when there are no demo accounts');
await p.locator('input[type=tel]').fill('+254700000004'); await p.getByRole('button', { name: /Continue/ }).click();
await type('1234'); await p.waitForTimeout(400); ok(sent.length === 0, 'four digits wait: the PIN may have six');
await type('56'); await p.waitForTimeout(600); ok(sent[0] === '123456', `six digits are sent whole (${sent[0]})`);
await type('4321'); await p.getByRole('button', { name: 'Sign in', exact: true }).click(); await p.waitForTimeout(600); ok(sent[1] === '4321', `a four digit PIN is sent with the tick (${sent[1]})`);
await type('12'); ok(await p.getByRole('button', { name: 'Sign in', exact: true }).isDisabled(), 'the tick waits for four digits'); await p.screenshot({ path: `${out}/pin.png` });
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all phone PIN checks passed'); process.exit(fails ? 1 : 0);
