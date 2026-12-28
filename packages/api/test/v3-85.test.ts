// V3-85: goods transfers as one guided flow. Who raises, assigns the truck, loads (loaders of the sending warehouse too),
// the steps, the landing figures (full for directors and the truck follow-up officer, landing per case for the receiving
// warehouse's managers), the list over all of a person's companies, the truck rules, and (changed 21 Dec) the new prices at
// the receiving warehouse set when the transfer is raised and applied when it is received; landing for information.
import * as api from '../src/index';
import { canLoadReexport, canRaiseReexport, seesReexport, seesTransferLanding, seesTransferPrices, transferFigures, transferPriceError, transferTruckError, withoutTransferPrices } from '../src/money';
import { entityAccess } from '../src/rules';
import { estTransferPerCase, pricesToApply, transferEstimate, transferSteps } from '../src/transfers';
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
ok(transferFigures(yon, 'w-kgl', 'w-juba') === 'full' && transferFigures(yon, 'w-juba', 'w-goma') === 'full' && transferFigures(yon, 'w-kgl', 'w-goma') === 'none', 'Yonas: landing on transfers from or to Juba only');
ok(transferFigures(asie, 'w-kgl', 'w-juba') === 'full' && transferFigures(asie, 'w-juba', 'w-dar') === 'none', 'Asie: from or to her own warehouses only');
ok(transferFigures(gl, 'w-kgl', 'w-juba') === 'none' && transferFigures(drv, 'w-kgl', 'w-juba') === 'none' && transferFigures(tf, 'w-kgl', 'w-juba') === 'full', 'loaders and drivers: none; the officer: full');
ok(!seesTransferPrices(gl) && !seesTransferPrices(drv) && seesTransferPrices(yon) && seesTransferPrices(tf), 'loaders and drivers see no prices');
ok(withoutTransferPrices({ lines: [{ productId: 'p', qty: 1, price: 9, priceById: 'u' }] }).lines[0].price === undefined, 'prices are taken off for them');
ok(/Enter the new price at Juba/.test(transferPriceError([{ price: 10 }, {}], 'Juba') ?? '') && /new price/.test(transferPriceError([{ price: 0 }], 'Juba') ?? '') && !transferPriceError([{ price: 12.5 }], 'Juba'), 'every product needs its new price, above zero');
// estimate: recent trips on the route, all costs ÷ all cases; none → no estimate
const shs = [
  { id: 's1', fromWarehouseId: 'w-kgl', warehouseId: 'w-juba', legs: [{ lines: [{ loadedQty: 100 }], departedAt: '2026-12-01' }] },
  { id: 's2', fromWarehouseId: 'w-kgl', warehouseId: 'w-juba', legs: [{ lines: [{ loadedQty: 300 }], departedAt: '2026-12-10' }] },
  { id: 's3', fromWarehouseId: 'w-goma', warehouseId: 'w-juba', legs: [{ lines: [{ loadedQty: 10 }], departedAt: '2026-12-10' }] },
] as never;
const est = estTransferPerCase(shs, [{ shipmentId: 's1', amount: 200 }, { shipmentId: 's2', amount: 100, amountUsd: 600 }, { shipmentId: 's3', amount: 999 }], 'w-kgl', 'w-juba');
ok(est.perCase === 2 && est.trips === 2, 'estimated transfer cost per case: (200 + 600) ÷ 400 cases', est);
ok(estTransferPerCase(shs, [], 'w-kgl', 'w-juba').perCase === null, 'no trips with costs: no estimate');
const te = transferEstimate(new Map([['p1', 10]]), est, [{ id: 'x', entityId: 'e-btw', productId: 'p1', warehouseId: 'w-juba', price: 15, currency: 'USD', from: '2026-01-01', byUserId: 'u', at: '2026-01-01T00:00:00Z' }] as never, { from: 'w-kgl', to: 'w-juba', entityId: 'e-btw', productIds: ['p1', 'p2'] }, 0.2);
ok(te.lines[0].base === 10 && te.lines[0].estLanding === 12 && te.lines[0].priceHere === 15 && te.lines[0].recommended! > 12, 'estimate: landing 10 + 2 = 12 at Juba, price there 15', te.lines[0]);
ok(te.lines[1].base === null && te.lines[1].estLanding === null && te.lines[1].priceHere === null, 'a product with no landing shows -');
ok(pricesToApply({ createdById: 'u-a', lines: [{ productId: 'p1', qty: 1, price: 14, priceById: 'u-y' }, { productId: 'p2', qty: 1 }] }).map((x) => `${x.productId}:${x.price}:${x.byUserId}`).join() === 'p1:14:u-y', 'what applies at receipt: the priced lines, by who set them');
const ALL = ['e-btw', 'e-nud', 'e-kivu'];
ok(entityAccess({ roles: ['receiver'], entityIds: [] }, ALL).allowedEntityIds.length === 3, 'a warehouse manager with no company on the profile works for every company (was none)');
ok(entityAccess({ roles: ['loader'], entityIds: [], warehouseIds: ['w-kgl'] }, ALL).allowedEntityIds.length === 3 && entityAccess({ roles: ['loader'], entityIds: [] }, ALL).allowedEntityIds.length === 0, 'a warehouse loader too; a loader without a warehouse keeps none');
ok(entityAccess({ roles: ['receiver'], entityIds: ['e-btw'] }, ALL).allowedEntityIds.join() === 'e-btw', 'companies on the profile still limit');
ok(/on a trip/.test(transferTruckError({ reg: 'T 1' }, 100, true) ?? '') && /at most/.test(transferTruckError({ reg: 'T 1', maxCases: 500 }, 600, false) ?? '') && !transferTruckError({ reg: 'T 1', maxCases: 500 }, 500, false), 'truck rules: not on a trip, within its cases limit');

