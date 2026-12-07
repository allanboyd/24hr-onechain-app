// V3-43: every table header is white (--surface), with darker (--text) bold titles, in light and dark.
import { chromium } from 'playwright';
const [base = 'http://localhost:5276', out = '/tmp', user = 'michael'] = process.argv.slice(2);
const pages = ['pos', 'shipments', 'stock', 'sales', 'master', 'users', 'audit', 'selling-prices', 'management/clients', 'management/suppliers', 'warehouse-expenses'];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(base); await p.waitForTimeout(1500);
await p.locator('input:not([type=password])').first().fill(user); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
await p.waitForTimeout(2500); let bad = 0;
for (const path of pages) {
  await p.goto(`${base}/#/${path}`); await p.waitForTimeout(500);
  if (!(await p.waitForSelector('table.table th', { timeout: 8000 }).catch(() => null))) { console.log(path, 'no table'); continue; }
  await p.waitForTimeout(1000);
  for (const theme of ['light', 'dark']) {
    await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme); await p.waitForTimeout(300);
    const r = await p.evaluate(() => {
      const probe = (v) => { const d = document.createElement('div'); d.style.background = `var(${v})`; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; };
      const ink = (() => { const d = document.createElement('div'); d.style.color = 'var(--text)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })();
      const th = [...document.querySelectorAll('table.table th')].map((t) => { const s = getComputedStyle(t); const btn = t.querySelector('button'); return [s.backgroundColor, btn ? getComputedStyle(btn).color : s.color, s.fontWeight]; });
      return { surface: probe('--surface'), ink, th };
    });
    const wrong = r.th.filter(([bg, c, w]) => bg !== r.surface || c !== r.ink || +w < 700);
    if (wrong.length) bad++;
    console.log(path.padEnd(20), theme.padEnd(5), `${r.th.length} headers`, wrong.length ? `FAIL ${JSON.stringify(wrong[0])}` : 'ok');
    if (['pos', 'stock', 'management/clients'].includes(path)) { await p.locator('table.table').first().scrollIntoViewIfNeeded(); await p.evaluate(() => { const t = document.querySelector('table.table'); window.scrollBy(0, t.getBoundingClientRect().top - 220); }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/th-${path.replace('/', '-')}-${theme}.png`, clip: { x: 0, y: 0, width: 1440, height: 520 } }); }
  }
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}
await b.close(); process.exit(bad ? 1 : 0);
