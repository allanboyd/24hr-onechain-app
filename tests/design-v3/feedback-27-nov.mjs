// V3-18: the client's 27 to 29 Nov feedback (docs/24, WA-2 to WA-18). Demo build.
// Run: node tests/design-v3/feedback-27-nov.mjs http://localhost:5249/ <outDir>
import { chromium } from 'playwright';
const [base, out = '.'] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const b = await chromium.launch();
async function signIn(name) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => ok(false, `${name}: page error ${e.message}`));
  await p.goto(base); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: `Sign in to the web as ${name}` }).first().click();
  await p.locator('aside nav a').first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(600); return p;
}
const go = async (p, r, ms = 1800) => { await p.goto(`${base}#${r}`); await p.waitForTimeout(ms); };
// WA-2, WA-3: five people, the pages they may open
for (const name of ['Daniel', 'Asie', 'Yonas', 'Testfie', 'Kabonge']) {
  const p = await signIn(name);
  const hrefs = await p.locator('aside nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href').slice(1)));
  const bad = [];
  for (const h of [...hrefs, '/dashboards/warehouse', '/dashboards/fleet', '/dashboards/deliveries', '/system/profile']) {
    await go(p, h, 1500); const t = (await p.locator('main').innerText()) + ' ' + (await p.title()) + ' ' + (await p.locator('main option').allTextContents()).join(' ');
    for (const m of t.match(/re-?export\w*( orders?)?|(Asie|Yonas) (Gisenyi|Goma|Juba|warehouse \w+)/gi) ?? []) if (!/RX-/.test(m)) bad.push(`${h}: ${m}`);
  }
  ok(!bad.length, `WA-2 / WA-3 ${name}: ${hrefs.length} pages, no "Re-export" and no person in a warehouse name${bad.length ? ` (${[...new Set(bad)].slice(0, 6).join(' ; ')})` : ''}`);
  await p.close();
}
const p = await signIn('Daniel');
// WA-4, WA-7
await go(p, '/dashboards/warehouse', 2500);
const wh = p.locator('.fbar').getByRole('group', { name: 'Warehouse' }).getByRole('button');
const n0 = await wh.count(); await wh.nth(1).click(); await p.waitForTimeout(2500);
ok(n0 > 2 && await wh.count() === n0, `WA-4: all ${n0} warehouse choices stay after choosing one (${await wh.count()})`);
await wh.first().click(); await p.locator('.fbar').getByRole('button', { name: 'Custom' }).click();
await p.locator('.fbar').locator('input[type=date]').nth(0).fill('2026-10-01'); await p.locator('.fbar').locator('input[type=date]').nth(0).dispatchEvent('change');
await p.locator('.fbar').locator('input[type=date]').nth(1).fill('2026-10-15'); await p.locator('.fbar').locator('input[type=date]').nth(1).dispatchEvent('change'); await p.waitForTimeout(2000);
ok(await p.locator('.fbar').locator('input[type=date]').nth(0).inputValue() === '2026-10-01', 'WA-7: custom dates on the live reports');
await go(p, '/management/overview', 2500);
await p.locator('.ctl').getByRole('button', { name: 'Custom' }).click(); await p.locator('.ctl').locator('input[type=date]').nth(0).fill('2026-10-01'); await p.locator('.ctl').locator('input[type=date]').nth(1).fill('2026-10-15'); await p.locator('.ctl').locator('input[type=date]').nth(1).dispatchEvent('change'); await p.waitForTimeout(2500);
ok(/1 Oct 2026 – 15 Oct 2026/.test(await p.locator('.hd').innerText()), `WA-7: custom dates reach the report (${(await p.locator('.hd p').innerText())})`);
// WA-5: the ring total is in the middle of the ring
await go(p, '/dashboards/warehouse', 3500);
for (const [r, scr] of [['/dashboards/warehouse', 1440], ['/dashboards/business', 390]]) {
  await p.setViewportSize({ width: scr, height: 900 }); await go(p, r, 3500);
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 150)); } });
  const off = await p.evaluate(() => [...document.querySelectorAll('.js-plotly-plot')].filter((g) => g.querySelector('.pielayer .slice') && g.querySelector('.annotation-text')).map((g) => { const a = g.querySelector('.pielayer .trace').getBoundingClientRect(), t = g.querySelector('.annotation-text').getBoundingClientRect(); return Math.round(Math.abs(a.left + a.width / 2 - t.left - t.width / 2)); }));
  ok(off.length > 0 && off.every((x) => x <= 4), `WA-5 ${scr}px: ring totals centred (off by ${off.join(', ')} px)`);
}
await p.setViewportSize({ width: 1440, height: 900 });
// WA-6
await go(p, '/', 3500); await p.locator('.fbar').getByRole('button', { name: 'Year to date' }).click(); await p.waitForTimeout(3500);
const figs = await p.locator('.figs b').evaluateAll((bs) => bs.map((x) => { const r = document.createRange(); r.selectNodeContents(x); const c = r.getBoundingClientRect(); return [c.left, c.right, x.innerText.replace(/\n/g, ' ')]; }));
ok(figs.length === 3 && figs[0][1] <= figs[1][0] && figs[1][1] <= figs[2][0], `WA-6: amounts under the bars do not overlap (${figs.map((f) => f[2]).join(' | ')})`);
// WA-8, WA-9, WA-10
const y = await signIn('Yonas');
ok(!/Scope:/.test(await y.locator('header.top').innerText()), 'WA-8: no "Scope" in the top bar');
ok(await y.getByRole('button', { name: 'Back', exact: true }).count() === 0, 'WA-9: no arrow on Home');
await go(y, '/stock'); await go(y, '/warehouse-expenses');
await y.getByRole('button', { name: 'Back', exact: true }).click(); await y.waitForTimeout(1200);
ok(y.url().endsWith('#/stock'), `WA-9: the arrow goes to the page before (${y.url().split('#')[1]})`);
await y.close();
for (const w of [1100, 1440]) { await p.setViewportSize({ width: w, height: 800 }); await go(p, '/pos/new', 2000);
  const t = await p.locator('nav.trail').evaluate((e) => [e.scrollWidth, e.clientWidth, getComputedStyle(e).overflowX]);
  ok(t[2] === 'hidden' && t[0] <= t[1] + 1, `WA-10 ${w}px: the trail fits, no scrollbar (${t.join(', ')})`); }
