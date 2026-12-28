// V3-44 Truck desk: transport money lives only on the Costs tab (who sees which tab), the queue place is one number in
// every view (the order in the live queue, server and mock), the board's four tiles are its four lanes, and the wait label.
import * as api from '../src/index';
import * as db from '../src/mock/db';
import { FEATURES, TRANSPORT_MONEY, TRUCK_DESK_FEATURES, featuresFor, liveQueue, transportMoney, truckDeskTabs } from '../src/rules';
import { BOARD_LANES, laneOf, truckDesk, waitLabel } from '../src/trucks';
import { loadBlockShort } from '../src/po-steps';
import type { FeatureKey, Role } from '../src/types';

let failed = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };

// ---- access: who sees which tab ------------------------------------------------------------------------------------
const tabs = (...roles: Role[]) => truckDeskTabs(featuresFor(roles)).join(',');
ok(tabs('director') === 'board,queues,costs,transfers' && tabs('admin') === 'board,queues,costs,transfers', 'directors and admin: Board, Queues, Costs, Goods transfers (V3-88)');
ok(tabs('truck_planner') === 'board,queues,costs,transfers', 'transport manager (Testfie): Board, Queues, Costs, Goods transfers (V3-88)');
ok(tabs('planner') === 'board,queues', 'planner (Kabonge): Board and Queues, no money');
ok(tabs('loader') === 'queues', 'loader (Eric): Queues only, no money');
ok(tabs('fleet') === 'board,queues,costs' && tabs('operations') === 'board,queues,costs', 'fleet and operations: Board, Queues, Costs (as before)');
ok(tabs('accounts') === 'queues,costs', 'accounts: Queues (loading) and Costs, no truck board');
ok(truckDeskTabs(['finance'] as FeatureKey[]).join() === 'costs' && truckDeskTabs(['transport-fees'] as FeatureKey[]).join() === 'costs', 'a finance-only role opens the Truck desk on Costs alone');
ok(tabs('receiver') === '' && tabs('reexport') === '' && tabs('driver') === '', 'warehouse, goods transfer and drivers: no Truck desk');
// nobody gains money: whoever sees Costs now could open Transport costs before (finance or transport-fees), or recorded
// truck expenses on the old Costs tab (truck-expenses)
const ROLES = Object.keys(Object.fromEntries(Object.values(FEATURES).flat().map((r) => [r, 1]))) as Role[];
for (const r of ROLES) {
  const f = featuresFor([r]);
  const before = f.includes('finance') || f.includes('transport-fees') || f.includes('truck-expenses');
  ok(truckDeskTabs(f).includes('costs') === before, `${r}: sees Costs only if it handled transport money before (${before})`);
  // everyone who could reach Transport costs or the Truck desk still reaches the desk
  const reached = f.some((k) => ['trucks', 'loading', 'finance', 'transport-fees'].includes(k));
  ok(TRUCK_DESK_FEATURES.some((k) => f.includes(k)) === (reached || before), `${r}: Truck desk in the menu as before (${reached || before})`);
}
ok(TRANSPORT_MONEY.every((k) => !featuresFor(['planner']).includes(k) && !featuresFor(['loader']).includes(k)), 'the planner and the loader hold no money feature');
const tm = transportMoney(featuresFor(['truck_planner']));
ok(tm.fees && tm.trips && tm.record && !tm.financials && !tm.approve, 'Testfie: fee list, trips and recording; no trip financials, no approvals');
const acc = transportMoney(featuresFor(['accounts']));
ok(!acc.fees && acc.trips && acc.financials && !acc.record && !acc.approve, 'accounts: trips and financials, reads only');

