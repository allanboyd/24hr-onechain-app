// V3-71 location while My trip is open (apps/web/src/driver/location.ts): distance, a stop reached inside its circle and
// left 15% outside it, a ping at most every 5 minutes, poor fixes, quiet places, which events check in.
// Run: npx tsx apps/web/test/driver-location.test.ts
import { metres, makeTracker, fenceAction, near, PING_EVERY_MS, FENCE_AHEAD, type Fence, type TrackEvent } from '../src/driver/location';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
// about 111 m per 0.001 degree of latitude
const busia: Fence = { id: 'busia', lat: 0.4600, lng: 34.0900, radiusM: 500 };
const kampala: Fence = { id: 'kla', lat: 0.3476, lng: 32.5825, radiusM: 1000 };
const north = (c: Fence, m: number) => ({ lat: c.lat + m / 111_195, lng: c.lng });
const kinds = (e: TrackEvent[]) => e.map((x) => (x.type === 'ping' ? 'ping' : `${x.type}:${x.checkpointId}`)).join(',');

const d = metres(busia, north(busia, 1000));
ok(Math.abs(d - 1000) < 2, 'metres: 1 km north is about 1,000 m', d);
ok(metres(busia, busia) === 0, 'metres: same place is 0');
ok(Math.abs(metres(busia, kampala) - 167_000) < 2_000, 'metres: Busia to Kampala about 167 km', metres(busia, kampala));

// pings: the first fix, then not before 5 minutes
let t = 1_000_000;
const tr = makeTracker({ fences: [busia, kampala], now: () => t });
ok(kinds(tr.feed(north(busia, 5000))) === 'ping', 'first fix: one ping, outside every stop');
t += 60_000; ok(kinds(tr.feed(north(busia, 4000))) === '', 'one minute later: no ping');
t += PING_EVERY_MS - 60_000; ok(kinds(tr.feed(north(busia, 3000))) === 'ping', 'five minutes after the last ping: ping');

// enter and leave with the margin
t += 10_000; ok(kinds(tr.feed(north(busia, 400))) === 'enter:busia', 'inside the circle: enter');
t += 10_000; ok(kinds(tr.feed(north(busia, 300))) === '', 'still inside: nothing new');
t += 10_000; ok(kinds(tr.feed(north(busia, 550))) === '', 'just outside the circle (within 15%): not left yet');
t += 10_000; ok(kinds(tr.feed(north(busia, 600))) === 'exit:busia', '20% outside: left');

// poor fixes ping but never check in
const t2 = makeTracker({ fences: [busia], now: () => t });
ok(kinds(t2.feed({ ...busia, accuracyM: 3000 })) === 'ping', 'a fix within 3 km accuracy: ping only');
ok(kinds(t2.feed({ ...busia, accuracyM: 30 })) === 'enter:busia', 'then a good fix: enter');

// already at the stop: no second enter
const t3 = makeTracker({ fences: [busia], inside: ['busia'], now: () => t });
ok(kinds(t3.feed(busia)) === 'ping', 'already at the stop: no enter again');

// quiet places: no ping from there, events still come
const t4 = makeTracker({ fences: [busia], quiet: (f) => near(f, busia), now: () => t });
ok(kinds(t4.feed(busia)) === 'enter:busia', 'quiet place: no ping, the stop is still reached');
ok(t4.lastPingAt === 0, 'quiet place: last ping time unchanged');
ok(kinds(t4.feed(north(busia, 5000))) === 'exit:busia,ping', 'leaving the quiet place: left and ping');

// the last ping time carries over to the next tracker (next stop) so pings stay 5 minutes apart
const t5 = makeTracker({ fences: [kampala], lastPingAt: t4.lastPingAt, now: () => t + 60_000 });
ok(kinds(t5.feed(north(kampala, 9000))) === '', 'new tracker for the next stop: still no ping within 5 minutes');

// only the next few stops are watched
const many = Array.from({ length: 6 }, (_, i) => ({ ...busia, id: `s${i}`, lat: busia.lat + i }));
const t6 = makeTracker({ fences: many, now: () => t });
ok(kinds(t6.feed({ lat: busia.lat + 4, lng: busia.lng })) === 'ping', `stops beyond the next ${FENCE_AHEAD} are not watched`);

// which events become a check-in
const enter = { type: 'enter', checkpointId: 'busia', lat: 0, lng: 0, at: '' } as const;
const exit = { type: 'exit', checkpointId: 'busia', lat: 0, lng: 0, at: '' } as const;
const none = new Set<string>();
ok(fenceAction(enter, { checkpointId: 'busia' }, none) === 'arrived', 'enter the next stop: arrived');
ok(fenceAction(enter, { checkpointId: 'kla' }, none) === null, 'enter a later stop: nothing (the next stop comes first)');
ok(fenceAction(enter, { checkpointId: 'busia', arrivedAt: 'x' }, none) === null, 'enter a stop already reached: nothing');
ok(fenceAction(exit, { checkpointId: 'busia', arrivedAt: 'x' }, none) === 'departed', 'leave the stop the truck is at: departed');
ok(fenceAction(exit, { checkpointId: 'busia' }, none) === null, 'leave a stop never reached: nothing');
ok(fenceAction(enter, { checkpointId: 'busia' }, new Set(['enter:busia'])) === null, 'an undone check-in by location is not offered again');
ok(fenceAction(exit, { checkpointId: 'busia', arrivedAt: 'x' }, new Set(['enter:busia'])) === 'departed', 'undoing the arrival does not block leaving');
ok(fenceAction({ type: 'ping', lat: 0, lng: 0, at: '' }, { checkpointId: 'busia' }, none) === null, 'a ping is never a check-in');
ok(fenceAction(enter, null, none) === null, 'no next stop: nothing');

console.log(fails ? `\n${fails} failed` : '\nall passed'); if (fails) process.exit(1);
