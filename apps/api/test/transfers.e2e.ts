// V3-21 on a real API: goods go from any warehouse to any other, once, and only from a warehouse you run.
// Run: cd apps/api && node -r @swc-node/register test/transfers.e2e.ts   (needs `docker compose up -d db`)
import { boot, client, enterTripCosts } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } else console.log('ok  ', m); };
(async () => {
  const e = await boot('btw_transfers', 3195); const { req } = client(e.base) as any;
  const login = async (u: string) => (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken;
  const T: Record<string, string> = {}; for (const u of ['daniel', 'asie', 'yonas', 'kabonge', 'testfie']) T[u] = await login(u);
  const WHS = ['w-kgl', 'w-goma', 'w-juba'], RUNS: Record<string, string> = { 'w-kgl': 'asie', 'w-goma': 'asie', 'w-juba': 'yonas' };
  const stockOf = async () => (await req('GET', '/warehouse/stock', { token: T.daniel })).body as any[];
  const held = (st: any[], w: string, p: string, c: string) => st.find((r) => r.warehouseId === w && r.productId === p && r.entityId === c)?.held ?? 0;
  let n = 0;
  for (const from of WHS) for (const to of WHS.filter((x) => x !== from)) {
    const st = await stockOf(); const row = st.find((r) => r.warehouseId === from && r.held >= 20);
    const who = T[RUNS[from]], H = { 'x-entity-id': row.entityId };
    const o = await req('POST', '/reexports', { token: who, headers: H, body: { fromWarehouseId: from, toWarehouseId: to, entityId: row.entityId, lines: [{ productId: row.productId, qty: 10, price: 30 }] } });
    if (o.status >= 300) { ok(false, `${from} → ${to} raised`, [o.status, o.body]); continue; }
    const l = await req('POST', `/reexports/${o.body.id}/load`, { token: who, headers: H, body: { market: { company: 'Test', reg: `RAD 9${n}0T`, driverName: `Driver ${n++}`, driverPhone: '' }, loadedQty: { [row.productId]: 10 } } });
    if (l.status >= 300) { ok(false, `${from} → ${to} loaded`, [l.status, l.body]); continue; }
    const mid = await stockOf();
    ok(held(mid, from, row.productId, row.entityId) === row.held - 10, `${from} → ${to}: 10 cases leave the stock once`);
    const sh = (await req('GET', `/shipments/${l.body.shipmentId}`, { token: T.daniel })).body; const leg = sh.legs[0];
    const passes = leg.passes.map((p: any) => p.checkpointId); ok(passes.length >= 2 && (await e.sql`select stops from routes where id = ${o.body.routeId}`)[0].stops.length >= 2, `${from} → ${to}: a trip with ${passes.length} stops (${o.body.routeId})`);
    // the sender hands over, the truck runs every stop, the other end receives
    const d = await req('POST', `/legs/${leg.id}/passes`, { token: who, headers: H, body: { checkpointId: leg.passes[0].checkpointId, kind: 'departed' } });
    ok(d.status < 300, `${from} → ${to}: the sending warehouse hands it over`, [d.status, d.body]);
    for (const x of leg.passes.slice(1)) for (const kind of x === leg.passes.at(-1) ? ['arrived'] : ['arrived', 'departed']) { const r = await req('POST', `/legs/${leg.id}/passes`, { token: T.testfie, body: { checkpointId: x.checkpointId, kind } }); if (r.status >= 300) ok(false, `${from} → ${to}: ${kind} ${x.checkpointId}`, [r.status, r.body]); }
    await enterTripCosts(e, sh.id); // V3-67: receiving waits for the trip costs
    const ack = await req('POST', `/legs/${leg.id}/acknowledgement`, { token: T[RUNS[to]], headers: H, body: { receiverName: RUNS[to], lines: [{ productId: row.productId, expected: 10, received: 10, damaged: 0 }] } });
    const end = await stockOf();
    ok(ack.status < 300 && held(end, to, row.productId, row.entityId) === held(mid, to, row.productId, row.entityId) + 10 && held(end, from, row.productId, row.entityId) === row.held - 10, `${from} → ${to}: received once at the other end`, [ack.status, ack.body]);
    ok((await req('GET', `/reexports/${o.body.id}`, { token: who })).body.status === 'Delivered', `${from} → ${to}: delivered`);
  }
  const one = { entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: 1, price: 30 }] };
  ok((await req('POST', '/reexports', { token: T.yonas, body: { ...one, fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba' } })).status === 403, 'not from a warehouse you do not run');
  ok((await req('POST', '/reexports', { token: T.kabonge, body: { ...one, fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba' } })).status === 403, 'not a planner');
  ok((await req('POST', '/reexports', { token: T.asie, headers: { 'x-entity-id': 'e-btw' }, body: { ...one, fromWarehouseId: 'w-kgl', toWarehouseId: 'w-kgl' } })).status === 422, 'not to the same warehouse');
  await e.stop(); console.log(fails ? `${fails} FAILED` : 'all transfer checks passed'); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
