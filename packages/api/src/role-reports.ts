// V3-89: figures for the role reports in Reports & analytics (purchase planner, loader, driver), taken from the client's
// report files of 28 Dec 2026. Pure functions: no I/O, `now` / `today` are parameters. dashboards.ts feeds them the
// records the viewer may see (scopeSource), for the server (GET /v1/dashboards) and the demo alike.
//
// Definitions (pinned):
//   plan year      = January to December (V3-91, 28 Dec: the same year as Period plans; the client's files used May to April)
//   plan due       = plan lines of the months of the plan year up to and including the current month
//   bank credit due = its Repay by date (V3-91); credits recorded without one: credit date + BANK_CREDIT_DAYS, marked estimated
//   plan used      = ordered (POs dated in the plan year) ÷ plan due, in USD and in cases; "of the full year" = ordered USD ÷ planned USD
//   loaded vs ordered = loaded cases ÷ ordered cases of the same loadings (the PO cases on those trucks)
//   on time        = arrived on or before the expected day (calendar days, UTC)
//   days late      = whole days from the expected day to the arrival day (0 when on time)
//   stock cover    = cases on hand ÷ cases sold per month (last 90 days ÷ 3); status from the stock cover targets in days
import type { ID } from './types';

export const DAY_MS = 864e5;
/** First month of the plan year (1 = January). V3-91: January, like Period plans (the client's files used May). */
export const PLAN_YEAR_START = 1;
/** Days to repay a credit recorded without a Repay by date (before V3-91), counted from the day the bank paid the supplier. */
export const BANK_CREDIT_DAYS = 90;
/** "Due soon" window for bank credit (days). */
export const BANK_DUE_SOON_DAYS = 14;
/** Stock cover targets in days (the same as the dashboards' COVER): below min = running out, above max = overstock. */
export const COVER_DAYS = { min: 14, max: 60 };

const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const pad = (n: number) => String(n).padStart(2, '0');
/** Share as a fraction rounded to 4 places (0.6412), null when the base is 0. */
export const share = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 10000) / 10000 : null);

// ---- Plan year ---------------------------------------------------------------------------------------------------------
export interface PlanYear { key: string; label: string; from: string; to: string; months: string[] }
/** The plan year a day falls in: January to December. '2026-12-28' → 2026 (2026-01-01 to 2026-12-31). A plan year that
 *  starts later in the year is named after both years ('2026/27'). */
export function planYearOf(day: string, start = PLAN_YEAR_START): PlanYear {
  const y = +day.slice(0, 4), m = +day.slice(5, 7);
  const y0 = m >= start ? y : y - 1;
  const months: string[] = [];
  for (let i = 0; i < 12; i++) { const mm = start - 1 + i; months.push(`${y0 + Math.floor(mm / 12)}-${pad((mm % 12) + 1)}`); }
  const last = months[11];
  const endDay = new Date(Date.UTC(+last.slice(0, 4), +last.slice(5, 7), 0)).getUTCDate();
  const key = start === 1 ? String(y0) : `${y0}/${String(y0 + 1).slice(2)}`;
  return { key, label: key, from: `${months[0]}-01`, to: `${last}-${pad(endDay)}`, months };
}
/** Months of the plan year that are due by `today` (up to and including the current month). */
export const planDueMonths = (py: PlanYear, today: string) => py.months.filter((m) => m <= today.slice(0, 7));

