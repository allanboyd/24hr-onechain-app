import type { ID } from './types';
// ---- V3-21: any warehouse to any other -----------------------------------------------------------------------------
type Stops = { checkpointId: ID; plannedHours: number; plannedDwellHours: number }[];
const h1 = (n: number) => Math.round(n * 10) / 10;
/** The same road the other way: the waiting times stay where they are. */
export function reverseStops(stops: Stops): Stops {
  const end = stops.at(-1)!.plannedHours;
  return [...stops].reverse().map((s, i) => (i === 0 ? { checkpointId: s.checkpointId, plannedHours: 0, plannedDwellHours: 0 } : { checkpointId: s.checkpointId, plannedHours: h1(end - s.plannedHours - (i === stops.length - 1 ? 0 : s.plannedDwellHours)), plannedDwellHours: i === stops.length - 1 ? 0 : s.plannedDwellHours }));
}
/** One road after another (the second starts where the first ends). */
export const joinStops = (a: Stops, b: Stops): Stops => [...a, ...b.slice(1).map((s) => ({ ...s, plannedHours: h1(s.plannedHours + a.at(-1)!.plannedHours) }))];
/** The route a transfer takes: the shortest one that runs from one warehouse to the other. */
export function transferRoute<R extends { id: ID; distanceKm: number; stops: { checkpointId: ID }[] }>(routes: R[], from: { checkpointId: ID }, to: { checkpointId: ID }): R | undefined {
  return routes.filter((r) => r.stops.length > 1 && r.stops[0].checkpointId === from.checkpointId && r.stops.at(-1)!.checkpointId === to.checkpointId).sort((x, y) => x.distanceKm - y.distanceKm)[0];
}
/** The four roads between warehouses nobody had entered, made of the two that exist. Times are estimates until set in Master data. */
export function warehouseRoutes(gisJuba: { distanceKm: number; stops: Stops }, gisGoma: { distanceKm: number; stops: Stops }) {
  const gomaGis = reverseStops(gisGoma.stops), jubaGis = reverseStops(gisJuba.stops), km = gisJuba.distanceKm + gisGoma.distanceKm;
  return [
    { id: 'r-goma-kgl', code: 'GOM-GIS', name: 'Congo → Rwanda (Goma → Gisenyi transfer)', distanceKm: gisGoma.distanceKm, stops: gomaGis },
    { id: 'r-juba-kgl', code: 'JUB-GIS', name: 'Juba → Rwanda (goods transfer)', distanceKm: gisJuba.distanceKm, stops: jubaGis },
    { id: 'r-goma-juba', code: 'GOM-JUB', name: 'Congo → Juba (goods transfer)', distanceKm: km, stops: joinStops(gomaGis, gisJuba.stops) },
    { id: 'r-juba-goma', code: 'JUB-GOM', name: 'Juba → Congo (goods transfer)', distanceKm: km, stops: joinStops(jubaGis, gisGoma.stops) },
  ];
}
export const ESTIMATED_ROUTES = ['r-goma-kgl', 'r-juba-kgl', 'r-goma-juba', 'r-juba-goma'];