// ---- one queue place ------------------------------------------------------------------------------------------------
const w = (id: string, lp: string, position: number, status = 'Waiting', arrivedAt = '2026-10-06T06:00:00Z') => ({ id, loadingPointId: lp, position, status, arrivedAt });
const lq = liveQueue([w('a', 'kbl', 4), w('b', 'kbl', 2), w('c', 'kbl', 1, 'Loaded'), w('d', 'ubl', 3), w('e', 'kbl', 7, 'Waiting', '2026-10-05T06:00:00Z')]);
const pos = (id: string) => lq.find((x) => x.id === id)!.position;
ok(pos('b') === 1 && pos('a') === 2 && pos('e') === 3 && pos('d') === 1, 'liveQueue: the place is the order in the live queue of each loading point', lq);
ok(pos('c') === 1, 'liveQueue: an entry that left the queue keeps its stored place');

await api.auth.login('u-testfie', '');
// leave a gap, as a loaded truck does: KBL entries at #4 and #9
const kbl = db.db.waiting.filter((x) => x.loadingPointId === 's-kbl' && x.status === 'Waiting').sort((a, b) => a.position - b.position);
kbl.forEach((x, k) => (x.position = (k + 2) * 3));
const q = await api.loading.waiting('s-kbl');
ok(q.length === kbl.length && q.every((x, k) => x.position === k + 1), 'mock: the queue list reads #1, #2 … with no gaps', q.map((x) => x.position));
const r = api.ref();
const rows = truckDesk({ trucks: r.trucks, providers: r.providers, drivers: r.drivers, waiting: await api.loading.waiting(), shipments: await api.shipments.list(), checkpoints: r.checkpoints, suppliers: r.suppliers, stopsOf: (id) => r.routes.find((x) => x.id === id)?.stops ?? [] });
for (const x of q) {
  const row = rows.find((y) => y.queueEntryId === x.id);
  ok(row?.queuePosition === x.position && (row.state !== 'Waiting' || row.where.endsWith(`(#${x.position})`)), `board, drawer and picker show the same place as the list for ${r.trucks.find((t) => t.id === x.truckId)?.reg} (#${x.position})`, row?.where);
}

// ---- board tiles = lanes -------------------------------------------------------------------------------------------
const laneCount = (k: string) => rows.filter((x) => laneOf(x.state) === k).length;
const tileCount = (k: string) => rows.filter((x) => (BOARD_LANES.find((l) => l.key === k)!.states as readonly string[]).includes(x.state)).length;
ok(BOARD_LANES.length === 4 && BOARD_LANES.every((l) => laneCount(l.key) === tileCount(l.key)), 'four lanes, each tile counts its lane');
ok(rows.filter((x) => laneOf(x.state) === null).every((x) => x.state === 'Idle'), 'only idle trucks are outside the lanes');

// ---- words ----------------------------------------------------------------------------------------------------------
ok(waitLabel(61 * 24 + 23.6) === '62 d' && waitLabel(61 * 24 + 23.4) === '61 d 23 h' && waitLabel(47.4) === '47 h' && waitLabel(47.6) === '2 d' && waitLabel(undefined) === '-', 'wait label rolls over (62 d, never 61 d 24 h) and shows "-" when unknown');
ok(loadBlockShort("This order cannot be loaded yet: the supplier's pro-forma is not recorded") === 'Waiting for pro-forma' && loadBlockShort('This order cannot be loaded yet: the payment is waiting for a director') === 'Payment to approve', 'blocked lines get a short badge');

// V3-78: the demo queue arrives relative to today (an hour ago for the last truck), not on the fixed seed dates
{
  const now = Date.parse('2026-12-17T12:00:00Z');
  const q = db.queueNow([{ arrivedAt: '2026-10-05T09:00:00Z' }, { arrivedAt: '2026-10-06T13:05:00Z' }] as any, now);
  ok(q[1].arrivedAt === '2026-12-17T11:00:00.000Z' && q[0].arrivedAt === '2026-12-16T06:55:00.000Z', 'demo queue: last truck an hour ago, spacing kept', q);
}

console.log(failed ? `\n${failed} FAILED` : '\nall truck desk checks passed');
if (failed) process.exit(1);
