// V3-93: warehouses are loading points for goods transfers, on the server. Testfie queues trucks at Juba (positions, busy
// truck refused, reorder) and assigns a queued truck to a transfer; Yonas, the Juba warehouse manager, loads without being a
// loader; a loader assigned to Juba loads; the Gisenyi loader is refused at Juba; cancelling puts the truck back in the queue.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function warehouseQueuesSuite(env: Env) {
  const c = client(env.base);
  const login = async (who: string, secret?: string) => (await c.login(who, secret)).accessToken;
  const T = { tf: await login('testfie'), dir: await login('daniel'), gl: await login('gis-loader'), yonas: await login('yonas'), joel: await login('joel') };
  const req = (m: string, p: string, token: string, body?: unknown, headers?: Record<string, string>) => c.req(m, p, { token, body, headers });
  const E = 'e-btw', H = { 'X-Entity-Id': E }, WH = 'w-juba';
  const ref = (await req('GET', '/ref', T.dir)).body;
  const juba = ref.warehouses.find((w: any) => w.id === WH), gis = ref.warehouses.find((w: any) => w.id === 'w-kgl');

  section('V3-93 · setup: a road from Juba, Juba stock, a Juba loader');
  let r = await req('POST', '/masterdata/routes', T.dir, { name: 'QA Juba to Gisenyi', distanceKm: 1410, stops: [{ checkpointId: juba.checkpointId, plannedHours: 0, plannedDwellHours: 0 }, { checkpointId: gis.checkpointId, plannedHours: 60, plannedDwellHours: 0 }] });
  expectStatus(r, 201, 'a director adds a route Juba → Gisenyi');
  const stock = ((await req('GET', `/warehouse/stock?warehouseId=${WH}`, T.dir, undefined, H)).body as any[]).filter((x) => x.entityId === E && x.held >= 40);
  ok(stock.length > 0, 'Juba holds stock of BTW', stock.length);
  const P = stock[0]?.productId;
  r = await req('POST', '/users', T.dir, { name: 'QA Juba Loader', phone: '+211900093001', roles: ['loader'], entityIds: ['e-btw', 'e-nud', 'e-kivu'], warehouseIds: [WH], pin: '9301' });
  expectStatus(r, 201, 'a director assigns a loader to the Juba warehouse (Loading points: Juba)');
  const T2 = { jl: await login('+211900093001', '9301') };
  const raise = (tk = T.yonas) => req('POST', '/reexports', tk, { fromWarehouseId: WH, toWarehouseId: 'w-kgl', entityId: E, lines: [{ productId: P, qty: 10, price: 40 }] }, H);

  section('V3-93 · Testfie queues trucks at Juba');
  const busy = new Set(((await req('GET', '/trucks/busy', T.tf)).body as any[]).map((x) => x.truckId));
  const free = (ref.trucks as any[]).filter((t) => t.active !== false && !busy.has(t.id) && t.defaultDriverId);
  ok(free.length >= 3, 'three free trucks', free.length);
  const [t1, t2, t3] = free;
  const add = (tk: string, t: any, lp = WH) => req('POST', `/loading-points/${lp}/waiting`, tk, { truckId: t.id, driverId: t.defaultDriverId, entityId: E }, H);
  r = await add(T.tf, t1); expectStatus(r, 201, 'Testfie adds a truck to the Juba queue');
  ok(r.body.position === 1 && r.body.loadingPointId === WH, 'it is #1 at Juba', r.body);
  r = await add(T.tf, t2); ok(r.status === 201 && r.body.position === 2, 'the next truck is #2', r.body);
  r = await add(T.tf, t1, 'w-kgl'); ok(r.status === 409 && /waiting list/.test(JSON.stringify(r.body)), 'a busy truck is refused at another warehouse (409)', r.body);
  r = await add(T.tf, t1, 's-kbl'); ok(r.status === 409, 'and at a supplier point (409)', r.body);
  const bz = ((await req('GET', '/trucks/busy', T.tf)).body as any[]).find((x) => x.truckId === t1.id);
  ok(bz?.why === 'queued' && bz.at === WH && /Juba queue/.test(bz.place), 'busy trucks say the Juba queue', bz);
  let q = ((await req('GET', `/waiting?loadingPointId=${WH}`, T.tf, undefined, H)).body as any[]).filter((w) => w.status === 'Waiting');
  ok(q.map((w) => w.truckId).join() === [t1.id, t2.id].join() && q.map((w) => w.position).join() === '1,2', 'the queue: positions 1, 2 in arrival order', q);
  const e2 = q.find((w) => w.truckId === t2.id);
  r = await req('POST', `/waiting/${e2.id}/move`, T.tf, { position: 1 }, H); ok(r.status === 200 && r.body.position === 1, 'Testfie moves the second truck to #1', r.body);
  r = await req('POST', `/waiting/${e2.id}/move`, T.dir, { position: 2 }, H); ok(r.status === 200, 'a director reorders a warehouse queue too', r.body);
  r = await req('POST', `/waiting/${e2.id}/move`, T.dir, { position: 1 }, H);
  expectStatus(await add(T.gl, t3), 403, 'the Gisenyi loader cannot change the Juba queue');
  expectStatus(await add(T.joel, t3), 403, 'a supplier-point loader cannot change a warehouse queue');
  ok(((await req('GET', `/waiting?loadingPointId=${WH}`, T.yonas, undefined, H)).body as any[]).length >= 2, 'Yonas sees the Juba queue');
  ok(((await req('GET', `/waiting?loadingPointId=${WH}`, T.gl, undefined, H)).body as any[]).length === 0, 'the Gisenyi loader does not see it');

  section('V3-93 · a transfer takes its truck from the queue');
  const a = (await raise()).body; ok(a?.id, 'Yonas raises a transfer Juba → Gisenyi', a);
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: t2.id, driverId: t2.defaultDriverId }, H);
  ok(r.status === 200 && r.body.truckId === t2.id, 'Testfie assigns #1 in the Juba queue to it (a queued truck is free for its own warehouse)', r.body);
  q = (await req('GET', `/waiting?loadingPointId=${WH}`, T.tf, undefined, H)).body as any[];
  ok(q.find((w) => w.truckId === t2.id)?.status === 'Assigned' && q.find((w) => w.truckId === t1.id)?.position === 1, 'the assigned truck leaves the queue; the other is #1 again', q.map((w) => [w.truckId, w.status, w.position]));
  const b = (await raise(T.tf)).body;
  r = await req('POST', `/reexports/${b.id}/truck`, T.tf, { truckId: t2.id, driverId: t2.defaultDriverId }, H);
  ok(r.status === 409 && /waiting list/.test(JSON.stringify(r.body)), 'another transfer cannot take an assigned truck (409)', r.body);

  section('V3-93 · who loads at Juba');
  expectStatus(await req('POST', `/reexports/${a.id}/load`, T.gl, { truckId: t2.id, driverId: t2.defaultDriverId }, H), 404, 'the Gisenyi loader is refused at Juba (does not see it)');
  expectStatus(await req('POST', `/reexports/${a.id}/load`, T.joel, { truckId: t2.id, driverId: t2.defaultDriverId }, H), 404, 'a supplier-point loader is refused (does not see it)');
  r = await req('POST', `/reexports/${a.id}/load`, T.yonas, { truckId: t2.id, driverId: t2.defaultDriverId }, H);
  ok(r.status === 200 && r.body.status === 'Loaded', 'Yonas, the Juba manager, loads it without being a loader', r.body);
  ok(((await req('GET', `/waiting?loadingPointId=${WH}`, T.tf, undefined, H)).body as any[]).find((w) => w.truckId === t2.id)?.status === 'Loaded', 'its queue entry is Loaded');
  r = await req('POST', `/reexports/${b.id}/truck`, T.tf, { truckId: t1.id, driverId: t1.defaultDriverId }, H);
  ok(r.status === 200, 'Testfie assigns the next queued truck to the second transfer', r.body);
  expectStatus(await req('POST', `/reexports/${b.id}/truck`, T2.jl, { truckId: t1.id, driverId: t1.defaultDriverId }, H), 403, 'the Juba loader cannot assign trucks (planning is not his)');
  expectStatus(await req('POST', '/reexports', T2.jl, { fromWarehouseId: WH, toWarehouseId: 'w-kgl', entityId: E, lines: [{ productId: P, qty: 5, price: 40 }] }, H), 403, 'the Juba loader cannot raise a transfer');
  const seen = ((await req('GET', '/reexports', T2.jl, undefined, H)).body as any[]).find((o) => o.id === b.id);
  ok(seen && seen.lines.every((l: any) => l.price === undefined), 'the Juba loader sees the transfer without prices', seen?.lines);
  r = await req('POST', `/reexports/${b.id}/load`, T2.jl, { truckId: t1.id, driverId: t1.defaultDriverId }, H);
  ok(r.status === 200 && r.body.status === 'Loaded', 'the loader assigned to Juba loads it', r.body);

  section('V3-93 · cancel and remove give the truck back');
  r = await add(T.tf, t3); ok(r.status === 201, 'Testfie queues a third truck at Juba', r.body);
  const c3 = (await raise(T.tf)).body;
  await req('POST', `/reexports/${c3.id}/truck`, T.tf, { truckId: t3.id, driverId: t3.defaultDriverId }, H);
  r = await req('POST', `/reexports/${c3.id}/cancel`, T.tf, { reason: 'QA' }, H); ok(r.status === 200 || r.status === 201, 'Testfie cancels the transfer', r.body);
  const e3 = ((await req('GET', `/waiting?loadingPointId=${WH}`, T.tf, undefined, H)).body as any[]).find((w) => w.truckId === t3.id);
  ok(e3?.status === 'Waiting' && e3.position === 1, 'its truck waits again at the front of the queue', e3);
  const c4 = (await raise(T.tf)).body;
  await req('POST', `/reexports/${c4.id}/truck`, T.tf, { truckId: t3.id, driverId: t3.defaultDriverId }, H);
  r = await req('DELETE', `/waiting/${e3.id}`, T.tf, { reason: 'QA' }, H); ok(r.status === 200, 'Testfie removes the assigned truck from the queue', r.body);
  ok(!((await req('GET', `/reexports/${c4.id}`, T.tf, undefined, H)).body?.truckId), 'the transfer has no truck any more');
}
