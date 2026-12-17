// V3-74 My trips on the driver's phone: order, filters, totals, time on the road, receipt, routes, map helpers, and the
// demo client's My trips (own trips only, every company, finished ones too, 403 for other accounts).
// Run: npx tsx apps/web/test/driver-trips.test.ts
import type { Leg } from '@btw/api';
import * as api from '../../../packages/api/src/index';
import { driverReceipt, sortDriverTrips, tripStartOf } from '../../../packages/api/src/rules';
import { filterTrips, tripStatus, casesOf, roadHours, durationLabel, tripTotals, usualTruck, companiesOf, mapTrip, routeOf, monthIn, endOf } from '../src/driver/trips';
import { mapStopsOf, truckAtOf } from '../src/driver/trip';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const NOW = Date.parse('2026-12-17T10:00:00Z');
const leg = (id: string, status: Leg['status'], left?: string, arrived?: string, extra: Partial<Leg> = {}): Leg => ({
  id, seq: 1, routeId: 'r', fromId: 'a', toId: 'c', truckId: 't', driverId: 'd', status, plannedArrival: '2026-12-20T00:00:00Z', lines: [{ productId: 'p', loadedQty: 600 }, { productId: 'q', loadedQty: 200 }], issues: [],
  passes: [{ checkpointId: 'a', plannedAt: '2026-12-01T00:00:00Z', departedAt: left, arrivedAt: left }, { checkpointId: 'b', plannedAt: '2026-12-02T00:00:00Z' }, { checkpointId: 'c', plannedAt: '2026-12-03T00:00:00Z', arrivedAt: arrived }],
  ...extra,
} as Leg);
const T = (id: string, l: Leg, entityId = 'e-btw', truck: { id: string; reg: string } | null = { id: 't1', reg: 'KCA 1' }) => ({ leg: l, shipment: { entityId }, truck });

// order: on the go first, then not started, then finished newest first
const list = [
  T('old', leg('old', 'Acknowledged', '2026-10-02T06:00:00Z', '2026-10-04T06:00:00Z')),
  T('new', leg('new', 'Acknowledged', '2026-12-05T06:00:00Z', '2026-12-07T09:00:00Z'), 'e-nud', { id: 't2', reg: 'UBA 2' }),
  T('cx', leg('cx', 'Cancelled', undefined, undefined, { plannedArrival: '2026-12-10T00:00:00Z' })),
  T('road', leg('road', 'In transit', '2026-12-16T06:00:00Z')),
  T('plan', leg('plan', 'Loaded', undefined, undefined, { plannedArrival: '2026-12-25T00:00:00Z' })),
];
const sorted = sortDriverTrips(list);
ok(sorted.map((t) => t.leg.id).join() === 'road,plan,cx,new,old', 'on the road first, then not started, then finished newest first', sorted.map((t) => t.leg.id));
ok(tripStartOf(list[0].leg) === '2026-10-02T06:00:00Z' && tripStartOf(list[2].leg) === '2026-12-10T00:00:00Z', 'a trip starts when it left its first stop, else at its planned arrival');

// filters
ok(filterTrips(sorted, 'all').length === 5, 'All: every trip');
ok(filterTrips(sorted, 'done').map((t) => t.leg.id).join() === 'new,old', 'Done: received trips only');
ok(filterTrips(sorted, 'cancelled').map((t) => t.leg.id).join() === 'cx', 'Cancelled');
ok(filterTrips(sorted, 'month', NOW).map((t) => t.leg.id).join() === 'road,plan,cx,new', 'This month: started in December (Nairobi)', filterTrips(sorted, 'month', NOW).map((t) => t.leg.id));
ok(monthIn('2026-11-30T22:30:00Z') === '2026-12', 'a trip that left at 01:30 on 1 Dec in Nairobi is a December trip');

// status, cases, road time
ok(tripStatus({ status: 'Acknowledged' }).label === 'Done' && tripStatus({ status: 'Loaded' }).label === 'Not started' && tripStatus({ status: 'In transit' }).label === 'On the road' && tripStatus({ status: 'Cancelled' }).label === 'Cancelled', 'status in the driver\'s words');
ok(casesOf(list[0].leg) === 800, 'cases on the truck: 600 + 200');
ok(roadHours(list[1].leg) === 51, 'time on the road: left 5 Dec 06:00, arrived 7 Dec 09:00 = 51 h', roadHours(list[1].leg));
ok(roadHours(list[3].leg, NOW) === 28, 'on the road now: 16 Dec 06:00 to now (17 Dec 10:00) = 28 h');
ok(roadHours(list[4].leg, NOW) === null && roadHours(list[2].leg, NOW) === null, 'not started or cancelled before leaving: no road time');
ok(endOf(list[1].leg) === '2026-12-07T09:00:00Z', 'arrived = arrival at the destination');
ok(durationLabel(51) === '2 days 3 h' && durationLabel(7.2) === '7 h' && durationLabel(0.5) === '30 min' && durationLabel(24) === '1 day' && durationLabel(null) === '-', 'durations read plainly', [durationLabel(51), durationLabel(7.2), durationLabel(0.5), durationLabel(24)]);

