// V3-92: figures for the Transport manager and Warehouse manager reports in Reports & analytics (the client's report files
// of 30 Dec 2026). Pure functions: no I/O, `now` is a parameter. dashboards.ts feeds them the records the viewer may see,
// for the server (GET /v1/dashboards) and the demo alike. They reuse the shared figures: the fee rows' balance rule
// (metrics.transportOwed, the Truck desk Costs tab), the driver report's on time and days late (role-reports), the stock
// card totals (stockcard.stockCards: running average) and the open sales rule (metrics.openSales).
//
// Definitions (pinned):
//   trip            = a truck that left in the period (first leg departed); its route, truck and cases are the first leg's
//   on time         = arrived on or before the expected day of the last leg (role-reports.onTime); share of arrived trips
//   transport spend = every trip cost (all kinds, USD) of the trips in the period, as Today's transport spend
//   cost per case   = spend ÷ cases on the trips that have a cost recorded
//   average delay   = mean days late of the arrived trips on a route; band ≤ 0.5 day good, ≤ 1.5 days warn, more bad
//   owed            = Σ (agreed − missing cases charged − approved payments) over open fees (metrics.transportOwed)
//   charged         = agreed − missing cases charged; paid so far = Σ paid ÷ Σ charged over trips with an agreed price
//   stock roll      = the stock card over the period: opening, ins, sold (at the average), other outs, closing
//   client roll     = opening + put on credit − payments = closing; put on credit = sale value − paid at the sale
//                     (paid on the sale and not recorded as a dated payment); payments = client payments dated in the period
//   bills roll      = opening + charged on trips loaded in the period − transport payments approved or paid in it = closing
import { daysLate, onTime, share } from './role-reports';
import { openSales, openFees, transportOwed, termsOf } from './metrics';
import type { CardTotals } from './stockcard';
import type { ID } from './types';

const DAY = 864e5;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const ms = (iso: string) => Date.parse(iso.length <= 10 ? `${iso}T00:00:00Z` : iso);

// ---- Transport manager: trips ------------------------------------------------------------------------------------------
export interface TmTrip {
  shipmentId: ID; ref: string; poRef: string | null; routeId: ID; truckId: ID; providerId: ID | null;
  left: string; expected: string; arrived: string | null; cases: number; /** USD, null = no cost recorded */ cost: number | null;
}
export const DELAY_BANDS = { good: 0.5, warn: 1.5 };
export type Band = 'good' | 'warn' | 'bad';
/** Colour band of a route's average delay (days). */
export const delayBand = (d: number): Band => (d <= DELAY_BANDS.good ? 'good' : d <= DELAY_BANDS.warn ? 'warn' : 'bad');

