// V3-51: routes and checkpoints added and edited (rules + the demo, same as the API); places without a pin.
import * as api from '../src/index';
import * as R from '../src/rules';
import { validateSupplier } from '../src/static-data';
import { truckDesk } from '../src/trucks';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d ?? ''); } else console.log('ok  ', m); };
const status = async (f: () => Promise<unknown>) => { try { await f(); return 200; } catch (e) { return (e as { status?: number }).status ?? 500; } };

// ---- rules -----------------------------------------------------------------------------------------------------------
ok(R.pinError({}) === null && R.pinError({ lat: null, lng: null }) === null, 'PIN-1 no pin is fine');
ok(/not valid/.test(R.pinError({ lat: 1 }) ?? '') && /not valid/.test(R.pinError({ lng: 1, lat: null }) ?? ''), 'PIN-1 half a pin is refused');
ok(/Latitude/.test(R.pinError({ lat: 91, lng: 0 }) ?? '') && /Longitude/.test(R.pinError({ lat: 0, lng: -181 }) ?? ''), 'PIN-1 out of range');
ok(R.hasPin({ lat: 0, lng: 0 }) && !R.hasPin({ lat: null, lng: 3 }) && !R.hasPin(undefined), 'hasPin: 0,0 is a pin, null is not');
const others = [{ id: 'a', name: 'Malaba border', country: 'KE' }];
ok(R.validateCheckpoint({ name: 'Busia', kind: 'border', country: 'Kenya' }, others).length === 0, 'RC-1 a checkpoint without a pin passes');
ok(R.validateCheckpoint({ name: 'malaba BORDER', kind: 'border', country: 'Kenya' }, others).some((e) => /already/.test(e)), 'RC-1 the same name in the same country (Kenya = KE) is refused');
ok(R.validateCheckpoint({ name: 'Malaba border', kind: 'border', country: 'Uganda' }, others).length === 0, 'RC-1 the same name in another country is fine');
ok(R.validateCheckpoint({ name: 'Malaba border', kind: 'border', country: 'KE' }, others, 'a').length === 0, 'RC-1 editing itself is not a duplicate');
ok(R.validateCheckpoint({ name: 'X', kind: 'warehouse', country: 'KE' }, []).some((e) => /type/.test(e)), 'RC-1 warehouse checkpoints are not made here');
ok(R.validateCheckpoint({ name: 'X', kind: 'town', country: 'KE', radiusM: 40 }, []).some((e) => /radius/i.test(e)) && R.validateCheckpoint({ name: 'X', kind: 'town', country: 'KE', radiusM: 5000 }, []).length === 0, 'RC-1 radius 50 to 5,000 m');
ok(R.uniqueCheckpointCodes('Malaba border (KE/UG)', 'border', ['MALABA'])[0] === 'MALABA2' && R.uniqueCheckpointCodes('Busia', 'town', ['MALABA'])[0] === 'BUSIA', 'RC-1 codes stay unique');
const st = (id: string, h: number, d = 0) => ({ checkpointId: id, plannedHours: h, plannedDwellHours: d });
const ids = ['a', 'b', 'c'];
ok(R.validateRoute({ name: 'R', stops: [st('a', 0, 2), st('b', 2), st('c', 5)] }, ids).length === 0, 'RC-2 a good route');
ok(R.validateRoute({ name: 'R', stops: [st('a', 0), st('a', 3)] }, ids).some((e) => /only once/.test(e)), 'RC-2 a checkpoint only once');
ok(R.validateRoute({ name: 'R', code: 'NBO-GOM', stops: [st('a', 0), st('b', 3)] }, ids, [{ id: 'r1', code: 'nbo-gom' }]).some((e) => /already used/.test(e)), 'RC-2 the code is unique');
ok(R.validateRoute({ name: 'R', code: 'NBO-GOM', stops: [st('a', 0), st('b', 3)] }, ids, [{ id: 'r1', code: 'NBO-GOM' }], 'r1').length === 0, 'RC-2 a route keeps its own code');
ok(R.validateRoute({ name: 'R', code: 'bad code!', stops: [st('a', 0), st('b', 3)] }, ids).some((e) => /Code/.test(e)), 'RC-2 code format');
ok(R.validateRoute({ name: 'R', distanceKm: 1.5, stops: [st('a', 0), st('b', 3)] }, ids).some((e) => /Distance/.test(e)), 'RC-2 whole km');
ok(R.routeStopsChanged([st('a', 0), st('b', 1)], [st('a', 0), st('b', 9)]) === false && R.routeStopsChanged([st('a', 0), st('b', 1)], [st('b', 0), st('a', 1)]), 'RC-2 timings vs checkpoints');
const legs = [{ routeId: 'r', truckId: 't1', status: 'In transit' as const }, { routeId: 'r', truckId: 't1', status: 'Loaded' as const }, { routeId: 'r', truckId: 't2', status: 'Arrived' as const }, { routeId: 'x', truckId: 't3', status: 'Dispatched' as const }];
ok(R.trucksOnRoute(legs, 'r') === 1 && R.trucksOnRoute(legs, 'x') === 1 && R.trucksOnRoute(legs, 'none') === 0, 'RC-2 trucks on a route (not arrived, acknowledged or cancelled)');
ok(R.routeBusyText(2).startsWith('2 trucks are on this route now') && R.routeBusyText(1).startsWith('1 truck is'), 'RC-2 the message names how many');
ok(R.suggestRouteCode({ code: 'NAIROBI', name: 'x' }, { name: 'Goma warehouse' }) === 'NAI-GOM', 'RC-3 suggested code');
// LP-2: pasted Google Maps links
const pl = (s: string) => JSON.stringify(R.parseMapLink(s));
ok(pl('https://www.google.com/maps/@-1.2921,36.8219,15z') === '{"lat":-1.2921,"lng":36.8219}', 'LP-2 link with @lat,lng');
ok(pl('https://maps.google.com/?q=0.4608,34.0921') === '{"lat":0.4608,"lng":34.0921}', 'LP-2 link with ?q=lat,lng');
ok(pl('https://www.google.com/maps/place/Busia/@0.46,34.09,14z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d0.4608123!4d34.0921456') === '{"lat":0.460812,"lng":34.092146}', 'LP-2 the place pin (!3d!4d) wins over the view, 6 decimals');
ok(pl('-1.95, 30.06') === '{"lat":-1.95,"lng":30.06}', 'LP-2 plain "lat, lng"');
ok(R.parseMapLink('https://maps.app.goo.gl/abc123') === 'short' && R.parseMapLink('hello') === null && R.parseMapLink('@95,10') === null, 'LP-2 short links named, nonsense and out of range ignored');
ok(validateSupplier({ code: 'NEW', name: 'N', city: 'c', country: 'Kenya' }, []).length === 0 && R.validateWarehouse({ name: 'W', country: 'C', town: 'T', receivingCompanyId: 'rc' }, ['rc']).length === 0, 'PIN-1 supplier and warehouse without a pin pass');

