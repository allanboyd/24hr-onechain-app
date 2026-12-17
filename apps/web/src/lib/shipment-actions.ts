// V3-66: the actions on a shipment as buttons (table rows, the map panel, the open shipment): open, edit, office check-in,
// trip costs, receive, map. The rules are the existing ones (@btw/api/access); edit is the truck follow-up's and directors'.
import { lookup, ref, shipments, tracking, type Leg, type Shipment, type User } from '@btw/api';
import { canAcknowledge, canDispatch, canEditShipment, canUpdateTrip } from '@btw/api/access';
import { can } from './features';

const ACTIVE = (l: Leg) => l.status !== 'Acknowledged' && l.status !== 'Cancelled';
/** The leg the truck is on now (the last one once everything is received). */
export const activeLeg = (sh: Shipment): Leg => sh.legs.find(ACTIVE) ?? sh.legs.at(-1)!;
const place = (id: string) => lookup.checkpoint(id)?.name?.split(' (')[0] ?? '';

/** The next office check-in on a leg: dispatch, mark departed or mark arrived. */
export function nextCheckin(leg: Leg): { cp: string; kind: 'arrived' | 'departed'; label: string } | null {
  if (!ACTIVE(leg)) return null;
  const i = leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), -1);
  if (i >= 0 && !leg.passes[i].departedAt && i < leg.passes.length - 1)
    return { cp: leg.passes[i].checkpointId, kind: 'departed', label: `Mark departed ${lookup.checkpoint(leg.passes[i].checkpointId)?.name}` };
  const nx = leg.passes[i + 1];
  if (!nx) return null;
  if (i < 0) return { cp: nx.checkpointId, kind: 'departed', label: `Dispatch from ${lookup.checkpoint(nx.checkpointId)?.name}` };
  return { cp: nx.checkpointId, kind: 'arrived', label: `Mark arrived ${lookup.checkpoint(nx.checkpointId)?.name}` };
}
/** Records the check-in (source: office). Returns what to say. */
export async function checkIn(leg: Leg, a: NonNullable<ReturnType<typeof nextCheckin>>) {
  if (a.cp === leg.passes[0].checkpointId && a.kind === 'departed') { await tracking.dispatch(leg.id); return 'Truck dispatched (source: office)'; }
  await shipments.pass(leg.id, a.cp, a.kind, 'office');
  return `${a.kind === 'arrived' ? 'Arrival' : 'Departure'} recorded (source: office)`;
}

/** The person's own loading points and warehouses as checkpoints (who may dispatch or receive). */
export function myCheckpoints(user: User) {
  const r = ref();
  return {
    myLoadingCps: r.suppliers.filter((s) => user.loadingPointIds.includes(s.id)).map((s) => s.checkpointId),
    myWarehouseCps: r.warehouses.filter((w) => user.warehouseIds.includes(w.id)).map((w) => w.checkpointId),
  };
}

export interface ShipmentActions { edit: boolean; checkin: ReturnType<typeof nextCheckin>; leg: Leg; receive: boolean; costs: boolean }
/** What this person can do on this shipment now. */
export function actionsFor(user: User, sh: Shipment, cps = myCheckpoints(user)): ShipmentActions {
  const leg = activeLeg(sh);
  const a = nextCheckin(leg);
  const dispatching = !!a && a.cp === leg.passes[0]?.checkpointId && a.kind === 'departed';
  const open = sh.status !== 'Acknowledged' && ACTIVE(leg);
  return {
    leg,
    edit: open && leg.status !== 'Arrived' && canEditShipment(user),
    checkin: a && (dispatching ? canDispatch(user, leg, cps) : canUpdateTrip(user, leg)) ? a : null,
    // the rows and the map: once the truck is in (the open shipment also receives earlier, as before)
    receive: open && leg.status === 'Arrived' && canAcknowledge(user, leg, cps.myWarehouseCps),
    costs: can(user, 'truck-expenses'),
  };
}
/** Links used by the buttons. */
export const shipmentLinks = (sh: Shipment) => ({
  open: `#/shipments/${sh.id}`,
  receive: `#/shipments/${sh.id}?receive=1`,
  costs: `#/trucks?tab=costs&by=trips&q=${encodeURIComponent(sh.ref)}`,
  map: `#/shipments?view=map&sh=${sh.id}`,
});
export { place as placeName };

// V3-76 (SC-1): one search over everything people know a shipment by: ref, PO, truck plate and number, driver and
// phone, goods (brand and pack), the route, where it came from and where it goes. Every word must be found somewhere,
// in any order; spaces inside a word don't matter ("KBL879T" finds "KBL 879T").
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export function shipmentSearchText(sh: Shipment, extra: string[] = []): string {
  const parts: (string | undefined | null)[] = [sh.ref, lookup.poRef(sh.poId), `truck ${sh.truckNo}`, ...extra];
  const wh = lookup.warehouse(sh.warehouseId); parts.push(wh?.name, wh?.town, wh?.country);
  for (const l of sh.legs) {
    const t = lookup.truck(l.truckId), d = lookup.driver(l.driverId);
    parts.push(t?.reg, t?.trailer, d?.name, d?.phone, lookup.route(l.routeId)?.name, lookup.checkpoint(l.fromId)?.name, lookup.checkpoint(l.toId)?.name);
    for (const x of l.lines) { const pr = lookup.product(x.productId); parts.push(pr?.brand, pr?.pack, pr?.sku); }
  }
  const s = fold(parts.filter(Boolean).join(' | '));
  return `${s} ${s.replace(/\s+/g, '')}`;
}
/** True when every word of the search is in the shipment's text (empty search: true). */
export function matchesSearch(text: string, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return words.every((w) => text.includes(w));
}
/** Cases the truck carries now (the leg it is on). */
export const casesOn = (sh: Shipment) => activeLeg(sh).lines.reduce((a, l) => a + l.loadedQty, 0);
