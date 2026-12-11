// V3-23 (WA-31, WA-32): the steps of a purchase order, when a truck may be loaded, and the expected days. Pure rules shared
// by the server, the mock and the screens (re-exported from money.ts; kept apart so the phone entry stays small).
import type { ExpectedDays, ID, PurchaseOrder } from './types';

/** Orders made before this was introduced have no steps and load as before. */
export const hasSteps = (base: Pick<PurchaseOrder, 'steps'>) => base.steps === true;
export type Money = { proforma: number; advances: number; pending: number };
export type Base = Pick<PurchaseOrder, 'steps' | 'loadOverride'>;
export function why(base: Base, m: Money, need: number, who: string): string | null {
  if (!hasSteps(base) || base.loadOverride) return null;
  if (!(m.proforma > 0)) return `${who} cannot be loaded yet: the supplier's pro-forma is not recorded`;
  if (m.advances >= need - 0.005) return null;
  return `${who} cannot be loaded yet: ` + (m.pending > 0 && m.advances + m.pending >= need - 0.005 ? 'the payment is waiting for a director' : 'the pro-forma is not fully paid');
}
/** Why not every truck of this order may be loaded yet, in words without amounts (loaders see it). Null = they may. */
export const loadBlock = (base: Base, m: Money) => why(base, m, m.proforma, 'This order');
/** V3-62 (TS-1): each truck's share of the pro-forma, by value (cases × price) or by cases when there are no prices. */
export function truckShares(lines: { truckNo: number; qty: number; price?: number }[], proforma: number): Record<number, number> {
  const byValue = lines.some((l) => (l.price ?? 0) > 0), w = (l: { qty: number; price?: number }) => (byValue ? l.qty * (l.price ?? 0) : l.qty);
  const total = lines.reduce((a, l) => a + w(l), 0), out: Record<number, number> = {};
  for (const l of lines) out[l.truckNo] = (out[l.truckNo] ?? 0) + (total > 0 ? (proforma * w(l)) / total : 0);
  return out;
}
/** V3-62 (TS-1): a truck loads when paid covers the shares of the trucks loaded so far and its own (no amounts in the words). */
export const loadBlockForTruck = (base: Base, m: Money, t: { loaded: number; share: number }, who = 'This truck') =>
  why(base, m, Math.min(m.proforma, t.loaded + t.share), who);
