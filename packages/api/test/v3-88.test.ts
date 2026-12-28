// V3-88: the Truck desk Goods transfers tab. Who sees it, the tiles and views (transferDesk), "Waiting to load at <warehouse>"
// (a truck assigned to an open transfer counts as queued, for the PO queues, the other transfers and the pickers), and the
// demo: the transport manager assigns, loads with the agreed price, enters costs and pays a transfer trip; a loader can't pay.
import * as api from '../src/index';
import { featuresFor, queueAddError, transferWaiting, truckDeskTabs } from '../src/rules';
import { transferTruckError } from '../src/money';
import { transferDesk, transferMoney, waitingByWarehouse } from '../src/transfers';
import type { ReexportOrder, Role } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };

// ---- 1. who sees the tab -----------------------------------------------------------------------------------------------
const has = (...r: Role[]) => truckDeskTabs(featuresFor(r)).includes('transfers');
ok(has('director') && has('admin') && has('truck_planner'), 'directors, admin and the transport manager get Goods transfers');
ok(!has('loader') && !has('planner') && !has('accounts') && !has('fleet') && !has('operations'), 'loaders (Goods transfers screen), planners, accounts, fleet, operations: no tab');
ok(!has('receiver') && !has('reexport') && !has('driver'), 'warehouse managers and drivers: no desk');
ok(truckDeskTabs(featuresFor(['truck_planner'])).at(-1) === 'transfers' && truckDeskTabs(featuresFor(['truck_planner'])).length === 4, 'it is the 4th tab');

// ---- 2. tiles and views ------------------------------------------------------------------------------------------------
const base = { entityId: 'e-btw', toWarehouseId: 'w-juba', routeId: 'r', createdById: 'u', lines: [{ productId: 'p', qty: 10 }] };
const O = (id: string, status: ReexportOrder['status'], x: Partial<ReexportOrder> = {}): ReexportOrder => ({ ...base, id, ref: id, status, fromWarehouseId: 'w-kgl', createdAt: `2026-12-${10 + id.length}T08:00:00Z`, ...x });
const orders = [O('a', 'Open'), O('bb', 'Open', { truckId: 't1' }), O('ccc', 'Open', { fromWarehouseId: 'w-goma' }), O('d', 'Loaded', { shipmentId: 's-d' }), O('e', 'In transit', { shipmentId: 's-e' }), O('f', 'Delivered', { shipmentId: 's-f' }), O('g', 'Cancelled')];
const trip = (id: string, costs: { kind: string; amount: number; id: string }[], pays: { costId: string; amount: number }[] = [], noExtra = false) =>
  ({ shipment: { id, legs: [{ noExtraCosts: noExtra }] }, costs, payments: pays.map((p) => ({ ...p, status: 'Paid' })) });
const money = transferMoney([trip('s-d', []), trip('s-e', [{ kind: 'Transport', amount: 100, id: 'c1' }], [{ costId: 'c1', amount: 40 }], true), trip('s-f', [{ kind: 'Transport', amount: 50, id: 'c2' }, { kind: 'Other', amount: 5, id: 'c3' }], [{ costId: 'c2', amount: 50 }])], null);
ok(money.get('s-d')?.status === 'Not recorded' && money.get('s-e')?.status === 'Part paid' && money.get('s-f')?.status === 'Paid', 'fee status from the trips', [...money]);
ok(money.get('s-e')?.costsEntered === true && money.get('s-d')?.costsEntered === false && money.get('s-f')?.costsEntered === true, 'costs entered: No extra costs or a cost line besides the agreed price');
const d = transferDesk(orders, money);
ok(JSON.stringify(d.tiles) === JSON.stringify({ toLoad: 3, noTruck: 2, road: 2, costsMissing: 1, unpaid: 2, noPrice: 1 }), 'tiles: to load, truck not assigned, on the road, trip costs missing, unpaid', d.tiles);
ok(!d.rows.some((r) => r.order.id === 'g'), 'cancelled transfers are left out');
const inV = (k: string) => d.rows.filter((r) => r.tabs.includes(k as never)).map((r) => r.order.id).join();
ok(inV('load') === 'a,bb,ccc' && inV('road') === 'd,e' && inV('costs') === 'd,e' && inV('received') === 'f', 'views: To load, On the road, Trip costs (open money), Received', { load: inV('load'), road: inV('road'), costs: inV('costs') });
const fee = transferMoney([trip('s-d', [])], [{ shipmentId: 's-d', status: 'Unpaid' }]);
ok(fee.get('s-d')?.status === 'Unpaid', 'the fee list status wins when there is one');
const g = waitingByWarehouse(d.rows.filter((r) => r.tabs.includes('load')));
ok(g.length === 2 && g[0].warehouseId === 'w-kgl' && g[0].rows[0].order.id === 'bb' && g[1].warehouseId === 'w-goma', 'Waiting to load per warehouse: oldest warehouse first, trucks assigned first', g.map((x) => [x.warehouseId, x.rows.map((r) => r.order.id)]));

