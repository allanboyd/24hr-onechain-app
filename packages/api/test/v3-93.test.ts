// V3-93: warehouses are loading points for goods transfers. Who sees and changes a warehouse queue and who loads there
// (the warehouse manager by default, a loader assigned to the warehouse, the transport manager and directors), the queue
// changes of a transfer (assign, reassign, load, cancel), the busy-truck rule, and the demo end to end.
import * as api from '../src/index';
import { canEditQueueAt, canEditWarehouseQueue, loadsAtWarehouse, seesQueueAt, seesWarehouseQueue, type Subject } from '../src/access';
import { canLoadReexport, canRaiseReexport } from '../src/money';
import { transferQueueOps, transferTruckBusy } from '../src/transfers';
import type { Role } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };

// ---- 1. access ---------------------------------------------------------------------------------------------------------
const U = (roles: Role[], x: Partial<Subject> = {}): Subject => ({ roles, loadingPointIds: [], warehouseIds: [], ...x });
const yonas = U(['receiver'], { warehouseIds: ['w-juba'] });
const asie = U(['receiver', 'reexport'], { warehouseIds: ['w-kgl', 'w-goma'] });
const jubaLoader = U(['loader'], { warehouseIds: ['w-juba'] });
const gisLoader = U(['loader'], { warehouseIds: ['w-kgl'] });
const joel = U(['loader'], { loadingPointIds: ['s-kbl'] });
const testfie = U(['truck_planner'], { loadingPointIds: ['s-gbi'] });
const daniel = U(['director']);
const kabonge = U(['planner'], { pairs: [{ entityId: 'e-btw', supplierId: 's-kbl' }] });

ok(loadsAtWarehouse(yonas, 'w-juba') && canLoadReexport(yonas, 'w-juba'), 'Yonas (Juba manager) loads at Juba without being a loader');
ok(!loadsAtWarehouse(yonas, 'w-kgl') && !canLoadReexport(yonas, 'w-kgl'), 'Yonas does not load at Gisenyi');
ok(loadsAtWarehouse(jubaLoader, 'w-juba') && canLoadReexport(jubaLoader, 'w-juba'), 'a loader assigned to Juba loads there');
ok(!canRaiseReexport(jubaLoader, 'w-juba'), 'the Juba loader cannot raise (or price) a transfer');
ok(!loadsAtWarehouse(gisLoader, 'w-juba') && !canLoadReexport(gisLoader, 'w-juba'), 'the Gisenyi loader is refused at Juba');
ok(!canLoadReexport(joel, 'w-juba') && !seesWarehouseQueue(joel, 'w-juba'), 'a supplier-point loader neither sees nor loads at a warehouse');
ok(canLoadReexport(testfie, 'w-juba') && canLoadReexport(daniel, 'w-juba'), 'the transport manager and directors load at any warehouse');
ok(asie.warehouseIds.every((w) => loadsAtWarehouse(asie, w)), 'Asie loads at both her warehouses');

ok(seesWarehouseQueue(yonas, 'w-juba') && !seesWarehouseQueue(yonas, 'w-kgl'), 'a manager sees the queue of their own warehouse only');
ok(seesWarehouseQueue(testfie, 'w-juba') && seesWarehouseQueue(daniel, 'w-juba') && seesWarehouseQueue(kabonge, 'w-juba'), 'office roles see every warehouse queue');
ok(canEditWarehouseQueue(testfie, 'w-juba') && canEditWarehouseQueue(daniel, 'w-juba'), 'the transport manager and directors change any warehouse queue');
ok(canEditWarehouseQueue(yonas, 'w-juba') && canEditWarehouseQueue(jubaLoader, 'w-juba') && !canEditWarehouseQueue(gisLoader, 'w-juba'), 'the people who load there add a truck that arrives; others do not');
ok(!canEditWarehouseQueue(kabonge, 'w-juba'), 'a purchase planner does not change a warehouse queue');
ok(seesQueueAt(joel, 's-kbl', false) && !seesQueueAt(joel, 's-kbl', true), 'seesQueueAt reads the supplier or the warehouse rule');
ok(!canEditQueueAt(daniel, 's-kbl', false) && canEditQueueAt(daniel, 'w-juba', true), 'directors view supplier queues (§7) but change warehouse queues');