export function tripFigures(trips: TmTrip[], months: string[]) {
  const arrived = trips.filter((x) => x.arrived);
  const costed = trips.filter((x) => x.cost !== null);
  const spend = r2(sum(costed, (x) => x.cost!));
  const costedCases = sum(costed, (x) => x.cases);
  const late = (x: TmTrip) => !!x.arrived && !onTime(x.expected, x.arrived);
  const by = <K extends string>(key: (x: TmTrip) => K) => { const m = new Map<K, TmTrip[]>(); for (const x of trips) { const k = key(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); } return m; };
  const routes = [...by((x) => x.routeId)].map(([routeId, xs]) => {
    const arr = xs.filter((x) => x.arrived); const c = xs.filter((x) => x.cost !== null); const cc = sum(c, (x) => x.cases);
    const avg = arr.length ? r1(sum(arr, (x) => daysLate(x.expected, x.arrived)) / arr.length) : null;
    return { routeId, trips: xs.length, cases: sum(xs, (x) => x.cases), cost: r2(sum(c, (x) => x.cost!)), perCase: cc > 0 ? r2(sum(c, (x) => x.cost!) / cc) : null, avgDelay: avg, arrived: arr.length, band: avg === null ? null : delayBand(avg) };
  });
  const trucks = [...by((x) => x.truckId)].map(([truckId, xs]) => {
    const r = new Map<ID, number>(); for (const x of xs) r.set(x.routeId, (r.get(x.routeId) ?? 0) + 1);
    const [routeId, onRoute] = [...r].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    return { truckId, providerId: xs[0].providerId, routeId, onRoute, trips: xs.length };
  }).sort((a, b) => b.trips - a.trips || b.onRoute - a.onRoute);
  return {
    tiles: { trips: trips.length, onTime: share(arrived.length - arrived.filter(late).length, arrived.length), spend, cases: sum(trips, (x) => x.cases), costPerCase: costedCases > 0 ? r2(spend / costedCases) : null },
    months: months.map((month) => { const xs = trips.filter((x) => x.left.slice(0, 7) === month); const l = xs.filter(late).length, open = xs.filter((x) => !x.arrived).length; return { month, onTime: xs.length - l - open, late: l, open }; }),
    delay: routes.filter((x) => x.avgDelay !== null).sort((a, b) => b.avgDelay! - a.avgDelay!),
    byRoute: [...routes].sort((a, b) => b.trips - a.trips),
    costByRoute: routes.filter((x) => x.perCase !== null).sort((a, b) => b.perCase! - a.perCase!),
    trucks,
    rows: [...trips].sort((a, b) => b.left.localeCompare(a.left)).map((x) => ({ ...x, daysLate: x.arrived ? daysLate(x.expected, x.arrived) : null })),
  };
}

// ---- Transport manager: bills and providers ----------------------------------------------------------------------------
/** Spend by provider (USD), largest first. */
export function spendByProvider(trips: Pick<TmTrip, 'providerId' | 'cost'>[]) {
  const m = new Map<string, number>(); for (const x of trips) if (x.cost !== null) m.set(x.providerId ?? '', (m.get(x.providerId ?? '') ?? 0) + x.cost);
  return [...m].map(([id, usd]) => ({ providerId: id || null, usd: r2(usd) })).filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd);
}
/** Trip costs by kind (USD), largest first. */
export function billsByKind(costs: { kind: string; usd: number }[]) {
  const m = new Map<string, number>(); for (const c of costs) m.set(c.kind, (m.get(c.kind) ?? 0) + c.usd);
  return [...m].map(([kind, usd]) => ({ kind, usd: r2(usd) })).filter((x) => x.usd !== 0).sort((a, b) => b.usd - a.usd);
}
/** Approved or paid transport payments by month (USD). */
export function paymentsByMonth(pays: { at: string; usd: number; status: string }[], months: string[]) {
  return months.map((month) => ({ month, usd: r2(sum(pays.filter((p) => p.status !== 'Pending approval' && p.at.slice(0, 7) === month), (p) => p.usd)) }));
}

