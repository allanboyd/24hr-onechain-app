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
  const raise = (token: string, from = 'w-kgl', to = 'w-juba', qty = 20) => req('POST', '/reexports', token, { fromWarehouseId: from, toWarehouseId: to, entityId: E, lines: [{ productId: P, qty, price: 30 }] });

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
  const taken = new Set(((await req('GET', '/trucks/busy', T.tf)).body as any[]).map((x) => x.truckId)); // V3-88: queued trucks are taken too
  const free = trucks.find((t) => t.active !== false && !taken.has(t.id) && t.defaultDriverId);
  const onTrip = trucks.find((t) => busy.has(t.id));
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: onTrip.id, driverId: free.defaultDriverId });
  ok(r.status === 409 && /on a trip/.test(r.body?.message ?? JSON.stringify(r.body)), 'a truck on a trip is refused', r.body);
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: free.id, driverId: free.defaultDriverId });
  ok(r.status === 200 && r.body.truckId === free.id && r.body.driverId === free.defaultDriverId, 'the officer assigns the truck and driver', r.body);
  ok((await req('GET', `/reexports/${a.id}`, T.asie)).body.truckId === free.id, 'the transfer keeps it');
  expectStatus(await req('POST', `/reexports/${a.id}/truck`, T.yonas, { truckId: free.id, driverId: free.defaultDriverId }), 403, 'Yonas (receiving side): 403');
  expectStatus(await req('POST', `/reexports/${a.id}/truck`, T.gl, { truckId: free.id, driverId: free.defaultDriverId }), 403, 'the loader does not plan the truck: 403');
  r = await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', entityId: E, lines: [{ productId: P, qty: 5, price: 30 }], truckId: onTrip.id, driverId: free.defaultDriverId });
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

  section('V3-85 · new prices at the receiving warehouse, set when raised');
  r = await req('POST', '/reexports', T.tf, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', entityId: E, lines: [{ productId: P, qty: 5 }] });
  ok(r.status === 422 && /Enter the new price at/.test(r.body?.detail ?? ''), 'a transfer without its new price: 422', r.body);
  r = await req('POST', '/reexports', T.tf, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', entityId: E, lines: [{ productId: P, qty: 5, price: 0 }] });
  ok(r.status === 422, 'a price of zero: 422', r.body);
  ok(a.lines[0].price === 30 && a.lines[0].priceById === 'u-testfie', 'the price is kept on the transfer with who set it', a.lines[0]);
  r = await req('POST', `/reexports/${b.id}/prices`, T.asie, { prices: { [P]: 31.25 } });
  ok(r.status === 403 || r.status === 409, 'Asie\'s transfer is loaded: its prices no longer change here', r.status);
  r = await raise(T.asie); const e2 = r.body;
  r = await req('POST', `/reexports/${e2.id}/prices`, T.asie, { prices: { [P]: 31.25 } });
  ok(r.status === 200 && r.body.lines[0].price === 31.25, 'Asie (sending manager) changes the price before loading', r.body);
  expectStatus(await req('POST', `/reexports/${e2.id}/prices`, T.yonas, { prices: { [P]: 99 } }), 403, 'Yonas (receiving side) can\'t change it on the transfer');
  expectStatus(await req('POST', `/reexports/${e2.id}/prices`, T.gl, { prices: { [P]: 99 } }), 403, 'the loader can\'t');
  expectStatus(await req('POST', '/selling-prices', T.asie, { productId: P, warehouseId: 'w-juba', price: 31.25 }), 403, 'Selling prices still refuses a manager another warehouse\'s price');
  await req('POST', `/reexports/${e2.id}/cancel`, T.asie, { reason: 'QA' });
  r = await req('GET', `/reexports/estimate?from=w-kgl&to=w-juba&entityId=${E}&productIds=${P}`, T.tf);
  ok(r.status === 200 && typeof r.body.lines[0].base === 'number' && 'estLanding' in r.body.lines[0] && 'priceHere' in r.body.lines[0], 'the officer gets the figures for pricing', r.body);
  ok(r.status === 200 && (r.body.trips === 0 ? r.body.lines[0].estLanding === null : r.body.lines[0].estLanding > r.body.lines[0].base), 'estimated landing = landing at Gisenyi + transfer cost per case of past trips (none: -)', r.body);
  expectStatus(await req('GET', `/reexports/estimate?from=w-kgl&to=w-juba&productIds=${P}`, T.yonas), 403, 'Yonas: not his to raise from Gisenyi, 403');
  expectStatus(await req('GET', `/reexports/estimate?from=w-kgl&to=w-juba&productIds=${P}`, T.gl), 403, 'the loader: 403');
  r = await req('POST', `/reexports/${a.id}/prices`, T.tf, { prices: { [P]: 40 } });
  ok(r.status === 409, 'loaded: change it in Selling prices instead (409)', r.body);
  const gl1 = ((await req('GET', '/reexports', T.gl)).body as any[]).find((y) => y.id === a.id);
  ok(gl1 && gl1.lines.every((l: any) => !('price' in l)), 'the loader sees no prices on the list', gl1?.lines);

  section('V3-85 · landing for information: directors, the officer, the managers of either warehouse');
  const v = async (tok: string, id = shA) => (await req('GET', `/reexports/transfer/${id}`, tok)).body;
  for (const [who, tok] of [['Testfie', T.tf], ['a director', T.dir], ['Yonas (Juba, receiving)', T.yonas], ['Asie (Gisenyi, sending)', T.asie]] as const) {
    const x = await v(tok); const l = x.lines?.[0];
    ok(x.showsLanding && typeof l?.base === 'number' && typeof l?.landing === 'number' && l?.newPrice === 30 && x.canSetPrice === false, `${who}: landing and the new price, no pricing here`, x.lines?.[0]);
  }
  let x = await v(T.gl);
  ok(!x.showsLanding && !('landing' in x.lines[0]) && !('base' in x.lines[0]) && !('newPrice' in x.lines[0]), 'the loader: no landing, no prices', x.lines[0]);
  r = await req('POST', '/reexports', T.tf, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-goma', entityId: E, lines: [{ productId: P, qty: 5, price: 30 }] });
  if (r.status === 201) {
    const ld = await req('POST', `/reexports/${r.body.id}/load`, T.tf, { market: { company: 'QA Movers', reg: 'RAD 385G', driverName: 'QA Driver 4' } });
    const y = await req('GET', `/reexports/transfer/${ld.body.shipmentId}`, T.yonas);
    ok(y.status !== 200 || (!y.body.showsLanding && !('landing' in y.body.lines[0])), 'Yonas: nothing on a transfer between other warehouses', y.status);
  } else ok(false, 'raise Gisenyi → Goma', r.body);

  section('V3-85 · trip costs, then the new prices apply at receipt');
  x = await v(T.dir);
  ok(x.costsEntered === false, 'trip costs not entered yet');
  const trips = (await req('GET', '/finance/trips', T.tf)).body as any[];
  const t = trips.find((y) => y.shipment.id === shA);
  ok(t && (t.landingLines?.length ?? 0) > 0 && t.goods === undefined, 'Testfie: the trip carries the landing per case (cost sheet), not the goods value', t && { landingLines: t.landingLines?.length, goods: t.goods });
  expectStatus(await req('GET', '/finance/trips', T.yonas), 403, 'Yonas does not open the trip costs');
  r = await req('PUT', `/finance/trips/${shA}/no-extra-costs`, T.tf, { on: true });
  ok(r.status === 200, 'the officer marks it "No extra costs"', r.body);
  ok((await v(T.dir)).costsEntered === true, 'the trip costs step is done');
  const inForce = async () => ((await req('GET', '/selling-prices', T.dir)).body as any[]).filter((y) => y.shipmentId === shA);
  ok((await inForce()).length === 0, 'not in force before the goods are received');
  const legA = (await req('GET', `/shipments/${shA}`, T.dir)).body.legs[0];
  await req('POST', `/legs/${legA.id}/dispatch`, T.gl, {});
  r = await req('POST', `/legs/${legA.id}/acknowledgement`, T.yonas, { receiverName: 'Yonas', lines: [{ productId: P, received: 20, damaged: 0 }] });
  ok(r.status === 201, 'Yonas receives it at Juba (no price step)', r.body);
  const sp = await inForce();
  ok(sp.length === 1 && sp[0].price === 30 && sp[0].warehouseId === 'w-juba' && sp[0].byUserId === 'u-testfie', 'received: the new price is in force at Juba, by the officer who set it', sp);
  const audit = (await req('GET', '/audit?limit=200', T.dir)).body;
  const rows = (Array.isArray(audit) ? audit : audit?.rows ?? []) as any[];
  ok(rows.some((y) => /Price at .*Juba set on transfer .* by /.test(y.summary ?? '')), 'audit: "Price at Juba set on transfer <ref> by <name>"', rows.slice(0, 3).map((y) => y.summary));
}