/** One planned or ordered line, already in USD, by month. */
export interface PlanFact { month: string; supplierId: ID; productId: ID; category: string; cases: number; usd: number; orderId?: ID }
export interface PlanYearTiles {
  plannedUsd: number; plannedCases: number; poUsd: number; poCases: number; poCount: number;
  dueUsd: number; dueCases: number;
  /** ordered ÷ plan due (fractions, null when nothing is due) */ usedValue: number | null; usedCases: number | null;
  /** ordered USD ÷ planned USD of the whole year */ ofYear: number | null;
}
export function planYearTiles(planned: PlanFact[], ordered: PlanFact[], due: string[]): PlanYearTiles {
  const d = new Set(due);
  const dueRows = planned.filter((p) => d.has(p.month));
  const plannedUsd = r2(sum(planned, (p) => p.usd)), poUsd = r2(sum(ordered, (p) => p.usd));
  const dueUsd = r2(sum(dueRows, (p) => p.usd)), dueCases = Math.round(sum(dueRows, (p) => p.cases));
  const poCases = Math.round(sum(ordered, (p) => p.cases));
  return {
    plannedUsd, plannedCases: Math.round(sum(planned, (p) => p.cases)), poUsd, poCases,
    poCount: new Set(ordered.map((o) => o.orderId).filter(Boolean)).size,
    dueUsd, dueCases, usedValue: share(poUsd, dueUsd), usedCases: share(poCases, dueCases), ofYear: share(poUsd, plannedUsd),
  };
}
export interface PlanVsOrder { key: string; plannedCases: number; orderedCases: number; plannedUsd: number; orderedUsd: number }
/** Planned against ordered, grouped (by month, supplier, category …). `keys` fixes the order and keeps empty groups. */
export function planVsOrder(planned: PlanFact[], ordered: PlanFact[], keyOf: (f: PlanFact) => string, keys?: string[]): PlanVsOrder[] {
  const m = new Map<string, PlanVsOrder>();
  const row = (k: string) => { let r = m.get(k); if (!r) { r = { key: k, plannedCases: 0, orderedCases: 0, plannedUsd: 0, orderedUsd: 0 }; m.set(k, r); } return r; };
  for (const k of keys ?? []) row(k);
  for (const p of planned) { const r = row(keyOf(p)); r.plannedCases += p.cases; r.plannedUsd += p.usd; }
  for (const o of ordered) { const r = row(keyOf(o)); r.orderedCases += o.cases; r.orderedUsd += o.usd; }
  const out = [...m.values()].map((r) => ({ ...r, plannedCases: Math.round(r.plannedCases), orderedCases: Math.round(r.orderedCases), plannedUsd: r2(r.plannedUsd), orderedUsd: r2(r.orderedUsd) }));
  return keys ? out.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)) : out.sort((a, b) => b.plannedUsd + b.orderedUsd - (a.plannedUsd + a.orderedUsd));
}
/** PO value by month and supplier (stacked bars) and each supplier's total (money placed). */
export function ordersBySupplier(ordered: PlanFact[], months: string[]) {
  const sup = new Map<ID, { supplierId: ID; usd: number; orders: Set<ID> }>();
  for (const o of ordered) { const s = sup.get(o.supplierId) ?? { supplierId: o.supplierId, usd: 0, orders: new Set<ID>() }; s.usd += o.usd; if (o.orderId) s.orders.add(o.orderId); sup.set(o.supplierId, s); }
  const suppliers = [...sup.values()].sort((a, b) => b.usd - a.usd).map((s) => ({ supplierId: s.supplierId, usd: r2(s.usd), orders: s.orders.size }));
  const byMonth = months.map((month) => ({ month, bySupplier: Object.fromEntries(suppliers.map((s) => [s.supplierId, r2(sum(ordered.filter((o) => o.month === month && o.supplierId === s.supplierId), (o) => o.usd))])) as Record<ID, number> }));
  return { suppliers, byMonth };
}

// ---- Supplier money: bank credit and credit notes ---------------------------------------------------------------------
export interface MoneyEntry { id: ID; kind: string; status: string; supplierId: ID; poId?: ID; poRef?: string; bank?: string; amountUsd: number; date: string; /** V3-91 */ repayBy?: string }
export interface BankCreditRow { id: ID; poId: ID | null; poRef: string | null; supplierId: ID; bank: string | null; date: string; amount: number; repaid: number; outstanding: number; due: string; /** V3-91: no Repay by recorded, `due` is the credit date + BANK_CREDIT_DAYS */ estimated: boolean; daysToDue: number; state: 'overdue' | 'soon' | 'later' | 'repaid' }
/** Bank credit per purchase order: what the banks paid (recorded `bank-credit`), what was repaid (`bank-settle`, oldest
 *  credit first), what is still owed, and when it is due: its Repay by date, else the credit date + BANK_CREDIT_DAYS (estimated). */
