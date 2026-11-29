// V3-11: the requests left open to cursor (taken over 29 Nov): em dashes, axis labels, phone filters, credit days wording.
// Run: node tests/design-v3/report-leftovers.mjs http://localhost:5242/ <outDir>   (demo build)
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on('pageerror', (e) => ok(false, `page error: ${e.message}`));
await p.goto(base); await p.waitForTimeout(1200);
await p.getByRole('button', { name: 'Sign in to the web as Daniel' }).first().click();
await p.locator('aside nav a').first().waitFor({ timeout: 20_000 });
const touching = () => p.evaluate(() => [...document.querySelectorAll('main .js-plotly-plot')].flatMap((g) => ['.xtick text', '.bartext, .textpoint text'].flatMap((sel) => {
    const rs = [...g.querySelectorAll(sel)].filter((e) => !/rotate\(-?(?!0[,)\s])\d/.test(e.getAttribute('transform') ?? '')).map((e) => [e.textContent, e.getBoundingClientRect()]).filter(([, x], i, all) => x.width).sort((a, c) => a[1].left - c[1].left);
    const bad = []; for (let i = 1; i < rs.length; i++) { const [ta, A] = rs[i - 1], [tb, B] = rs[i]; if (A.right > B.left + 1 && A.bottom > B.top + 2 && B.bottom > A.top + 2) bad.push(`${ta} / ${tb}`); } return bad; })));
const PAGES = ['/', '/dashboards/business', '/dashboards/purchasing', '/dashboards/loading', '/dashboards/fleet', '/dashboards/fees', '/dashboards/deliveries', '/dashboards/warehouse', '/dashboards/sales', '/dashboards/admin', '/overview'];
for (const r of PAGES) {
  await p.goto(`${base}#${r}`); await p.waitForTimeout(2500);
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); });
  const txt = await p.locator('main').innerText();
  const dash = txt.split('\n').filter((l) => l.includes('—'));
  ok(!dash.length, `${r}: no em dash${dash.length ? ` (${dash.length}: ${dash.slice(0, 4).join(' | ').slice(0, 220)})` : ''}`);
  if (/fees|sales|^\/$/.test(r)) ok(!/\d+-day terms/.test(txt), `${r}: credit days are per client, no fixed "N-day terms"`);
  // numbers and names under one chart never run into each other (slanted labels are skipped: their boxes overlap, the words do not)
  const hits = await touching();
  ok(!hits.length, `${r}: chart labels do not touch${hits.length ? ` (${hits.slice(0, 3).join(' ; ')})` : ''}`);
}
// the negative stock lines are said in words
await p.goto(`${base}#/dashboards/warehouse`); await p.waitForTimeout(3500);
const neg = (await p.locator('main').innerText()).match(/[-−]\d[\d,]* (cases|d)\b/g);
ok(!neg, `warehouse: no negative cases or cover${neg ? ` (${neg.slice(0, 3).join(', ')})` : ''}`);
// one place for thresholds
await p.goto(`${base}#/period-plans`); await p.waitForTimeout(2000);
await p.getByRole('button', { name: 'Plan vs actual' }).click(); await p.waitForTimeout(2000);
ok(await p.locator('.flags').getByRole('button', { name: 'Change', exact: true }).count() === 0, 'Plan vs actual: no second thresholds form');
ok(await p.locator('a[href="#/system/thresholds"]').count() === 1, 'Plan vs actual links to Settings & alerts → Thresholds');
// phone: filters behind one button
await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`${base}#/`); await p.waitForTimeout(2500);
const btn = p.getByRole('button', { name: /^Filters/ });
ok(await btn.count() === 1 && await p.locator('.fbar .sel-seg').count() === 0, 'phone: one Filters button, no filter card');
const bh = (await p.goto(`${base}#/dashboards/business`), await p.waitForTimeout(3500), await touching());
ok(!bh.length, `phone: business chart labels do not touch${bh.length ? ` (${bh.slice(0, 3).join(' ; ')})` : ''}`);
await p.goto(`${base}#/`); await p.waitForTimeout(2500);
if (await btn.count()) {
  await btn.click(); const sh = p.getByRole('dialog', { name: 'Filters' }); await sh.waitFor();
  await p.screenshot({ path: `${out}/phone-filters.png` });
  await sh.getByLabel('Period').selectOption('7'); await sh.getByLabel('Warehouse').selectOption({ index: 1 });
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  ok(/2/.test((await btn.innerText())), `phone: the button counts the filters set (${(await btn.innerText()).replace(/\n/g, ' ')})`);
  await btn.click(); await sh.getByRole('button', { name: 'Clear' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  ok(!/\d/.test(await btn.innerText()), 'phone: Clear resets the count');
}
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all leftover checks passed'); process.exit(fails ? 1 : 0);
