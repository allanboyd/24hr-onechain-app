// V3-52 (MD-7, MD-8): the logic of the route form and of the routes shown per warehouse. No screen code here,
// so it is tested on its own (apps/web/test/routes.test.ts).
import type { Checkpoint, Route, RouteStop } from '@btw/api';

type Cp = Pick<Checkpoint, 'id' | 'name' | 'kind'>;
type Places = { suppliers?: { checkpointId: string; city: string }[]; warehouses?: { checkpointId: string; town: string }[] };

/** The town a route end is known by: the supplier's city for a loading point, the town for a warehouse,
 *  otherwise the checkpoint name without its type words ("KBL Nairobi (loading)" → "KBL Nairobi"). */
export function placeName(cp: Cp | null | undefined, places: Places = {}): string {
  if (!cp) return '';
  const city = places.suppliers?.find((s) => s.checkpointId === cp.id)?.city?.trim();
  if (city) return city;
  const town = places.warehouses?.find((w) => w.checkpointId === cp.id)?.town?.trim();
  if (town) return town;
  return cp.name.replace(/\(.*?\)/g, '').replace(/\b(warehouse|loading point)\b/gi, '').replace(/\s+/g, ' ').trim();
}

/** "Nairobi to Juba"; empty until both ends are chosen. */
export function suggestRouteName(from: Cp | null | undefined, to: Cp | null | undefined, places: Places = {}): string {
  const a = placeName(from, places), b = placeName(to, places);
  return a && b ? `${a} to ${b}` : '';
}

type Pin = { lat?: number | null; lng?: number | null } | null | undefined;
const rad = (d: number) => (d * Math.PI) / 180;
/** Straight-line km between two pins (great circle). */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Straight lines along the stops, in whole km. Null when there are fewer than two stops or one has no pin. */
export function straightLineKm(points: Pin[]): number | null {
  if (points.length < 2) return null;
  let km = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || typeof p.lat !== 'number' || typeof p.lng !== 'number') return null;
    if (i > 0) km += kmBetween(points[i - 1] as { lat: number; lng: number }, p as { lat: number; lng: number });
  }
  return Math.round(km);
}

/** Routes whose last stop is this checkpoint (a warehouse's routes), by name. */
export function routesEndingAt<R extends Pick<Route, 'name' | 'stops'>>(routes: R[], checkpointId: string | null | undefined): R[] {
  if (!checkpointId) return [];
  return routes.filter((r) => r.stops.length > 1 && r.stops.at(-1)!.checkpointId === checkpointId).sort((a, b) => a.name.localeCompare(b.name));
}

/** Hours from the start to the last stop. */
export const tripHours = (stops: Pick<RouteStop, 'plannedHours'>[]) => (stops.length ? Number(stops.at(-1)!.plannedHours) || 0 : 0);
/** "8 h", "60 h (2 days 12 h)". */
export function tripText(hours: number): string {
  const h = Math.round(hours * 10) / 10;
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24), rest = Math.round((h - d * 24) * 10) / 10;
  return `${h} h (${d} day${d === 1 ? '' : 's'}${rest ? ` ${rest} h` : ''})`;
}

/** The earliest hour a truck can reach stop `i`: when it leaves the stop before. */
export function earliestArrival(stops: Pick<RouteStop, 'plannedHours' | 'plannedDwellHours'>[], i: number): number {
  if (i <= 0) return 0;
  return (Number(stops[i - 1].plannedHours) || 0) + (Number(stops[i - 1].plannedDwellHours) || 0);
}
/** Per stop, what is wrong with its hours ('' = fine). Same rule as rules.validateRoute, said per row. */
export function hourErrors(stops: RouteStop[], nameOf: (id: string) => string): string[] {
  return stops.map((s, i) => {
    const h = Number(s.plannedHours), d = Number(s.plannedDwellHours);
    if (!(h >= 0) || !(d >= 0)) return 'Hours must be 0 or more';
    const min = earliestArrival(stops, i);
    if (i > 0 && h < min) return `Enter ${min} or more: the truck leaves ${nameOf(stops[i - 1].checkpointId)} at hour ${min}`;
    return '';
  });
}

/** Moves the item at `from` to `to` (drag and drop, up and down). */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [x] = out.splice(from, 1); out.splice(to, 0, x);
  return out;
}
