// V3-74: My trips and Profile on the driver's phone. Pure helpers, tested in apps/web/test/driver-trips.test.ts.
import type { DriverTrips, Leg, LegStatus } from '@btw/api';
import { tripStartOf } from '@btw/api/rules';

export type DriverTrip = DriverTrips['trips'][number];
export type TripFilter = 'all' | 'month' | 'done' | 'cancelled';
export const FILTERS: { v: TripFilter; label: string }[] = [
  { v: 'all', label: 'All' }, { v: 'month', label: 'This month' }, { v: 'done', label: 'Done' }, { v: 'cancelled', label: 'Cancelled' },
];

/** The month of a time in East Africa ("2026-12"), so a trip that left at 01:00 on the 1st counts in its own month. */
export const monthIn = (iso: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit' }).format(new Date(iso));

/** A trip that is finished: received (Acknowledged) or cancelled. */
export const finished = (s: LegStatus) => s === 'Acknowledged' || s === 'Cancelled';
/** Still to drive or on the road (the trip on the Trip tab). */
export const live = (s: LegStatus) => !finished(s);

export function filterTrips<T extends { leg: Pick<Leg, 'status' | 'departedAt' | 'plannedArrival' | 'passes'> }>(trips: readonly T[], f: TripFilter, now = Date.now()): T[] {
  if (f === 'done') return trips.filter((t) => t.leg.status === 'Acknowledged');
  if (f === 'cancelled') return trips.filter((t) => t.leg.status === 'Cancelled');
  if (f === 'month') { const m = monthIn(now); return trips.filter((t) => monthIn(tripStartOf(t.leg)) === m); }
  return [...trips];
}

/** The status in the driver's words, with the badge tone. */
export function tripStatus(leg: Pick<Leg, 'status'>): { label: string; tone: 'success' | 'neutral' | 'info' | 'warning' | 'danger' } {
  switch (leg.status) {
    case 'Acknowledged': return { label: 'Done', tone: 'success' };
    case 'Cancelled': return { label: 'Cancelled', tone: 'neutral' };
    case 'Arrived': return { label: 'Arrived', tone: 'info' };
    case 'Planned': case 'Loaded': return { label: 'Not started', tone: 'neutral' };
    case 'Delayed': return { label: 'Delayed', tone: 'warning' };
    case 'At border': return { label: 'At the border', tone: 'info' };
    default: return { label: 'On the road', tone: 'info' };
  }
}

/** Cases loaded on the truck for this trip. */
export const casesOf = (leg: Pick<Leg, 'lines'>) => leg.lines.reduce((a, l) => a + (Number(l.loadedQty) || 0), 0);

/** When the truck reached the destination: arrival at the last stop. */
export const endOf = (leg: Pick<Leg, 'passes' | 'toId'>) => leg.passes.find((p) => p.checkpointId === leg.toId)?.arrivedAt ?? leg.passes.at(-1)?.arrivedAt;

/** Hours on the road: left the first stop until arrival at the destination (or now while driving). Null before the start. */
export function roadHours(leg: Pick<Leg, 'passes' | 'toId' | 'status'>, now = Date.now()): number | null {
  const start = leg.passes[0]?.departedAt;
  if (!start) return null;
  const end = endOf(leg);
  const to = end ? Date.parse(end) : leg.status === 'Cancelled' ? null : now;
  if (to == null) return null;
  return Math.max(0, (to - Date.parse(start)) / 36e5);
}

/** "2 days 5 h", "7 h", "40 min". */
export function durationLabel(h: number | null): string {
  if (h == null) return '-';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  const d = Math.floor(h / 24), r = Math.round(h - d * 24);
  if (!d) return `${Math.round(h)} h`;
  return r ? `${d} ${d === 1 ? 'day' : 'days'} ${r} h` : `${d} ${d === 1 ? 'day' : 'days'}`;
}

/** Profile totals: trips received (done), trips started this month, and how many in all. */
export function tripTotals(trips: readonly { leg: Pick<Leg, 'status' | 'departedAt' | 'plannedArrival' | 'passes'> }[], now = Date.now()) {
  const m = monthIn(now);
  return {
    all: trips.filter((t) => t.leg.status !== 'Cancelled').length,
    done: trips.filter((t) => t.leg.status === 'Acknowledged').length,
    month: trips.filter((t) => t.leg.status !== 'Cancelled' && monthIn(tripStartOf(t.leg)) === m).length,
  };
}

/** The truck the driver drives most (the newest wins a tie). `trips` newest first. */
export function usualTruck<T extends { truck?: { id: string } | null }>(trips: readonly T[]): NonNullable<T['truck']> | null {
  const n = new Map<string, number>();
  for (const t of trips) if (t.truck) n.set(t.truck.id, (n.get(t.truck.id) ?? 0) + 1);
  let best: NonNullable<T['truck']> | null = null, top = 0;
  for (const t of trips) if (t.truck && (n.get(t.truck.id) ?? 0) > top) { top = n.get(t.truck.id)!; best = t.truck as NonNullable<T['truck']>; }
  return best;
}

/** Every company the driver drove for, most trips first. */
export function companiesOf(trips: readonly { shipment: { entityId: string } }[]): string[] {
  const n = new Map<string, number>();
  for (const t of trips) n.set(t.shipment.entityId, (n.get(t.shipment.entityId) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** The trip the Map tab shows: the current one, else the newest finished one. `trips` newest first, live ones first. */
export const mapTrip = <T extends { leg: Pick<Leg, 'status'> }>(trips: readonly T[]): T | null => trips.find((t) => live(t.leg.status) && !['Planned', 'Loaded'].includes(t.leg.status)) ?? trips.find((t) => live(t.leg.status)) ?? trips[0] ?? null;

/** Hash routes of the driver app. */
export type DriverRoute = { tab: 'trip' } | { tab: 'trips' } | { tab: 'trip-detail'; legId: string } | { tab: 'map' } | { tab: 'profile' } | { tab: 'settings' } | { tab: 'notices' };
export function routeOf(path: string): DriverRoute {
  const p = path.split('?')[0].replace(/\/+$/, '');
  const d = /^\/trips\/([^/]+)$/.exec(p);
  if (d) return { tab: 'trip-detail', legId: decodeURIComponent(d[1]) };
  if (p === '/trips') return { tab: 'trips' };
  if (p === '/map') return { tab: 'map' };
  if (p === '/profile') return { tab: 'profile' };
  if (p === '/profile/settings') return { tab: 'settings' };
  if (p === '/profile/notices') return { tab: 'notices' };
  return { tab: 'trip' };
}
