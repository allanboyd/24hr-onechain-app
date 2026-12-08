// V3-46: receiving on a computer, who is told, low stock, part loads, free trucks in queues, full trucks (min / max).
import * as R from '../src/rules';
import { ackProblems, busyTrucks, defaultConfig, defaultMoneySettings, goodCases, loadingCheck, notLoaded, queueAddError, truckCasesError, truckFill, truckLimits, truckLimitsError, trucksFor } from '../src/rules';
import { canAcknowledge, discrepancyRecipients, pairPlanners, warehouseManagers } from '../src/access';
import { lowLabel, lowStockCrossed, pipelineCases, stockLevel } from '../src/metrics';
import type { Role } from '../src/types';
let failed = 0; const ok = (c: unknown, m: string) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };

// ---- TF-1: minimum and maximum per truck -------------------------------------------------------------------------
ok(defaultMoneySettings.minTruckCases === 0 && defaultMoneySettings.maxTruckCases === 5000, 'TF-1 defaults: no minimum until it is set, 5,000 at most');
const s = { maxTruckCases: 5000, minTruckCases: 4900 };
{ const l = truckLimits(null, s); ok(l.min === 4900 && l.max === 5000 && l.minFrom === 'default' && l.maxFrom === 'default', 'TF-1 a truck without its own values uses the defaults'); }
{ const l = truckLimits({ minCases: 3000, maxCases: 3400 }, s); ok(l.min === 3000 && l.max === 3400 && l.minFrom === 'truck' && l.maxFrom === 'truck', 'TF-1 a truck\'s own minimum and maximum win'); }
{ const l = truckLimits({ minCases: null, maxCases: 6000 }, s); ok(l.min === 4900 && l.max === 6000 && l.minFrom === 'default' && l.maxFrom === 'truck', 'TF-1 one value set on the truck, the other from the default'); }
{ const l = truckLimits({ minCases: 0 }, s); ok(l.min === 0 && l.minFrom === 'truck', 'TF-1 a truck may set 0 = no minimum'); }
ok(truckLimitsError(4900, 5000) === undefined && truckLimitsError(0, 0) === undefined, 'TF-1 settings: whole cases, 0 for none');
ok(truckLimitsError(5100, 5000) === 'The minimum (5,100) is above the maximum (5,000)', 'TF-1 the minimum may not be above the maximum');
ok(truckLimitsError(5100, 0) === undefined, 'TF-1 a minimum with no maximum is fine');
ok(!!truckLimitsError('', 5000) && truckLimitsError('', null, true) === undefined && truckLimitsError(null, 3000, true) === undefined, 'TF-1 a truck may leave its values empty, the defaults may not');
ok(!!truckLimitsError(1.5, 5000) && !!truckLimitsError(-1, 5000), 'TF-1 whole cases from 0');

// order: per truck, flag below the minimum, block saving
const order = [{ truckNo: 1, qty: 3000 }, { truckNo: 1, qty: 2000 }, { truckNo: 2, qty: 3200 }];
{ const f = truckFill(order, { min: 4900, max: 5000 }); ok(f.length === 2 && f[0].cases === 5000 && f[0].short === 0 && f[1].cases === 3200 && f[1].short === 1700, 'TF-1 each truck with its cases and what is missing'); }
ok(truckCasesError(order, 5000, [], 4900) === 'Truck 2: 3,200 cases, below the 4,900 minimum, add 1,700 cases or remove the truck', 'TF-1 an order with a truck below the minimum is refused, with what to do');
ok(truckCasesError(order, 5000) === undefined, 'TF-1 no minimum set: the order passes as before');
ok(truckCasesError([{ truckNo: 1, qty: 5200 }, { truckNo: 2, qty: 100 }], 5000, [], 4900) === 'Truck 1: over the 5,000-case limit', 'TF-1 the over-maximum check comes first, as before');
ok(truckCasesError([{ truckNo: 1, qty: 1800 }, { truckNo: 2, qty: 5000 }], 5000, [{ truckNo: 1, qty: 1800 }], 4900) === undefined, 'TF-1 an older truck left as it was may still be edited around');
{ const x = trucksFor(9800, { min: 4900, max: 5000 }); ok(x.trucks === 2 && x.fits, 'TF-1 9,800 cases fill 2 trucks'); }
{ const x = trucksFor(8000, { min: 4900, max: 5000 }); ok(x.trucks === 2 && !x.fits && x.add === 1800 && x.remove === 3000, 'TF-1 8,000 cases: add 1,800 for 2 full trucks or remove 3,000 for 1'); }