// ---- 2. the queue changes of a transfer ---------------------------------------------------------------------------------
const Q = [
  { id: 'a', loadingPointId: 'w-juba', truckId: 't1', status: 'Waiting', position: 1 },
  { id: 'b', loadingPointId: 'w-juba', truckId: 't2', status: 'Waiting', position: 2 },
  { id: 'c', loadingPointId: 'w-juba', truckId: 't3', status: 'Assigned', position: 0 },
  { id: 'd', loadingPointId: 's-kbl', truckId: 't4', status: 'Waiting', position: 1 },
];
const j = (x: unknown) => JSON.stringify(x);
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'assign', truckId: 't1' })) === j([{ kind: 'set', id: 'a', status: 'Assigned' }]), 'assign from the queue: the waiting truck becomes Assigned');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'assign', truckId: 't9' })) === j([{ kind: 'add', truckId: 't9', status: 'Assigned' }]), 'assign a truck not in that queue: an Assigned entry is added');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'assign', truckId: 't2', prevTruckId: 't3' })) === j([{ kind: 'set', id: 'c', status: 'Waiting', position: 0 }, { kind: 'set', id: 'b', status: 'Assigned' }]), 'change truck: the old one goes back to the front, the new one is Assigned');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'load', truckId: 't3', prevTruckId: 't3' })) === j([{ kind: 'set', id: 'c', status: 'Loaded' }]), 'load on the assigned truck: Loaded');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'load', truckId: 't1', prevTruckId: 't3' })) === j([{ kind: 'set', id: 'c', status: 'Waiting', position: 0 }, { kind: 'set', id: 'a', status: 'Loaded' }]), 'load on another queued truck: it is Loaded, the assigned one waits again');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'load', truckId: 'tm' })) === j([{ kind: 'add', truckId: 'tm', status: 'Loaded' }]), 'load on a market truck: kept as Loaded at the warehouse');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'cancel', truckId: 't3' })) === j([{ kind: 'set', id: 'c', status: 'Waiting', position: 0 }]), 'cancel: the assigned truck waits again at the front');
ok(j(transferQueueOps(Q, 'w-juba', { kind: 'cancel', truckId: null })) === '[]', 'cancel without a truck: nothing');

ok(!transferTruckBusy(Q, 't1', { fromWarehouseId: 'w-juba' }), 'a truck waiting in the sending warehouse queue is free for its transfer');
ok(transferTruckBusy(Q, 't4', { fromWarehouseId: 'w-juba' }) === 'queued', 'a truck waiting at a supplier point is busy');
ok(transferTruckBusy(Q, 't3', { fromWarehouseId: 'w-juba', truckId: 't1' }) === 'queued', 'a truck assigned to another transfer is busy');
ok(!transferTruckBusy(Q, 't3', { fromWarehouseId: 'w-juba', truckId: 't3' }), 'the transfer\'s own truck is free for it');
ok(!transferTruckBusy(Q, 't8', { fromWarehouseId: 'w-juba' }), 'a truck in no queue is free');

