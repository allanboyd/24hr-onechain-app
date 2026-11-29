// V3-31 on a real API: an administrator (no director role) approves and changes what a director may; others still cannot.
// Run: cd apps/api && node -r @swc-node/register test/admin-access.e2e.ts   (needs `docker compose up -d db`)
import path from 'node:path';
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } else console.log('ok  ', m); };
const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const e = await boot('btw_admin', 3194, { CONFIG_FILE: path.resolve(__dirname, 'qa/config-approvals.toml') }); const { req } = client(e.base) as any;
  await e.sql`update users set roles = array['admin'] where id = 'u-daniel'`;
  const login = async (u: string) => (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken;
  const A = await login('daniel'), P = await login('kabonge');
  const me = (await req('GET', '/me', { token: A })).body; ok(me.roles.join() === 'admin' && me.features.includes('purchase-orders.approve') && me.features.includes('finance.approve'), 'signed in as administrator only, with the approve features', me.roles);
  const H = { 'x-entity-id': 'e-btw' };
  // purchase order waiting for approval
  const line = { truckNo: 1, productId: 'p-a300', qty: 500, routeId: 'r-nbo-kgl', deliveredToId: 'rc-asie' };
  const po = await req('POST', '/pos', { token: P, headers: H, body: { entityId: 'e-btw', supplierId: 's-kbl', title: 'Admin check', date: new Date().toISOString().slice(0, 10), requiredBy: new Date(Date.now() + 8e8).toISOString().slice(0, 10), currency: 'USD', lines: [line] } });
  ok(po.status < 300 && po.body.status === 'Awaiting approval', 'a planner’s order waits for approval', po.body);
  ok((await req('POST', `/pos/${po.body.id}/decision`, { token: P, headers: H, body: { action: 'approved', signature: SIG } })).status === 403, 'the planner cannot approve it');
  const d = await req('POST', `/pos/${po.body.id}/decision`, { token: A, headers: H, body: { action: 'approved', signature: SIG } });
  ok(d.status < 300, 'the administrator approves it', [d.status, d.body]);
  const row = (await e.sql`select status, approved_by_id from pos where id = ${po.body.id}`)[0]; ok(row.approved_by_id === 'u-daniel' && row.status !== 'Awaiting approval', 'and it is recorded under their name', row);
  // a large transport payment
  const [pay] = await e.sql`select id from trip_payments where status = 'Pending approval' limit 1`;
  if (pay) { ok((await req('POST', `/finance/payments/${pay.id}/approve`, { token: P })).status === 403, 'the planner cannot approve a payment'); const r = await req('POST', `/finance/payments/${pay.id}/approve`, { token: A }); ok(r.status < 300 && r.body.status === 'Paid', 'the administrator approves a payment', [r.status, r.body]); } else ok(false, 'the demo has a payment waiting');
  const th = (t: string) => req('PUT', '/settings/pv-thresholds', { token: t, body: { behind: 0.8, over: 1.1 } });
  ok((await th(P)).status === 403 && (await th(A)).status < 300, 'thresholds: administrator yes, planner no');
  for (const p of ['/audit', '/users', '/dashboards?keys=director-today', '/dashboards?keys=mgmt-overview']) { const r = await req('GET', p, { token: A }); ok(r.status === 200, `opens ${p}`, r.status); }
  // V3-33: loadings and check-ins (a director still only views)
  const D = await login('michael'), L = (await req('GET', '/loadings?loadingPointId=s-kbl', { token: A })).body.find((l: any) => l.status === 'Pending' && !l.blocked);
  const conf = (t: string, id: string) => req('POST', `/loadings/${id}/confirm`, { token: t, body: { truckId: 't2', driverId: 'd3', loadedQty: {}, documents: [] } });
  ok((await conf(D, L.id)).status === 403, 'a director still cannot record a loading');
  const sh = await conf(A, L.id); ok(sh.status === 201, 'the administrator records a loading', sh.body);
  const leg = sh.body.legs[0], cp = leg.passes[0].checkpointId, dep = (t: string) => req('POST', `/legs/${leg.id}/passes`, { token: t, body: { checkpointId: cp, kind: 'departed' } });
  ok((await dep(D)).status === 403, 'a director still cannot check a truck in or out'); const r1 = await dep(A); ok(r1.status < 300, 'the administrator does', [r1.status, r1.body]);
  const b = (await req('GET', '/loadings?loadingPointId=s-kbl', { token: A })).body.find((l: any) => l.blocked); if (b) ok((await conf(A, b.id)).status === 409, 'an unpaid new order is refused for the administrator too'); else ok(false, 'there is an unpaid order to check');
  await e.stop(); console.log(fails ? `${fails} FAILED` : 'all admin access checks passed'); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