// ---- Transport manager: balances (the fee rows of the Truck desk Costs tab) --------------------------------------------
export interface FeeFact { shipmentId: ID; ref: string; providerId: ID | null; routeId: ID; truckId: ID; ageDays: number; loadedAt: string | null; agreedUsd: number | null; deductedUsd?: number; paidUsd: number }
export const FEE_AGE = [{ key: 'young', label: 'Under 30 days', hi: 30 }, { key: 'mid', label: '31 to 60 days', hi: 60 }, { key: 'old', label: 'Over 60 days', hi: Infinity }] as const;
export type FeeAge = (typeof FEE_AGE)[number]['key'];
const chargedOf = (f: FeeFact) => r2((f.agreedUsd ?? 0) - (f.deductedUsd ?? 0));
const owingOf = (f: FeeFact) => (f.agreedUsd === null ? 0 : Math.max(0, r2(chargedOf(f) - f.paidUsd)));
export const feeAge = (days: number): FeeAge => FEE_AGE.find((b) => days <= b.hi)!.key;
export function feeBalances(fees: FeeFact[]) {
  const open = openFees(fees);
  const priced = fees.filter((f) => f.agreedUsd !== null);
  const prov = new Map<string, { providerId: ID | null; trips: number; charged: number; paid: number; owing: number; ages: Record<FeeAge, number> }>();
  for (const f of priced) {
    const k = f.providerId ?? '';
    const x = prov.get(k) ?? { providerId: f.providerId, trips: 0, charged: 0, paid: 0, owing: 0, ages: { young: 0, mid: 0, old: 0 } };
    x.trips++; x.charged += chargedOf(f); x.paid += f.paidUsd; const o = owingOf(f); x.owing += o; x.ages[feeAge(f.ageDays)] += o; prov.set(k, x);
  }
  const charged = sum(priced, chargedOf);
  return {
    owed: transportOwed(fees),
    over60: r2(sum(open.filter((f) => feeAge(f.ageDays) === 'old'), owingOf)),
    paidShare: share(sum(priced, (f) => f.paidUsd), charged),
    providers: [...prov.values()].map((x) => ({ ...x, charged: r2(x.charged), paid: r2(x.paid), owing: r2(x.owing), ages: { young: r2(x.ages.young), mid: r2(x.ages.mid), old: r2(x.ages.old) } })).sort((a, b) => b.owing - a.owing || b.charged - a.charged),
    unpaid: open.map((f) => ({ shipmentId: f.shipmentId, ref: f.ref, providerId: f.providerId, routeId: f.routeId, truckId: f.truckId, charged: chargedOf(f), paid: r2(f.paidUsd), owing: owingOf(f), ageDays: f.ageDays, age: feeAge(f.ageDays) })).sort((a, b) => b.owing - a.owing || b.ageDays - a.ageDays),
  };
}
/** Transport bills over a period: opening, charged on trips loaded in it, paid in it, closing (USD). */
export function billsRoll(fees: Pick<FeeFact, 'loadedAt' | 'agreedUsd' | 'deductedUsd'>[], pays: { at: string; usd: number; status: string }[], from: number, to: number) {
  const chargedBefore = (t: number) => sum(fees.filter((f) => f.agreedUsd !== null && f.loadedAt && ms(f.loadedAt) < t), (f) => (f.agreedUsd ?? 0) - (f.deductedUsd ?? 0));
  const paidBefore = (t: number) => sum(pays.filter((p) => p.status !== 'Pending approval' && ms(p.at) < t), (p) => p.usd);
  const opening = r2(chargedBefore(from) - paidBefore(from));
  const added = r2(chargedBefore(to) - chargedBefore(from)), paid = r2(paidBefore(to) - paidBefore(from));
  return { opening, added, paid, closing: r2(opening + added - paid) };
}

// ---- Transport manager: trucks -----------------------------------------------------------------------------------------
/** Days lost to truck stops, by reason (an open stop counts up to now), most first. */
export function daysLost(stops: { reason: string; at: string; fixedAt: string | null }[], now: number) {
  const m = new Map<string, { reason: string; days: number; stops: number }>();
  for (const s of stops) { const k = s.reason || 'Other'; const x = m.get(k) ?? { reason: k, days: 0, stops: 0 }; x.days += Math.max(0, ((s.fixedAt ? ms(s.fixedAt) : now) - ms(s.at)) / DAY); x.stops++; m.set(k, x); }
  return [...m.values()].map((x) => ({ ...x, days: r1(x.days) })).sort((a, b) => b.days - a.days || b.stops - a.stops);
}

// ---- Warehouse manager: stock (the stock card) -------------------------------------------------------------------------
export interface QtyValue { qty: number; value: number }
/** Opening → in → sold → other outs → closing, cases and value (USD), summed over the card lines of the period. */
export function stockRoll(cards: CardTotals[]) {
  const qv = (q: (c: CardTotals) => number, v: (c: CardTotals) => number): QtyValue => ({ qty: sum(cards, q), value: r2(sum(cards, v)) });
  return {
    opening: qv((c) => c.begin.qty, (c) => c.begin.value),
    received: qv((c) => c.inQty, (c) => c.inValue),
    sold: qv((c) => c.soldQty, (c) => c.cogs),
    out: qv((c) => c.outQty - c.soldQty, (c) => c.outValue - c.cogs),
    closing: qv((c) => c.end.qty, (c) => c.end.value),
  };
}
/** The `n` products sold most in the period: cases, landed cost per case (cost of goods sold ÷ cases, the card's average),
 *  selling price per case (sales ÷ cases) and margin. */