export function bankCredit(entries: MoneyEntry[], today: string, days = BANK_CREDIT_DAYS) {
  const rec = entries.filter((e) => e.status === 'Recorded');
  const credits = rec.filter((e) => e.kind === 'bank-credit').sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const repaidBy = new Map<string, number>();
  for (const s of rec.filter((e) => e.kind === 'bank-settle')) { const k = s.poId ?? `s|${s.supplierId}`; repaidBy.set(k, (repaidBy.get(k) ?? 0) + s.amountUsd); }
  const t0 = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  const rows: BankCreditRow[] = credits.map((c) => {
    const k = c.poId ?? `s|${c.supplierId}`;
    const left = repaidBy.get(k) ?? 0; const repaid = Math.min(left, c.amountUsd); repaidBy.set(k, left - repaid);
    const outstanding = r2(c.amountUsd - repaid);
    const set = !!c.repayBy && Number.isFinite(Date.parse(`${c.repayBy.slice(0, 10)}T00:00:00Z`));
    const dueMs = set ? Date.parse(`${c.repayBy!.slice(0, 10)}T00:00:00Z`) : Date.parse(`${c.date.slice(0, 10)}T00:00:00Z`) + days * DAY_MS;
    const daysToDue = Math.round((dueMs - t0) / DAY_MS);
    const state: BankCreditRow['state'] = outstanding <= 0.005 ? 'repaid' : daysToDue < 0 ? 'overdue' : daysToDue <= BANK_DUE_SOON_DAYS ? 'soon' : 'later';
    return { id: c.id, poId: c.poId ?? null, poRef: c.poRef ?? null, supplierId: c.supplierId, bank: c.bank ?? null, date: c.date.slice(0, 10), amount: r2(c.amountUsd), repaid: r2(repaid), outstanding, due: new Date(dueMs).toISOString().slice(0, 10), estimated: !set, daysToDue, state };
  });
  const open = rows.filter((r) => r.state !== 'repaid');
  return {
    outstanding: r2(sum(open, (r) => r.outstanding)),
    dueSoon: r2(sum(open.filter((r) => r.state === 'soon'), (r) => r.outstanding)),
    overdue: r2(sum(open.filter((r) => r.state === 'overdue'), (r) => r.outstanding)),
    rows: rows.sort((a, b) => (a.state === 'repaid' ? 1 : 0) - (b.state === 'repaid' ? 1 : 0) || a.due.localeCompare(b.due)),
  };
}
/** Credit notes recorded from each supplier (USD), largest first. */
export function creditNotesBySupplier(entries: MoneyEntry[]) {
  const m = new Map<ID, { supplierId: ID; usd: number; count: number }>();
  for (const e of entries) if (e.kind === 'credit-note' && e.status === 'Recorded') { const r = m.get(e.supplierId) ?? { supplierId: e.supplierId, usd: 0, count: 0 }; r.usd += e.amountUsd; r.count++; m.set(e.supplierId, r); }
  return [...m.values()].map((r) => ({ ...r, usd: r2(r.usd) })).sort((a, b) => b.usd - a.usd);
}

// ---- Brand sourcing ------------------------------------------------------------------------------------------------------
/** One order line with its price per case in USD. */
export interface BuyLine { date: string; supplierId: ID; productId: ID; brand: string; pack: string; cases: number; price: number; destinationId: ID | null }
/** Average price per case (weighted by cases) for each product and supplier, with the first and last order's price. */
export function priceBySupplier(lines: BuyLine[]) {
  const m = new Map<string, { productId: ID; supplierId: ID; brand: string; pack: string; cases: number; usd: number; first: BuyLine; last: BuyLine }>();
  for (const l of [...lines].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!(l.cases > 0)) continue;
    const k = `${l.productId}|${l.supplierId}`;
    const r = m.get(k) ?? { productId: l.productId, supplierId: l.supplierId, brand: l.brand, pack: l.pack, cases: 0, usd: 0, first: l, last: l };
    r.cases += l.cases; r.usd += l.cases * l.price; r.last = l; m.set(k, r);
  }
  return [...m.values()].map((r) => ({
    productId: r.productId, supplierId: r.supplierId, brand: r.brand, pack: r.pack, cases: r.cases, avg: r2(r.usd / r.cases),
    firstDate: r.first.date.slice(0, 10), firstPrice: r2(r.first.price), lastDate: r.last.date.slice(0, 10), lastPrice: r2(r.last.price),
    change: r.first.price > 0 ? Math.round(((r.last.price - r.first.price) / r.first.price) * 10000) / 10000 : null,
  })).sort((a, b) => a.brand.localeCompare(b.brand) || a.pack.localeCompare(b.pack) || b.cases - a.cases);
}
/** Which supplier is getting dearer: the change from first to last order price over its products, weighted by cases. */
export function supplierPriceChange(rows: ReturnType<typeof priceBySupplier>) {
  const m = new Map<ID, { supplierId: ID; w: number; c: number; products: number; dearer: number }>();
  for (const r of rows) {
    if (r.change === null || r.firstDate === r.lastDate) continue;
    const x = m.get(r.supplierId) ?? { supplierId: r.supplierId, w: 0, c: 0, products: 0, dearer: 0 };
    x.w += r.change * r.cases; x.c += r.cases; x.products++; if (r.change > 0) x.dearer++; m.set(r.supplierId, x);
  }
  return [...m.values()].map((x) => ({ supplierId: x.supplierId, change: x.c ? Math.round((x.w / x.c) * 10000) / 10000 : 0, products: x.products, dearer: x.dearer })).sort((a, b) => b.change - a.change);
}
/** Where each brand comes from (suppliers) and goes (destination warehouses), in cases. */
export function brandFlows(lines: BuyLine[]) {
  const m = new Map<string, { brand: string; from: Map<ID, number>; to: Map<string, number> }>();
  for (const l of lines) {
    const r = m.get(l.brand) ?? { brand: l.brand, from: new Map(), to: new Map() };
    r.from.set(l.supplierId, (r.from.get(l.supplierId) ?? 0) + l.cases);
    const dk = l.destinationId ?? '';
    r.to.set(dk, (r.to.get(dk) ?? 0) + l.cases); m.set(l.brand, r);
  }
  const list = (x: Map<string, number>) => [...x].map(([id, cases]) => ({ id: id || null, cases })).sort((a, b) => b.cases - a.cases);
  return [...m.values()].map((r) => ({ brand: r.brand, from: list(r.from), to: list(r.to), cases: sum([...r.from.values()], (v) => v) })).sort((a, b) => b.cases - a.cases);
}