// ---- 3. the truck waits to load: busy for queues and other transfers --------------------------------------------------
const w = transferWaiting(orders);
ok(w.length === 1 && w[0].truckId === 't1' && w[0].warehouseId === 'w-kgl', 'an open transfer with a truck waits to load at its warehouse');
ok(transferWaiting(orders, 'bb').length === 0, 'its own truck is free for it');
ok(/already in a waiting list/.test(queueAddError({ id: 't1', reg: 'KDA 1' }, w, []) ?? ''), 'that truck can\'t join a PO queue');
ok(/already in a waiting list/.test(transferTruckError({ reg: 'KDA 1' }, 10, 'queued') ?? '') && /on a trip/.test(transferTruckError({ reg: 'KDA 1' }, 10, true) ?? ''), 'transfer pickers: in a waiting list, or on a trip');

// ---- 4. the demo -------------------------------------------------------------------------------------------------------
const login = async (id: string, co: string | null = null) => { await api.auth.login(id, ''); api.entities.setActive(co); };
await login('u-testfie', 'e-btw');
const pid = (await api.warehouse.stock({})).find((r) => r.warehouseId === 'w-kgl' && r.entityId === 'e-btw' && r.held >= 30)!.productId;
const busy0 = new Set((await api.loading.busyTrucks()).map((x) => x.truckId));
const free = api.ref().trucks.filter((t) => t.active !== false && !busy0.has(t.id) && t.defaultDriverId);
const a = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 10, price: 30 }] });
const b = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 10, price: 30 }] });
await api.reexports.truck(a.id, { truckId: free[0].id, driverId: free[0].defaultDriverId! });
const bz = (await api.loading.busyTrucks()).find((x) => x.truckId === free[0].id);
ok(bz?.why === 'queued' && /waiting to load at/.test(bz.place), 'demo: the assigned truck is busy, waiting to load at the warehouse', bz);
let err = ''; try { await api.reexports.truck(b.id, { truckId: free[0].id, driverId: free[0].defaultDriverId! }); } catch (e) { err = (e as Error).message; }
ok(/already in a waiting list/.test(err), 'demo: another transfer can\'t take it', err);
err = ''; try { await api.loading.addWaiting(api.ref().suppliers[0].id, free[0].id, free[0].defaultDriverId!); } catch (e) { err = (e as Error).message; }
ok(/already in a waiting list/.test(err), 'demo: a PO queue can\'t take it', err);
const ld = await api.reexports.load(a.id, { truckId: free[0].id, driverId: free[0].defaultDriverId!, agreedTransport: 450, transportCurrency: 'USD' });
ok(ld.status === 'Loaded', 'demo: Testfie loads it on its own truck, with the agreed price');
const fees = await api.finance.fees();
const fr = fees.find((x) => x.shipmentId === ld.shipmentId);
ok(fr?.reexport === true && fr.agreed?.amount === 450 && fr.status === 'Unpaid' && !!fr.providerId, 'demo: the transfer trip is in the fees with its transporter and agreed price', fr);
await api.finance.setNoExtraCosts(ld.shipmentId!, true);
const trips = await api.finance.trips();
const m = transferMoney(trips, fees).get(ld.shipmentId!);
ok(m?.costsEntered === true, 'demo: No extra costs counts as trip costs entered');
const cost = trips.find((x) => x.shipment.id === ld.shipmentId)!.costs.find((c) => c.kind === 'Transport')!;
await login('u-gis-loader', 'e-btw');
err = ''; try { await api.finance.pay(ld.shipmentId!, cost.id, 100, 'QA'); } catch (e) { err = String((e as { status?: number }).status ?? (e as Error).message); }
ok(/403|Only/.test(err), 'demo: a loader can\'t pay', err);
await login('u-yonas', 'e-btw');
err = ''; try { await api.finance.pay(ld.shipmentId!, cost.id, 100, 'QA'); } catch (e) { err = String((e as { status?: number }).status ?? (e as Error).message); }
ok(/403|Only/.test(err), 'demo: a warehouse manager can\'t pay', err);
await login('u-testfie', 'e-btw');
await api.finance.pay(ld.shipmentId!, cost.id, 450, 'QA-388', 500, { kind: 'Payment', method: 'Bank transfer' });
ok((await api.finance.fees()).find((x) => x.shipmentId === ld.shipmentId)?.status === 'Paid', 'demo: Testfie pays the transporter');
await login('u-gis-loader', 'e-btw');
const b2 = await api.reexports.load(b.id, { market: { company: 'QA', reg: 'RAD 888Q', driverName: 'Q' }, agreedTransport: 300, transportCurrency: 'USD' });
await login('u-testfie', 'e-btw');
ok(!(await api.finance.fees()).find((x) => x.shipmentId === b2.shipmentId)?.agreed, 'demo: a loader\'s agreed price is ignored');

console.log(fails ? `\n${fails} FAILED` : '\nall V3-88 checks passed');
process.exitCode = fails ? 1 : 0;
