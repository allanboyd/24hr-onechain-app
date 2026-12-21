// V3-85: goods transfers as one guided flow. Who raises, assigns the truck, loads (loaders of the sending warehouse too),
// the steps, the landing figures (full for directors and the truck follow-up officer, landing per case for the receiving
// warehouse's managers), prices from loading, the list over all of a person's companies, and the truck rules.
import * as api from '../src/index';
import { canLoadReexport, canRaiseReexport, seesReexport, seesTransferLanding, transferFigures, transferTruckError } from '../src/money';
import { entityAccess } from '../src/rules';
import { transferSteps } from '../src/transfers';
import type { ReexportOrder, Role } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const U = (roles: Role[], warehouseIds: string[] = []) => ({ roles, warehouseIds, loadingPointIds: [] as string[] });

// ---- 1. the rules -----------------------------------------------------------------------------------------------------
const dir = U(['director']), adm = U(['admin']), tf = U(['truck_planner']), asie = U(['receiver', 'reexport'], ['w-kgl', 'w-goma']), yon = U(['receiver'], ['w-juba']);
const gl = U(['loader'], ['w-kgl']), joel = U(['loader']), drv = U(['driver']);
ok([dir, adm, tf].every((u) => canRaiseReexport(u, 'w-kgl') && canRaiseReexport(u, 'w-juba')), 'directors, admin and the truck follow-up officer raise from any warehouse');
ok(canRaiseReexport(asie, 'w-kgl') && !canRaiseReexport(asie, 'w-juba') && canRaiseReexport(yon, 'w-juba') && !canRaiseReexport(yon, 'w-kgl'), 'warehouse managers raise from their own warehouse only');
ok(!canRaiseReexport(gl, 'w-kgl') && canLoadReexport(gl, 'w-kgl') && !canLoadReexport(gl, 'w-juba'), 'a loader loads from his warehouse only, and does not raise');
ok(!canLoadReexport(joel, 'w-kgl') && !canLoadReexport(drv, 'w-kgl'), 'a supplier loader and a driver do not load transfers');
ok([dir, tf, asie].every((u) => canLoadReexport(u, 'w-kgl')), 'the people who raise also load');
ok(seesReexport(gl, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba' }) && !seesReexport(gl, { fromWarehouseId: 'w-juba', toWarehouseId: 'w-kgl' }), 'a loader sees the transfers leaving his warehouse');
ok(seesTransferLanding(dir) && seesTransferLanding(tf) && !seesTransferLanding(asie) && !seesTransferLanding(gl), 'full landing: directors and the officer');
ok(transferFigures(yon, 'w-juba') === 'landing' && transferFigures(yon, 'w-kgl') === 'none' && transferFigures(asie, 'w-juba') === 'none' && transferFigures(asie, 'w-kgl') === 'landing', 'managers: landing per case on transfers to their own warehouse only');
ok(transferFigures(gl, 'w-kgl') === 'none' && transferFigures(drv, 'w-juba') === 'none' && transferFigures(tf, 'w-juba') === 'full', 'loaders and drivers: none; the officer: full');
const ALL = ['e-btw', 'e-nud', 'e-kivu'];
ok(entityAccess({ roles: ['receiver'], entityIds: [] }, ALL).allowedEntityIds.length === 3, 'a warehouse manager with no company on the profile works for every company (was none)');
ok(entityAccess({ roles: ['loader'], entityIds: [], warehouseIds: ['w-kgl'] }, ALL).allowedEntityIds.length === 3 && entityAccess({ roles: ['loader'], entityIds: [] }, ALL).allowedEntityIds.length === 0, 'a warehouse loader too; a loader without a warehouse keeps none');
ok(entityAccess({ roles: ['receiver'], entityIds: ['e-btw'] }, ALL).allowedEntityIds.join() === 'e-btw', 'companies on the profile still limit');
ok(/on a trip/.test(transferTruckError({ reg: 'T 1' }, 100, true) ?? '') && /at most/.test(transferTruckError({ reg: 'T 1', maxCases: 500 }, 600, false) ?? '') && !transferTruckError({ reg: 'T 1', maxCases: 500 }, 500, false), 'truck rules: not on a trip, within its cases limit');

// ---- 2. the steps -----------------------------------------------------------------------------------------------------
const o = { status: 'Open', createdAt: '2026-12-21T08:00:00Z', createdById: 'u-daniel', truckId: null, driverId: null } as unknown as ReexportOrder;
let s = transferSteps(o, null);
ok(s.map((x) => x.key).join() === 'raised,truck,loaded,road,costs,received,prices', 'seven steps in order');
ok(s[0].state === 'done' && s[1].state === 'now' && s.slice(2).every((x) => x.state === 'todo'), 'raised: the truck is next');
s = transferSteps({ ...o, truckId: 't1', driverId: 'd1' }, null, () => null, () => 'KDA 1');
ok(s[1].state === 'done' && s[1].by === 'KDA 1' && s[2].state === 'now', 'truck assigned: loading is next');
const v = { stages: [{ key: 'road' as const, label: '', at: '2026-12-21T10:00:00Z' }], received: false, costsEntered: true, lines: [{ setHere: true, priceAt: '2026-12-21T11:00:00Z', priceById: 'u-yonas' }] };
s = transferSteps({ ...o, status: 'In transit', truckId: 't1' }, v, (id) => (id === 'u-yonas' ? 'Yonas' : null));
ok(s.find((x) => x.key === 'prices')?.state === 'done' && s.find((x) => x.key === 'prices')?.by === 'Yonas' && s.find((x) => x.key === 'received')?.state === 'now', 'costs and prices done on the way: receiving is next');
ok(transferSteps({ ...o, status: 'Cancelled' }, null).every((x) => x.state !== 'now'), 'a cancelled transfer has no next step');

// ---- 3. the demo API -------------------------------------------------------------------------------------------------
const login = async (id: string, co: string | null = null) => { await api.auth.login(id, ''); api.entities.setActive(co); };
await login('u-asie', 'e-btw');
const scoped = await api.reexports.list(), all = await api.reexports.list({ all: true });
ok(all.length > scoped.length && all.some((x) => x.entityId === 'e-kivu' && x.status === 'Open'), 'Asie in BTW: ?all lists the Kivu transfer to load too', { scoped: scoped.length, all: all.length });
await login('u-testfie', 'e-btw');
const tr = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: (await api.warehouse.stock({})).find((r) => r.warehouseId === 'w-kgl' && r.entityId === 'e-btw' && r.held >= 20)!.productId, qty: 20 }] });
ok(tr.status === 'Open' && !tr.truckId, 'Testfie raises a transfer (no truck yet)');
const busy = new Set((await api.loading.busyTrucks()).filter((x) => x.why === 'trip').map((x) => x.truckId));
ok(busy.size > 0, 'the officer sees the trucks on a trip');
const truck = api.ref().trucks.find((t) => t.active !== false && !busy.has(t.id))!;
let err = ''; try { await api.reexports.truck(tr.id, { truckId: [...busy][0], driverId: 'd1' }); } catch (e) { err = (e as Error).message; }
ok(/on a trip/.test(err), 'a truck on a trip is refused', err);
const withTruck = await api.reexports.truck(tr.id, { truckId: truck.id, driverId: truck.defaultDriverId ?? api.ref().drivers[0].id });
ok(withTruck.truckId === truck.id, 'Testfie assigns the truck');
await login('u-yonas', 'e-btw');
err = ''; try { await api.reexports.truck(tr.id, { truckId: truck.id, driverId: withTruck.driverId! }); } catch (e) { err = (e as Error).message; }
ok(/assigned by/.test(err), 'Yonas (receiving side) can\'t assign the truck', err);
err = ''; try { await api.reexports.load(tr.id, { truckId: truck.id, driverId: withTruck.driverId! }); } catch (e) { err = (e as Error).message; }
ok(/sends it loads it/.test(err), 'Yonas can\'t load it', err);
await login('u-gis-loader', 'e-btw');
ok((await api.reexports.list()).some((x) => x.id === tr.id), 'the Gisenyi loader sees it');
err = ''; try { await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: tr.lines[0].productId, qty: 1 }] }); } catch (e) { err = (e as Error).message; }
ok(/raised by/.test(err), 'the loader can\'t raise', err);
const loaded = await api.reexports.load(tr.id, { truckId: truck.id, driverId: withTruck.driverId! });
ok(loaded.status === 'Loaded' && !!loaded.shipmentId, 'the loader loads it on the assigned truck');
const sh = await api.shipments.get(loaded.shipmentId!);
ok(sh?.legs[0]?.truckId === truck.id, 'the shipment carries the truck');
const lv = await api.reexports.transfer(loaded.shipmentId!);
ok(!lv.showsLanding && lv.lines.every((l) => l.landing === undefined && l.base === undefined), 'the loader: no landing figures');
await login('u-testfie', 'e-btw');
let tv = await api.reexports.transfer(loaded.shipmentId!);
ok(tv.showsLanding && tv.showsBuildUp && tv.lines.every((l) => typeof l.base === 'number' && typeof l.landing === 'number') && tv.costsEntered === false, 'Testfie: base, transfer costs, landing; costs not entered yet');
const trips = await api.finance.trips();
ok(trips.some((t) => t.shipment.id === loaded.shipmentId && (t.landingLines?.length ?? 0) > 0), 'Testfie: the trip carries the landing per case (cost sheet)');
await login('u-yonas', 'e-btw');
tv = await api.reexports.transfer(loaded.shipmentId!);
ok(tv.showsLanding && !tv.showsBuildUp && tv.lines.every((l) => typeof l.landing === 'number' && l.base === undefined && l.transferCosts === undefined), 'Yonas (Juba): landing per case only');
ok(tv.canSetPrice && !tv.received, 'Yonas may price it while it is on the way');
await api.pricing.set({ productId: tv.lines[0].productId, warehouseId: 'w-juba', entityId: tv.entityId, price: (tv.lines[0].recommended ?? 10) + 1, shipmentId: tv.shipmentId, recommended: tv.lines[0].recommended });
tv = await api.reexports.transfer(loaded.shipmentId!);
ok(tv.lines[0].setHere, 'the price set on the way counts for this transfer');
await login('u-asie', 'e-btw');
tv = await api.reexports.transfer(loaded.shipmentId!);
ok(!tv.showsLanding && tv.lines.every((l) => l.landing === undefined), 'Asie (sending side): no landing');

console.log(fails ? `\n${fails} FAILED` : '\nall V3-85 checks passed');
process.exitCode = fails ? 1 : 0;
