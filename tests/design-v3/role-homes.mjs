import { chromium } from 'playwright';
const [out, port = '5173', tag = 'before'] = process.argv.slice(2); const base = `http://localhost:${port}/`; const b = await chromium.launch();
for (const u of (process.argv[5] ?? 'testfie,yonas,asie,eric').split(',')) {
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); p.on('pageerror', (e) => console.log(u, 'ERR', e.message));
  await p.goto(base); await p.waitForTimeout(1200); await p.locator('input:not([type=password])').first().fill(u); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
  await p.locator('aside nav a').first().waitFor({ timeout: 20000 }).catch(() => console.log(u, 'no web menu')); await p.waitForTimeout(3500);
  await p.screenshot({ path: `${out}/home-${tag}-${u}.png`, fullPage: true });
  console.log(u, '|', (await p.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)); await p.close();
}
await b.close();
