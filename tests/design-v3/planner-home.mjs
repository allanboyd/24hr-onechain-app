import { chromium } from 'playwright';
const [base, out] = process.argv.slice(2); const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('con', m.text().slice(0, 200)));
await p.goto(base); await p.waitForTimeout(1800); await p.locator('input:not([type=password])').first().fill('kabonge'); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter'); await p.locator('aside nav a').first().waitFor({ timeout: 20000 });
await p.goto(`${base}#/`); await p.getByText('Plan in force today').waitFor({ timeout: 30000 }); await p.waitForTimeout(5000);
console.log('plan:', (await p.locator('.plan').innerText()).replace(/\n+/g, ' | '));
console.log('stats:', await p.locator('.stat').evaluateAll((xs) => xs.map((x) => x.innerText.replace(/\n+/g, ' '))));
console.log('decisions:', await p.locator('.dec li').evaluateAll((xs) => xs.map((x) => x.innerText.replace(/\n+/g, ' '))));
console.log('pins:', await p.locator('.leaflet-marker-icon').evaluateAll((xs) => xs.map((x) => x.textContent.trim())));
await p.screenshot({ path: `${out}/kab.png`, fullPage: true });
const pin = p.locator('.leaflet-marker-icon > div').first(); if (await pin.count()) { await pin.click(); await p.waitForTimeout(800); console.log('popup:', (await p.locator('.leaflet-popup-content').innerText().catch(() => 'none')).replace(/\n+/g, ' | ')); await p.locator('.map-slot').screenshot({ path: `${out}/kab-pop.png` }); }
await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/kab-dark.png` });
await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(700); console.log('phone fits:', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await b.close();
