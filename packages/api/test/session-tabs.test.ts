// SEC-1: two tabs of the office app share one session. After the access token expires both tabs get a 401 at once;
// only one may refresh (refresh tokens rotate and the server treats reuse of an old one as theft and ends the session).
let fails = 0;
const ok = (c: unknown, m: string, detail?: unknown) => { if (!c) { fails++; console.log('FAIL', m, detail === undefined ? '' : JSON.stringify(detail)); } else console.log('ok  ', m); };

// ---- shared browser bits: one localStorage, storage events, Web Locks ----------------------------------------------
const store = new Map<string, string>();
const listeners: ((e: { key: string | null }) => void)[] = [];
const fire = (key: string) => queueMicrotask(() => listeners.forEach((f) => f({ key })));
const g = globalThis as Record<string, unknown>;
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); fire(k); }, removeItem: (k: string) => { store.delete(k); fire(k); } };
g.addEventListener = (t: string, f: (e: { key: string | null }) => void) => { if (t === 'storage') listeners.push(f); };
let chain = Promise.resolve();
const locks = { request: <T>(_n: string, fn: () => Promise<T>) => { const run = chain.then(fn); chain = run.then(() => undefined, () => undefined); return run; } };
Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true, writable: true });

// ---- fake server with rotating refresh tokens and reuse detection -------------------------------------------------
let n = 0; const valid = new Set<string>(); const rts = new Map<string, { revoked: boolean }>(); let refreshCalls = 0; let deviceEnded = false;
const issue = () => { const a = `at-${++n}`, r = `rt-${n}`; valid.add(a); rts.set(r, { revoked: false }); return { accessToken: a, refreshToken: r, deviceId: 'dev-1', user: { id: 'u-daniel', name: 'Daniel', roles: ['director'], allowedEntityIds: ['e-btw'] } }; };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
g.fetch = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
  const path = new URL(url).pathname.replace(/^\/v1/, '');
  await new Promise((r) => setTimeout(r, 5));
  if (path === '/auth/login') return json(200, issue());
  if (path === '/auth/refresh') {
    refreshCalls++;
    const t = rts.get(JSON.parse(init.body ?? '{}').refreshToken);
    if (!t || deviceEnded) return json(401, { title: 'Session expired, sign in again' });
    if (t.revoked) { deviceEnded = true; return json(401, { title: 'Session expired, sign in again' }); }
    t.revoked = true; return json(200, issue());
  }
  if (path === '/ref') return json(200, { config: {}, entities: [], suppliers: [], products: [], priceList: [], providers: [], trucks: [], drivers: [], checkpoints: [], routes: [], warehouses: [], receivingCompanies: [], users: [] });
  const tok = (init.headers?.authorization ?? '').slice(7);
  if (!valid.has(tok) || deviceEnded) return json(401, { title: 'Unauthorized' });
  return json(200, []);
};

const A = await import('../src/http.ts?tab=a') as typeof import('../src/http');
await A.auth.login('daniel', 'demo1234');
const B = await import('../src/http.ts?tab=b') as typeof import('../src/http');
ok(B.auth.me()?.id === 'u-daniel', 'tab B opens with the session tab A stored');
let expiredA = 0, expiredB = 0; A.auth.onExpired(() => expiredA++); B.auth.onExpired(() => expiredB++);

// 15 minutes later: every access token has expired; both tabs ask for data at the same moment.
valid.clear();
const [ra, rb] = await Promise.allSettled([A.plans.list(), B.plans.list()]);
ok(ra.status === 'fulfilled' && rb.status === 'fulfilled', 'both tabs get their data after the token expired', [ra, rb]);
ok(refreshCalls === 1, `only one tab refreshed (${refreshCalls} refresh calls)`);
ok(!deviceEnded, 'the server never saw an old refresh token again');
ok(!expiredA && !expiredB && A.auth.me() && B.auth.me(), 'neither tab was signed out');

// Again, one tab at a time: the second tab adopts the session the first stored instead of refreshing.
valid.clear(); refreshCalls = 0;
await A.plans.list(); await new Promise((r) => setTimeout(r, 10));
await B.plans.list();
ok(refreshCalls === 1 && !deviceEnded, 'a later 401 in the other tab uses the stored session, no second refresh', { refreshCalls, deviceEnded });

// Sign out in tab A: tab B follows.
await A.auth.logout(); await new Promise((r) => setTimeout(r, 10));
ok(B.auth.me() === null && expiredB === 1, 'signing out in one tab signs the other out too', { me: B.auth.me(), expiredB });

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log('\nsession across tabs: all passed');