// ---- the demo (mock client) ------------------------------------------------------------------------------------------
await api.auth.login('u-joel', '');
ok(await status(() => api.masterdata.saveCheckpoint(null, { name: 'QA', kind: 'town', country: 'KE' })) === 403, 'RC-5 demo: a loader cannot add a checkpoint');
await api.auth.login('u-kabonge', '');
const busia = await api.masterdata.saveCheckpoint(null, { name: 'Busia border', kind: 'border', country: 'Kenya', lat: 0.4608, lng: 34.0921, radiusM: 600 });
ok(busia.code === 'BUSIA' && busia.country === 'KE' && api.ref().checkpoints.some((c) => c.id === busia.id), 'RC-1 demo: added, in the ref data', busia);
const town = await api.masterdata.saveCheckpoint(null, { name: 'Bungoma', kind: 'town', country: 'Kenya' });
ok(town.lat === null && town.lng === null, 'PIN-1 demo: a checkpoint without a pin');
ok(await status(() => api.masterdata.saveCheckpoint(null, { name: 'busia BORDER', kind: 'border', country: 'KE' })) === 409, 'RC-1 demo: duplicate name refused');
const sup = api.ref().suppliers.find((s) => s.id === 's-kbl')!;
const wh = api.ref().warehouses[0];
const rt = await api.masterdata.saveRoute(null, { name: 'QA KBL to warehouse', distanceKm: 900, stops: [st(sup.checkpointId, 0, 2), st(town.id, 6), st(busia.id, 8, 4), st(wh.checkpointId, 40)] });
ok(rt.code && api.ref().routes.some((r) => r.id === rt.id), 'RC-2 demo: route added with a suggested code', rt.code);
const ed = await api.masterdata.saveRoute(rt.id, { stops: [st(sup.checkpointId, 0, 2), st(busia.id, 8, 4), st(wh.checkpointId, 40)], code: 'QA-KBL' });
ok(ed.stops.length === 3 && ed.code === 'QA-KBL', 'RC-2 demo: stops and code changed on a route nobody is on');
// a route with a truck on it
const sh = (await api.shipments.list()).find((s) => s.legs.some((l) => !['Arrived', 'Acknowledged', 'Cancelled', 'Planned'].includes(l.status)))!;
const leg = sh.legs.find((l) => !['Arrived', 'Acknowledged', 'Cancelled', 'Planned'].includes(l.status))!;
const busyRoute = api.ref().routes.find((r) => r.id === leg.routeId)!;
const st0 = busyRoute.stops;
let msg = ''; try { await api.masterdata.saveRoute(busyRoute.id, { stops: [st0[0], ...st0.slice(2)] }); } catch (e) { msg = (e as Error).message; }
ok(/trucks? (is|are) on this route now/.test(msg), 'RC-2 demo: stop change refused while a truck is on the route', msg);
const later = await api.masterdata.saveRoute(busyRoute.id, { stops: st0.map((s, i) => (i === st0.length - 1 ? { ...s, plannedHours: s.plannedHours + 1 } : s)) });
ok(later.stops.at(-1)!.plannedHours === st0.at(-1)!.plannedHours + 1, 'RC-2 demo: timings still change');
// PIN-1: the GPS path past a checkpoint without a pin, and a check-in there
const nextIdx = leg.passes.findIndex((p, k) => !p.arrivedAt && k < leg.passes.length - 1 && api.ref().checkpoints.find((c) => c.id === p.checkpointId)?.kind !== 'warehouse');
const target = leg.passes[nextIdx].checkpointId; const was = api.ref().checkpoints.find((c) => c.id === target)!;
const at = { lat: was.lat!, lng: was.lng! };
await api.masterdata.saveCheckpoint(target, { lat: null, lng: null });
ok(!R.hasPin(api.lookup.checkpoint(target)), 'PIN-1 demo: pin removed');
const res = await api.tracking.positions([{ legId: leg.id, ...at }]);
ok(!res.events.some((e) => e.checkpointId === target), 'PIN-1 demo: GPS at the old spot, no automatic check-in, no error');
await api.auth.login('u-testfie', ''); // truck follow-up officer (trip roles)
await api.shipments.pass(leg.id, target, 'arrived', 'office');
await api.auth.login('u-kabonge', '');
ok((await api.shipments.list()).flatMap((s) => s.legs).find((l) => l.id === leg.id)!.passes.find((p) => p.checkpointId === target)?.arrivedAt, 'PIN-1 demo: a check-in passes it');
{ const r = api.ref();
  const rows = truckDesk({ trucks: r.trucks, providers: r.providers, drivers: r.drivers, waiting: await api.loading.waiting(), shipments: await api.shipments.list(), checkpoints: r.checkpoints, suppliers: r.suppliers, stopsOf: (id) => r.routes.find((x) => x.id === id)?.stops ?? [] });
  const row = rows.find((x) => x.legId === leg.id);
  ok(row && row.position?.source !== 'checkpoint', 'PIN-1 demo: the truck desk builds; a truck at a place without a pin has no checkpoint position', row?.position); }
