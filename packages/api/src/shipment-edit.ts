// V3-66: change a shipment's truck, driver or route after loading (the API and the in-browser demo use this one rule).
// A route that ends at another warehouse reroutes the shipment: the destination and the receiving company change, the
// checkpoints the truck has passed stay in the history and the rest come from the new route.
import { H, truckLimits } from './rules';
import type { ID, Leg, MoneySettings, RouteStop, Shipment } from './types';

export interface ShipmentEditInput { truckId?: ID; driverId?: ID; routeId?: ID }
export interface ShipmentEditCtx {
  routes: { id: ID; name: string; stops: RouteStop[] }[];
  warehouses: { id: ID; name: string; town?: string; checkpointId: ID; receivingCompanyId: ID; active?: boolean }[];
  /** `inactive`: the truck or its transporter is deactivated. V3-72: `maxCases` its own limit (else `limits`) */
  trucks: { id: ID; reg: string; capacityCases?: number; inactive?: boolean; minCases?: number | null; maxCases?: number | null }[];
  /** V3-72: Settings → Cases per truck (the default limit); absent = the default of rules.defaultMoneySettings */
  limits?: Partial<Pick<MoneySettings, 'maxTruckCases' | 'minTruckCases'>>;
  drivers: { id: ID; name: string; active?: boolean }[];
  checkpointName: (id: ID) => string;
  /** every leg of every shipment, in any company (this shipment's legs are skipped) */
  legs: { id: ID; truckId: ID; driverId: ID; status: string }[];
  /** trucks waiting or assigned at a loading point */
  queued?: { truckId: ID; place: string }[];
  now?: number;
}
export interface ShipmentChange { field: 'truck' | 'driver' | 'route' | 'destination'; from: string; to: string }
export type ShipmentEditResult =
  | { error: string; status: number }
  | { changes: ShipmentChange[]; summary: string; before: Record<string, string>; after: Record<string, string>; fromWarehouseId: ID; toWarehouseId: ID; oldDriverId: ID; newDriverId: ID; leg: Leg };

const BUSY = (s: string) => s !== 'Acknowledged' && s !== 'Cancelled';
const short = (name: string) => name.split(' (')[0];
/** The leg an edit changes: the first one not received yet. */
export const editableLeg = (sh: Pick<Shipment, 'legs'>): Leg | undefined => sh.legs.find((l) => BUSY(l.status));
/** Where the truck is now: the last checkpoint it reached (index into the passes, -1 = still at the loading point). */
const lastReached = (leg: Leg) => leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), -1);
/** V3-72: the cases limit a truck is over with `cases` (its own maximum, else Settings; as at loading), else 0. Its usual
 *  capacity is not a limit (V3-41: small packs fit more cases). */
export const overTruckLimit = (truck: { minCases?: number | null; maxCases?: number | null } | undefined, cases: number, limits?: ShipmentEditCtx['limits']) => {
  const { max } = truckLimits(truck, limits);
  return max > 0 && cases > max ? max : 0;
};
const fmt = (n: number) => n.toLocaleString('en-US');
/** Whether a shipment can be edited at all (the buttons); the reason when not. */
export function shipmentLocked(sh: Pick<Shipment, 'legs' | 'status'>): string | undefined {
  const leg = editableLeg(sh);
  if (!leg || sh.status === 'Acknowledged') return 'This shipment is received. It can no longer be changed';
  if (leg.status === 'Arrived') return 'The truck has arrived. Receive the goods, the shipment can no longer be changed';
}