// ---- Profit by brand ------------------------------------------------------------------------------------------------------
export interface BrandMoney { brand: string; cases: number; revenue: number; cost: number }
export interface BrandSold { brand: string; warehouseId: ID; cases: number }
/** Brands by profit (revenue less the landed cost of what was sold), with margin; and where the top `n` brands by cases sell. */
export function brandProfit(rows: BrandMoney[], sold: BrandSold[], n = 8) {
  const m = new Map<string, BrandMoney>();
  for (const r of rows) { const x = m.get(r.brand) ?? { brand: r.brand, cases: 0, revenue: 0, cost: 0 }; x.cases += r.cases; x.revenue += r.revenue; x.cost += r.cost; m.set(r.brand, x); }
  const brands = [...m.values()].filter((x) => x.cases > 0 || x.revenue > 0).map((x) => ({ brand: x.brand, cases: x.cases, revenue: r2(x.revenue), cost: r2(x.cost), profit: r2(x.revenue - x.cost), margin: x.revenue > 0 ? Math.round(((x.revenue - x.cost) / x.revenue) * 10000) / 10000 : null }))
    .sort((a, b) => b.profit - a.profit || a.brand.localeCompare(b.brand));
  const byCases = new Map<string, number>();
  for (const s of sold) byCases.set(s.brand, (byCases.get(s.brand) ?? 0) + s.cases);
  const top = [...byCases].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([b]) => b);
  const whs = [...new Set(sold.filter((r) => top.includes(r.brand)).map((r) => r.warehouseId))].sort();
  const where = { brands: top, warehouses: whs, cases: whs.map((w) => top.map((b) => sum(sold.filter((r) => r.brand === b && r.warehouseId === w), (r) => r.cases))) };
  return { brands, most: brands.slice(0, n), least: [...brands].reverse().slice(0, n), where };
}

// ---- Stock cover ----------------------------------------------------------------------------------------------------------
export type CoverStatus = 'Running out' | 'OK' | 'Overstock' | 'No sales';
export interface CoverRow { productId: ID; onHand: number; perMonth: number; months: number | null; status: CoverStatus }
/** Months of cover per product: on hand ÷ cases sold per month (sales of the last 90 days ÷ 3). */
export function stockCover(onHand: Map<ID, number>, sold90: Map<ID, number>, cover = COVER_DAYS): CoverRow[] {
  const ids = new Set([...onHand.keys()].filter((k) => (onHand.get(k) ?? 0) > 0));
  return [...ids].map((productId) => {
    const have = Math.max(0, onHand.get(productId) ?? 0), perMonth = (sold90.get(productId) ?? 0) / 3;
    const months = perMonth > 0 ? r1(have / perMonth) : null;
    const days = perMonth > 0 ? (have / perMonth) * (365 / 12) : null;
    const status: CoverStatus = days === null ? 'No sales' : days < cover.min ? 'Running out' : days > cover.max ? 'Overstock' : 'OK';
    return { productId, onHand: have, perMonth: r1(perMonth), months, status };
  }).sort((a, b) => (a.months ?? Infinity) - (b.months ?? Infinity) || b.onHand - a.onHand);
}

