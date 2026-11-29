// V3-27 test mode on a real API and a throwaway database. Run: cd apps/api && npx tsx test/test-login.e2e.ts (needs `docker compose up -d db`)
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const KEY = 'a-long-test-key-2026';
async function main() {
  // 1. off (the default)
  let e = await boot('btw_testlogin', 3191);
  let { req } = client(e.base) as { req: (m: string, p: string, o?: any) => Promise<any> };
  ok((await req('GET', '/auth/test-login')).body.on === false, 'off by default');
  for (const p of ['/auth/test-login/accounts', '/auth/test-login']) ok((await req('POST', p, { body: { user: 'u-daniel' } })).status === 404, `off: POST ${p} is 404`);
  await e.stop();
  // 2. production with the key, ending in five minutes
  const until = new Date(Date.now() + 5 * 6e4).toISOString();
  e = await boot('btw_testlogin', 3191, { NODE_ENV: 'production', TEST_LOGIN: '1', TEST_LOGIN_KEY: KEY, TEST_LOGIN_UNTIL: until, JWT_SECRET: 'x'.repeat(40) });
  ({ req } = client(e.base) as any);
  const s = (await req('GET', '/auth/test-login')).body;
  ok(s.on && s.needsKey && s.until === until, 'production with key and end: on');
  ok((await req('POST', '/auth/test-login/accounts', { body: {} })).status === 403 && (await req('POST', '/auth/test-login', { body: { user: 'daniel', key: 'nope' } })).status === 403, 'no key or a wrong key: 403');
  const list = (await req('POST', '/auth/test-login/accounts', { body: { key: KEY } })).body as any[];
  ok(list.length > 5 && !/hash|phone|email|password/i.test(JSON.stringify(list)), `accounts listed (${list.length}), no phones or secrets`);
  await e.sql`update users set last_login_at = null where id = 'u-asie'`;
  const r = await req('POST', '/auth/test-login', { body: { user: 'asie', key: KEY } });
  ok(r.status === 200 && r.body.test === true && r.body.deviceId.startsWith('test-') && !/hash/i.test(JSON.stringify(r.body)), 'signs in by username, marked as a test session');
  ok((await req('GET', '/me', { token: r.body.accessToken })).body.id === 'u-asie', 'and it is that person');
  ok((await e.sql`select last_login_at from users where id = 'u-asie'`)[0].last_login_at === null, 'the last sign-in is not touched');
  ok((await e.sql`select count(*)::int n from audit_log where path = '/v1/auth/test-login' and user_id = 'u-asie'`)[0].n === 1, 'one audit row');
  ok((await req('POST', '/auth/test-login', { body: { user: 'nobody', key: KEY } })).status === 404, 'unknown account: 404');
  await e.sql`update users set active = false where id = 'u-eric'`;
  ok((await req('POST', '/auth/test-login', { body: { user: 'u-eric', key: KEY } })).status === 403 && !(await req('POST', '/auth/test-login/accounts', { body: { key: KEY } })).body.some((x: any) => x.id === 'u-eric'), 'a disabled account cannot be used and is not listed');
  ok((await req('GET', '/auth/demo-users')).status === 404, 'the demo list stays hidden in production');
  const fresh = await req('POST', '/auth/refresh', { body: { refreshToken: r.body.refreshToken } });
  ok(fresh.status === 200 && fresh.body.test === true, 'a test session renews while test mode is on, still marked');
  const refreshToken = fresh.body.refreshToken, dbUrl = e.dbUrl;
  // 3. same database, test mode off again: the session ends, a normal one does not
  const normal = await req('POST', '/auth/login', { body: { username: 'daniel', password: 'demo1234' } });
  await e.stop();
  const { spawn } = await import('node:child_process');
  const { ROOT } = await import('./qa/harness');
  const p = spawn(process.execPath, ['-r', '@swc-node/register', 'src/main.ts'], { cwd: ROOT, env: { ...process.env, DATABASE_URL: dbUrl, PORT: '3191', NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), SERVE_APPS: '0', TEST_LOGIN: '1', TEST_LOGIN_KEY: KEY, TEST_LOGIN_UNTIL: '2020-01-01T00:00Z' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout!.on('data', (d) => (log += d)); p.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 120; i++) { try { if ((await fetch('http://localhost:3191/health')).ok) break; } catch { /* booting */ } await new Promise((x) => setTimeout(x, 400)); }
  ok(/Test mode stays off: TEST_LOGIN_UNTIL has passed/.test(log) && !log.includes(KEY), 'the log says why it is off, never the key');
  ok((await req('POST', '/auth/refresh', { body: { refreshToken } })).status === 401, 'after the end the test session cannot renew');
  ok((await req('POST', '/auth/refresh', { body: { refreshToken: normal.body.refreshToken } })).status === 200, 'a normal session is not affected');
  p.kill(); console.log(fails ? `${fails} FAILED` : 'all test-login checks passed'); process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