/** V3-62: truck number → why it may not be loaded yet, for the trucks not loaded yet of one order. */
export function truckBlocks(base: Base, m: Money, lines: { truckNo: number; qty: number; price?: number }[], trucks: { truckNo: number; loaded: boolean }[]) {
  const sh = truckShares(lines, m.proforma), loaded = trucks.reduce((a, t) => a + (t.loaded ? sh[t.truckNo] ?? 0 : 0), 0), out = new Map<number, string>();
  for (const t of trucks) { const w = t.loaded ? null : loadBlockForTruck(base, m, { loaded, share: sh[t.truckNo] ?? 0 }); if (w) out.set(t.truckNo, w); }
  return out;
}
/** V3-44: the short badge for a truck line that cannot be loaded yet (the full sentence of loadBlock goes in its title). */
export function loadBlockShort(why: string): string {
  if (/pro-forma is not recorded/.test(why)) return 'Waiting for pro-forma';
  if (/waiting for a director/.test(why)) return 'Payment to approve';
  if (/not fully paid/.test(why)) return 'Pro-forma not paid';
  return 'Cannot load yet';
}
export type StepKey = 'sent' | 'confirmed' | 'revised' | 'proforma' | 'paid' | 'loading';
export interface PoStep { key: StepKey; label: string; state: 'done' | 'now' | 'todo'; detail?: string }
export function poSteps(x: { base: Pick<PurchaseOrder, 'sentAt' | 'confirmed' | 'steps' | 'loadOverride'>; revised: boolean; sent: boolean; money: { proforma: number; advances: number; pending: number }; loadedTrucks: number; trucks: number }): PoStep[] {
  const paid = x.money.proforma > 0 && x.money.advances >= x.money.proforma - 0.005;
  const done: Record<StepKey, boolean> = { sent: x.sent || !!x.base.confirmed, confirmed: !!x.base.confirmed, revised: x.revised, proforma: x.money.proforma > 0, paid, loading: x.trucks > 0 && x.loadedTrucks >= x.trucks };
  // "Revised" is a step only when something changed
  const keys: [StepKey, string][] = [['sent', 'Sent'], ['confirmed', 'Supplier confirmed'], ...(x.revised ? [['revised', 'Revised'] as [StepKey, string]] : []), ['proforma', 'Pro-forma'], ['paid', 'Paid'], ['loading', 'Loading']];
  let now = false;
  return keys.map(([key, label]) => {
    const state = done[key] ? 'done' as const : now ? 'todo' as const : ((now = true), 'now' as const);
    const detail = key === 'loading' && x.trucks ? `${x.loadedTrucks} of ${x.trucks} trucks` : key === 'paid' && !paid && x.base.loadOverride ? 'Allowed early' : key === 'paid' && !paid && x.money.pending > 0 ? 'Waiting for a director' : undefined;
    return { key, label, state, ...(detail ? { detail } : {}) };
  });
}
export function confirmationError(x: { date?: unknown; changes?: unknown }, today: string): string | null {
  if (typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || Number.isNaN(Date.parse(x.date)) || x.date > today) return 'Give the day the supplier confirmed (not after today)';
  if (x.changes !== undefined && x.changes !== null && (typeof x.changes !== 'string' || x.changes.length > 500)) return 'What changed must be text (500 characters at most)';
  return null;
}
// ---- expected days ------------------------------------------------------------------------------------------------------
const days = (v: unknown) => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 180);
export function expectedDaysError(v: unknown, supplierIds: ID[], routeIds: ID[]): string | null {
  const rows = (v as ExpectedDays | null)?.rows;
  if (!Array.isArray(rows) || rows.length > 300) return 'Send the list of expected days';
  const seen = new Set<string>();
  for (const r of rows) {
    if (!supplierIds.includes(r?.supplierId)) return 'Pick the supplier';
    if (r.routeId !== null && !routeIds.includes(r.routeId)) return 'Pick the route';
    if (!days(r.loadDays) || !days(r.arriveDays)) return 'Days must be whole numbers from 1 to 180';
    if (r.loadDays === null && r.arriveDays === null) return 'Enter the days to load or the days to arrive';
    const k = `${r.supplierId}|${r.routeId ?? ''}`;
    if (seen.has(k)) return 'The same supplier and route is listed twice';
    seen.add(k);
  }
  return null;
}
/** The days for a supplier and route: the route's own row first, else the supplier's row for every route. */
export function expectedFor(x: ExpectedDays | null | undefined, supplierId: ID, routeId?: ID | null) {
  const own = x?.rows.find((r) => r.supplierId === supplierId && r.routeId === routeId && !!routeId), all = x?.rows.find((r) => r.supplierId === supplierId && r.routeId === null);
  return { loadDays: own?.loadDays ?? all?.loadDays ?? null, arriveDays: own?.arriveDays ?? all?.arriveDays ?? null };
}
const addDays = (day: string, n: number) => new Date(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export function expectedDates(orderDate: string, e: { loadDays: number | null; arriveDays: number | null }) {
  const load = e.loadDays === null ? null : addDays(orderDate, e.loadDays);
  return { load, arrive: load && e.arriveDays !== null ? addDays(load, e.arriveDays) : null };
}
/** A route's stops stretched so the trip takes the expected days (new trips only; late alerts follow it). */
export function stopsForDays<T extends { plannedHours: number; plannedDwellHours: number }>(stops: T[], arriveDays: number | null): T[] {
  const total = stops.at(-1)?.plannedHours ?? 0;
  if (!arriveDays || !(total > 0)) return stops;
  const k = (arriveDays * 24) / total, r = (v: number) => Math.round(v * k * 100) / 100;
  return stops.map((s) => ({ ...s, plannedHours: r(s.plannedHours), plannedDwellHours: r(s.plannedDwellHours) }));
}
