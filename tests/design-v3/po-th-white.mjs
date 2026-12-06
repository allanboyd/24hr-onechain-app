// V3-43: the purchase orders table header is white (the --surface colour), in light and dark.
import { chromium } from 'playwright';
const [base = 'http://localhost:5276', out = '/tmp', user = 'kabonge'] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(base); await p.waitForTimeout(1500);
await p.locator('input:not([type=password])').first().fill(user); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
await p.waitForTimeout(2500); await p.goto(base + '/#/pos'); await p.waitForSelector('.dt-table th'); await p.waitForTimeout(1500);
for (const theme of ['light', 'dark']) {
  await p.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme); await p.waitForTimeout(400);
  const [th, td] = await p.evaluate(() => [getComputedStyle(document.querySelector('.dt-table th')).backgroundColor, getComputedStyle(document.querySelector('.dt-table tbody tr td') ?? document.body).backgroundColor]);
  const surface = await p.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--surface)'; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
  console.log(theme, 'th', th, 'surface', surface, th === surface ? 'ok' : 'FAIL');
  await p.locator('.dt').first().screenshot({ path: `${out}/po-th-${theme}.png` });
}
await b.close();
