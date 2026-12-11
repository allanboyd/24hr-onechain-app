// V3-51 (LP-3): the production web build served by the API (own QA database): the location picker, the route map and
// the PO send dialog open with no Content-Security-Policy violation. Run after building apps/web with VITE_API=http:
//   QA_DB_SUFFIX=_v351 QA_PORT_OFFSET=800 WEB_DIST=<dist> tsx test/csp-maps.e2e.ts <outDir>
import { chromium } from 'playwright';
import { boot } from './qa/harness';

async function main() {
  const out = process.argv[2] ?? '.';
  const env = await boot('btw_qa_csp', 3281, { JWT_SECRET: 'qa-csp-secret-0123456789abcdef0123', SERVE_APPS: '1' });
  const origin = env.base.replace(/\/v1$/, '');
  let fails = 0; const ok = (c: unknown, m: string) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 950 } });
    const violations: string[] = [];
    await p.exposeFunction('cspViolation', (v: string) => violations.push(v));
    await p.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => (window as any).cspViolation(`${e.violatedDirective} ${e.blockedURI}`)));
    p.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });
    const r = await p.goto(origin + '/'); const csp = r?.headers()['content-security-policy'] ?? '';
    ok(/maps\.googleapis|\*\.googleapis\.com/.test(csp) && /tile\.openstreetmap/.test(csp), 'the page CSP has the Google Maps origins and the free map tiles');
    ok(/connect-src [^;]*https:\/\/photon\.komoot\.io/.test(csp), 'V3-52: the free place search (Photon) may be called');
    await p.waitForTimeout(1500);
    await p.locator('input:not([type=password])').first().fill('kabonge'); await p.locator('input[type=password]').first().fill('demo1234'); await p.locator('input[type=password]').first().press('Enter');
    await p.locator('aside nav a').first().waitFor({ timeout: 20000 });
    await p.goto(`${origin}/#/master?tab=routes`); await p.waitForTimeout(2000);
    await p.getByRole('button', { name: 'Edit route' }).click(); await p.waitForTimeout(2500);
    ok(await p.locator('dialog[open] .map .leaflet-tile-loaded').count() > 0, 'route map tiles load');
    await p.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
    await p.goto(`${origin}/#/master?tab=checkpoints`); await p.waitForTimeout(1500);
    await p.getByRole('button', { name: 'New checkpoint' }).click(); await p.waitForTimeout(600);
    await p.locator('dialog[open]').getByRole('button', { name: 'Pick on the map' }).click(); await p.waitForTimeout(2500);
    ok(await p.locator('dialog[open] .leaflet-tile-loaded').count() > 0, 'picker map tiles load (no key: the free map)');
    // V3-52 (MD-1): the free place search; offline it says so, either way no CSP violation
    await p.locator('dialog[open]').getByRole('combobox', { name: 'Search a place' }).fill('Busia'); await p.waitForTimeout(3000);
    ok(await p.locator('dialog[open] [role=option]').count() > 0 || await p.locator('dialog[open] .ps [role=status]').count() > 0, 'the place search answers (places, or not available offline)');
    await p.screenshot({ path: `${out}/csp-prod-picker.png` });
    await p.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
    await p.goto(`${origin}/#/pos`); await p.waitForTimeout(2500);
    const send = p.getByRole('button', { name: /^Send$/ }).first();
    if (await send.count()) { await send.click(); await p.waitForTimeout(1200); ok(await p.locator('dialog[open] #spd-to').count() === 1, 'send dialog opens (lazy chunk allowed by the CSP)'); await p.screenshot({ path: `${out}/csp-prod-send.png` }); }
    ok(violations.length === 0, `no CSP violations (${violations.join(' | ')})`);
  } finally { await b.close(); await env.stop(); }
  console.log(fails ? `${fails} failed` : 'csp ok'); process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
