// V3-66: a shipment's truck, driver and route changed after loading (PATCH /shipments/:id). A route to another warehouse
// reroutes it (Gisenyi to Juba): Yonas receives it, Asie is told and no longer sees it. Refusals and who may change it.
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function shipmentEditSuite(env: Env) {
  const c = client(env.base);
  const T = {
    dir: (await c.login('daniel')).accessToken, tf: (await c.login('testfie')).accessToken, kab: (await c.login('kabonge')).accessToken,
    joel: (await c.login('joel')).accessToken, asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken,
  };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const ref = (await req('GET', '/ref', T.tf)).body;
  const list = (await req('GET', '/shipments', T.tf)).body as any[];
  const sh = list.find((s) => s.legs.some((l: any) => l.truckId === 't1' && l.routeId === 'r-nbo-kgl' && l.status !== 'Acknowledged'));
  section('V3-66 · SE-4 who may change a shipment, refusals');
  ok(sh && sh.warehouseId === 'w-kgl', 'truck 1 is on its way to Asie Gisenyi', sh?.warehouseId);
  const leg = sh.legs[0];
  const legs = await env.sql`select truck_id, driver_id, status from legs`;
  const busy = new Set(legs.filter((l) => !['Acknowledged', 'Cancelled'].includes(l.status)).flatMap((l) => [l.truck_id, l.driver_id]));
  const queued = new Set((await env.sql`select truck_id from waiting_entries where status in ('Waiting', 'Assigned')`).map((x) => x.truck_id));
  const cases = leg.lines.reduce((a: number, l: any) => a + l.loadedQty, 0);
  const free = ref.trucks.find((t: any) => !busy.has(t.id) && !queued.has(t.id) && t.active !== false && t.capacityCases >= cases);
  const small = ref.trucks.find((t: any) => !busy.has(t.id) && !queued.has(t.id) && t.active !== false && t.capacityCases < cases);
  const busyTruck = ref.trucks.find((t: any) => t.id !== leg.truckId && busy.has(t.id));
  const busyDriver = ref.drivers.find((d: any) => d.id !== leg.driverId && busy.has(d.id));
  const freeDriver = ref.drivers.find((d: any) => !busy.has(d.id) && d.active !== false);
  for (const [who, tok] of [['the planner', T.kab], ['a loader', T.joel], ['a warehouse manager', T.asie]] as const) expectStatus(await req('PATCH', `/shipments/${sh.id}`, tok, { routeId: 'r-nbo-juba' }), 403, `${who} cannot change a shipment`);
  let r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { truckId: busyTruck.id });
  ok(r.status === 409 && /is on another trip/.test(r.body?.detail), 'a truck on another trip is refused (409)', r);
  r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { driverId: busyDriver.id });
  ok(r.status === 409 && /driving another trip/.test(r.body?.detail), 'a driver on another trip is refused (409)', r);
  if (small) { r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { truckId: small.id }); ok(r.status === 422 && /Pick a bigger truck/.test(r.body?.detail), 'a truck too small is refused', r); }
  r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { routeId: 'r-kla-kgl' });
  ok(r.status === 422 && /where the truck is now/.test(r.body?.detail), 'a route not through where the truck is is refused', r);
  expectStatus(await req('PATCH', `/shipments/${sh.id}`, T.tf, { routeId: 'nope' }), 422, 'an unknown route is refused');
  expectStatus(await req('PATCH', `/shipments/${sh.id}`, T.tf, {}), 422, 'nothing to change is refused');
  expectStatus(await req('PATCH', `/shipments/${sh.id}`, T.tf, { truckId: 7 }), 422, 'a bad value is refused');
  expectStatus(await req('PATCH', '/shipments/no-such', T.tf, { routeId: 'r-nbo-juba' }), 404, 'an unknown shipment is 404');
  const received = list.find((s) => s.status === 'Acknowledged');
  if (received) { r = await req('PATCH', `/shipments/${received.id}`, T.dir, { driverId: freeDriver.id }); ok(r.status === 409 && /received/.test(r.body?.detail), 'a received shipment is refused (409)', r); }

  section('V3-66 · SE-3 truck and driver changed');
  r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { truckId: free.id, driverId: freeDriver.id });
  ok(r.status === 200 && r.body.legs[0].truckId === free.id && r.body.legs[0].driverId === freeDriver.id && r.body.warehouseId === 'w-kgl', 'Testfie changes the truck and driver, same destination', r.body?.legs?.[0]);
  const [row] = await env.sql`select truck_id, driver_id from legs where id = ${leg.id}`;
  ok(row.truck_id === free.id && row.driver_id === freeDriver.id, 'saved on the leg');
  const n1 = await waitFor(async () => (await env.sql`select title from notifications where for_user_id = 'u-asie' and title = 'Shipment changed'`).length > 0);
  ok(n1, 'Asie (receiving) is told the truck changed');

  section('V3-66 · SE-3 reroute Gisenyi to Juba, Yonas receives');
  r = await req('PATCH', `/shipments/${sh.id}`, T.dir, { routeId: 'r-nbo-juba' });
  ok(r.status === 200 && r.body.warehouseId === 'w-juba' && r.body.receivingCompanyId === 'rc-yonas', 'a director reroutes to Juba, Yonas Company receives', r.body?.warehouseId);
  const nl = r.body.legs[0];
  ok(nl.routeId === 'r-nbo-juba' && nl.toId === 'cp-juba' && nl.passes.at(-1).checkpointId === 'cp-juba', 'the leg takes the Juba route', nl);
  const kept = leg.passes.filter((p: any) => p.arrivedAt);
  ok(kept.every((p: any, i: number) => nl.passes[i].checkpointId === p.checkpointId && nl.passes[i].arrivedAt === p.arrivedAt), 'checkpoints already passed stay in the history', nl.passes);
  ok(nl.passes.slice(kept.length).every((p: any) => !p.arrivedAt) && nl.passes.some((p: any) => p.checkpointId === 'cp-nimule'), 'the rest of the stops come from the Juba route');
  const [srow] = await env.sql`select warehouse_id, receiving_company_id from shipments where id = ${sh.id}`;
  ok(srow.warehouse_id === 'w-juba' && srow.receiving_company_id === 'rc-yonas', 'saved on the shipment');
  ok((await req('GET', '/shipments', T.yonas)).body.some((s: any) => s.id === sh.id), 'Yonas now sees the shipment');
  ok(!(await req('GET', '/shipments', T.asie)).body.some((s: any) => s.id === sh.id), 'Asie no longer sees it');
  expectStatus(await req('GET', `/shipments/${sh.id}`, T.asie), 403, 'Asie cannot open it');
  const notes = await waitFor(async () => { const x = await env.sql`select for_user_id, title, body, link from notifications where title in ('Shipment rerouted', 'Shipment coming to you') order by at`; return x.length >= 2 ? x : null; });
  ok(notes?.some((x) => x.for_user_id === 'u-asie' && x.title === 'Shipment rerouted' && /now goes to Yonas Juba/.test(x.body) && !x.link), 'Asie is told by name, without a link she cannot open', notes);
  ok(notes?.some((x) => x.for_user_id === 'u-yonas' && x.title === 'Shipment coming to you' && x.link === `#/shipments/${sh.id}`), 'Yonas is told by name, with the link', notes);

  section('V3-66 · SE-5 audit');
  const rows = await waitFor(async () => { const x = await env.sql`select user_id, method, summary, before, after from audit_log where record_type = 'shipment' and record_id = ${sh.id} order by at, id`; return x.length >= 2 ? x : null; });
  ok(rows && rows[0].user_id === 'u-testfie' && /truck .* to /.test(rows[0].summary) && (rows[0].before as any).truck && (rows[0].after as any).truck === free.reg, 'audit: Testfie changed the truck, before and after', rows?.[0]);
  ok(rows && rows[1].user_id === 'u-daniel' && /rerouted to Yonas Juba \(was Asie Gisenyi\)/.test(rows[1].summary) && (rows[1].before as any).destination === 'Asie Gisenyi' && (rows[1].after as any).destination === 'Yonas Juba', 'audit: Daniel rerouted, before and after', rows?.[1]);
}
