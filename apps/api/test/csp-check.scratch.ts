// Scratch (not committed): the production build served by the API, opened headless; reports CSP violations.
import { chromium } from 'playwright';
import { boot } from './qa/harness';
const OUT = '/tmp/claude-1000/s/877201047252/scratchpad/fix/V3-50';
(async () => {
  const env = await boot('btw_qa_csp_v350', 5304, { JWT_SECRET: 'qa-secret-not-for-prod-0123456789abcdef', SERVE_APPS: '1', WEB_DIST: `${OUT}/web-dist`, FIELD_DIST: `${OUT}/field-dist`, PUBLIC_URL: 'http://localhost:5304' });
  const browser = await chromium.launch({ headless: true });
  const bad: string[] = [];
  try {
    const login = async (body: object) => (await (await fetch('http://localhost:5304/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json());
    const asset = await fetch('http://localhost:5304/');
    const html = await asset.text(); const js = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    const a = await fetch(`http://localhost:5304${js}`);
    console.log('index.html cache-control:', asset.headers.get('cache-control'), '| csp:', asset.headers.get('content-security-policy'));
    console.log(`${js} cache-control:`, a.headers.get('cache-control'));
    for (const [name, user, url, w, theme] of [
      ['web-home', { username: 'daniel', password: 'demo1234' }, '/#/', 1440, 'light'], ['web-reports', { username: 'daniel', password: 'demo1234' }, '/#/dashboards', 1440, 'light'],
      ['web-management', { username: 'daniel', password: 'demo1234' }, '/#/management', 1440, 'light'], ['web-home-dark', { username: 'daniel', password: 'demo1234' }, '/#/', 1440, 'dark'],
      ['web-shipments-390', { username: 'kabonge', password: 'demo1234' }, '/#/shipments', 390, 'light'],
    ] as const) {
      const s = await login(user);
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
      await ctx.addInitScript(([sess, th]) => { localStorage.setItem('btw-session', sess); localStorage.setItem('btw-theme-2', th); }, [JSON.stringify(s), theme]);
      const page = await ctx.newPage();
      page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) bad.push(`${name}: ${m.text().slice(0, 300)}`); });
      await page.goto(`http://localhost:5304${url}`); await page.waitForTimeout(6000);
      await page.screenshot({ path: `${OUT}/after-${name}.png` });
      await ctx.close();
    }
    // field app as the driver
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const s = await login({ phone: '+254702750019', pin: '1234', platform: 'app' });
    await ctx.addInitScript((sess) => localStorage.setItem('btw-session', sess), JSON.stringify(s));
    const page = await ctx.newPage();
    page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) bad.push(`field: ${m.text().slice(0, 300)}`); });
    await page.goto('http://localhost:5304/app/'); await page.waitForTimeout(5000);
    await page.screenshot({ path: `${OUT}/after-field-driver-390.png` });
    console.log(bad.length ? `CSP problems:\n${bad.join('\n')}` : 'no CSP violations');
  } finally { await browser.close(); await env.stop(); }
  process.exit(0);
})();
