// V3-87: the stock card of the client's StockControl sheet. A perpetual card per company × warehouse × product: every in
// blends into a running (moving) weighted average cost, every out leaves at it; balance value = cases × average. Months
// run on the calendar (East Africa Time): the beginning balance is the last month's ending balance, and a closed month's ending
// balance is stored (stock_month_balances), so the card starts from it and never changes. One rule for the server and the
// demo, so the stock value, the suggested price, the transfer base and the month profit read the same figures.
import { dateText } from './months';
import { landedCostMap, landingOf, suggestedPrice, type LandingData, type LandingLine } from './landed';
import type { StockMove } from './rules';
import type { ID, MonthProfit, Sale, StockCardBalance, StockCardEntry, StockCardReason, WarehouseExpense } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;
export const cardKey = (entityId: ID, warehouseId: ID, productId: ID) => `${entityId}|${warehouseId}|${productId}`;

// ---- months --------------------------------------------------------------------------------------------------------
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Dates are shown in East Africa Time (types.ts ISODate), so months run on it too. */
const EAT = 3 * 3600_000;
/** 'YYYY-MM' of a moment (EAT). */
export const monthOf = (at: string | number | Date) => new Date(new Date(at).getTime() + EAT).toISOString().slice(0, 7);
/** [start, end) of a month in ms (EAT midnight). */
export function monthRange(month: string): { from: number; to: number } {
  const [y, m] = month.split('-').map(Number);
  return { from: Date.UTC(y, m - 1, 1) - EAT, to: Date.UTC(y, m, 1) - EAT };
}
export const prevMonth = (month: string) => monthOf(monthRange(month).from - 1);
export const nextMonth = (month: string) => monthOf(monthRange(month).to);
/** "Dec 2026" */
export const monthLabel = (month: string) => dateText(`${month}-15T00:00:00Z`, { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Months from `first` to `last`, oldest first. */
export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = []; for (let m = first; m <= last && out.length < 600; m = nextMonth(m)) out.push(m); return out;
}

// ---- month close ---------------------------------------------------------------------------------------------------
export interface MonthClose { warehouseId: ID; month: string; byUserId?: ID | null; at?: string | null }
/** The latest closed month of a warehouse (closing a month closes the months before it). */
export const closedThrough = (closes: Pick<MonthClose, 'warehouseId' | 'month'>[], warehouseId: ID) =>
  closes.filter((c) => c.warehouseId === warehouseId).reduce<string | null>((a, c) => (!a || c.month > a ? c.month : a), null);
export const isClosed = (closes: Pick<MonthClose, 'warehouseId' | 'month'>[], warehouseId: ID, at: string | number) => {
  const t = closedThrough(closes, warehouseId); return !!t && monthOf(at) <= t;
};
/** The 409 text for an entry dated in a closed month, else null. */
export function closedMonthError(closes: Pick<MonthClose, 'warehouseId' | 'month'>[], warehouseId: ID, at: string | number | undefined | null, warehouseName = 'this warehouse'): string | null {
  if (at === undefined || at === null || at === '' || Number.isNaN(new Date(at).getTime())) return null;
  return isClosed(closes, warehouseId, at) ? `${monthLabel(monthOf(at))} is closed at ${warehouseName}. Record the correction in an open month` : null;
}
/** Why `month` may not be closed now, else null. A month is closed after it has ended. */
export function closeMonthError(month: unknown, now = Date.now()): string | null {
  if (typeof month !== 'string' || !MONTH.test(month)) return 'Pick the month (YYYY-MM)';
  if (monthRange(month).to > now) return 'A month can be closed after it has ended';
  return null;
}

// ---- costing -------------------------------------------------------------------------------------------------------
type AckLite = { shipmentId: ID; warehouseId: ID; at: string };
type SaleLite = Pick<Sale, 'ref' | 'lines' | 'currency' | 'at' | 'kind' | 'customer'> & { counterpartyEntityId?: ID | null };
export interface CostData extends LandingData {
  acks?: AckLite[]; sales?: SaleLite[];
  /** a sale amount in USD (approved month rate); USD when missing */ usd?: (amount: number, currency: string, at: string) => number;
}
export interface Costing {
  /** cost per case of an in move from a truck, a transfer or a purchase between our companies; undefined = not known */
  inCost: (m: StockMove) => number | undefined;
  /** the old landing figure (trucks at that warehouse, else the product's average, else list × 1.21): an opening balance */
  fallback: (productId: ID, warehouseId: ID) => number;
  /** the sale behind a 'sold' or 'returned' move: selling price per case (USD), cash or credit, client */
  sale: (m: StockMove) => { kind: Sale['kind']; price: number; customer: string } | undefined;
}
const when = (iso: string) => Date.parse(iso) || 0;
/** What the card needs to cost the moves: truck and transfer landings (landed.ts), sale prices, the opening fallback. */
export function costing(dt: CostData): Costing {
  const land = landingOf(dt);
  const byId = new Map(dt.shipments.map((s) => [s.id, s]));
  const byRef = new Map<string, typeof dt.shipments>();
  for (const s of dt.shipments) { const xs = byRef.get(s.ref); if (xs) xs.push(s); else byRef.set(s.ref, [s]); }
  const ackIdx = new Map<string, ID>();
  for (const a of dt.acks ?? []) { const s = byId.get(a.shipmentId); if (s) ackIdx.set(`${s.ref}|${a.warehouseId}|${when(a.at)}`, s.id); }
  const sales = new Map<string, SaleLite>(); for (const s of dt.sales ?? []) sales.set(s.ref, s);
  const usd = dt.usd ?? ((a: number) => a);
  let old: { all: Map<ID, number>; wh: Map<string, number> } | null = null;
  const fallback = (pid: ID, wid: ID) => { if (!old) { const wh = new Map<string, number>(); old = { all: landedCostMap(dt, wh), wh }; } return old.wh.get(`${wid}|${pid}`) ?? old.all.get(pid) ?? 0; };
  const lineOf = (s: SaleLite, pid: ID) => s.lines.find((l) => l.productId === pid);
  const shipmentOf = (m: StockMove) => {
    const hit = ackIdx.get(`${m.ref}|${m.warehouseId}|${when(m.at)}`); if (hit) return byId.get(hit);
    const xs = byRef.get(m.ref) ?? []; // no receipt record: a truck of that reference that brought the product here
    return xs.find((s) => s.warehouseId === m.warehouseId && s.legs[0]?.lines.some((l) => l.productId === m.productId)) ?? xs.find((s) => s.legs[0]?.lines.some((l) => l.productId === m.productId));
  };
  return {
    fallback,
    inCost(m) {
      if (m.kind === 'received' || m.kind === 'transferIn') {
        const sh = shipmentOf(m);
        const x: LandingLine | undefined = sh ? land(sh).get(m.productId) : undefined;
        if (x && x.perCase > 0) return x.perCase;
        const s = m.kind === 'transferIn' ? sales.get(m.ref) : undefined; // bought from one of our companies (intercompany sale)
        const l = s && lineOf(s, m.productId);
        if (s && l) return usd(l.price, s.currency, s.at);
      }
      return undefined;
    },
    sale(m) {
      const s = sales.get(m.ref); const l = s && lineOf(s, m.productId);
      return s && l ? { kind: s.kind, price: usd(l.price, s.currency, s.at), customer: s.customer } : undefined;
    },
  };
}

// ---- the card ------------------------------------------------------------------------------------------------------
export interface Bal { qty: number; value: number }
export interface CardTotals {
  entityId: ID; warehouseId: ID; productId: ID;
  begin: Bal; end: Bal; inQty: number; inValue: number; outQty: number; outValue: number;
  /** cost of goods sold (sales out at average), damaged out, gross sales (net of returns) and returned cases */
  cogs: number; damaged: number; damagedQty: number; sales: number; soldQty: number; returnedQty: number;
  /** average when the balance is empty (last known), and whether a truck or transfer ever costed it here */
  lastAvg: number | null; known: boolean;
  rows?: StockCardEntry[];
}
export type Starts = Map<ID, { after: number; bal: Map<string, Bal & { avg?: number }> }>;
export interface CardOpts {
  /** window [from, to): before it = the beginning balance, after it = ignored */ from?: number; to?: number;
  /** keep the rows of these keys (the sheet's lines) */ rows?: (key: string) => boolean;
  /** per warehouse: the closed month's end and its balances; moves before it are skipped */ starts?: Starts;
  /** only these keys */ keys?: (m: Pick<StockMove, 'entityId' | 'warehouseId' | 'productId'>) => boolean;
}
const IN = new Set(['received', 'transferIn', 'returned']);
export const REASON: Record<string, StockCardReason> = { received: 'Purchase', sold: 'Sales', damaged: 'Damaged', transferOut: 'Transfer (out)', transferIn: 'Transfer (in)', returned: 'Return', adjustment: 'Adjusting entries' };
export const reasonOf = (m: Pick<StockMove, 'kind' | 'ref' | 'qty'>): StockCardReason => (m.kind === 'adjustment' && m.ref === 'Opening balance' ? 'Opening' : REASON[m.kind] ?? 'Adjusting entries');
const avgOf = (b: Bal, last: number | null) => (b.qty > 0 ? b.value / b.qty : last);
const blank = (e: ID, w: ID, p: ID): CardTotals => ({ entityId: e, warehouseId: w, productId: p, begin: { qty: 0, value: 0 }, end: { qty: 0, value: 0 }, inQty: 0, inValue: 0, outQty: 0, outValue: 0, cogs: 0, damaged: 0, damagedQty: 0, sales: 0, soldQty: 0, returnedQty: 0, lastAvg: null, known: false });

/** Runs every move in date order. Ins: a truck or transfer at its landing, a return at the cost it left at, a count up
 *  at the average (or the old landing when nothing is held: an opening balance). Outs at the average, except cases
 *  damaged on a receipt: they leave at that truck's landing (damaged goods stay in the landing, decision 2). */
export function stockCards(moves: StockMove[], c: Costing, o: CardOpts = {}): Map<string, CardTotals> {
  const from = o.from ?? -Infinity, to = o.to ?? Infinity;
  const out = new Map<string, CardTotals>();
  const get = (m: Pick<StockMove, 'entityId' | 'warehouseId' | 'productId'>) => {
    const k = cardKey(m.entityId, m.warehouseId, m.productId); let r = out.get(k);
    if (!r) { r = blank(m.entityId, m.warehouseId, m.productId); out.set(k, r); if (o.rows?.(k)) r.rows = []; }
    return r;
  };
  for (const [wid, s] of o.starts ?? []) for (const [k, b] of s.bal) {
    const [e, , p] = k.split('|'); if (o.keys && !o.keys({ entityId: e, warehouseId: wid, productId: p })) continue;
    const r = get({ entityId: e, warehouseId: wid, productId: p }); r.end = { qty: b.qty, value: b.value }; r.lastAvg = b.avg ?? avgOf(b, null); r.known = true;
  }
  const xs = moves.filter((m) => (!o.keys || o.keys(m)) && Date.parse(m.at) < to && !(Date.parse(m.at) < (o.starts?.get(m.warehouseId)?.after ?? -Infinity)))
    .map((m, i) => ({ m, t: Date.parse(m.at), i }))
    // same time: ins before outs (a receipt's good cases before its damaged ones), then the order recorded
    .sort((a, b) => a.t - b.t || (isIn(a.m) === isIn(b.m) ? a.i - b.i : isIn(a.m) ? -1 : 1));
  const outCost = new Map<string, number>(); // sale ref|key → cost per case it left at (returns come back at it)
  const recv = new Map<string, number>(); // receipt ref|key|time → landing per case (damaged on that receipt leave at it)
  let began = false;
  const begin = (t: number) => { if (!began && t >= from) { began = true; for (const r of out.values()) r.begin = { ...r.end }; } };
  for (const { m, t } of xs) {
    begin(t);
    const r = get(m);
    const k = cardKey(m.entityId, m.warehouseId, m.productId);
    const avg = avgOf(r.end, r.lastAvg);
    const inWin = t >= from;
    const into = isIn(m);
    const qty = Math.abs(m.qty);
    let cost: number;
    if (into) {
      const known = m.kind === 'returned' ? outCost.get(`${m.ref}|${k}`) : c.inCost(m);
      cost = (m as { cost?: number }).cost ?? known ?? (m.kind === 'adjustment' && avg !== null && r.end.qty > 0 ? avg : m.kind === 'returned' && avg !== null ? avg : c.fallback(m.productId, m.warehouseId));
      if (known !== undefined && m.kind !== 'returned' && m.kind !== 'adjustment') r.known = true;
      if (m.kind === 'received' || m.kind === 'transferIn') recv.set(`${m.ref}|${k}|${t}`, cost);
      if (r.end.qty <= 0) r.end = { qty: r.end.qty + qty, value: (r.end.qty + qty) * cost }; // nothing held (or oversold): the in sets the average
      else r.end = { qty: r.end.qty + qty, value: r.end.value + qty * cost };
      if (inWin) { r.inQty += qty; r.inValue += qty * cost; if (m.kind === 'returned') r.returnedQty += qty; }
    } else {
      cost = (m as { cost?: number }).cost ?? (m.kind === 'damaged' ? recv.get(`${m.ref}|${k}|${t}`) : undefined) ?? avg ?? c.fallback(m.productId, m.warehouseId);
      const left = r.end.qty - qty;
      r.end = { qty: left, value: left === 0 ? 0 : r.end.value - qty * cost };
      if (m.kind === 'sold') outCost.set(`${m.ref}|${k}`, cost);
      if (inWin) {
        r.outQty += qty; r.outValue += qty * cost;
        if (m.kind === 'sold') { r.cogs += qty * cost; r.soldQty += qty; }
        if (m.kind === 'damaged') { r.damaged += qty * cost; r.damagedQty += qty; }
      }
    }
    r.lastAvg = avgOf(r.end, cost);
    const s = inWin && (m.kind === 'sold' || m.kind === 'returned') ? c.sale(m) : undefined;
    if (s) r.sales += (m.kind === 'sold' ? 1 : -1) * qty * s.price;
    if (inWin && r.rows) {
      const a = avgOf(r.end, r.lastAvg);
      r.rows.push({ at: m.at, reason: reasonOf(m), ref: m.ref, note: m.note ?? null,
        inQty: into ? qty : null, inCost: into ? r2(cost) : null, inAmount: into ? r2(qty * cost) : null,
        outQty: into ? null : qty, outCost: into ? null : r2(cost), outAmount: into ? null : r2(qty * cost),
        qty: r.end.qty, avg: a === null ? null : r2(a), value: r2(r.end.value),
        ...(s ? { sale: { kind: s.kind, price: r2(s.price), value: r2((m.kind === 'sold' ? 1 : -1) * qty * s.price), customer: s.customer } } : {}) });
    }
  }
  begin(Infinity);
  return out;
}
function isIn(m: Pick<StockMove, 'kind' | 'qty'>) { return IN.has(m.kind) || (m.kind === 'adjustment' && m.qty > 0); }

/** A balance for the screens: cases, average and value (2 decimals); null figures when hidden. */
export function balanceOut(b: Bal, lastAvg: number | null, figures: boolean): StockCardBalance {
  const a = avgOf(b, lastAvg);
  return { qty: b.qty, avg: figures && a !== null ? r2(a) : null, value: figures ? r2(b.value) : null };
}
/** The average per case of each key now (for stock rows, the suggested price and the transfer base). */
export function averages(cards: Map<string, CardTotals>): Map<string, { avg: number | null; known: boolean }> {
  return new Map([...cards].map(([k, r]) => [k, { avg: avgOf(r.end, r.lastAvg), known: r.known }]));
}
/** Closing balances of a warehouse at the end of `month` (the snapshot stored when it is closed). */
export function monthEndBalances(cards: Map<string, CardTotals>, warehouseId: ID) {
  return [...cards.values()].filter((r) => r.warehouseId === warehouseId).map((r) => ({ entityId: r.entityId, warehouseId, productId: r.productId, qty: r.end.qty, avg: avgOf(r.end, r.lastAvg) ?? 0, value: r2(r.end.value) }));
}
/** Per warehouse: the latest closed month before `before` (a month string, or none = all) as the start of the replay. */
export function startsFrom(closes: Pick<MonthClose, 'warehouseId' | 'month'>[], balances: { entityId: ID; warehouseId: ID; productId: ID; month: string; qty: number; avg: number; value: number }[], before?: string): Starts {
  const s: Starts = new Map();
  const whs = new Set(closes.map((c) => c.warehouseId));
  for (const w of whs) {
    const ms = closes.filter((c) => c.warehouseId === w && (!before || c.month < before)).map((c) => c.month).sort();
    const last = ms.at(-1); if (!last) continue;
    s.set(w, { after: monthRange(last).to, bal: new Map(balances.filter((b) => b.warehouseId === w && b.month === last).map((b) => [cardKey(b.entityId, w, b.productId), { qty: b.qty, value: b.value, avg: b.avg }])) });
  }
  return s;
}

/** The stock rows' cost per case now: the running average of that company × warehouse × product (a product never held
 *  there: the old landing figure, `landingEstimated`), and the suggested price = average ÷ (1 − target margin). Server and demo. */
export function stockValuation(dt: CostData & { targetMargin?: number }, moves: StockMove[], starts?: Starts) {
  const c = costing(dt); const av = averages(stockCards(moves, c, { starts }));
  const of = (pid: ID, wid: ID, eid?: ID) => { const x = eid ? av.get(cardKey(eid, wid, pid)) : undefined; return x?.avg ?? c.fallback(pid, wid); };
  return {
    of, costing: c,
    suggest: <R extends { landedCostPerCase: number; entityId: ID; warehouseId: ID; productId: ID }>(r: R) => ({ ...r, landingEstimated: !av.get(cardKey(r.entityId, r.warehouseId, r.productId))?.known, suggestedPrice: suggestedPrice(r.landedCostPerCase, dt.targetMargin) }),
  };
}

// ---- month profit (the Expenses and Profit sheets) -----------------------------------------------------------------
/** Gross sales (net of returns) − cost of goods sold = gross profit; − expenses (damaged on the card + the warehouse's
 *  expenses of the month, its "Damaged goods" rows left out so they count once) = net profit. USD. */
export function monthProfit(warehouseId: ID, month: string, cards: CardTotals[], expenses: { warehouseId: ID; date: string; category: string; amountUsd: number }[]): MonthProfit {
  const mine = cards.filter((r) => r.warehouseId === warehouseId);
  const sum = (f: (r: CardTotals) => number) => r2(mine.reduce((a, r) => a + f(r), 0));
  const grossSales = sum((r) => r.sales), cogs = sum((r) => r.cogs), damaged = sum((r) => r.damaged);
  const by = new Map<string, number>();
  for (const e of expenses) if (e.warehouseId === warehouseId && e.date.startsWith(month) && e.category !== 'Damaged goods') by.set(e.category, (by.get(e.category) ?? 0) + e.amountUsd);
  const lines = [{ category: 'Damaged goods', total: damaged }, ...[...by].map(([category, total]) => ({ category, total: r2(total) }))].filter((x) => x.total !== 0);
  const totalExpenses = r2(lines.reduce((a, x) => a + x.total, 0));
  return { warehouseId, month, grossSales, cogs, grossProfit: r2(grossSales - cogs), damaged, expenses: lines, totalExpenses, netProfit: r2(grossSales - cogs - totalExpenses) };
}
/** The total of several warehouses' month profit (directors). */
export function profitTotal(rows: MonthProfit[], month: string): MonthProfit {
  const s = (f: (r: MonthProfit) => number) => r2(rows.reduce((a, r) => a + f(r), 0));
  const by = new Map<string, number>(); for (const r of rows) for (const e of r.expenses) by.set(e.category, (by.get(e.category) ?? 0) + e.total);
  return { warehouseId: '', month, grossSales: s((r) => r.grossSales), cogs: s((r) => r.cogs), grossProfit: s((r) => r.grossProfit), damaged: s((r) => r.damaged), expenses: [...by].map(([category, total]) => ({ category, total: r2(total) })), totalExpenses: s((r) => r.totalExpenses), netProfit: s((r) => r.netProfit) };
}

// ---- export in the sheet's columns ---------------------------------------------------------------------------------
export const CARD_HEADER = ['Date', 'Item', 'Description', 'Reason', 'In', 'Land price', 'Amount', 'Out', 'Price', 'Amount', 'Qty', 'Average cost', 'Value', 'Credit / Cash', 'Selling price', 'Sales value'];
type P = { sku?: string; name: string };
/** V3-90 (R-2): a balance of 0 cases has no average or value to show (docs/LANGUAGE.md: empty shows -). */
export const balanceFigures = (b: { qty: number; avg: number | null; value: number | null }) => (b.qty === 0 ? { avg: null, value: null } : { avg: b.avg, value: b.value });
/** One product's card as sheet rows: Beginning balance, the moves, Ending balance; figures blank when hidden. */
export function cardSheetRows(p: P, month: string, begin: StockCardBalance, rows: StockCardEntry[], end: StockCardBalance): (string | number)[][] {
  const d = (iso: string) => new Date(Date.parse(iso) + EAT).toISOString().slice(0, 10), n = (v: number | null | undefined) => (v === null || v === undefined ? '' : v);
  const first = `${month}-01`, last = new Date(monthRange(month).to + EAT - 1).toISOString().slice(0, 10);
  const F = balanceFigures;
  return [
    [first, p.sku ?? '', p.name, 'Beginning balance', '', '', '', '', '', '', begin.qty, n(F(begin).avg), n(F(begin).value), '', '', ''],
    ...rows.map((r) => [d(r.at), p.sku ?? '', p.name, r.reason, n(r.inQty), n(r.inCost), n(r.inAmount), n(r.outQty), n(r.outCost), n(r.outAmount), r.qty, n(F(r).avg), n(F(r).value), r.sale?.kind ?? '', n(r.sale?.price), n(r.sale?.value)]),
    [last, p.sku ?? '', p.name, 'Ending balance', '', '', '', '', '', '', end.qty, n(F(end).avg), n(F(end).value), '', '', ''],
  ];
}
/** The month summary as the sheet's Expenses and Profit sheets. */
export function profitSheetRows(x: MonthProfit): (string | number)[][] {
  return [['Gross sales', x.grossSales], ['Cost of goods sold', x.cogs], ['Gross profit', x.grossProfit], ...x.expenses.map((e) => [e.category, e.total]), ['Total expenses', x.totalExpenses], ['Net profit', x.netProfit]];
}
