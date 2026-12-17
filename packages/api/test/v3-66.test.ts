// V3-66: change a shipment's truck, driver and route; a route to another warehouse reroutes it (Gisenyi to Juba, Yonas
// receives). The rule (shipment-edit.ts) on its own, then the demo client (same rule as the API).
import * as api from '../src/index';
import * as m from '../src/mock/db';
import * as seed from '../src/mock/seed';
import { editShipment, shipmentLocked, type ShipmentEditCtx } from '../src/shipment-edit';
import { canEditShipment } from '../src/access';
import type { Shipment } from '../src/types';
let failed = 0; const ok = (c: unknown, msg: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', msg, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', msg); };
const status = async (f: () => Promise<unknown>) => { try { await f(); return 200; } catch (e) { return (e as { status?: number }).status ?? 500; } };
const iso = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * 36e5).toISOString();

// ---- the rule ------------------------------------------------------------------------------------------------------
const st = (checkpointId: string, plannedHours: number, plannedDwellHours = 0) => ({ checkpointId, plannedHours, plannedDwellHours });
const ctx = (over: Partial<ShipmentEditCtx> = {}): ShipmentEditCtx => ({
  routes: [
    { id: 'r-gis', name: 'Nairobi → Rwanda (Gisenyi)', stops: [st('kbl', 0), st('eld', 8), st('kla', 31, 2), st('kat', 43, 8), st('gis', 60)] },
    { id: 'r-jub', name: 'Nairobi → Juba', stops: [st('kbl', 0), st('eld', 8), st('kla', 31, 2), st('gul', 39), st('jub', 66)] },
    { id: 'r-msa', name: 'Mombasa → Juba', stops: [st('gbi', 0), st('kla', 40, 2), st('jub', 78)] },
    { id: 'r-town', name: 'Nairobi → Kigali town', stops: [st('kbl', 0), st('kla', 31), st('kgl', 50)] },
  ],
  warehouses: [{ id: 'w-gis', name: 'Asie Gisenyi', checkpointId: 'gis', receivingCompanyId: 'rc-asie' }, { id: 'w-jub', name: 'Yonas Juba', checkpointId: 'jub', receivingCompanyId: 'rc-yonas' }],
  trucks: [{ id: 't1', reg: 'KBX 1', capacityCases: 2000 }, { id: 't2', reg: 'KBX 2', capacityCases: 2000 }, { id: 't3', reg: 'KBX 3', capacityCases: 500 }, { id: 't4', reg: 'KBX 4', capacityCases: 2000, inactive: true }, { id: 't5', reg: 'KBX 5', capacityCases: 2000 }, { id: 't6', reg: 'KBX 6', capacityCases: 2000 }],
  drivers: [{ id: 'd1', name: 'Ann' }, { id: 'd2', name: 'Ben' }, { id: 'd3', name: 'Cai' }],
  checkpointName: (id) => ({ kbl: 'KBL Nairobi', kat: 'Katuna border (UG/RW)', kla: 'Kampala' } as Record<string, string>)[id] ?? id,
  legs: [{ id: 'other', truckId: 't5', driverId: 'd3', status: 'In transit' }, { id: 'old', truckId: 't6', driverId: 'd2', status: 'Acknowledged' }],
  queued: [{ truckId: 't2', place: 'Nairobi' }],
  ...over,
});
const ship = (reached: number, over: Partial<Shipment['legs'][0]> = {}): Shipment => {
  const stops = ctx().routes[0].stops;
  return {
    id: 's1', entityId: 'e', ref: 'SHP-1', poId: 'po', truckNo: 1, receivingCompanyId: 'rc-asie', warehouseId: 'w-gis', status: 'In transit',
    legs: [{ id: 'l1', seq: 1, routeId: 'r-gis', fromId: 'kbl', toId: 'gis', truckId: 't1', driverId: 'd1', status: reached < 0 ? 'Loaded' : 'In transit', plannedArrival: iso(60),
      passes: stops.map((s, k) => ({ checkpointId: s.checkpointId, plannedAt: iso(s.plannedHours), ...(k <= reached ? { arrivedAt: iso(s.plannedHours + 1), departedAt: iso(s.plannedHours + 1 + s.plannedDwellHours), source: 'geofence' as const } : {}) })),
      lines: [{ productId: 'p', loadedQty: 1800 }], issues: [], ...over }],
  };
};
let sh = ship(2); // left Kampala
let r = editShipment(sh, { routeId: 'r-jub' }, ctx());
ok(!('error' in r), 'SE-3 reroute Gisenyi to Juba from Kampala is allowed', r);
if (!('error' in r)) {
  const leg = sh.legs[0];
  ok(sh.warehouseId === 'w-jub' && sh.receivingCompanyId === 'rc-yonas', 'SE-3 the destination and the receiving company change to Yonas Juba', sh);
  ok(leg.routeId === 'r-jub' && leg.toId === 'jub' && leg.plannedArrival === leg.passes.at(-1)!.plannedAt, 'SE-3 the leg takes the new route, ends at Juba');
  ok(leg.passes.map((p) => p.checkpointId).join() === 'kbl,eld,kla,gul,jub' && leg.passes.slice(0, 3).every((p) => p.arrivedAt) && !leg.passes[3].arrivedAt, 'SE-3 passed checkpoints stay, the rest come from the new route', leg.passes);
  ok(Date.parse(leg.passes[3].plannedAt) === Date.parse(leg.passes[2].departedAt!) + (39 - 33) * 36e5, 'SE-3 the next stops are planned from when the truck left Kampala', leg.passes[3]);
  ok(r.changes.some((c) => c.field === 'destination' && c.from === 'Asie Gisenyi' && c.to === 'Yonas Juba') && r.fromWarehouseId === 'w-gis' && r.toWarehouseId === 'w-jub', 'SE-5 the change names the old and new warehouse', r.changes);
  ok(/rerouted to Yonas Juba \(was Asie Gisenyi\)/.test(r.summary) && r.before.destination === 'Asie Gisenyi' && r.after.destination === 'Yonas Juba', 'SE-5 audit summary, before and after', r.summary);
}
// V3-72: the truck's usual capacity no longer stops it; the cases limit (Settings, or the truck's own maximum) does
r = editShipment(ship(-1), { truckId: 't3' }, ctx());
ok(!('error' in r), 'V3-72 ES-1 a truck of 500 usual capacity takes 1,800 cases (within the 5,000 default limit)', r);
r = editShipment(ship(-1), { truckId: 't3' }, ctx({ limits: { maxTruckCases: 1500 } }));
ok('error' in r && r.error === 'KBX 3 carries at most 1,500 cases; this shipment carries 1,800. Pick another truck' && r.status === 422, 'V3-72 ES-1 above the Settings limit is refused', r);
r = editShipment(ship(-1), { truckId: 't3' }, ctx({ limits: { maxTruckCases: 0 } }));
ok(!('error' in r), 'V3-72 ES-1 no limit in Settings (0): any free truck', r);
r = editShipment(ship(-1), { truckId: 't3' }, ctx({ trucks: ctx().trucks.map((t) => (t.id === 't3' ? { ...t, maxCases: 1000 } : t)), limits: { maxTruckCases: 0 } }));
ok('error' in r && /KBX 3 carries at most 1,000 cases/.test(r.error), "V3-72 ES-1 the truck's own maximum wins over Settings", r);
r = editShipment(ship(-1), { driverId: 'd2' }, ctx({ limits: { maxTruckCases: 100 } }));
ok(!('error' in r), 'V3-72 ES-1 the truck that carries it now is never refused (only a driver change)', r);
sh = ship(-1);
r = editShipment(sh, { routeId: 'r-jub', driverId: 'd2' }, ctx());
ok(!('error' in r) && sh.legs[0].passes.length === 5 && !sh.legs[0].passes.some((p) => p.arrivedAt) && sh.legs[0].driverId === 'd2' && sh.warehouseId === 'w-jub', 'SE-3 before departure: the whole route is replaced, driver changed (a driver of a received trip is free)', sh.legs[0]);
ok(!('error' in r) && r.changes.map((c) => c.field).join() === 'driver,route,destination', 'SE-3 driver, route and destination listed', !('error' in r) && r.changes);
r = editShipment(ship(-1), { routeId: 'r-msa' }, ctx());
ok('error' in r && /does not start at KBL Nairobi, where the truck is/.test(r.error), 'SE-4 before departure the new route must start at the loading point', r);
r = editShipment(ship(3), { routeId: 'r-jub' }, ctx());
ok('error' in r && /does not pass Katuna border, where the truck is now/.test(r.error), 'SE-4 a route not through where the truck is (Katuna) is refused', r);
r = editShipment(ship(2), { routeId: 'r-town' }, ctx());
ok('error' in r && /does not end at a warehouse/.test(r.error), 'SE-4 a route not ending at a warehouse is refused', r);
r = editShipment(ship(2), { routeId: 'r-jub' }, ctx({ warehouses: [...ctx().warehouses.slice(0, 1), { ...ctx().warehouses[1], active: false }] }));
ok('error' in r && r.status === 409 && /Yonas Juba is not active/.test(r.error), 'SE-4 an inactive warehouse is refused');
r = editShipment(ship(2), { routeId: 'nope' }, ctx());
ok('error' in r && r.error === 'Unknown route', 'SE-4 unknown route');
r = editShipment(ship(2), { truckId: 't5' }, ctx());
ok('error' in r && r.status === 409 && /KBX 5 is on another trip/.test(r.error), 'SE-4 a truck on another trip is refused (409)', r);
r = editShipment(ship(2), { truckId: 't6' }, ctx());
ok(!('error' in r), 'SE-3 a truck whose last trip was received is free', r);
r = editShipment(ship(2), { truckId: 't2' }, ctx());
ok('error' in r && /KBX 2 is waiting to load at Nairobi/.test(r.error), 'SE-4 a truck in a loading queue is refused', r);
r = editShipment(ship(2), { truckId: 't4' }, ctx());
ok('error' in r && /KBX 4 is deactivated/.test(r.error), 'SE-4 a deactivated truck is refused', r);
r = editShipment(ship(2), { driverId: 'd3' }, ctx());
ok('error' in r && r.status === 409 && /Cai is driving another trip/.test(r.error), 'SE-4 a driver on another trip is refused', r);
r = editShipment(ship(2), { truckId: 't1', driverId: 'd1', routeId: 'r-gis' }, ctx());
ok('error' in r && r.error === 'Nothing to change', 'SE-4 nothing changed is refused');
r = editShipment(ship(2), { truckId: 5 as never }, ctx());
ok('error' in r && r.status === 422, 'SE-4 a bad value is refused');
sh = ship(4, { status: 'Arrived' });
ok(shipmentLocked(sh) && 'error' in editShipment(sh, { driverId: 'd2' }, ctx()), 'SE-4 an arrived truck can no longer be changed');
sh = ship(4, { status: 'Acknowledged' }); sh.status = 'Acknowledged';
r = editShipment(sh, { driverId: 'd2' }, ctx());
ok('error' in r && r.status === 409 && /received/.test(r.error), 'SE-4 a received shipment is refused (409)', r);
const u = (roles: string[]) => ({ roles, loadingPointIds: [], warehouseIds: [] }) as never;
ok(canEditShipment(u(['truck_planner'])) && canEditShipment(u(['director'])) && canEditShipment(u(['admin'])) && !canEditShipment(u(['planner'])) && !canEditShipment(u(['receiver'])) && !canEditShipment(u(['loader'])) && !canEditShipment(u(['driver'])), 'SE-4 who edits: truck follow-up, directors, administrator');