const ns = await api.masterdata.saveSupplier(null, { code: 'QAN', name: 'QA no pin', city: 'Kisumu', country: 'Kenya' });
ok(ns.checkpointId && !R.hasPin(api.lookup.checkpoint(ns.checkpointId)), 'PIN-1 demo: a supplier without a pin keeps a loading point');
await api.auth.login('u-daniel', '');
const nw = await api.masterdata.saveWarehouse(null, { name: 'QA Bunia', country: 'DR Congo', town: 'Bunia', receivingCompanyId: api.ref().receivingCompanies[0].id });
ok(nw.checkpointId && !R.hasPin(api.lookup.checkpoint(nw.checkpointId)), 'PIN-1 demo: a warehouse without a pin');

// ---- EM-1: several supplier addresses, a PO to several ------------------------------------------------------------------
{ const SD = await import('../src/static-data');
  ok(SD.splitEmails('a@x.com; b@y.com,c@z.com  d@w.com').length === 4, 'EM-1 a pasted list splits');
  ok(SD.emailListErrors(['a@x.com', 'A@x.com']).some((e) => /twice/.test(e)) && SD.emailListErrors(['nope']).some((e) => /does not look right/.test(e)) && SD.emailListErrors(Array.from({ length: 11 }, (_, i) => `x${i}@a.com`)).some((e) => /at most 10/.test(e)), 'EM-1 each valid, none twice, at most 10');
  ok(SD.mergeSupplierEmails({ email: 'a@x.com', emails: ['a@x.com', 'b@x.com'] }, { email: 'c@x.com' }).join() === 'c@x.com,b@x.com', 'EM-1 an older client\'s one email replaces the main address');
  ok(SD.mergeSupplierEmails({ email: 'a@x.com' }, {}).join() === 'a@x.com' && SD.mergeSupplierEmails(null, { emails: [' b@x.com ', ''] }).join() === 'b@x.com', 'EM-1 old records and blanks');
  ok(SD.recipientsErrors([]).some((e) => /at least one/.test(e)) && SD.recipientsErrors(['a@x.com'], ['a@x.com']).some((e) => /To and CC/.test(e)) && SD.recipientsErrors(['a@x.com'], ['b@x.com']).length === 0 && SD.recipientsErrors('a@x.com').length === 1, 'EM-1 recipients: one at least, valid, not in both');
  await api.auth.login('u-kabonge', '');
  const s1 = await api.masterdata.saveSupplier('s-kbl', { emails: ['orders@kbl.example', 'export@kbl.example', 'logistics@kbl.example'] });
  ok(s1.emails?.length === 3 && s1.email === 'orders@kbl.example' && api.lookup.supplier('s-kbl')?.emails?.length === 3, 'EM-1 demo: three addresses, the first is main');
  ok(await status(() => api.masterdata.saveSupplier('s-kbl', { emails: ['x@kbl.example', 'bad'] })) === 422, 'EM-1 demo: a wrong address is refused');
  const po = (await api.pos.list()).find((p) => p.supplierId === 's-kbl' && p.status === 'Issued' && !p.sentAt);
  ok(po, 'EM-1 demo: an issued PO not yet sent');
  if (po) {
    ok(await status(() => api.pos.send(po.id, { to: [] })) === 422, 'EM-1 demo: no address refused');
    const out = await api.pos.send(po.id, { to: ['orders@kbl.example', 'buyer@partner.example'], cc: ['daniel@btw.example'] }) as { sentTo?: string[]; sentCc?: string[]; sentAt?: string };
    ok(out.sentAt && out.sentTo?.length === 2 && out.sentCc?.[0] === 'daniel@btw.example', 'EM-1 demo: sent to two and a copy, recorded');
  } }

{ const { adminToday } = await import('../src/dashboards');
  const b = api.ref();
  const a = adminToday({ now: Date.now(), users: [], warehouses: b.warehouses, suppliers: b.suppliers, trucks: b.trucks, drivers: b.drivers, products: b.products, priceList: b.priceList, checkpoints: b.checkpoints });
  const g = a.master.find((x) => x.key === 'places');
  ok(g && g.count === b.checkpoints.filter((c) => !R.hasPin(c)).length && g.count > 0 && g.href.includes('loc=none'), 'PIN-1 admin Home: places without a location, linked to the filter', g); }

console.log(failed ? `${failed} failed` : 'v3-51 ok'); process.exit(failed ? 1 : 0);