// ---- 2. the steps -----------------------------------------------------------------------------------------------------
const o = { status: 'Open', createdAt: '2026-12-21T08:00:00Z', createdById: 'u-daniel', truckId: null, driverId: null } as unknown as ReexportOrder;
let s = transferSteps(o, null);
ok(s.map((x) => x.key).join() === 'raised,truck,loaded,road,costs,received', 'six steps in order (no prices step)');
ok(s[0].state === 'done' && s[1].state === 'now' && s.slice(2).every((x) => x.state === 'todo'), 'raised: the truck is next');
s = transferSteps({ ...o, truckId: 't1', driverId: 'd1' }, null, () => null, () => 'KDA 1');
ok(s[1].state === 'done' && s[1].by === 'KDA 1' && s[2].state === 'now', 'truck assigned: loading is next');
const v = { stages: [{ key: 'road' as const, label: '', at: '2026-12-21T10:00:00Z' }], received: false, costsEntered: true };
s = transferSteps({ ...o, status: 'In transit', truckId: 't1' }, v);
ok(s.find((x) => x.key === 'costs')?.state === 'done' && s.find((x) => x.key === 'received')?.state === 'now', 'costs entered on the way: receiving is next');
ok(transferSteps({ ...o, status: 'Cancelled' }, null).every((x) => x.state !== 'now'), 'a cancelled transfer has no next step');

