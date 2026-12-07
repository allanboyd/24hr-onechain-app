// V3-23 (WA-31, WA-32): the steps of a purchase order, when a truck may be loaded, and the expected days. Pure rules shared
// by the server, the mock and the screens (re-exported from money.ts; kept apart so the phone entry stays small).
import type { ExpectedDays, ID, PurchaseOrder } from './types';

/** Orders made before this was introduced have no steps and load as before. */
export const hasSteps = (base: Pick<PurchaseOrder, 'steps'>) => base.steps === true;
/** Why trucks of this order may not be loaded yet, in words without amounts (loaders see it). Null = they may. */
export function loadBlock(base: Pick<PurchaseOrder, 'steps' | 'loadOverride'>, m: { proforma: number; advances: number; pending: number }): string | null {
  if (!hasSteps(base) || base.loadOverride) return null;
  if (!(m.proforma > 0)) return 'This order cannot be loaded yet: the supplier\'s pro-forma is not recorded';
  if (m.advances >= m.proforma - 0.005) return null;
  return m.pending > 0 && m.advances + m.pending >= m.proforma - 0.005
    ? 'This order cannot be loaded yet: the payment is waiting for a director'
    : 'This order cannot be loaded yet: the pro-forma is not fully paid';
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
