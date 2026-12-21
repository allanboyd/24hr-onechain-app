// V3-86 on the demo build (VITE_API=mock), headless. Usage: node tests/design-v3/stock-landing.mjs <outDir> [port=5351]
// The stock side panel shows "Landing cost / case" and "Suggested price" to a warehouse manager on their own warehouse
// and to a director; a loader sees no money. Light and dark, 1440 and 390 px.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/v386', port = '5351'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
let failed = 0;
const ok = (c, m, d) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const b = await chromium.launch({ headless: true });
async function as(u, width) {
  const ctx = await b.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(u, 'PAGEERROR', e.message));
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.waitForTimeout(2500);
  return p;
}
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), t); await p.waitForTimeout(400); };
async function panel(p) {
  await p.goto(`${base}#/stock`); await p.waitForTimeout(3000);
  await p.getByText('Guinness cans', { exact: false }).first().click(); await p.waitForTimeout(1500);
  const d = p.locator('dialog.drawer[open]').first();
  return (await d.count()) ? d : null;
}
for (const [who, label, sees] of [['asie', 'manager', true], ['michael', 'director', true]]) {
  for (const w of [1440, 390]) {
    const p = await as(who, w);
    const d = await panel(p);
    const txt = d ? (await d.innerText()).replace(/\s+/g, ' ') : '';
    ok(d && /Landing cost \/ case USD \d[\d,]*\.\d\d/.test(txt) === sees, `${label} @${w}: the panel shows the landing cost per case`, txt.slice(0, 400));
    ok(d && /Suggested price USD \d[\d,]*\.\d\d/.test(txt) === sees, `${label} @${w}: the panel shows the suggested price`);
    if (label === 'manager') ok(!/Value\b/.test(txt), `manager @${w}: no stock value`);
    for (const t of ['light', 'dark']) { await theme(p, t); await p.screenshot({ path: `${out}/${label}-${w}-${t}.png` }); }
    await p.context().close();
  }
}
await b.close();
console.log(failed ? `\n${failed} FAILED` : '\nall V3-86 headless checks passed');
process.exitCode = failed ? 1 : 0;