export function topProducts(cards: CardTotals[], n = 12) {
  const m = new Map<ID, { productId: ID; cases: number; cogs: number; sales: number }>();
  for (const c of cards) { const x = m.get(c.productId) ?? { productId: c.productId, cases: 0, cogs: 0, sales: 0 }; x.cases += c.soldQty - c.returnedQty; x.cogs += c.cogs; x.sales += c.sales; m.set(c.productId, x); }
  return [...m.values()].filter((x) => x.cases > 0).sort((a, b) => b.cases - a.cases || a.productId.localeCompare(b.productId)).slice(0, n)
    .map((x) => ({ productId: x.productId, cases: x.cases, landed: r2(x.cogs / x.cases), price: r2(x.sales / x.cases), margin: x.sales > 0 ? Math.round(((x.sales - x.cogs) / x.sales) * 10000) / 10000 : null }));
}
/** Weeks of cover per product: cases on hand ÷ cases sold a week (last 90 days); bad under 2 weeks, warn under 4. */
export function coverWeeks(onHand: Map<ID, number>, sold90: Map<ID, number>) {
  return [...onHand].filter(([, q]) => q > 0).map(([productId, q]) => {
    const perWeek = ((sold90.get(productId) ?? 0) / 90) * 7;
    const weeks = perWeek > 0 ? r1(q / perWeek) : null;
    return { productId, onHand: q, perWeek: r1(perWeek), weeks, band: (weeks === null ? null : weeks < 2 ? 'bad' : weeks < 4 ? 'warn' : 'good') as Band | null };
  }).filter((x) => x.weeks !== null).sort((a, b) => a.weeks! - b.weeks! || b.onHand - a.onHand);
}

// ---- Warehouse manager: sales and clients ------------------------------------------------------------------------------
export interface SaleFact { id: ID; at: string; customer: string; kind: string; value: number; paid: number; status: string; termsDays?: number | null }
const isCredit = (s: Pick<SaleFact, 'kind'>) => s.kind === 'Credit';
const inR = (at: string, from: number, to: number) => { const x = ms(at); return x >= from && x < to; };
/** Sales of the period: totals, cash and credit by month, paid and unpaid, how each client pays, clients by frequency. */
export function salesMix(sales: SaleFact[], months: string[], from: number, to: number, monthKey: (at: string) => string = (at) => at.slice(0, 7)) {
  const xs = sales.filter((s) => inR(s.at, from, to));
  const paidOf = (s: SaleFact) => Math.min(s.paid, s.value);
  const cl = new Map<string, { customer: string; purchases: number; total: number; paid: number; unpaid: number; cash: number; credit: number }>();
  for (const s of xs) { const x = cl.get(s.customer) ?? { customer: s.customer, purchases: 0, total: 0, paid: 0, unpaid: 0, cash: 0, credit: 0 }; x.purchases++; x.total += s.value; x.paid += paidOf(s); x.unpaid += Math.max(0, s.value - s.paid); if (isCredit(s)) x.credit++; else x.cash++; cl.set(s.customer, x); }
  const clients = [...cl.values()].map((x) => ({ customer: x.customer, purchases: x.purchases, total: r2(x.total), paid: r2(x.paid), unpaid: r2(x.unpaid), mode: (x.credit && x.cash ? 'both' : x.credit ? 'credit' : 'cash') as 'cash' | 'credit' | 'both' }))
    .sort((a, b) => b.purchases - a.purchases || b.total - a.total || a.customer.localeCompare(b.customer));
  const cash = r2(sum(xs.filter((s) => !isCredit(s)), (s) => s.value)), credit = r2(sum(xs.filter(isCredit), (s) => s.value));
  return {
    total: r2(cash + credit), cash, credit, cashShare: share(cash, cash + credit), purchases: xs.length,
    paid: r2(sum(xs, paidOf)), unpaid: r2(sum(xs, (s) => Math.max(0, s.value - s.paid))),
    byMonth: months.map((month) => { const m = xs.filter((s) => monthKey(s.at) === month); return { month, cash: r2(sum(m.filter((s) => !isCredit(s)), (s) => s.value)), credit: r2(sum(m.filter(isCredit), (s) => s.value)) }; }),
    modes: { cash: clients.filter((c) => c.mode === 'cash').length, credit: clients.filter((c) => c.mode === 'credit').length, both: clients.filter((c) => c.mode === 'both').length },
    clients,
  };
}
/** Client balances over a period: opening + put on credit − payments = closing (USD). Without payment records every paid
 *  amount counts at the sale (payments 0). */