// ---- Loader ------------------------------------------------------------------------------------------------------------------
export interface LoadFact { id: ID; at: string; poId: ID; poRef: string | null; loadingPointId: ID; truckId: ID; driverId: ID; ordered: number; loaded: number }
export function loaderFigures(rows: LoadFact[], months: string[]) {
  const ordered = sum(rows, (r) => r.ordered), loaded = sum(rows, (r) => r.loaded);
  const group = (key: (r: LoadFact) => string) => {
    const m = new Map<string, { key: string; ordered: number; loaded: number; short: number; loadings: number }>();
    for (const r of rows) { const k = key(r); const x = m.get(k) ?? { key: k, ordered: 0, loaded: 0, short: 0, loadings: 0 }; x.ordered += r.ordered; x.loaded += r.loaded; x.short += Math.max(0, r.ordered - r.loaded); x.loadings++; m.set(k, x); }
    return [...m.values()];
  };
  const byMonth = new Map(group((r) => r.at.slice(0, 7)).map((x) => [x.key, x]));
  return {
    tiles: { loaded, ordered, loadedVsOrdered: share(loaded, ordered), loadings: rows.length },
    months: months.map((month) => ({ month, ordered: byMonth.get(month)?.ordered ?? 0, loaded: byMonth.get(month)?.loaded ?? 0 })),
    byPoint: group((r) => r.loadingPointId).sort((a, b) => b.loaded - a.loaded),
    shortByPoint: group((r) => r.loadingPointId).filter((x) => x.short > 0).sort((a, b) => b.short - a.short),
    byTruck: group((r) => r.truckId).sort((a, b) => b.loaded - a.loaded),
  };
}

// ---- Driver ------------------------------------------------------------------------------------------------------------------
const dayMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
/** Whole days from the expected day to the arrival day (0 when on time or not arrived). */
export const daysLate = (expected: string, arrived: string | null | undefined) => (arrived ? Math.max(0, Math.round((dayMs(arrived) - dayMs(expected)) / DAY_MS)) : 0);
/** Arrived on or before the expected day. */
export const onTime = (expected: string, arrived: string) => dayMs(arrived) <= dayMs(expected);
export interface TripFact { legId: ID; driverId: ID; left: string; poRef: string | null; routeId: ID; truckId: ID; providerId: ID | null; expected: string; arrived: string | null; cases: number }
export interface StopFact { legId: ID; at: string; place: string; reason: string; fixedAt: string | null }
export function driverFigures(trips: TripFact[], stops: StopFact[], now: number) {
  const arrived = trips.filter((x) => x.arrived);
  const late = arrived.map((x) => daysLate(x.expected, x.arrived));
  const trucks = new Map<ID, { truckId: ID; providerId: ID | null; trips: number; cases: number }>();
  for (const x of trips) { const r = trucks.get(x.truckId) ?? { truckId: x.truckId, providerId: x.providerId, trips: 0, cases: 0 }; r.trips++; r.cases += x.cases; trucks.set(x.truckId, r); }
  const months = new Map<string, number>();
  for (const x of trips) months.set(x.left.slice(0, 7), (months.get(x.left.slice(0, 7)) ?? 0) + x.cases);
  const sorted = [...trips].sort((a, b) => b.left.localeCompare(a.left));
  return {
    tiles: { trips: trips.length, cases: sum(trips, (x) => x.cases), onTime: share(arrived.filter((x) => onTime(x.expected, x.arrived!)).length, arrived.length), avgDaysLate: late.length ? r1(sum(late, (x) => x) / late.length) : null },
    trucks: [...trucks.values()].sort((a, b) => b.trips - a.trips),
    trips: sorted.map((x) => ({ ...x, daysLate: x.arrived ? daysLate(x.expected, x.arrived) : null })),
    months: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, cases]) => ({ month, cases })),
    stops: stops.map((s) => ({ ...s, days: Math.max(0, Math.round(((s.fixedAt ? Date.parse(s.fixedAt) : now) - Date.parse(s.at)) / DAY_MS)) })).sort((a, b) => b.at.localeCompare(a.at)),
  };
}
/** Colour band of a trip on the days-late chart. */
export const lateBand = (d: number | null): 'on-time' | 'one' | 'two-plus' | null => (d === null ? null : d <= 0 ? 'on-time' : d === 1 ? 'one' : 'two-plus');