// ---- 3. the demo API -------------------------------------------------------------------------------------------------
const login = async (id: string, co: string | null = null) => { await api.auth.login(id, ''); api.entities.setActive(co); };
await login('u-asie', 'e-btw');
const scoped = await api.reexports.list(), all = await api.reexports.list({ all: true });
ok(all.length > scoped.length && all.some((x) => x.entityId === 'e-kivu' && x.status === 'Open'), 'Asie in BTW: ?all lists the Kivu transfer to load too', { scoped: scoped.length, all: all.length });
await login('u-testfie', 'e-btw');
const pid = (await api.warehouse.stock({})).find((r) => r.warehouseId === 'w-kgl' && r.entityId === 'e-btw' && r.held >= 20)!.productId;
let err = ''; try { await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 20 }] }); } catch (e) { err = (e as Error).message; }
ok(/Enter the new price at/.test(err), 'a transfer without its new prices is refused', err);
const est2 = await api.reexports.estimate({ from: 'w-kgl', to: 'w-juba', entityId: 'e-btw', productIds: [pid] });
ok(est2.lines.length === 1 && typeof est2.lines[0].base === 'number', 'Testfie gets the figures for pricing (landing at Kigali, estimate at Juba)', est2.lines[0]);
const tr = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 20, price: 31.5 }] });
ok(tr.status === 'Open' && !tr.truckId && tr.lines[0].price === 31.5 && tr.lines[0].priceById === 'u-testfie', 'Testfie raises a transfer with its new price (no truck yet)');
const edited = await api.reexports.prices(tr.id, { prices: { [pid]: 32 } });
ok(edited.lines[0].price === 32, 'the price can change before loading');
const busy = new Set((await api.loading.busyTrucks()).filter((x) => x.why === 'trip').map((x) => x.truckId));
ok(busy.size > 0, 'the officer sees the trucks on a trip');
const anyBusy = new Set((await api.loading.busyTrucks()).map((x) => x.truckId)); // V3-88: queued trucks are taken too
const truck = api.ref().trucks.find((t) => t.active !== false && !anyBusy.has(t.id))!;
err = ''; try { await api.reexports.truck(tr.id, { truckId: [...busy][0], driverId: 'd1' }); } catch (e) { err = (e as Error).message; }
ok(/on a trip/.test(err), 'a truck on a trip is refused', err);
const withTruck = await api.reexports.truck(tr.id, { truckId: truck.id, driverId: truck.defaultDriverId ?? api.ref().drivers[0].id });
ok(withTruck.truckId === truck.id, 'Testfie assigns the truck');
await login('u-yonas', 'e-btw');
err = ''; try { await api.reexports.truck(tr.id, { truckId: truck.id, driverId: withTruck.driverId! }); } catch (e) { err = (e as Error).message; }
ok(/assigned by/.test(err), 'Yonas (receiving side) can\'t assign the truck', err);
err = ''; try { await api.reexports.prices(tr.id, { prices: { [pid]: 1 } }); } catch (e) { err = (e as Error).message; }
ok(/prices are set by/.test(err), 'Yonas (receiving side) can\'t change the prices on it', err);
err = ''; try { await api.reexports.load(tr.id, { truckId: truck.id, driverId: withTruck.driverId! }); } catch (e) { err = (e as Error).message; }
ok(/sends it loads it/.test(err), 'Yonas can\'t load it', err);
await login('u-gis-loader', 'e-btw');
const seen = (await api.reexports.list()).find((x) => x.id === tr.id);
ok(!!seen && seen.lines.every((l) => l.price === undefined), 'the Gisenyi loader sees it, without prices');
err = ''; try { await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 1, price: 5 }] }); } catch (e) { err = (e as Error).message; }
ok(/raised by/.test(err), 'the loader can\'t raise', err);
const loaded = await api.reexports.load(tr.id, { truckId: truck.id, driverId: withTruck.driverId! });
ok(loaded.status === 'Loaded' && !!loaded.shipmentId && loaded.lines.every((l) => l.price === undefined), 'the loader loads it on the assigned truck (no prices back)');
const sh = await api.shipments.get(loaded.shipmentId!);
ok(sh?.legs[0]?.truckId === truck.id, 'the shipment carries the truck');
const lv = await api.reexports.transfer(loaded.shipmentId!);
ok(!lv.showsLanding && lv.lines.every((l) => l.landing === undefined && l.base === undefined && l.newPrice === undefined), 'the loader: no landing, no prices');
await login('u-testfie', 'e-btw');
err = ''; try { await api.reexports.prices(tr.id, { prices: { [pid]: 40 } }); } catch (e) { err = (e as Error).message; }
ok(/already loaded/.test(err), 'after loading the prices are changed in Selling prices', err);
let tv = await api.reexports.transfer(loaded.shipmentId!);
ok(tv.showsLanding && tv.showsBuildUp && tv.lines.every((l) => typeof l.base === 'number' && typeof l.landing === 'number') && tv.costsEntered === false && tv.lines[0].newPrice === 32 && !tv.canSetPrice, 'Testfie: base, transfer costs, landing and the new price; no pricing here');
const trips = await api.finance.trips();
ok(trips.some((t) => t.shipment.id === loaded.shipmentId && (t.landingLines?.length ?? 0) > 0), 'Testfie: the trip carries the landing per case (cost sheet)');
await login('u-yonas', 'e-btw');
tv = await api.reexports.transfer(loaded.shipmentId!);
ok(tv.showsLanding && tv.lines.every((l) => typeof l.landing === 'number') && tv.lines[0].newPrice === 32 && !tv.canSetPrice, 'Yonas (Juba): landing and the new price, for information');
const before = (await api.pricing.list({ warehouseId: 'w-juba' }).catch(() => [])) as { productId: string; price: number; shipmentId?: string | null }[];
ok(!before.some((x) => x.shipmentId === loaded.shipmentId), 'the new price is not in force before the goods are received');
await login('u-asie', 'e-btw');
tv = await api.reexports.transfer(loaded.shipmentId!);
ok(tv.showsLanding && tv.lines[0].newPrice === 32, 'Asie (sending side): landing too, her own warehouse');
// received: the new price is in force at Juba, by who set it
await login('u-testfie', 'e-btw');
await api.finance.setNoExtraCosts(loaded.shipmentId!, true);
await login('u-yonas', 'e-btw');
const leg = (await api.shipments.get(loaded.shipmentId!))!.legs[0];
await api.shipments.acknowledge(leg.id, { receiverName: 'Yonas', lines: leg.lines.map((l) => ({ productId: l.productId, expected: l.loadedQty, received: l.loadedQty, damaged: 0, remarks: '' })) });
await login('u-daniel', 'e-btw');
const after = (await api.pricing.list()).filter((x) => x.shipmentId === loaded.shipmentId);
ok(after.length === 1 && after[0].price === 32 && after[0].warehouseId === 'w-juba' && after[0].byUserId === 'u-testfie', 'received: the new price is in force at Juba, set by Testfie', after);

console.log(fails ? `\n${fails} FAILED` : '\nall V3-85 checks passed');
process.exitCode = fails ? 1 : 0;
