// V3-69: the driver's trip on the web app (phone, PWA). Pure helpers so the screen stays small and the rules are tested
// (apps/web/test/driver-trip.test.ts). Same rules as the old phone app's driver screen (removed in V3-71).
import type { CheckpointPass, Leg, LegView, OutboxItem } from '@btw/api';

export type Kind = 'arrived' | 'departed';
export interface Action { kind: Kind; checkpointId: string; label: string; done: string }

/** The trip to show: the one picked, else the first already on the road, else the first. */
export function currentTrip(trips: LegView[], pickedLegId?: string | null): LegView | null {
  return trips.find((t) => t.leg.id === pickedLegId) ?? trips.find((t) => !['Loaded', 'Planned'].includes(t.leg.status)) ?? trips[0] ?? null;
}

/** The leg with check-ins and fixes still waiting on the phone already applied (shown at once, even with no signal). */
export function withQueued(leg: Leg, pending: OutboxItem[]): Leg {
  const l: Leg = { ...leg, passes: leg.passes.map((p) => ({ ...p })), issues: leg.issues.map((i) => ({ ...i })) };
  for (const it of pending) {
    const p = it.payload as { legId?: string; checkpointId?: string; kind?: Kind; issueId?: string; issue?: { at: string; reason: string; place?: string; checkpointId?: string } };
    if (p?.legId !== l.id) continue;
    if (it.op === 'issue.fix') { const iss = l.issues.find((x) => x.id === p.issueId); if (iss) iss.fixedAt = it.createdAt; continue; }
    if (it.op === 'leg.issue' && p.issue) { l.issues.push({ id: `queued-${it.idempotencyKey}`, at: p.issue.at, reason: p.issue.reason, place: p.issue.place ?? '', checkpointId: p.issue.checkpointId }); continue; }
    if (it.op !== 'leg.pass') continue;
    const pass = l.passes.find((x) => x.checkpointId === p.checkpointId);
    if (!pass) continue;
    if (p.kind === 'arrived') { pass.arrivedAt = it.createdAt; pass.source = 'driver'; }
    else { pass.departedAt = it.createdAt; pass.arrivedAt ??= it.createdAt; pass.source ??= 'driver'; }
  }
  return l;
}

/** Index of the next stop to update (the first one not left yet), or -1 when every stop is done. */
export const nextIndex = (leg: Leg) => leg.passes.findIndex((p) => !p.departedAt);

/** True when the truck has arrived at the last stop (the receiver signs next). */
export function atDestination(leg: Leg): boolean {
  const i = nextIndex(leg);
  const p = i >= 0 ? leg.passes[i] : null;
  return !!p && p.checkpointId === leg.toId && !!p.arrivedAt;
}

/** The one big action for this moment: Start trip, Check in at the next stop, Leave it, Arrived at the destination. */
export function actionOf(leg: Leg, name: (checkpointId: string) => string): Action | null {
  const i = nextIndex(leg);
  if (i < 0 || atDestination(leg)) return null;
  const p = leg.passes[i];
  const at = name(p.checkpointId);
  if (i === 0 && !p.departedAt) return { kind: 'departed', checkpointId: p.checkpointId, label: 'Start trip', done: 'On the road. Safe journey' };
  if (p.arrivedAt) return { kind: 'departed', checkpointId: p.checkpointId, label: `Leave ${at}`, done: `Left ${at}` };
  if (p.checkpointId === leg.toId) return { kind: 'arrived', checkpointId: p.checkpointId, label: `Arrived at ${at}`, done: `Arrived at ${at}` };
  return { kind: 'arrived', checkpointId: p.checkpointId, label: `Check in at ${at}`, done: `Checked in at ${at}` };
}

/** Who recorded a stop, in the driver's words. */
export const SOURCE: Record<NonNullable<CheckpointPass['source']>, string> = { driver: 'You', geofence: 'Location', 'gps-provider': 'GPS', sms: 'SMS', office: 'Office' };
export const sourceOf = (p: CheckpointPass) => (p.arrivedAt || p.departedAt ? SOURCE[p.source ?? 'office'] : '');

/** Stop state for the list: done (left), here (arrived, not left), next (the next one to reach), later. */
export function stopState(leg: Leg, i: number): 'done' | 'here' | 'next' | 'later' {
  const p = leg.passes[i];
  if (p.departedAt) return 'done';
  if (p.arrivedAt) return 'here';
  return i === nextIndex(leg) ? 'next' : 'later';
}

/** "Malaba border (KE/UG)" → "Malaba border". */
export const short = (name: string) => name.replace(/\s*\(.*\)$/, '');

/** A time on the trip: "14:05" today, "15 Dec, 14:05" on another day (a trip runs over several days). */
export function when(iso: string | undefined, fmtTime: (d: string) => string, fmtDateTime: (d: string) => string, now = Date.now()): string {
  if (!iso) return '-';
  const day = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', day: '2-digit', month: '2-digit', year: 'numeric' }).format(t);
  return day(Date.parse(iso)) === day(now) ? fmtTime(iso) : fmtDateTime(iso);
}

// ---- V3-74: the map of a trip (Trip card, Map tab), shared with My trips
type Pin = { id: string; lat?: number | null; lng?: number | null };
const pinned = <C extends Pin>(c: C | undefined): c is C & { lat: number; lng: number } => !!c && typeof c.lat === 'number' && typeof c.lng === 'number';
/** The stops that have a place on the map, with their state (passed, here, next, later). */
export function mapStopsOf<C extends Pin>(leg: Leg, cps: Map<string, C>, name: (id: string) => string) {
  return leg.passes.flatMap((p, i) => { const c = cps.get(p.checkpointId); return pinned(c) ? [{ id: c.id, lat: c.lat, lng: c.lng, label: name(c.id), state: stopState(leg, i) }] : []; });
}
/** Where the truck is: the newer of its last position and its last check-in (a stop with a place). */
export function truckAtOf<C extends Pin>(leg: Leg, cps: Map<string, C>, reg: string | undefined, late = false) {
  if (!reg) return null;
  let k = -1, t = 0;
  leg.passes.forEach((p, i) => { const x = Date.parse(p.departedAt ?? p.arrivedAt ?? ''); if (p.arrivedAt && x >= t) { k = i; t = x; } });
  const pingAt = leg.lastPing && (k < 0 || Date.parse(leg.lastPing.at) > t) ? leg.lastPing : null;
  const c = leg.passes.slice(0, Math.max(0, k) + 1).reverse().map((p) => cps.get(p.checkpointId)).find(pinned);
  const pos = pingAt ?? c;
  return pos ? { lat: pos.lat as number, lng: pos.lng as number, label: reg, late } : null;
}
