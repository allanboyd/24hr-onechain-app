// V3-85: goods transfers as one flow. Who raises, assigns the truck and loads (loaders of the sending warehouse too), the
// list over all of a person's companies, the truck rules, prices from loading, and who sees the landing figures: full for
// directors and the truck follow-up officer, the landing per case for the receiving warehouse's managers, none for others.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function transferLoadSuite(env: Env) {
  const c = client(env.base);
  // a warehouse loader at Gisenyi (demo seed: u-gis-loader)
  const T = { dir: (await c.login('daniel')).accessToken, asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken, tf: (await c.login('testfie')).accessToken,
    gl: (await c.login('gis-loader')).accessToken, joel: (await c.login('joel')).accessToken, kab: (await c.login('kabonge')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown, headers?: Record<string, string>) => c.req(m, p, { token, body, headers });
  const P = 'p-b500', E = 'e-btw';
  const raise = (token: string, from = 'w-kgl', to = 'w-juba', qty = 20) => req('POST', '/reexports', token, { fromWarehouseId: from, toWarehouseId: to, entityId: E, lines: [{ productId: P, qty }] });

  section('V3-85 · the officer reads the stock she raises from');
  const st = await req('GET', '/warehouse/stock', T.tf);
  ok(st.status === 200 && (st.body as any[]).some((x) => x.warehouseId === 'w-kgl' && x.held > 0), 'Testfie: cases held per warehouse (for the new transfer form)', st.status);

  section('V3-85 · who raises a goods transfer');
  let r = await raise(T.tf); ok(r.status === 201, 'the truck follow-up officer raises (any warehouse)', r.body); const a = r.body;
  r = await raise(T.asie); ok(r.status === 201, 'Asie raises from Gisenyi', r.body); const b = r.body;
  r = await raise(T.dir); ok(r.status === 201, 'a director raises', r.body); const d = r.body;
  expectStatus(await raise(T.yonas), 403, 'Yonas: not from Gisenyi, 403');
  expectStatus(await raise(T.gl), 403, 'the Gisenyi loader loads only: raising is 403');
  expectStatus(await raise(T.joel), 403, 'a supplier loader: 403');
  expectStatus(await raise(T.kab), 403, 'a planner without goods transfers: 403');

  section('V3-85 · the truck: assigned before loading, the same rules as the other pickers');
  const trucks = (await req('GET', '/ref', T.dir)).body.trucks as any[];
  const busy = new Set(((await req('GET', '/trucks/busy', T.tf)).body as any[]).filter((x) => x.why === 'trip').map((x) => x.truckId));
  ok(busy.size > 0, 'the officer sees the trucks on a trip', [...busy]);
  const free = trucks.find((t) => t.active !== false && !busy.has(t.id) && t.defaultDriverId);
  const onTrip = trucks.find((t) => busy.has(t.id));
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: onTrip.id, driverId: free.defaultDriverId });
  ok(r.status === 409 && /on a trip/.test(r.body?.message ?? JSON.stringify(r.body)), 'a truck on a trip is refused', r.body);
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: free.id, driverId: free.defaultDriverId });
  ok(r.status === 200 && r.body.truckId === free.id && r.body.driverId === free.defaultDriverId, 'the officer assigns the truck and driver', r.body);
  ok((await req('GET', `/reexports/${a.id}`, T.asie)).body.truckId === free.id, 'the transfer keeps it');
  expectStatus(await req('POST', `/reexports/${a.id}/truck`, T.yonas, { truckId: free.id, driverId: free.defaultDriverId }), 403, 'Yonas (receiving side): 403');
  expectStatus(await req('POST', `/reexports/${a.id}/truck`, T.gl, { truckId: free.id, driverId: free.defaultDriverId }), 403, 'the loader does not plan the truck: 403');
  r = await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', entityId: E, lines: [{ productId: P, qty: 5 }], truckId: onTrip.id, driverId: free.defaultDriverId });
  ok(r.status === 409, 'raising with a truck on a trip: 409', r.body);

  section('V3-85 · who loads');
  expectStatus(await req('POST', `/reexports/${a.id}/load`, T.yonas, { truckId: free.id, driverId: free.defaultDriverId }), 403, 'Yonas: 403');
  expectStatus(await req('POST', `/reexports/${a.id}/load`, T.joel, { truckId: free.id, driverId: free.defaultDriverId }), [403, 404], 'a supplier loader: refused');
  ok(((await req('GET', '/reexports', T.gl)).body as any[]).some((x) => x.id === a.id), 'the Gisenyi loader lists the transfers leaving Gisenyi');
  r = await req('POST', `/reexports/${a.id}/load`, T.gl, { truckId: free.id, driverId: free.defaultDriverId });
  ok(r.status === 200 && r.body.status === 'Loaded' && r.body.loadedById === 'u-gis-loader', 'the Gisenyi loader loads it', r.body);
  const shA = r.body.shipmentId as string;
  const sh = (await req('GET', `/shipments/${shA}`, T.gl)).body;
  ok(sh?.legs?.[0]?.truckId === free.id && sh.legs[0].driverId === free.defaultDriverId, 'the shipment carries the assigned truck and driver; the loader sees it', sh?.legs?.[0]);
  const drv = (await req('GET', `/shipments/${shA}`, T.dir)).body.legs[0].driverId;
  ok(drv === free.defaultDriverId, 'the driver is on the trip');
  r = await req('POST', `/reexports/${b.id}/load`, T.tf, { market: { company: 'QA Movers', reg: 'RAD 385Q', driverName: 'QA Driver' } });
  ok(r.status === 200, 'the officer loads (market truck)', r.body);
  r = await req('POST', `/reexports/${d.id}/load`, T.asie, { market: { company: 'QA Movers', reg: 'RAD 385R', driverName: 'QA Driver 2' } });
  ok(r.status === 200, 'Asie loads at her warehouse', r.body);
  const shD = r.body.shipmentId as string;

  section('V3-85 · the list over all of a person\'s companies');
  const inBtw = (await req('GET', '/reexports', T.asie, undefined, { 'X-Entity-Id': E })).body as any[];
  const all = (await req('GET', '/reexports?all=1', T.asie, undefined, { 'X-Entity-Id': E })).body as any[];
  ok(inBtw.every((x) => x.entityId === E) && all.some((x) => x.entityId !== E) && all.length > inBtw.length, 'Asie in BTW: ?all=1 adds the transfers of her other companies', { inBtw: inBtw.length, all: all.length });
  ok(((await req('GET', '/reexports?all=1', T.yonas)).body as any[]).every((x) => x.toWarehouseId === 'w-juba' || x.fromWarehouseId === 'w-juba'), '?all=1 keeps the warehouse scope');

  section('V3-85 · landing figures: officer and directors full, the receiving managers the landing per case');
  const v = async (tok: string, id = shA) => (await req('GET', `/reexports/transfer/${id}`, tok)).body;
  for (const [who, tok] of [['Testfie', T.tf], ['a director', T.dir]] as const) {
    const x = await v(tok); const l = x.lines?.[0];
    ok(x.showsLanding && x.showsBuildUp && typeof l?.base === 'number' && typeof l?.transferCosts === 'number' && typeof l?.landing === 'number', `${who}: base, transfer costs, landing`, x);
  }
  let x = await v(T.yonas);
  ok(x.showsLanding && !x.showsBuildUp && typeof x.lines[0].landing === 'number' && !('base' in x.lines[0]) && !('transferCosts' in x.lines[0]), 'Yonas (transfer to Juba, his): the landing per case only', x.lines[0]);
  x = await v(T.asie);
  ok(!x.showsLanding && !('landing' in x.lines[0]), 'Asie (Gisenyi → Juba, not hers to price): no landing', x.lines[0]);
  x = await v(T.gl);
  ok(!x.showsLanding && !('landing' in x.lines[0]) && !('base' in x.lines[0]), 'the loader: no landing', x.lines[0]);
  // a transfer to Asie's warehouse: Juba → Gisenyi
  // Juba receives Asie's transfer first (no extra costs), then sends some back to Gisenyi
  await req('PUT', `/finance/trips/${shD}/no-extra-costs`, T.tf, { on: true });
  const legD = (await req('GET', `/shipments/${shD}`, T.dir)).body.legs[0];
  await req('POST', `/legs/${legD.id}/dispatch`, T.asie, {});
  r = await req('POST', `/legs/${legD.id}/acknowledgement`, T.yonas, { receiverName: 'Yonas', lines: [{ productId: P, received: 20, damaged: 0 }] });
  ok(r.status === 201, 'Yonas receives Asie\'s transfer at Juba', r.body);
  const jubaHeld = ((await req('GET', '/warehouse/stock', T.yonas)).body as any[]).find((s) => s.warehouseId === 'w-juba' && s.entityId === E && s.held >= 10);
  if (jubaHeld) {
    r = await req('POST', '/reexports', T.yonas, { fromWarehouseId: 'w-juba', toWarehouseId: 'w-kgl', entityId: E, lines: [{ productId: jubaHeld.productId, qty: 10 }] });
    ok(r.status === 201, 'Yonas raises Juba → Gisenyi', r.body);
    const ld = await req('POST', `/reexports/${r.body.id}/load`, T.yonas, { market: { company: 'QA Movers', reg: 'SSD 385J', driverName: 'QA Driver 3' } });
    ok(ld.status === 200, 'Yonas loads it', ld.body);
    x = await v(T.asie, ld.body.shipmentId);
    ok(x.showsLanding && !x.showsBuildUp && typeof x.lines[0].landing === 'number' && !('base' in x.lines[0]), 'Asie (transfer to Gisenyi, hers): the landing per case only', x.lines[0]);
    ok(x.canSetPrice === true, 'Asie may price it at Gisenyi while it is on the way');
    x = await v(T.yonas, ld.body.shipmentId);
    ok(!x.showsLanding && !('landing' in x.lines[0]), 'Yonas (sending side of that one): no landing', x.lines[0]);
  } else ok(false, 'seed: Juba holds stock to send back');

  section('V3-85 · trip costs and prices on the way');
  x = await v(T.dir);
  ok(x.costsEntered === false, 'trip costs not entered yet');
  const trips = (await req('GET', '/finance/trips', T.tf)).body as any[];
  const t = trips.find((y) => y.shipment.id === shA);
  ok(t && (t.landingLines?.length ?? 0) > 0 && t.goods === undefined, 'Testfie: the trip carries the landing per case (cost sheet), not the goods value', t && { landingLines: t.landingLines?.length, goods: t.goods });
  r = await req('PUT', `/finance/trips/${shA}/no-extra-costs`, T.tf, { on: true });
  ok(r.status === 200, 'the officer marks it "No extra costs"', r.body);
  ok((await v(T.dir)).costsEntered === true, 'the trip costs step is done');
  expectStatus(await req('GET', '/finance/trips', T.yonas), 403, 'Yonas does not open the trip costs');
  x = await v(T.yonas);
  ok(x.canSetPrice && !x.received, 'Yonas may set the price while the truck is on its way');
  r = await req('POST', '/selling-prices', T.yonas, { productId: P, warehouseId: 'w-juba', price: x.lines[0].recommended, shipmentId: shA, recommended: x.lines[0].recommended });
  ok(r.status === 201, 'Yonas sets the price on the way', r.body);
  ok((await v(T.dir)).lines[0].setHere, 'it counts for this transfer');
}