// WA-17, WA-18
await p.setViewportSize({ width: 1440, height: 900 }); await go(p, '/stock', 2500);
await p.getByRole('button', { name: 'By product' }).click(); await p.waitForTimeout(800);
const ps = p.getByLabel('Product', { exact: true });
ok(await ps.count() === 1 && await ps.locator('option').count() > 2, 'WA-17: By product offers the products');
const label = await ps.locator('option').nth(1).textContent(); await ps.selectOption({ index: 1 }); await p.waitForTimeout(1200);
const rows = await p.locator('.dt-table tbody tr[data-dt-row] td:first-child').allTextContents();
ok(rows.length > 0 && rows.every((x) => x.includes(label.split(' · ')[0])), `WA-17: only that product, in each warehouse (${rows.length} rows of ${label})`);
// phone
await p.setViewportSize({ width: 390, height: 844 });
await go(p, '/', 3000);
const spill = await p.locator('.facts .kpi, .facts .card').evaluateAll((cs) => cs.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
ok(spill === 0, `WA-12: no number wider than its card (${spill})`);
await p.screenshot({ path: `${out}/wa12.png`, fullPage: false });
const m = await signIn('Moses'); await m.setViewportSize({ width: 390, height: 844 }); await go(m, '/', 1500);
await m.getByRole('button', { name: 'More', exact: true }).click(); await m.waitForTimeout(600);
const cs = await m.locator('[role=dialog] .cs.fixed strong').evaluate((e) => { const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return (r * 299 + g * 587 + b * 114) / 1000; }; return [e.textContent, lum(getComputedStyle(e).color)]; }).catch(() => ['', 255]);
ok(cs[0].length > 2 && cs[1] < 120, `WA-14: the company name is readable in More (${cs.join(', ')})`);
await m.screenshot({ path: `${out}/wa14.png` }); await m.keyboard.press('Escape');
await go(m, '/system/alerts', 2000);
ok(!(await m.locator('.acct .who').isVisible()), 'phone: the account button is the initial only');
ok(await m.locator('.feed .parts li').count() > 1, 'WA-15: an alert is a short list, not one block'); await m.screenshot({ path: `${out}/wa15.png` });
await go(m, '/trucks?tab=queues', 2000); await m.getByRole('button', { name: /Add truck/ }).first().click().catch(() => {}); await m.waitForTimeout(600);
const dlg = await m.locator('dialog[open]').evaluate((d) => { const D = d.getBoundingClientRect(); return [...d.querySelectorAll('.sel-seg > button')].every((x) => x.getBoundingClientRect().right <= D.right && x.scrollWidth <= x.clientWidth + 1); }).catch(() => null);
ok(dlg === true, `WA-13: the Add truck choices stay inside the dialog (${dlg})`); await m.screenshot({ path: `${out}/wa13.png` });
await b.close(); console.log(fails ? `${fails} check(s) failed` : 'all feedback checks passed'); process.exit(fails ? 1 : 0);