// ---- 3. the demo -------------------------------------------------------------------------------------------------------
const login = async (id: string, co: string | null = null) => { await api.auth.login(id, ''); api.entities.setActive(co); };
const fail = async (f: () => Promise<unknown>) => { try { await f(); return ''; } catch (e) { return `${(e as { status?: number }).status ?? ''} ${(e as Error).message}`; } };
await login('u-testfie', 'e-btw');
const pid = (await api.warehouse.stock({})).find((r) => r.warehouseId === 'w-kgl' && r.entityId === 'e-btw' && r.held >= 30)!.productId;
const busy0 = new Set((await api.loading.busyTrucks()).map((x) => x.truckId));
const free = api.ref().trucks.filter((t) => t.active !== false && !busy0.has(t.id) && t.defaultDriverId);
ok(free.length >= 3, 'demo: three free trucks', free.length);
const [t1, t2, t3] = free;
await api.loading.addWaiting('w-kgl', t1.id, t1.defaultDriverId!);
await api.loading.addWaiting('w-kgl', t2.id, t2.defaultDriverId!);
let q = (await api.loading.waiting('w-kgl')).filter((w) => w.status === 'Waiting');
ok(q.length >= 2 && q.at(-2)!.truckId === t1.id && q.at(-1)!.truckId === t2.id, 'demo: Testfie queues two trucks at Gisenyi, in arrival order', q.map((w) => [w.truckId, w.position]));
ok((await api.loading.busyTrucks()).find((b) => b.truckId === t1.id)?.at === 'w-kgl', 'demo: the queued truck is busy, at the warehouse');
ok(/already in a waiting list/.test(await fail(() => api.loading.addWaiting('w-juba', t1.id, t1.defaultDriverId!))), 'demo: a busy truck is refused at another warehouse');
await api.queue.moveTo(q.at(-1)!.id, 1);
q = (await api.loading.waiting('w-kgl')).filter((w) => w.status === 'Waiting');
ok(q[0].truckId === t2.id && q[0].position === 1, 'demo: Testfie moves a truck to #1', q.map((w) => [w.truckId, w.position]));
const a = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 10, price: 30 }] });
await api.reexports.truck(a.id, { truckId: t2.id, driverId: t2.defaultDriverId! });
const e2 = (await api.loading.waiting('w-kgl')).find((w) => w.truckId === t2.id)!;
ok(e2.status === 'Assigned', 'demo: assigning a queued truck to the transfer takes it from the queue (Assigned)', e2);
ok((await api.loading.waiting('w-kgl')).filter((w) => w.status === 'Waiting').every((w, k) => w.position === k + 1), 'demo: the queue is renumbered');
await login('u-yonas', 'e-btw');
ok(/403/.test(await fail(() => api.loading.addWaiting('w-kgl', t3.id, t3.defaultDriverId!))), 'demo: Yonas cannot change the Gisenyi queue');
await login('u-gis-loader', 'e-btw');
ok((await api.loading.waiting()).some((w) => w.loadingPointId === 'w-kgl'), 'demo: the Gisenyi loader sees the Gisenyi queue');
const ld = await api.reexports.load(a.id, { truckId: t2.id, driverId: t2.defaultDriverId! });
ok(ld.status === 'Loaded', 'demo: the Gisenyi loader loads it on the assigned truck');
await login('u-testfie', 'e-btw');
ok((await api.loading.waiting('w-kgl')).find((w) => w.truckId === t2.id)?.status === 'Loaded', 'demo: its queue entry is Loaded');
const b = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 10, price: 30 }] });
await api.reexports.truck(b.id, { truckId: t1.id, driverId: t1.defaultDriverId! });
await api.reexports.cancel(b.id, 'QA');
ok((await api.loading.waiting('w-kgl')).find((w) => w.truckId === t1.id)?.status === 'Waiting', 'demo: cancelling the transfer puts its truck back in the queue');
const e1 = (await api.loading.waiting('w-kgl')).find((w) => w.truckId === t1.id)!;
const c = await api.reexports.create({ fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', lines: [{ productId: pid, qty: 10, price: 30 }] });
await api.reexports.truck(c.id, { truckId: t1.id, driverId: t1.defaultDriverId! });
await api.queue.remove(e1.id, 'QA');
ok(!(await api.reexports.list()).find((o) => o.id === c.id)?.truckId, 'demo: removing an assigned truck from the queue takes it off the transfer');

console.log(fails ? `\n${fails} FAILED` : '\nall V3-93 checks passed');
process.exitCode = fails ? 1 : 0;