/** Checks the change and, when it is allowed, applies it to `sh` (in place). Returns the error or what changed. */
export function editShipment(sh: Shipment, input: ShipmentEditInput, ctx: ShipmentEditCtx): ShipmentEditResult {
  const err = (error: string, status = 422) => ({ error, status });
  if (!input || typeof input !== 'object') return err('Pick the truck, driver or route');
  for (const k of ['truckId', 'driverId', 'routeId'] as const) if (input[k] !== undefined && (typeof input[k] !== 'string' || !input[k])) return err('Pick the truck, driver or route');
  const locked = shipmentLocked(sh);
  if (locked) return err(locked, 409);
  const leg = editableLeg(sh)!;
  const truckId = input.truckId ?? leg.truckId, driverId = input.driverId ?? leg.driverId, routeId = input.routeId ?? leg.routeId;
  if (truckId === leg.truckId && driverId === leg.driverId && routeId === leg.routeId) return err('Nothing to change');
  const others = ctx.legs.filter((l) => !sh.legs.some((x) => x.id === l.id) && BUSY(l.status));
  const truck = ctx.trucks.find((x) => x.id === truckId);
  const oldTruck = ctx.trucks.find((x) => x.id === leg.truckId);
  const cases = leg.lines.reduce((a, l) => a + l.loadedQty, 0);
  if (truckId !== leg.truckId) {
    if (!truck) return err('Unknown truck');
    if (truck.inactive) return err(`${truck.reg} is deactivated. Reactivate it in master data first`, 409);
    if (others.some((l) => l.truckId === truckId)) return err(`${truck.reg} is on another trip. Pick a free truck`, 409);
    const q = ctx.queued?.find((x) => x.truckId === truckId);
    if (q) return err(`${truck.reg} is waiting to load at ${q.place}. Take it off the queue first`, 409);
    // V3-72: the same cases limit as loading (Settings, or the truck's own maximum), not the usual capacity
    const max = overTruckLimit(truck, cases, ctx.limits);
    if (max) return err(`${truck.reg} carries at most ${fmt(max)} cases; this shipment carries ${fmt(cases)}. Pick another truck`);
  }
  const driver = ctx.drivers.find((x) => x.id === driverId);
  if (driverId !== leg.driverId) {
    if (!driver) return err('Unknown driver');
    if (driver.active === false) return err(`${driver.name} is deactivated. Reactivate the driver in master data first`, 409);
    if (others.some((l) => l.driverId === driverId)) return err(`${driver.name} is driving another trip. Pick a free driver`, 409);
  }
  const fromWh = ctx.warehouses.find((w) => w.id === sh.warehouseId);
  let toWh = fromWh;
  let passes = leg.passes;
  const route = ctx.routes.find((r) => r.id === routeId);
  if (routeId !== leg.routeId) {
    if (!route || !route.stops.length) return err('Unknown route');
    if (leg !== sh.legs.at(-1)) return err('Only the last leg of a shipment can take another route');
    const i = lastReached(leg);
    const here = i >= 0 ? leg.passes[i].checkpointId : leg.fromId;
    const k = route.stops.findIndex((s) => s.checkpointId === here);
    if (i < 0 && k !== 0) return err(`${route.name} does not start at ${short(ctx.checkpointName(here))}, where the truck is. Pick a route from there`);
    if (k < 0) return err(`${route.name} does not pass ${short(ctx.checkpointName(here))}, where the truck is now. Pick a route through it`);
    if (k === route.stops.length - 1) return err(`The truck is already at the end of ${route.name}`);
    toWh = ctx.warehouses.find((w) => w.checkpointId === route.stops.at(-1)!.checkpointId);
    if (!toWh) return err(`${route.name} does not end at a warehouse`);
    if (toWh.active === false) return err(`${toWh.name} is not active`, 409);
    const now = ctx.now ?? Date.now();
    if (i < 0) {
      const start = Date.parse(leg.passes[0]?.departedAt ?? leg.passes[0]?.plannedAt ?? '') || now;
      passes = route.stops.map((s, n) => ({ ...(n === 0 ? leg.passes[0] : {}), checkpointId: s.checkpointId, plannedAt: new Date(start + s.plannedHours * H).toISOString() }));
    } else {
      const p = leg.passes[i];
      const base = Date.parse(p.departedAt ?? p.arrivedAt!);
      const off = route.stops[k].plannedHours + (p.departedAt ? route.stops[k].plannedDwellHours : 0);
      passes = [...leg.passes.slice(0, i + 1), ...route.stops.slice(k + 1).map((s) => ({ checkpointId: s.checkpointId, plannedAt: new Date(base + Math.max(0, s.plannedHours - off) * H).toISOString() }))];
    }
  }
  const whName = (w?: { name: string }) => w?.name ?? '-';
  const before = { truck: oldTruck?.reg ?? '-', driver: ctx.drivers.find((x) => x.id === leg.driverId)?.name ?? '-', route: ctx.routes.find((r) => r.id === leg.routeId)?.name ?? '-', destination: whName(fromWh) };
  const after = { truck: truck?.reg ?? before.truck, driver: driver?.name ?? before.driver, route: route?.name ?? before.route, destination: whName(toWh) };
  const changes: ShipmentChange[] = [];
  if (before.truck !== after.truck) changes.push({ field: 'truck', from: before.truck, to: after.truck });
  if (driverId !== leg.driverId) changes.push({ field: 'driver', from: before.driver, to: after.driver });
  if (routeId !== leg.routeId) changes.push({ field: 'route', from: before.route, to: after.route });
  if (toWh && toWh.id !== sh.warehouseId) changes.push({ field: 'destination', from: before.destination, to: after.destination });
  const label: Record<ShipmentChange['field'], string> = { truck: 'truck', driver: 'driver', route: 'route', destination: 'rerouted to' };
  const summary = `${sh.ref}: ${changes.map((c) => (c.field === 'destination' ? `rerouted to ${c.to} (was ${c.from})` : `${label[c.field]} ${c.from} to ${c.to}`)).join(', ')}`;
  // apply
  const oldDriverId = leg.driverId;
  leg.truckId = truckId; leg.driverId = driverId;
  if (routeId !== leg.routeId) { leg.routeId = routeId; leg.passes = passes; leg.toId = passes.at(-1)!.checkpointId; leg.plannedArrival = passes.at(-1)!.plannedAt; }
  if (toWh && toWh.id !== sh.warehouseId) { sh.warehouseId = toWh.id; sh.receivingCompanyId = toWh.receivingCompanyId; }
  return { changes, summary, before, after, fromWarehouseId: fromWh?.id ?? '', toWarehouseId: toWh?.id ?? sh.warehouseId, oldDriverId, newDriverId: driverId, leg };
}
