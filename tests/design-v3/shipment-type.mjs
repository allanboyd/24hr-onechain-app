// V3-94 on the demo build (VITE_API=mock), headless. Usage: node tests/design-v3/shipment-type.mjs <outDir> [port=5359]
// Shipments: each row is tagged Purchase order or Goods transfer, with a Type filter (?type=); the cards carry the tag.
// New goods transfer: only the landing at the sending warehouse next to the new price, nothing prefilled.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v394', port = '5359'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log(u, 'PAGEERROR', e.message); });
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(300); };
for (const w of [1440, 390]) {
  const p = await as('daniel', w);
  await p.goto(`${base}#/shipments?view=list&show=all&q=`); await p.waitForTimeout(3000);
  const txt = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  if (w > 500) ok(/\bPO [A-Z]{3}-PO-/.test(txt), `@${w}: purchase-order shipments show their PO`);
  ok(/Goods transfer/.test(txt), `@${w}: goods transfers are tagged`);
  for (const t of ['light', 'dark']) { await theme(p, t); await p.screenshot({ path: `${out}/shipments-all-${w}-${t}.png` }); }
  await p.getByRole('combobox', { name: 'Type' }).selectOption('Goods transfer'); await p.waitForTimeout(1500);
  ok(/type=Goods/.test(p.url()), `@${w}: the Type picker keeps ?type= in the address`);
  const f = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  ok(/Goods transfer/.test(f) && !/\bPO [A-Z]{3}-PO-/.test(f), `@${w}: ?type=Goods transfer lists only transfers`, f.slice(0, 300));
  for (const t of ['light', 'dark']) { await theme(p, t); await p.screenshot({ path: `${out}/shipments-transfers-${w}-${t}.png` }); }
  await p.context().close();
}
{
  const p = await as('asie', 1440);
  await p.goto(`${base}#/re-exports`); await p.waitForTimeout(2500);
  await p.getByRole('button', { name: /New goods transfer/ }).first().click(); await p.waitForTimeout(1500);
  const d = p.locator('dialog[open]').first();
  const to = d.locator('label.field', { hasText: /^To/ }).locator('select');
  const opts = await to.locator('option').allTextContents();
  const pick = opts.find((o) => /Juba/.test(o)) ?? opts.find((o) => o.trim());
  if (pick) await to.selectOption({ label: pick });
  await p.waitForTimeout(800);
  await d.locator('input[aria-label^="Cases of"]').first().fill('10'); await p.waitForTimeout(1500);
  const info = (await d.locator('[data-info]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  const price = await d.locator('input[aria-label^="New price of"]').first().inputValue();
  ok(/Landing at/.test(info) && !/estimated|Price there now/.test(info), `new transfer: only the sending landing shown: ${info}`);
  ok(price === '', `new transfer: price not prefilled ('${price}')`);
  await d.locator('input[aria-label^="New price of"]').first().fill('0.5'); await p.waitForTimeout(300);
  ok(/Below the landing cost/.test(await d.innerText()), 'a price below the landing cost is flagged');
  for (const t of ['light', 'dark']) { await theme(p, t); await d.screenshot({ path: `${out}/new-transfer-${t}.png` }); }
  await p.context().close();
}
await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall V3-94 headless checks passed');
process.exitCode = failed ? 1 : 0;