// loading: the truck minimum, the allowance, the stricter wins
const ld = [{ planLineId: 'a', productId: 'p', orderedQty: 5000 }];
const cfg = { ...defaultConfig.loading, allowancePct: 10 }; // 4,500 to 5,500
ok(loadingCheck(ld, { a: 4950 }, [], 0, cfg, { minCases: 4900, maxCases: 5000 }).error === undefined, 'TF-1 a loading inside both passes');
// V3-47 (QA-14, human decision 8 Dec): below the truck minimum loads once the loader says why
ok(loadingCheck(ld, { a: 4600 }, [], 0, cfg, { minCases: 4900, maxCases: 5000 }).error === 'Below the 4,900-case minimum for this truck. Pick why it loads less, or fill the truck', 'TF-1 below the truck minimum (inside the allowance) asks for a reason');
ok(/Below the 10% loading allowance/.test(loadingCheck(ld, { a: 4400 }, [], 0, cfg, { minCases: 4000, maxCases: 5000 }).error ?? ''), 'TF-1 the allowance is stricter here, and the message says so');
ok(loadingCheck(ld, { a: 5100 }, [], 0, cfg, { minCases: 4900, maxCases: 5000 }).error === 'Above the 5,000-case limit', 'TF-1 above the truck maximum is refused');
{ const c = loadingCheck([{ planLineId: 'a', productId: 'p', orderedQty: 1800 }], { a: 1800 }, [], 0, cfg, { minCases: 4900, maxCases: 5000 }); ok(c.needsReason && /Pick why it loads less/.test(c.error ?? ''), 'TF-1 an order too small for the truck minimum: the loader says why (V3-47 QA-14)'); }
{ const c = loadingCheck(ld, { a: 4950 }, [], 0, cfg, { minCases: 4900, maxCases: 5000 }); ok(c.lo === 4900 && c.hi === 5000 && c.truckMin === 4900 && c.truckMax === 5000, 'TF-1 the loader sees the range that applies'); }
ok(loadingCheck(ld, { a: 4600 }, [], 0, cfg, { maxCases: 5000 }).error === undefined, 'TF-1 no minimum: the allowance alone decides, as before');

// ---- QO-1: free trucks only ------------------------------------------------------------------------------------------
const waiting = [{ truckId: 't1', status: 'Waiting' }, { truckId: 't2', status: 'Loaded' }];
const legs = [{ truckId: 't3', status: 'In transit' }, { truckId: 't4', status: 'Acknowledged' }, { truckId: 't5', status: 'Arrived' }];
{ const b = busyTrucks(waiting, legs); ok(b.get('t1') === 'queued' && b.get('t3') === 'trip' && b.get('t5') === 'trip' && !b.has('t2') && !b.has('t4'), 'QO-1 queued and on-a-trip trucks are busy; received and loaded-then-received are free'); }
ok(queueAddError({ id: 't3', reg: 'KBV 894T' }, waiting, legs) === 'KBV 894T is on a trip. It can join a queue once its goods are received', 'QO-1 a truck on the road may not join a queue');
ok(queueAddError({ id: 't1', reg: 'KCA 111A' }, waiting, legs) === 'KCA 111A is already in a waiting list', 'QO-1 a queued truck may not join twice');
ok(queueAddError({ id: 't4', reg: 'KDD 444D' }, waiting, legs) === undefined, 'QO-1 a free truck joins');

// ---- PL-1: part loads ------------------------------------------------------------------------------------------------
{
  const n = notLoaded([
    { truckNo: 1, status: 'Loaded', lines: [{ orderedQty: 1800, loadedQty: 1700 }] },
    { truckNo: 2, status: 'Loaded', lines: [{ orderedQty: 1000, loadedQty: 0 }, { orderedQty: 0, loadedQty: 1000 }] },
    { truckNo: 3, status: 'Pending', lines: [{ orderedQty: 2000, loadedQty: 2000 }] },
  ]);
  ok(n.total === 100 && n.byTruck.length === 1 && n.byTruck[0].truckNo === 1 && n.byTruck[0].cases === 100, 'PL-1 100 cases not loaded on truck 1; an alternative counts as loaded; pending trucks wait');
}

// ---- PL-2: Home lanes show what was loaded ----------------------------------------------------------------------------
ok(pipelineCases('done', { cases: 1800, loaded: 1700 }) === '1,700 cases loaded', 'PL-2 the Loaded lane shows the loaded amount');
ok(pipelineCases('now', { cases: 3600, loaded: 1700 }) === '1,700 of 3,600 cases loaded', 'PL-2 Loading now shows loaded of ordered');
ok(pipelineCases('line', { cases: 2000, loaded: null }) === '2,000 cases', 'PL-2 in line to load shows the order');

