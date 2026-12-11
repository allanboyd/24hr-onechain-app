// V3-23: steps of a purchase order, payment before loading, expected days.
import { confirmationError, expectedDates, expectedDaysError, expectedFor, loadBlock, loadBlockForTruck, loadBlockShort, poSteps, stopsForDays, truckBlocks, truckShares } from '../src/po-steps';
import { stepsTrucks, truckCover } from '../src/po-cover';
let failed = 0; const ok = (c: unknown, m: string) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };
const m = (proforma: number, advances: number, pending = 0) => ({ proforma, advances, pending });
ok(loadBlock({ steps: false }, m(0, 0)) === null && loadBlock({}, m(100, 0)) === null, 'orders made before the steps load as before');
ok(/not recorded/.test(loadBlock({ steps: true }, m(0, 0))!) && /not fully paid/.test(loadBlock({ steps: true }, m(100, 99))!) && /waiting for a director/.test(loadBlock({ steps: true }, m(100, 60, 40))!), 'why not, in words');
ok(loadBlock({ steps: true }, m(100, 100)) === null && loadBlock({ steps: true }, m(0, 0)) !== null && loadBlock({ steps: true, loadOverride: { at: '', byUserId: 'd', reason: 'x' } }, m(0, 0)) === null, 'paid in full, or allowed by a director');
ok(![loadBlock({ steps: true }, m(123456, 1))].join('').match(/\d/), 'no amounts in the words (loaders read them)');
const st = (o: object) => poSteps({ base: { steps: true }, revised: false, sent: false, money: m(0, 0), loadedTrucks: 0, trucks: 2, ...o } as never);
ok(st({}).map((s) => s.key).join() === 'sent,confirmed,proforma,paid,loading' && st({})[0].state === 'now' && st({})[1].state === 'todo', 'the steps in order');
ok(st({ revised: true }).some((s) => s.key === 'revised') && st({ sent: true, money: m(5, 5) }).find((s) => s.key === 'paid')!.state === 'done' && st({ sent: true })[1].state === 'now', 'revised only when changed; done and next');
ok(st({ loadedTrucks: 1 }).at(-1)!.detail === '1 of 2 trucks', 'trucks loaded');
ok(confirmationError({ date: '2026-11-29' }, '2026-11-29') === null && confirmationError({ date: '2026-11-30' }, '2026-11-29') && confirmationError({}, '2026-11-29'), 'confirmation needs a day, not in the future');
const x = { rows: [{ supplierId: 's', routeId: null, loadDays: 4, arriveDays: 6 }, { supplierId: 's', routeId: 'r', loadDays: null, arriveDays: 9 }] };
ok(JSON.stringify(expectedFor(x, 's', 'r')) === '{"loadDays":4,"arriveDays":9}' && JSON.stringify(expectedFor(x, 's', 'q')) === '{"loadDays":4,"arriveDays":6}' && expectedFor(x, 'z', 'r').loadDays === null && expectedFor(null, 's').loadDays === null, 'the route first, then the supplier');
ok(JSON.stringify(expectedDates('2026-11-28', { loadDays: 4, arriveDays: 9 })) === '{"load":"2026-12-02","arrive":"2026-12-11"}' && expectedDates('2026-11-28', { loadDays: null, arriveDays: 9 }).arrive === null, 'expected dates');
ok(expectedDaysError(x, ['s'], ['r']) === null && expectedDaysError({ rows: [x.rows[0], x.rows[0]] }, ['s'], ['r']) && expectedDaysError({ rows: [{ ...x.rows[0], loadDays: 0 }] }, ['s'], ['r']) && expectedDaysError({ rows: [{ ...x.rows[0], loadDays: null, arriveDays: null }] }, ['s'], ['r']) && expectedDaysError({}, [], []), 'the list is checked');
const stops = [{ plannedHours: 0, plannedDwellHours: 0 }, { plannedHours: 24, plannedDwellHours: 2 }, { plannedHours: 48, plannedDwellHours: 0 }];
ok(stopsForDays(stops, 4).map((s) => s.plannedHours).join() === '0,48,96' && stopsForDays(stops, null) === stops, 'a trip is planned over the expected days');
// V3-62 (TS-1): each truck loads once the payments cover the trucks loaded so far and its own share
const S = { steps: true }, near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const priced = [{ truckNo: 1, qty: 1000, price: 200 }, { truckNo: 2, qty: 500, price: 760 }]; // values 200,000 and 380,000
const sh = truckShares(priced, 780000);
ok(near(sh[1], 780000 * 200000 / 580000) && near(sh[1] + sh[2], 780000), 'shares by value (cases × price)');
const byCases = truckShares([{ truckNo: 1, qty: 300, price: 0 }, { truckNo: 2, qty: 100 }, { truckNo: 2, qty: 600 }], 1000);
ok(near(byCases[1], 300) && near(byCases[2], 700), 'no prices: shares by cases');
// the plan's example: pro-forma 780,000, truck 1 worth 200,000 of it, paid 200,000
const ex = [{ truckNo: 1, qty: 1000, price: 200 }, { truckNo: 2, qty: 1000, price: 380 }, { truckNo: 3, qty: 1000, price: 200 }]; // 200,000 + 380,000 + 200,000
const pend = [{ truckNo: 1, loaded: false }, { truckNo: 2, loaded: false }, { truckNo: 3, loaded: false }];
let b = truckBlocks(S, m(780000, 200000), ex, pend);
ok(!b.has(1) && /not fully paid/.test(b.get(2)!) && !b.has(3), '780,000 example: truck 1 (200,000) loads, truck 2 (380,000) waits');
b = truckBlocks(S, m(780000, 200000), ex, [{ truckNo: 1, loaded: true }, { truckNo: 2, loaded: false }, { truckNo: 3, loaded: false }]);
ok(b.has(2) && b.has(3), 'once truck 1 is loaded, the next truck needs its own share paid on top');
b = truckBlocks(S, m(780000, 500000), ex, [{ truckNo: 1, loaded: true }, { truckNo: 2, loaded: false }, { truckNo: 3, loaded: false }]);
ok(b.size === 1 && b.has(2), 'truck 1 loaded, paid 500,000: truck 3 (200,000) may load, truck 2 (380,000) waits');
ok(truckBlocks(S, m(780000, 580000), ex, [{ truckNo: 1, loaded: true }, { truckNo: 2, loaded: false }, { truckNo: 3, loaded: false }]).size === 0, 'paid 580,000: either truck may load next');
ok(/waiting for a director/.test(truckBlocks(S, m(780000, 200000, 380000), ex, [{ truckNo: 1, loaded: true }, { truckNo: 2, loaded: false }]).get(2)!), 'payments waiting for a director do not count, and the words say so');
ok(truckBlocks(S, m(780000, 780000), ex, pend).size === 0 && truckBlocks(S, m(780000, 900000), ex, pend).size === 0, 'fully paid: every truck loads');
ok(truckBlocks({ steps: true, loadOverride: { at: '', byUserId: 'd', reason: 'x' } }, m(780000, 0), ex, pend).size === 0 && truckBlocks({ steps: false }, m(0, 0), ex, pend).size === 0, 'allowed early, or made before the steps: unchanged');
ok(truckBlocks(S, m(0, 0), ex, pend).size === 3 && /not recorded/.test(truckBlocks(S, m(0, 0), ex, pend).get(1)!), 'no pro-forma: no truck loads');
const thirds = [1, 2, 3].map((n) => ({ truckNo: n, qty: 1, price: 1 }));
const third = truckShares(thirds, 100)[1];
ok(loadBlockForTruck(S, m(100, 33.33), { loaded: 0, share: third }) === null && loadBlockForTruck(S, m(100, 66.67), { loaded: third, share: third }) === null
  && loadBlockForTruck(S, m(100, 66.66), { loaded: third, share: third }) !== null && loadBlockForTruck(S, m(100, 100), { loaded: third * 2, share: third }) === null, 'rounding: shares are paid to the cent');
