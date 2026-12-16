// V3-69 driver trip on the web (apps/web/src/driver/trip.ts): the one action per moment, queued check-ins shown at once,
// stop states and who recorded them. Run: npx tsx apps/web/test/driver-trip.test.ts
import type { Leg, OutboxItem } from '@btw/api';
import { actionOf, atDestination, withQueued, stopState, sourceOf, currentTrip, nextIndex, when } from '../src/driver/trip';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const T = '2026-12-16T08:00:00Z';
const leg = (passes: Partial<Leg['passes'][number]>[]): Leg => ({
  id: 'L1', seq: 1, routeId: 'r', fromId: 'a', toId: 'c', truckId: 't', driverId: 'd', status: 'In transit', plannedArrival: T, lines: [], issues: [],
  passes: passes.map((p, i) => ({ checkpointId: ['a', 'b', 'c'][i], plannedAt: T, ...p })),
} as Leg);
const name = (id: string) => ({ a: 'Nairobi', b: 'Malaba', c: 'Kampala' } as Record<string, string>)[id];

ok(actionOf(leg([{}, {}, {}]), name)?.label === 'Start trip', 'not started: Start trip');
ok(actionOf(leg([{}, {}, {}]), name)?.kind === 'departed', 'Start trip records leaving the first stop');
ok(actionOf(leg([{ arrivedAt: T, departedAt: T }, {}, {}]), name)?.label === 'Check in at Malaba', 'on the road: Check in at the next stop');
ok(actionOf(leg([{ arrivedAt: T, departedAt: T }, { arrivedAt: T }, {}]), name)?.label === 'Leave Malaba', 'at a stop: Leave it');
const last = leg([{ arrivedAt: T, departedAt: T }, { arrivedAt: T, departedAt: T }, {}]);
ok(actionOf(last, name)?.label === 'Arrived at Kampala' && actionOf(last, name)?.kind === 'arrived', 'last stop: Arrived at the destination');
const there = leg([{ arrivedAt: T, departedAt: T }, { arrivedAt: T, departedAt: T }, { arrivedAt: T }]);
ok(atDestination(there) && actionOf(there, name) === null, 'at the destination: no action (the receiver signs)');
ok(nextIndex(leg([{ arrivedAt: T, departedAt: T }, { arrivedAt: T, departedAt: T }, { arrivedAt: T, departedAt: T }])) === -1, 'all stops left: no next stop');

// queued (offline) items show at once
const q = (op: string, payload: unknown, createdAt = '2026-12-16T09:00:00Z'): OutboxItem => ({ idempotencyKey: Math.random().toString(36), op, payload, createdAt, tries: 0 });
const base = leg([{ arrivedAt: T, departedAt: T }, {}, {}]);
const shown = withQueued(base, [q('leg.pass', { legId: 'L1', checkpointId: 'b', kind: 'arrived' }), q('leg.pass', { legId: 'OTHER', checkpointId: 'c', kind: 'arrived' })]);
ok(shown.passes[1].arrivedAt === '2026-12-16T09:00:00Z' && shown.passes[1].source === 'driver', 'queued check-in shows on the stop, by you');
ok(!shown.passes[2].arrivedAt, 'another trip\'s queued item is not applied');
ok(!base.passes[1].arrivedAt, 'the loaded leg is not changed');
ok(actionOf(shown, name)?.label === 'Leave Malaba', 'after a queued check-in the next action is Leave');
const dep = withQueued(base, [q('leg.pass', { legId: 'L1', checkpointId: 'b', kind: 'departed' })]);
ok(dep.passes[1].arrivedAt && dep.passes[1].departedAt, 'queued leave also fills the arrival');
const iss = withQueued(base, [q('leg.issue', { legId: 'L1', issue: { at: T, reason: 'Breakdown', place: 'Malaba' } })]);
ok(iss.issues.length === 1 && !iss.issues[0].fixedAt, 'queued problem report shows as open');
const fixedLeg = { ...base, issues: [{ id: 'i1', at: T, place: '', reason: 'Breakdown' }] } as Leg;
ok(withQueued(fixedLeg, [q('issue.fix', { legId: 'L1', issueId: 'i1' })]).issues[0].fixedAt, 'queued fix closes the problem');

// stops
const mid = leg([{ arrivedAt: T, departedAt: T }, { arrivedAt: T }, {}]);
ok(['done', 'here', 'later'].join() === [0, 1, 2].map((i) => stopState(mid, i)).join(), 'stop states: done, here, later', [0, 1, 2].map((i) => stopState(mid, i)));
ok(stopState(base, 1) === 'next', 'the next stop to reach');
ok(sourceOf({ checkpointId: 'a', plannedAt: T, arrivedAt: T, source: 'sms' }) === 'SMS' && sourceOf({ checkpointId: 'a', plannedAt: T }) === '', 'who recorded it');

// which trip
const view = (id: string, status: string) => ({ leg: { id, status } }) as never;
ok(currentTrip([view('1', 'Loaded'), view('2', 'In transit')])?.leg.id === '2', 'the trip on the road comes first');
ok(currentTrip([view('1', 'Loaded'), view('2', 'In transit')], '1')?.leg.id === '1', 'a picked trip wins');
ok(currentTrip([]) === null, 'no trips');

// times over several days carry the date
const ft = (d: string) => `T${d.slice(11, 16)}`, fdt = (d: string) => `D${d.slice(5, 16)}`;
const NOW = Date.parse('2026-12-16T10:00:00Z');
ok(when('2026-12-16T08:00:00Z', ft, fdt, NOW) === 'T08:00', 'today: time only');
ok(when('2026-12-15T08:00:00Z', ft, fdt, NOW).startsWith('D12-15'), 'another day: date and time');
ok(when('2026-12-15T22:30:00Z', ft, fdt, NOW) === 'T22:30', 'the day is the Nairobi day (22:30 UTC = 01:30 the next day)');
ok(when(undefined, ft, fdt, NOW) === '-', 'no time: -');

console.log(fails ? `\n${fails} failed` : '\nall passed'); if (fails) process.exit(1);