// ---- the demo ------------------------------------------------------------------------------------------------------
await api.auth.login('u-testfie', '');
const all = await api.shipments.list();
const t1 = all.find((s) => s.legs.some((l) => l.truckId === 't1' && l.routeId === 'r-nbo-kgl'))!;
ok(t1 && t1.warehouseId === 'w-kgl', 'demo: truck 1 is on its way to Asie Gisenyi', t1?.warehouseId);
await api.auth.login('u-kabonge', '');
ok(await status(() => api.shipments.edit(t1.id, { routeId: 'r-nbo-juba' })) === 403, 'SE-4 demo: the planner cannot change a shipment');
await api.auth.login('u-asie', '');
ok(await status(() => api.shipments.edit(t1.id, { routeId: 'r-nbo-juba' })) === 403, 'SE-4 demo: a warehouse manager cannot change a shipment');
await api.auth.login('u-testfie', '');
const busy = new Set(m.db.shipments.flatMap((s) => s.legs.filter((l) => !['Acknowledged', 'Cancelled'].includes(l.status)).flatMap((l) => [l.truckId, l.driverId])));
const queued = new Set(m.db.waiting.filter((w) => w.status !== 'Loaded').map((w) => w.truckId));
const freeTruck = m.db.trucks.find((t) => !busy.has(t.id) && !queued.has(t.id) && t.active !== false && t.capacityCases >= 1650)!;
const busyTruck = m.db.trucks.find((t) => t.id !== 't1' && busy.has(t.id))!;
const freeDriver = m.db.drivers.find((d) => !busy.has(d.id) && d.active !== false)!;
ok(await status(() => api.shipments.edit(t1.id, { truckId: busyTruck.id })) === 409, 'SE-4 demo: a truck on another trip is refused');
ok(await status(() => api.shipments.edit(t1.id, { routeId: 'r-kla-kgl' })) === 422, 'SE-4 demo: a route not through where the truck is is refused');
const n0 = m.db.notifications.length;
const out = await api.shipments.edit(t1.id, { routeId: 'r-nbo-juba', truckId: freeTruck.id, driverId: freeDriver.id });
ok(out.warehouseId === 'w-juba' && out.receivingCompanyId === 'rc-yonas' && out.legs[0].toId === 'cp-juba' && out.legs[0].truckId === freeTruck.id && out.legs[0].driverId === freeDriver.id, 'SE-3 demo: rerouted to Juba with another truck and driver', out.legs[0]);
ok(out.legs[0].passes.filter((p) => p.arrivedAt).length >= 5 && out.legs[0].passes.at(-1)!.checkpointId === 'cp-juba', 'SE-3 demo: passed checkpoints kept');
const fresh = m.db.notifications.slice(0, m.db.notifications.length - n0) as { title: string; forUserId?: string; body: string }[];
ok(fresh.some((x) => x.forUserId === 'u-asie' && x.title === 'Shipment rerouted') && fresh.some((x) => x.forUserId === 'u-yonas' && x.title === 'Shipment coming to you'), 'SE-5 demo: Asie and Yonas told by name', fresh);
const a = (m.db.audit ?? []).at(-1) as { method: string; recordId: string; summary: string; before: { destination: string }; after: { destination: string } };
ok(a.method === 'PATCH' && a.recordId === t1.id && a.before.destination === 'Asie Gisenyi' && a.after.destination === 'Yonas Juba', 'SE-5 demo: audit line with before and after', a);
await api.auth.login('u-yonas', '');
ok((await api.shipments.list()).some((s) => s.id === t1.id), 'SE-3 demo: Yonas now sees the shipment');
await api.auth.login('u-asie', '');
ok(!(await api.shipments.list()).some((s) => s.id === t1.id), 'SE-3 demo: Asie no longer sees it');
void seed;

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nV3-66: all passed');