export function clientRoll(sales: SaleFact[], pays: { saleId: ID; at: string; amountUsd: number }[] | undefined, from: number, to: number) {
  const recorded = new Map<ID, number>(); for (const p of pays ?? []) recorded.set(p.saleId, (recorded.get(p.saleId) ?? 0) + p.amountUsd);
  const onCredit = (s: SaleFact) => s.value - Math.max(0, Math.min(s.value, s.paid) - (recorded.get(s.id) ?? 0));
  const ids = new Set(sales.map((s) => s.id));
  const ps = (pays ?? []).filter((p) => ids.has(p.saleId));
  const at = (t: number) => sum(sales.filter((s) => ms(s.at) < t), onCredit) - sum(ps.filter((p) => ms(p.at) < t), (p) => p.amountUsd);
  const opening = r2(at(from));
  const added = r2(sum(sales.filter((s) => inR(s.at, from, to)), onCredit)), paid = r2(sum(ps.filter((p) => inR(p.at, from, to)), (p) => p.amountUsd));
  return { opening, added, paid, closing: r2(opening + added - paid) };
}
export const OWED_AGE = [{ key: 'a30', label: '0 to 30 days', hi: 30 }, { key: 'a60', label: '31 to 60 days', hi: 60 }, { key: 'a90', label: '61 to 90 days', hi: 90 }, { key: 'a90p', label: 'Over 90 days', hi: Infinity }] as const;
/** What clients owe now: by age of the sale, and per client within the agreed credit days or overdue (days late = the
 *  oldest overdue sale's days past its credit days). The same open sales as Sales and Today (metrics.openSales). */
export function owedNow(sales: SaleFact[], now: number) {
  const open = openSales(sales.map((s) => ({ ...s, lines: [{ productId: '', qty: 1, price: s.value }] })) as unknown as Parameters<typeof openSales>[0], now) as unknown as { s: SaleFact; bal: number; age: number; pastDue: number }[];
  const ages = OWED_AGE.map((b, i) => ({ key: b.key, label: b.label, usd: r2(sum(open.filter((o) => o.age <= b.hi && (i === 0 || o.age > OWED_AGE[i - 1].hi)), (o) => o.bal)) }));
  const m = new Map<string, { customer: string; terms: number; within: number; overdue: number; daysLate: number }>();
  for (const o of open) {
    const x = m.get(o.s.customer) ?? { customer: o.s.customer, terms: termsOf(o.s), within: 0, overdue: 0, daysLate: 0 };
    if (o.pastDue > 0) { x.overdue += o.bal; x.daysLate = Math.max(x.daysLate, Math.floor(o.pastDue)); } else x.within += o.bal;
    m.set(o.s.customer, x);
  }
  const clients = [...m.values()].map((x) => ({ ...x, within: r2(x.within), overdue: r2(x.overdue) })).sort((a, b) => b.overdue - a.overdue || b.within - a.within);
  return { total: r2(sum(open, (o) => o.bal)), overdue: r2(sum(open.filter((o) => o.pastDue > 0), (o) => o.bal)), ages, clients };
}