// profile
const tot = tripTotals(sorted, NOW);
ok(tot.done === 2 && tot.month === 3 && tot.all === 4, 'totals: 2 done, 3 this month (cancelled not counted), 4 in all', tot);
ok(usualTruck(sorted)?.reg === 'KCA 1', 'usual truck: the one driven most');
ok(companiesOf(sorted).join() === 'e-btw,e-nud', 'companies: every company driven for, most trips first');

// receipt: cases only, several receipts add up
const r = driverReceipt([
  { at: '2026-12-07T10:00:00Z', receiverName: 'Asie', lines: [{ productId: 'p', expected: 600, received: 597, damaged: 2 }] },
  { at: '2026-12-08T10:00:00Z', receiverName: 'Yonas', lines: [{ productId: 'q', expected: 200, received: 200, damaged: 0 }] },
]);
ok(r?.expected === 800 && r.received === 797 && r.damaged === 2 && r.receiverName === 'Yonas' && r.at === '2026-12-08T10:00:00Z', 'receipt: totals over every receipt, signed by the last', r);
ok(driverReceipt([]) === null, 'no receipt yet: none');

// map: the current trip, else the newest
ok(mapTrip(sorted)?.leg.id === 'road', 'Map: the trip on the road');
ok(mapTrip(sorted.filter((t) => t.leg.id !== 'road'))?.leg.id === 'plan', 'Map: else the trip not started');
ok(mapTrip(sorted.filter((t) => !['road', 'plan'].includes(t.leg.id)))?.leg.id === 'cx', 'Map: else the newest trip');
const cps = new Map([['a', { id: 'a', lat: -4, lng: 39 }], ['b', { id: 'b', lat: null, lng: null }], ['c', { id: 'c', lat: 0.3, lng: 32.6 }]]);
const ms = mapStopsOf(list[3].leg, cps as never, (id) => id.toUpperCase());
ok(ms.length === 2 && ms[0].state === 'done' && ms[1].state === 'later', 'map stops: only stops with a place, passed and later', ms);
ok(truckAtOf(list[3].leg, cps as never, 'KCA 1')?.lat === -4, 'truck at its last check-in with a place');
ok(truckAtOf({ ...list[3].leg, lastPing: { lat: -1, lng: 36, at: '2026-12-17T08:00:00Z' } }, cps as never, 'KCA 1')?.lat === -1, 'truck at its newer position');

// routes
ok(routeOf('/trip').tab === 'trip' && routeOf('/').tab === 'trip' && routeOf('/trips').tab === 'trips' && routeOf('/map').tab === 'map' && routeOf('/profile').tab === 'profile' && routeOf('/profile/settings').tab === 'settings', 'routes: tabs');
ok(routeOf('/profile/notices').tab === 'notices', 'routes: notices');
const d = routeOf('/trips/leg-1');
ok(d.tab === 'trip-detail' && d.legId === 'leg-1', 'routes: a past trip');

// the demo client: own trips only, every company, finished ones too; 403 for other accounts
await api.auth.login('u-drv2', '');
const mine = await api.field.trips();
ok(mine.driver?.name === 'Joseph Mugisha', 'demo: Joseph Mugisha signs in');
ok(mine.trips.length >= 6 && mine.trips.every((t) => t.leg.driverId === mine.driver?.id), `demo: only his trips (${mine.trips.length})`);
ok(mine.trips.some((t) => t.leg.status === 'Acknowledged') && live0(mine.trips[0].leg.status), 'demo: finished trips too, the one on the road first');
ok(new Set(mine.trips.map((t) => t.shipment.entityId)).size >= 2, 'demo: trips of every company he drove for');
ok(mine.trips.filter((t) => t.leg.status === 'Acknowledged').every((t) => !!t.receipt && t.receipt.received >= 0), 'demo: every finished trip has its receipt');
const jn = await api.field.driver();
ok(jn.officePhone === '+254700123456', 'demo: the office phone is set, so Call the office shows', jn.officePhone);
await api.auth.login('u-drv1', '');
const notes = await api.notifications.list();
ok(notes.some((x) => x.title === 'Loaded, trip assigned' && /tap Start trip when you leave/.test(x.body) && !/Slide/.test(x.body)), 'demo: the driver has the trip notice, in the web app words', notes.map((x) => x.title));
const other = await api.field.trips();
ok(other.trips.every((t) => t.leg.driverId === other.driver?.id) && !other.trips.some((t) => mine.trips.some((x) => x.leg.id === t.leg.id)), 'demo: another driver never sees his trips');
await api.auth.login('u-daniel', '');
let code = 0; try { await api.field.trips(); } catch (e) { code = (e as { status?: number }).status ?? -1; }
ok(code === 403, 'demo: a planner gets 403', code);

function live0(s: string) { return !['Acknowledged', 'Cancelled'].includes(s); }
console.log(fails ? `\n${fails} failing` : '\nall passing');
process.exit(fails ? 1 : 0);