ok(![...truckBlocks(S, m(123456, 1), ex, pend).values()].join('').match(/\d/), 'no amounts in the truck words (loaders read them)');
ok(loadBlockShort(truckBlocks(S, m(780000, 200000), ex, pend).get(2)!) === 'Pro-forma not paid', 'the Truck desk badge');
// TS-2: the office line on the steps
const cv = truckCover(m(780000, 200000), ex, pend);
ok(JSON.stringify(cv) === '{"can":[1],"next":{"truckNo":2,"more":380000}}', 'cover: truck 1 can load, truck 2 needs 380,000 more');
const sv = stepsTrucks({ steps: true, currency: 'USD' }, m(780000, 200000), ex, pend);
ok(sv.cover === 'Paid USD 200,000.00 of USD 780,000.00 · truck 1 can load · truck 2 needs USD 380,000.00 more' && sv.block === 'Truck 2 cannot be loaded yet: the pro-forma is not fully paid', 'steps: the paid line and the block of the next truck');
ok(stepsTrucks({ steps: true, currency: 'USD' }, m(780000, 780000), ex, pend).cover === null && stepsTrucks({ steps: true, currency: 'USD' }, m(780000, 0), ex, pend).cover === 'Paid USD 0.00 of USD 780,000.00 · truck 1 needs USD 200,000.00 more', 'steps: nothing to say when fully paid');
console.log(failed ? `${failed} failed` : 'po steps ok'); process.exit(failed ? 1 : 0);
