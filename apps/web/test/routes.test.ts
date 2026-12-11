// V3-52 (MD-7, MD-8): route form logic. Run: npx tsx apps/web/test/routes.test.ts
import { earliestArrival, hourErrors, kmBetween, moved, placeName, routesEndingAt, straightLineKm, suggestRouteName, tripHours, tripText } from '../src/components/routes/route-logic';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };

const kbl = { id: 'cp-kbl', name: 'KBL Nairobi (loading)', kind: 'loading' as const, lat: -1.242, lng: 36.88 };
const juba = { id: 'cp-juba', name: 'Juba warehouse', kind: 'warehouse' as const, lat: 4.8594, lng: 31.5713 };
const malaba = { id: 'cp-malaba', name: 'Malaba border (KE/UG)', kind: 'border' as const, lat: 0.6346, lng: 34.2786 };
const places = { suppliers: [{ checkpointId: 'cp-kbl', city: 'Nairobi' }], warehouses: [{ checkpointId: 'cp-juba', town: 'Juba' }] };

// name suggestion
ok(suggestRouteName(kbl, juba, places) === 'Nairobi to Juba', 'name: supplier city to warehouse town', suggestRouteName(kbl, juba, places));
ok(suggestRouteName(kbl, juba) === 'KBL Nairobi to Juba', 'name: without supplier or warehouse, the checkpoint names without type words', suggestRouteName(kbl, juba));
ok(suggestRouteName(kbl, null, places) === '' && suggestRouteName(null, juba, places) === '', 'name: empty until both ends are chosen');
ok(placeName(malaba) === 'Malaba border', 'place: brackets dropped', placeName(malaba));
ok(placeName({ id: 'x', name: 'Bukavu main warehouse', kind: 'warehouse' }, { warehouses: [{ checkpointId: 'x', town: ' Bukavu ' }] }) === 'Bukavu', 'place: warehouse town, trimmed');

// straight-line distance
const nboJuba = kmBetween(kbl, juba);
ok(nboJuba > 880 && nboJuba < 900, 'distance: Nairobi to Juba is about 890 km in a straight line', nboJuba);
ok(Math.abs(kmBetween({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111.19) < 0.1, 'distance: one degree on the equator is 111 km');
const via = straightLineKm([kbl, malaba, juba])!;
ok(via > Math.round(nboJuba) && via === Math.round(kmBetween(kbl, malaba) + kmBetween(malaba, juba)), 'distance: the sum of the lines along the stops', via);
ok(straightLineKm([kbl, { lat: null, lng: null }, juba]) === null, 'distance: none when a stop has no pin');
ok(straightLineKm([kbl]) === null && straightLineKm([]) === null && straightLineKm([kbl, null]) === null, 'distance: none with fewer than two stops');
ok(straightLineKm([kbl, kbl]) === 0, 'distance: same place is 0');

// routes of a warehouse
const st = (checkpointId: string, plannedHours = 0, plannedDwellHours = 0) => ({ checkpointId, plannedHours, plannedDwellHours });
const routes = [
  { id: 'b', name: 'Nairobi to Juba', stops: [st('cp-kbl'), st('cp-malaba', 12, 14), st('cp-juba', 66)] },
  { id: 'a', name: 'Mombasa to Juba', stops: [st('cp-gbi'), st('cp-juba', 80)] },
  { id: 'c', name: 'Juba to Nairobi', stops: [st('cp-juba'), st('cp-kbl', 60)] },
  { id: 'd', name: 'Through Juba', stops: [st('cp-kbl'), st('cp-juba', 60), st('cp-x', 70)] },
];
ok(routesEndingAt(routes, 'cp-juba').map((r) => r.id).join() === 'a,b', 'warehouse routes: only those that end there, by name', routesEndingAt(routes, 'cp-juba').map((r) => r.id));
ok(routesEndingAt(routes, '').length === 0 && routesEndingAt(routes, undefined).length === 0 && routesEndingAt(routes, 'cp-none').length === 0, 'warehouse routes: none without a checkpoint');

// trip time
ok(tripHours(routes[0].stops) === 66 && tripHours([]) === 0, 'trip: hours to the last stop');
ok(tripText(8) === '8 h' && tripText(24) === '24 h (1 day)' && tripText(60) === '60 h (2 days 12 h)' && tripText(49.5) === '49.5 h (2 days 1.5 h)', 'trip: text with days', [tripText(8), tripText(24), tripText(60), tripText(49.5)]);

// hours per stop
ok(earliestArrival(routes[0].stops, 2) === 26 && earliestArrival(routes[0].stops, 0) === 0, 'hours: earliest arrival is when the truck leaves the stop before');
const names = (id: string) => ({ 'cp-kbl': 'KBL Nairobi', 'cp-malaba': 'Malaba border' } as Record<string, string>)[id] ?? id;
ok(hourErrors(routes[0].stops, names).every((e) => e === ''), 'hours: a good route has no errors');
const bad = hourErrors([st('cp-kbl'), st('cp-malaba', 12, 14), st('cp-juba', 20)], names);
ok(bad[0] === '' && bad[1] === '' && bad[2] === 'Enter 26 or more: the truck leaves Malaba border at hour 26', 'hours: the late stop is named with the hour to enter', bad);
ok(hourErrors([st('cp-kbl'), st('cp-juba', -1)], names)[1] === 'Hours must be 0 or more' && hourErrors([st('cp-kbl', 0, NaN), st('cp-juba', 5)], names)[0] === 'Hours must be 0 or more', 'hours: below 0 or empty');

// reorder
ok(moved(['a', 'b', 'c'], 0, 2).join('') === 'bca' && moved(['a', 'b', 'c'], 2, 0).join('') === 'cab' && moved(['a', 'b', 'c'], 1, 1).join('') === 'abc' && moved(['a', 'b'], 0, 5).join('') === 'ab', 'reorder: move an item, out of range leaves the list');

if (fails) { console.error(`${fails} failed`); process.exit(1); }
console.log('routes: all ok');