// ---- RC-1: receive on a computer ---------------------------------------------------------------------------------------
const me = (roles: Role[], warehouseIds: string[] = []) => ({ roles, loadingPointIds: [], warehouseIds });
ok(canAcknowledge(me(['director']), { toId: 'cp-goma' }, []), 'RC-1 a director may receive (on a computer)');
ok(canAcknowledge(me(['admin']), { toId: 'cp-goma' }, []), 'RC-1 the administrator may receive');
ok(canAcknowledge(me(['receiver'], ['w-goma']), { toId: 'cp-goma' }, ['cp-goma']) && !canAcknowledge(me(['receiver'], ['w-juba']), { toId: 'cp-goma' }, ['cp-juba']), 'RC-1 a warehouse manager receives at her own warehouses only');
ok(!canAcknowledge(me(['planner']), { toId: 'cp-goma' }, []), 'RC-1 the planner views');
const line = { productId: 'p', expected: 100, received: 100, damaged: 0 };
ok(ackProblems([line], 'Asie').length === 0, 'RC-1 everything OK needs only the name');
ok(ackProblems([{ ...line, received: 94, damaged: 2 }], 'Asie')[0] === 'Pick the reason and say what happened for each line', 'RC-1 a short or damaged line needs the reason and what happened');
ok(ackProblems([{ ...line, received: 94, damaged: 2, reason: 'Poor stacking', remarks: '6 crates crushed' }], 'Asie').length === 0, 'RC-1 with the reason and what happened it goes');
ok(ackProblems([{ ...line, damaged: 101 }], 'Asie')[0] === 'Received and damaged are whole cases, damaged not more than received' && ackProblems([line], ' ')[0] === 'Write your name', 'RC-1 damaged not above received; the name is needed');
ok(goodCases([{ received: 94, damaged: 2 }, { received: 10, damaged: 0 }]) === 102, 'RC-1 only good cases go into stock');

// ---- RC-2 / RC-3 / PL-1: who is told -----------------------------------------------------------------------------------
const users = [
  { id: 'u-kabonge', roles: ['planner'] as Role[], entityIds: ['e-btw', 'e-nud'], pairs: [{ entityId: 'e-btw', supplierId: 's-kbl' }] },
  { id: 'u-other', roles: ['planner'] as Role[], entityIds: ['e-btw'], pairs: [{ entityId: 'e-btw', supplierId: 's-ubl' }] },
  { id: 'u-free', roles: ['planner'] as Role[], entityIds: ['e-btw'], pairs: [] },
  { id: 'u-gone', roles: ['planner'] as Role[], entityIds: ['e-btw'], pairs: [], active: false },
  { id: 'u-testfie', roles: ['truck_planner'] as Role[], entityIds: ['e-btw'] },
  { id: 'u-asie', roles: ['receiver', 'reexport'] as Role[], warehouseIds: ['w-gisenyi', 'w-goma'] },
  { id: 'u-yonas', roles: ['receiver'] as Role[], warehouseIds: ['w-juba'] },
  { id: 'u-daniel', roles: ['director'] as Role[] },
];
ok(pairPlanners(users, 'e-btw', 's-kbl').map((u) => u.id).join() === 'u-kabonge,u-free', 'RC-2 the planner of that pair (and one without pairs), not another pair, not an inactive one');
{ const r = discrepancyRecipients(users, 'e-btw', 's-kbl'); ok(r.userIds.includes('u-kabonge') && r.userIds.includes('u-testfie') && !r.userIds.includes('u-other') && r.roles.includes('director'), 'RC-2 a shortage reaches the pair planner and the truck follow-up officer, directors by role'); }
ok(warehouseManagers(users, 'w-goma').map((u) => u.id).join() === 'u-asie', 'RC-3 the warehouse manager of that warehouse');
// low stock: once when it drops into Low, not on every sale; again after it recovered
ok(lowStockCrossed({ closing: 500, perDay: 20, daysSinceSale: 1 }, { closing: 260, perDay: 22, daysSinceSale: 0 }), 'RC-3 a sale that brings cover under 14 days notifies');
ok(!lowStockCrossed({ closing: 260, perDay: 22, daysSinceSale: 0 }, { closing: 200, perDay: 24, daysSinceSale: 0 }), 'RC-3 a product already Low is not notified again');
ok(!lowStockCrossed({ closing: 900, perDay: 20, daysSinceSale: 1 }, { closing: 800, perDay: 21, daysSinceSale: 0 }), 'RC-3 still above 14 days: no notice');
ok(lowStockCrossed({ closing: 40, perDay: 0, daysSinceSale: 99 }, { closing: 0, perDay: 0.1, daysSinceSale: 0 }), 'RC-3 the last cases sold (out of stock) notifies');

// TF-1: the range the loader sees
ok(R.truckRangeText({ min: 4900, max: 5000 }) === 'This truck: at least 4,900 and at most 5,000 cases', 'TF-1 range text both');
ok(R.truckRangeText({ min: 0, max: 5000 }) === 'This truck: at most 5,000 cases' && R.truckRangeText({ min: 0, max: 0 }) === '', 'TF-1 range text max only / none');
// RC-3: one stock row's level, the badge text
ok(stockLevel(100, 300).low && lowLabel(stockLevel(100, 300)) === 'Low · 10 d', 'RC-3 10 days of cover is Low');
ok(!stockLevel(1000, 300).low && !stockLevel(0, 0).low, 'RC-3 plenty, or never stocked or sold, is not Low');
ok(lowLabel(stockLevel(0, 30)) === 'Out', 'RC-3 sold out shows Out');

console.log(failed ? `${failed} failed` : 'v3-46 ok'); process.exit(failed ? 1 : 0);
