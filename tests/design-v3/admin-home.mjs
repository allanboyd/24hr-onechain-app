// V3-45 System administrator Home. Read only: signs in, looks, takes screenshots; never saves.
// There is no admin-only account in the shared database: "admin" signs in as michael and replaces the signed-in user's roles
// and features in the sign-in answer and in GET /me (the web decides the Home from those; the server still sees michael,
// who may read users, audit and alerts). "michael" is the real director, whose Home must stay Today.
// Usage: node tests/design-v3/admin-home.mjs [outDir] [port=5280] [users=admin,michael]   (HEADED=1 to watch)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = '/tmp/claude-1000/s/877201047252/scratchpad/admin-home', port = '5280', users = 'admin,michael'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}/`;
const b = await chromium.launch({ headless: process.env.HEADED !== '1', slowMo: process.env.HEADED === '1' ? 250 : 0 }); // hidden unless HEADED=1
const log = (...a) => console.log(...a);
let fails = 0;
const ok = (c, m, d) => { if (!c) { fails++; log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else log('ok  ', m); };

const ADMIN = ['dashboard', 'period-plans', 'purchase-orders', 'purchase-orders.approve', 'planned-vs-actual', 'logistics', 'loading', 'fleet', 'inventory', 'sales', 'finance', 'finance.approve', 'reports', 'master-data', 'master-data.transport', 'master-data.static', 'users', 'integrations', 'trucks', 'truck-expenses', 'audit', 'performance', 'selling-prices', 'warehouse-expenses', 'warehouse-stock', 're-export', 'transport-fees'];
const FAKE = { admin: { roles: ['admin'], features: ADMIN, name: 'Sam Admin' } };

async function signIn(p, u) {
  const fake = FAKE[u];
  if (fake) {
    await p.route('**/v1/auth/login', async (route) => { const r = await route.fetch(); const j = await r.json(); j.user = { ...j.user, ...fake }; await route.fulfill({ response: r, json: j }); });
    await p.route('**/v1/me', async (route) => { if (route.request().method() !== 'GET') return route.continue(); const r = await route.fetch(); const j = await r.json(); await route.fulfill({ response: r, json: { ...j, ...fake } }); });
  }
  await p.goto(base); await p.waitForTimeout(1200);
  await p.locator('input:not([type=password])').first().fill(fake ? 'michael' : u);
  await p.locator('input[type=password]').first().fill('demo1234');
  await p.locator('input[type=password]').first().press('Enter');
  await p.locator('aside nav a').first().waitFor({ timeout: 20000 });
}
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}.png`, fullPage: true }); log('  shot', `${out}/${name}.png`); };
const theme = async (p, t) => { await p.emulateMedia({ colorScheme: t }); await p.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); localStorage.setItem('btw-theme', t); }, t); await p.waitForTimeout(600); };
const texts = (p, sel) => p.locator(sel).evaluateAll((xs) => xs.map((x) => x.innerText.replace(/\s*\n+\s*/g, ' ').trim()));

for (const u of users.split(',')) {
  log(`\n===== ${u}`);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fails++; log(u, 'PAGEERROR', e.message); });
  p.on('console', (m) => { if (m.type() === 'error') log(u, 'CONSOLE', m.text().slice(0, 200)); });
  await signIn(p, u);
  await p.goto(`${base}#/`); await p.waitForTimeout(500);
  if (u === 'admin') {
    await p.getByText('Your platform').waitFor({ timeout: 30000 }).catch(() => {});
    await p.waitForTimeout(2500);
    const crumb = await p.locator('.crumb').first().innerText().catch(() => '');
    const stats = await texts(p, '.stat');
    const cards = (await texts(p, '.tc h3')).concat(await texts(p, '.sc h3'));
    const dec = await texts(p, '.dec li');
    log('crumb:', crumb); log('stats:', stats); log('cards:', cards); log('to act on:', dec);
    ok(/system administrator/i.test(crumb), 'admin: the role line says System administrator', crumb);
    ok(await p.getByText('Your platform').isVisible(), 'admin: the platform Home');
    ok(['Signed in this week', 'Not signing in', 'Open alerts', 'Records complete', 'Changes today', 'Places with nobody'].every((l) => stats.some((s) => s.includes(l))), 'admin: six platform stat cards', stats);
    ok(['People and access', 'Activity', 'Data quality', 'To act on', 'System', 'Shortcuts'].every((c) => cards.includes(c)), 'admin: people, activity, data quality, to act on, system, shortcuts', cards);
    ok(dec.length >= 6, 'admin: a list of actions', dec.length);
    ok(!stats.some((s) => /sales|profit|margin/i.test(s)) && !(await p.getByText('Sales and profit').count()), 'admin: no sales and money on the Home', stats);
    ok(!(await p.locator('.fbar, .filters, [aria-label="Filters"]').count()), 'admin: no filter bar');
    const body = await p.locator('main').innerText();
    ok(!body.includes('—'), 'admin: no em dash on the page');
    ok(!/\b(GET|POST|PATCH|PUT|DELETE) \/|\/v1\//.test(body), 'admin: changes in plain words, no raw request path');
    const roleLabels = await texts(p, '.bars .rl');
    ok(roleLabels.every((t) => !t.endsWith('…')) && await p.locator('.bars .rl').evaluateAll((xs) => xs.every((x) => x.scrollWidth <= x.clientWidth + 1)), 'admin: role names shown in full', roleLabels);
    await shot(p, 'admin-1440-light');
    await theme(p, 'dark'); await shot(p, 'admin-1440-dark');
    await theme(p, 'light'); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(900);
    const top = async (t) => p.locator(`.tc h3:text-is("${t}")`).first().evaluate((x) => x.getBoundingClientRect().top + scrollY);
    const [st, act, ppl] = [await p.locator('.stat').last().evaluate((x) => x.getBoundingClientRect().bottom + scrollY), await top('To act on'), await top('People and access')];
    ok(st < act && act < ppl, 'admin 390: To act on comes right after the stat cards, before People and access', { st, act, ppl });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'admin 390: no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth));
    await shot(p, 'admin-390-light');
    await theme(p, 'dark'); await shot(p, 'admin-390-dark');
  } else {
    await p.waitForTimeout(6000);
    const stats = await p.locator('main').innerText();
    ok(!(await p.getByText('Your platform').count()), `${u}: not the platform Home`);
    ok(/Sales|Decisions/.test(stats), `${u}: the director Home (Today) as before`);
    await shot(p, `${u}-1440-light`);
  }
  await ctx.close();
}
await b.close();
log(fails ? `\n${fails} check(s) FAILED` : '\nall admin home checks passed');
if (fails) process.exitCode = 1;
