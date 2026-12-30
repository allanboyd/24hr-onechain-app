// Warehouse and money data (docs/14-warehouse-money.md, workstream B): constants, validators, access rules and pure
// calculations shared by the NestJS server, the in-browser mock (lazy chunk mock/money.ts) and the screens.
// Kept out of rules.ts / access.ts so the apps' entry chunks don't grow: only the screens and the mock's lazy module import it.
import { DEFAULT_SPLIT, landedCostMap, landingOf, type LandingData, type LandingLine } from './landed';
import { warehouseName } from './names';
import type {
  AckLine, Acknowledgement, AppConfig, Currency, FeeFlag, FeeStatus, ID, ReexportOrder, Role, SellingPrice, Shipment, StockAdjustKind,
  StockAdjustment, CostSheetInput, TransportDeduction, TransportFeeRow, TripPayManyInput, TripCost, TripPayment, WarehouseExpense, WarehouseExpenseCategory, WarehouseExpenseInput, WarehouseStockRow,
} from './types';
import type { StockMove } from './rules';
import { fxFor, truckLimits } from './rules';
import { loadsAtWarehouse } from './access'; // V3-93
import type { BankAccount, BankAccountInput, TripPayInfo, CashEntry, CashOpeningInput, CashTransferInput, FxRate, Loading, Plan, PurchaseOrder, SupplierEntry, SupplierEntryInput } from './types';

const DAY = 864e5;
const r2 = (x: number) => Math.round(x * 100) / 100;
const has = (u: { roles: Role[] }, ...roles: Role[]) => u.roles.some((r) => roles.includes(r));
const isDirector = (u: { roles: Role[] }) => has(u, 'director', 'admin');

// ---- Lists (to confirm with the client) --------------------------------------------------------------------------
/** B-01 categories from the roles document §9 (+ Other). */
export const WAREHOUSE_EXPENSE_CATEGORIES: WarehouseExpenseCategory[] = ['Offloading', 'Storage', 'Salary', 'Rent', 'Utilities', 'Damaged goods', /** V3-87: the client sheet */ 'Distribution cost', 'Miscellaneous', 'Other'];
/** B-08 shortage / damage reasons (plan 11 Q12, to confirm). */
export const ACK_REASONS = ['Breakage in transit', 'Poor stacking', 'Theft/pilferage', 'Leakage', 'Border inspection', 'Short-loaded at supplier', 'Other'] as const;
export type AckReason = typeof ACK_REASONS[number];
/** B-02 adjustment kinds: label shown to the receiver and the reason stored on the stock move. */
export const ADJUST_KINDS: { kind: StockAdjustKind; label: string; reason: string; sign: 1 | -1 | 0 }[] = [
  { kind: 'count', label: 'Stock count', reason: 'Count difference', sign: 0 },
  { kind: 'damaged', label: 'Damaged write-off', reason: 'Damaged write-off', sign: -1 },
  { kind: 'moved-out', label: 'Moved out (not a sale or goods transfer)', reason: 'Moved out', sign: -1 },
  { kind: 'found', label: 'Extra stock found', reason: 'Found', sign: 1 },
];
export const CURRENCIES: Currency[] = ['USD', 'KES', 'UGX', 'TZS', 'RWF'];
/** The transfer used when an older phone sends no destination: Gisenyi → Juba. */
export const REEXPORT_ROUTE = 'r-kgl-juba';

// ---- Access (roles document §7; docs/14 §2) ---------------------------------------------------------------------
type U = { roles: Role[]; warehouseIds: ID[] };
/** Warehouse expenses and inventory of `wh`: directors all; receivers their own warehouses ("Own"). */
export const seesWarehouse = (u: U, wh: ID) => isDirector(u) || (has(u, 'receiver') && u.warehouseIds.includes(wh));
/** Record an expense / a stock count at `wh`: the warehouse's receiver; directors (Full). */
export const canRecordWarehouse = (u: U, wh: ID) => seesWarehouse(u, wh);
/** V3-85: the cases held at a warehouse, read to raise a goods transfer: its people, directors, the transport manager (any warehouse). */
export const readsTransferStock = (u: U, wh: ID) => seesWarehouse(u, wh) || has(u, 'truck_planner');
/** Change or delete an expense: directors, or the person who recorded it (own warehouse). */
export const canEditExpense = (u: U & { id?: ID }, e: Pick<WarehouseExpense, 'warehouseId' | 'byUserId'> & { ackId?: ID | null }) => isDirector(u) || (!e.ackId && seesWarehouse(u, e.warehouseId) && !!u.id && e.byUserId === u.id); // V3-68: the expense from a receipt, directors only
/** Raise / cancel a goods transfer from `wh`: directors and the administrator (V3-21), the transport manager (any
 *  warehouse of her companies, V3-85), the warehouse managers and reexport users of that warehouse. */
export const canRaiseReexport = (u: U, wh: ID) => isDirector(u) || has(u, 'truck_planner') || (has(u, 'reexport', 'receiver') && u.warehouseIds.includes(wh));
/** V3-85: load a goods transfer leaving `wh`: the people who raise it, and the loaders of that warehouse (load only). */
export const canLoadReexport = (u: U, wh: ID) => canRaiseReexport(u, wh) || loadsAtWarehouse({ ...u, loadingPointIds: [] }, wh); // V3-93: the same rule as the warehouse queue
/** V3-85: the landing figures of a transfer (base, transfer costs, landing per case): directors, admin, the transport manager. */
export const seesTransferLanding = (u: { roles: Role[] }) => isDirector(u) || has(u, 'truck_planner');
/** V3-85: why a truck may not take a goods transfer of `cases`: on a trip, or over its cases limit (its own, else Settings). */
export function transferTruckError(truck: { reg: string; minCases?: number | null; maxCases?: number | null }, cases: number, onTrip: boolean | 'queued', limits?: Partial<Pick<import('./types').MoneySettings, 'maxTruckCases' | 'minTruckCases'>>): string | undefined {
  if (onTrip === 'queued') return `${truck.reg} is already in a waiting list. Pick another truck`; // V3-88: a PO queue or another transfer
  if (onTrip) return `${truck.reg} is on a trip. Pick another truck`;
  const { max } = truckLimits(truck, limits);
  if (max > 0 && cases > max) return `${truck.reg} takes ${max.toLocaleString('en-US')} cases at most. This transfer has ${cases.toLocaleString('en-US')}`;
}
/** V3-85 (answered 21 Dec): warehouse managers see the landing figures of a transfer from or to their own warehouse (for
 *  information; never the trip cost lines). The one switch: false = directors and the transport manager only. */
export const MANAGERS_SEE_TRANSFER_LANDING = true;
/** What a person sees of a transfer's landing between `fromWarehouseId` and `toWarehouseId`: 'full' (base, transfer costs per
 *  case, landing per case) or 'none'. Trip cost lines stay with directors and the officer. */
export function transferFigures(u: U, fromWarehouseId: ID, toWarehouseId: ID): 'full' | 'none' {
  if (seesTransferLanding(u)) return 'full';
  return MANAGERS_SEE_TRANSFER_LANDING && has(u, 'receiver') && (u.warehouseIds.includes(fromWarehouseId) || u.warehouseIds.includes(toWarehouseId)) ? 'full' : 'none';
}
/** V3-85: the new prices on a transfer: everyone who sees the transfer except loaders and drivers. */
export const seesTransferPrices = (u: { roles: Role[] }) => u.roles.some((r) => r !== 'loader' && r !== 'driver');
/** A transfer without its new prices (loaders, drivers). */
export const withoutTransferPrices = <T extends { lines: { price?: number | null; priceById?: ID | null }[] }>(o: T): T => ({ ...o, lines: o.lines.map(({ price: _p, priceById: _b, ...l }) => l) });
/** V3-85: every product of a new transfer needs its new price at the receiving warehouse (USD, above zero). */
export function transferPriceError(lines: { price?: unknown }[] | undefined, where: string): string | undefined {
  if (!Array.isArray(lines)) return;
  if (lines.some((l) => !(typeof l?.price === 'number' && Number.isFinite(l.price) && l.price > 0 && l.price < 1e6))) return `Enter the new price at ${where} for each product`;
}

// V3-21: the roads between warehouses live in warehouse-routes.ts (small, so the apps' entry chunks don't grow)
export * from './warehouse-routes';
/** Who sees a re-export order: directors, Testfie (follow-up, Q3 to confirm), Asie (from her warehouse), Yonas (to his). */
export const seesReexport = (u: U, o: Pick<ReexportOrder, 'fromWarehouseId' | 'toWarehouseId'>) =>
  isDirector(u) || has(u, 'truck_planner', 'fleet', 'operations') || (has(u, 'receiver', 'reexport') && (u.warehouseIds.includes(o.fromWarehouseId) || u.warehouseIds.includes(o.toWarehouseId)))
  || (has(u, 'loader') && u.warehouseIds.includes(o.fromWarehouseId)); // V3-85: the loaders of the sending warehouse
/** Selling prices and the combined performance report: directors only (§7, until someone else is named — Q6). */
export const canSetSellingPrice = (u: { roles: Role[]; warehouseIds?: ID[] }, warehouseId?: ID | null) =>
  isDirector(u) || (!!warehouseId && has(u as U, 'receiver') && !!u.warehouseIds?.includes(warehouseId)); // V3-75: a warehouse manager, own warehouse only
/** V3-75: why a price may not be set (null = may). */
export const sellingPriceAccessError = (u: { roles: Role[]; warehouseIds?: ID[] }, warehouseId?: ID | null) =>
  canSetSellingPrice(u, warehouseId) ? null : isDirector(u) ? null : has(u as U, 'receiver') ? 'You set prices for your own warehouse only' : 'Selling prices are set by the directors';
/** Transport fees: Testfie and the directors see them; payments are recorded / approved by the directors. */
export const seesTransportFees = (u: { roles: Role[] }) => isDirector(u) || has(u, 'truck_planner', 'fleet', 'operations', 'accounts');

// ---- Validation --------------------------------------------------------------------------------------------------
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** Problems with an expense form (empty = can be saved). `now` bounds the date (no future expenses beyond tomorrow). */
export function validateExpense(e: Partial<WarehouseExpenseInput>, ctx: { warehouseIds: ID[]; now?: number }): string[] {
  const out: string[] = [];
  if (!ctx.warehouseIds.includes(e.warehouseId as ID)) out.push('Pick the warehouse');
  if (!WAREHOUSE_EXPENSE_CATEGORIES.includes(e.category as WarehouseExpenseCategory)) out.push('Pick the category');
  if (e.category === 'Other' && !text(e.detail)) out.push('Say what the expense was');
  if (e.detail !== undefined && e.detail !== null && (typeof e.detail !== 'string' || e.detail.length > 80)) out.push('What it was: text, 80 characters at most');
  if (!(typeof e.amount === 'number' && Number.isFinite(e.amount) && e.amount > 0 && e.amount < 1e10)) out.push('Enter the amount (above zero)');
  if (e.taxRate !== undefined && e.taxRate !== null && !(typeof e.taxRate === 'number' && Number.isFinite(e.taxRate) && e.taxRate >= 0 && e.taxRate <= 100)) out.push('Tax must be between 0 and 100%'); // V3-68
  if (e.currency === undefined || e.currency === null) out.push('Choose the currency');
  else if (!CURRENCIES.includes(e.currency)) out.push('Unknown currency');
  if (typeof e.date !== 'string' || !DATE.test(e.date) || Number.isNaN(Date.parse(e.date))) out.push('Enter the date (YYYY-MM-DD)');
  else if (Date.parse(e.date) > (ctx.now ?? Date.now()) + DAY) out.push('The date cannot be in the future');
  else if (Date.parse(e.date) < (ctx.now ?? Date.now()) - 400 * DAY) out.push('The date is more than a year ago');
  if (e.receiptUrl !== undefined && e.receiptUrl !== null && (typeof e.receiptUrl !== 'string' || e.receiptUrl.length > 400_000)) out.push('The receipt photo is too large');
  for (const k of ['reference', 'note', 'receiptFileId', 'receiptName'] as const) { const v = e[k]; if (v !== undefined && v !== null && (typeof v !== 'string' || v.length > (k === 'note' ? 1000 : 200))) out.push(`${k === 'receiptFileId' || k === 'receiptName' ? 'Receipt' : k[0].toUpperCase() + k.slice(1)} must be text (${k === 'note' ? '1,000' : '200'} characters at most)`); }
  return out;
}
export function validateAdjust(a: { kind?: unknown; qty?: unknown; counted?: unknown; note?: unknown }): string[] {
  const out: string[] = [];
  if (!ADJUST_KINDS.some((k) => k.kind === a.kind)) out.push('Pick what happened: count, damaged, moved out or found');
  if (a.kind === 'count') { if (!(Number.isInteger(a.counted) && (a.counted as number) >= 0 && (a.counted as number) < 1e7)) out.push('Enter the number of cases counted (whole number ≥ 0)'); }
  else if (!(Number.isInteger(a.qty) && (a.qty as number) > 0 && (a.qty as number) < 1e7)) out.push('Enter the number of cases (whole number above zero)');
  if (a.note !== undefined && a.note !== null && (typeof a.note !== 'string' || a.note.length > 500)) out.push('Note must be text (500 characters at most)');
  if ((a.kind === 'moved-out' || a.kind === 'damaged') && !text(a.note)) out.push(a.kind === 'moved-out' ? 'Say where the goods went' : 'Say what was damaged and how');
  return out;
}
/** An acknowledgement line's reason: optional, but if given it must be one of the list. */
export const validAckReason = (r: unknown) => r === undefined || r === null || r === '' || (ACK_REASONS as readonly string[]).includes(r as string);

// ---- Stock adjustments ----------------------------------------------------------------------------------------------
/** The stock move a recorded adjustment becomes (count → the difference to what is held). */
export function adjustmentMove(a: { kind: StockAdjustKind; qty?: number; counted?: number; note?: string }, held: number): { kind: StockMove['kind']; qty: number; reason: string; effect: number } {
  const def = ADJUST_KINDS.find((k) => k.kind === a.kind)!;
  if (a.kind === 'count') { const diff = (a.counted ?? 0) - held; return { kind: 'adjustment', qty: diff, reason: def.reason, effect: diff }; }
  if (a.kind === 'damaged') return { kind: 'damaged', qty: a.qty!, reason: def.reason, effect: -a.qty! };
  if (a.kind === 'moved-out') return { kind: 'adjustment', qty: -a.qty!, reason: def.reason, effect: -a.qty! };
  return { kind: 'adjustment', qty: a.qty!, reason: def.reason, effect: a.qty! };
}
const kindOfReason = (reason?: string | null): StockAdjustKind | null => ADJUST_KINDS.find((k) => k.reason === reason)?.kind ?? null;
/** Recorded adjustments (moves with an adjustment reason), newest first. */
export function adjustmentsOf(moves: StockMove[]): StockAdjustment[] {
  return moves.filter((m) => kindOfReason(m.reason)).map((m) => {
    const kind = kindOfReason(m.reason)!;
    return { entityId: m.entityId, warehouseId: m.warehouseId, productId: m.productId, kind, qty: m.kind === 'damaged' ? -m.qty : m.qty, reason: m.reason!, note: m.note ?? null, at: m.at, byUserId: m.byUserId ?? null, ref: m.ref };
  }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
/** B-02: per company × warehouse × product — received, damaged, short, moved out, re-exported / sent on, sold, adjusted,
 *  held — over [from, to) (opening = everything before `from`). Quantities only. */
export function warehouseStock(moves: StockMove[], acks: Pick<Acknowledgement, 'warehouseId' | 'entityId' | 'at' | 'lines'>[], f: { warehouseIds?: ID[] | null; from?: number; to?: number } = {}): WarehouseStockRow[] {
  const from = f.from ?? 0, to = f.to ?? Infinity;
  const rows = new Map<string, WarehouseStockRow>();
  const inWh = (w: ID) => !f.warehouseIds || f.warehouseIds.includes(w);
  const get = (e: ID, w: ID, p: ID) => {
    const k = `${e}|${w}|${p}`;
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { entityId: e, warehouseId: w, productId: p, opening: 0, received: 0, transfersIn: 0, damaged: 0, short: 0, movedOut: 0, transfersOut: 0, sold: 0, adjusted: 0, held: 0, lastCountAt: null }));
    return r;
  };
  for (const m of moves) {
    if (!inWh(m.warehouseId)) continue;
    const at = Date.parse(m.at); if (at >= to) continue;
    const r = get(m.entityId, m.warehouseId, m.productId);
    const sign = m.kind === 'received' || m.kind === 'transferIn' || m.kind === 'adjustment' || m.kind === 'returned' ? 1 : -1;
    if (m.reason === 'Count difference' && (!r.lastCountAt || at > Date.parse(r.lastCountAt))) r.lastCountAt = m.at;
    if (at < from) { r.opening += sign * m.qty; continue; }
    if (m.kind === 'received') r.received += m.qty;
    else if (m.kind === 'returned') r.returned = (r.returned ?? 0) + m.qty; // V3-87
    else if (m.kind === 'transferIn') r.transfersIn += m.qty;
    else if (m.kind === 'damaged') r.damaged += m.qty;
    else if (m.kind === 'transferOut') r.transfersOut += m.qty;
    else if (m.kind === 'sold') r.sold += m.qty;
    else if (m.reason === 'Moved out') r.movedOut += -m.qty;
    else r.adjusted += m.qty;
  }
  for (const a of acks) {
    if (!inWh(a.warehouseId)) continue;
    const at = Date.parse(a.at); if (at < from || at >= to) continue;
    for (const l of a.lines) { const s = l.expected - l.received; if (s > 0) get(a.entityId, a.warehouseId, l.productId).short += s; }
  }
  for (const r of rows.values()) r.held = r.opening + r.received + r.transfersIn - r.damaged - r.transfersOut - r.sold - r.movedOut + r.adjusted + (r.returned ?? 0);
  return [...rows.values()];
}

// ---- Expenses -------------------------------------------------------------------------------------------------------
/** Monthly totals (USD) per category and warehouse — the expense screens' summary and stacked columns. */
export function expenseSummary(rows: Pick<WarehouseExpense, 'date' | 'category' | 'amountUsd' | 'warehouseId' | 'detail'>[]) {
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const byMonth = months.map((m) => {
    const xs = rows.filter((r) => r.date.startsWith(m));
    const byCategory = Object.fromEntries(WAREHOUSE_EXPENSE_CATEGORIES.map((c) => [c, r2(xs.filter((x) => x.category === c).reduce((a, x) => a + x.amountUsd, 0))])) as Record<WarehouseExpenseCategory, number>;
    return { month: m, total: r2(xs.reduce((a, x) => a + x.amountUsd, 0)), byCategory };
  });
  const byCategory = WAREHOUSE_EXPENSE_CATEGORIES.map((c) => ({ category: c, total: r2(rows.filter((x) => x.category === c).reduce((a, x) => a + x.amountUsd, 0)) })).filter((x) => x.total > 0);
  const warehouses = [...new Set(rows.map((r) => r.warehouseId))];
  const byWarehouse = warehouses.map((w) => ({ warehouseId: w, total: r2(rows.filter((x) => x.warehouseId === w).reduce((a, x) => a + x.amountUsd, 0)) }));
  // what is inside Other (V3-22), largest first; spelling differences in capitals count as one
  const seen = new Map<string, { detail: string; total: number }>();
  for (const x of rows) if (x.category === 'Other') { const d = text(x.detail) || 'Not described', k = d.toLowerCase(), o = seen.get(k) ?? { detail: d, total: 0 }; o.total = r2(o.total + x.amountUsd); seen.set(k, o); }
  const other = [...seen.values()].sort((a, b) => b.total - a.total);
  return { months, byMonth, byCategory, other, byWarehouse, total: r2(rows.reduce((a, x) => a + x.amountUsd, 0)), count: rows.length };
}
export const filterExpenses = <T extends Pick<WarehouseExpense, 'warehouseId' | 'date' | 'category'>>(rows: T[], f: { warehouseId?: ID; from?: string; to?: string; category?: string }) =>
  rows.filter((r) => (!f.warehouseId || r.warehouseId === f.warehouseId) && (!f.from || r.date >= f.from.slice(0, 10)) && (!f.to || r.date <= f.to.slice(0, 10)) && (!f.category || r.category === f.category))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

// ---- Re-exports -------------------------------------------------------------------------------------------------------
/** "ASIE-RX-2026-0001": the receiving company's first word, RX, year, running number. */
export function nextReexportRef(existing: string[], companyName: string, year: number): string {
  const prefix = `${(companyName.split(/\s+/)[0] || 'RX').toUpperCase().replace(/[^A-Z0-9]/g, '')}-RX-${year}-`;
  const n = existing.filter((r) => r.startsWith(prefix)).map((r) => Number(r.slice(prefix.length)) || 0);
  return `${prefix}${String(Math.max(0, ...n) + 1).padStart(4, '0')}`;
}
/** Order status from its shipment: Loaded → In transit (dispatched) → Delivered (acknowledged). */
export function reexportStatus(o: Pick<ReexportOrder, 'status'>, sh?: Pick<Shipment, 'status' | 'legs'> | null): ReexportOrder['status'] {
  if (o.status === 'Open' || o.status === 'Cancelled' || !sh) return o.status;
  if (sh.status === 'Acknowledged') return 'Delivered';
  if (sh.legs.some((l) => l.departedAt || l.passes?.[0]?.departedAt)) return 'In transit';
  return 'Loaded';
}

// ---- Transport fees (B-04) ----------------------------------------------------------------------------------------------
export const feesConfig = (c?: Pick<AppConfig, 'fees'> | null) => ({ amberDays: c?.fees?.amberDays ?? 14, redDays: c?.fees?.redDays ?? 30 });
/** Paid / part paid / unpaid against the agreed transport price (USD); "not recorded" when no agreed price yet. */
export function feeStatus(agreedUsd: number | null, paidUsd: number): FeeStatus {
  if (agreedUsd === null) return 'Not recorded';
  if (paidUsd >= agreedUsd - 0.01) return 'Paid';
  return paidUsd > 0 ? 'Part paid' : 'Unpaid';
}
/** Ageing flag: amber after `amberDays`, red after `redDays` since loading while a balance is open (config [fees], to confirm Q9). */
export function feeFlag(status: FeeStatus, ageDays: number, cfg: { amberDays: number; redDays: number }): FeeFlag {
  if (status === 'Paid') return 'ok';
  if (status === 'Not recorded') return 'none';
  return ageDays >= cfg.redDays ? 'red' : ageDays >= cfg.amberDays ? 'amber' : 'ok';
}
/** Fee rows for trips: Transport cost lines vs payments (Paid only; pending approvals shown apart). */
export function feeRows(input: {
  shipments: (Pick<Shipment, 'id' | 'ref' | 'entityId' | 'legs' | 'warehouseId' | 'status'> & { fromWarehouseId?: ID | null; poId?: ID })[];
  costs: TripCost[]; payments: TripPayment[]; loadedAt: (shipmentId: ID) => string | null; providerOf: (truckId: ID) => ID | null; now: number; cfg?: Pick<AppConfig, 'fees'> | null; reexportIds?: Set<ID>;
  /** V3-70: missing cases charged to the providers */ deductions?: Pick<TransportDeduction, 'shipmentId' | 'amountUsd'>[];
}): TransportFeeRow[] {
  const cfg = feesConfig(input.cfg);
  return input.shipments.map((s) => {
    const costs = input.costs.filter((c) => c.shipmentId === s.id).map((c) => ({ id: c.id, legId: c.legId, kind: c.kind, amount: c.amount, currency: c.currency, amountUsd: c.amountUsd ?? c.amount, docRef: c.docRef }));
    const transport = costs.filter((c) => c.kind === 'Transport');
    const tIds = new Set(transport.map((c) => c.id));
    const pays = input.payments.filter((p) => p.shipmentId === s.id && tIds.has(p.costId));
    const agreedUsd = transport.length ? r2(transport.reduce((a, c) => a + c.amountUsd, 0)) : null;
    const paidUsd = r2(pays.filter((p) => p.status !== 'Pending approval').reduce((a, p) => a + (p.amountUsd ?? p.amount), 0));
    const pendingUsd = r2(pays.filter((p) => p.status === 'Pending approval').reduce((a, p) => a + (p.amountUsd ?? p.amount), 0));
    const loadedAt = input.loadedAt(s.id);
    const ageDays = loadedAt ? Math.max(0, Math.floor((input.now - Date.parse(loadedAt)) / DAY)) : 0;
    const deductedUsd = deductedOn(input.deductions, s.id);
    const status = feeStatus(agreedUsd === null ? null : r2(agreedUsd - deductedUsd), paidUsd);
    const leg0 = s.legs[0];
    return {
      shipmentId: s.id, ref: s.ref, entityId: s.entityId, truckId: leg0?.truckId ?? '', providerId: leg0 ? input.providerOf(leg0.truckId) : null, routeId: leg0?.routeId ?? '', warehouseId: s.warehouseId,
      loadedAt, ageDays, agreed: transport.length ? { amount: transport.reduce((a, c) => a + c.amount, 0), currency: transport[0].currency } : null,
      agreedUsd, paidUsd, pendingUsd, balanceUsd: agreedUsd === null ? null : r2(agreedUsd - deductedUsd - paidUsd), ...(deductedUsd ? { deductedUsd } : {}), status, flag: feeFlag(status, ageDays, cfg),
      references: [...new Set([...pays.map((p) => p.reference), ...transport.map((c) => c.docRef ?? '')].filter(Boolean))],
      ...(input.reexportIds?.has(s.id) ? { reexport: true } : {}),
      costs, legs: s.legs.map((l) => ({ id: l.id, seq: l.seq, routeId: l.routeId, status: l.status })),
    };
  });
}
/** Ageing bands for the fee chart: open balances (USD) per provider in 0–13, 14–29, 30+ days (with the configured limits). */
export function feeAgeing(rows: TransportFeeRow[], cfg?: Pick<AppConfig, 'fees'> | null) {
  const c = feesConfig(cfg);
  const open = rows.filter((r) => (r.status === 'Unpaid' || r.status === 'Part paid') && (r.balanceUsd ?? 0) > 0);
  const providers = [...new Set(open.map((r) => r.providerId ?? '-'))];
  const band = (lo: number, hi: number) => providers.map((p) => r2(open.filter((r) => (r.providerId ?? '-') === p && r.ageDays >= lo && r.ageDays < hi).reduce((a, r) => a + (r.balanceUsd ?? 0), 0)));
  return { providers, bands: [{ name: `Under ${c.amberDays} days`, values: band(0, c.amberDays) }, { name: `${c.amberDays}–${c.redDays - 1} days`, values: band(c.amberDays, c.redDays) }, { name: `${c.redDays}+ days`, values: band(c.redDays, Infinity) }] };
}

// ---- Selling prices (B-05) -------------------------------------------------------------------------------------------------
/** The price in force on `at` (YYYY-MM-DD or ISO): the warehouse's own price, else the company-wide one; latest `from` wins. */
export function sellingPriceFor(prices: Pick<SellingPrice, 'entityId' | 'productId' | 'warehouseId' | 'price' | 'from' | 'at'>[], entityId: ID, warehouseId: ID | null, productId: ID, at: string = new Date().toISOString()): number | null {
  const day = at.slice(0, 10);
  const pick = (wh: ID | null) => prices.filter((p) => p.entityId === entityId && p.productId === productId && (p.warehouseId ?? null) === wh && p.from <= day)
    .sort((a, b) => (a.from === b.from ? Date.parse(b.at) - Date.parse(a.at) : a.from < b.from ? 1 : -1))[0];
  return (warehouseId ? pick(warehouseId) : undefined)?.price ?? pick(null)?.price ?? null;
}
/** Any company's price for a product at a warehouse (sales screens default the line price from it). */
export const sellingPriceAny = (prices: SellingPrice[], entityIds: ID[], warehouseId: ID, productId: ID, at?: string) => {
  for (const e of entityIds) { const p = sellingPriceFor(prices, e, warehouseId, productId, at); if (p !== null) return p; }
  return null;
};
/** Target-margin helper (roles document §6.4): price needed = landed cost per unit ÷ (1 − target margin). */
export function priceForMargin(landedPerUnit: number, targetMargin: number): number | null {
  if (!(landedPerUnit > 0) || !(targetMargin < 1) || !(targetMargin > -10)) return null;
  return r2(landedPerUnit / (1 - targetMargin));
}
/** Margin of a price over the landed cost per unit: (price − landed) ÷ price. */
export const marginAt = (price: number, landedPerUnit: number) => (price > 0 ? (price - landedPerUnit) / price : null);
export function validateSellingPrice(x: { productId?: unknown; price?: unknown; from?: unknown; warehouseId?: unknown; note?: unknown }, ctx: { productIds: ID[]; warehouseIds: ID[] }): string[] {
  const out: string[] = [];
  if (!ctx.productIds.includes(x.productId as ID)) out.push('Pick the product');
  if (!(typeof x.price === 'number' && Number.isFinite(x.price) && x.price > 0 && x.price < 1e7)) out.push('Enter the selling price (above zero)');
  if (x.from !== undefined && (typeof x.from !== 'string' || !DATE.test(x.from) || Number.isNaN(Date.parse(x.from)))) out.push('Effective date must be YYYY-MM-DD');
  if (x.warehouseId !== undefined && x.warehouseId !== null && !ctx.warehouseIds.includes(x.warehouseId as ID)) out.push('Unknown warehouse');
  if (x.note !== undefined && x.note !== null && (typeof x.note !== 'string' || x.note.length > 300)) out.push('Note must be text (300 characters at most)');
  return out;
}

// ---- Delivery losses (B-08 → C-X-03 Pareto) ------------------------------------------------------------------------------------
/** Cases lost (short + damaged) per reason over acknowledgements; lines with a loss and no reason count as "Not given". */
export function lossByReason(acks: Pick<Acknowledgement, 'lines'>[]): { label: string; value: number }[] {
  const m = new Map<string, number>();
  for (const a of acks) for (const l of a.lines as AckLine[]) {
    const lost = (l.expected - l.received) + l.damaged;
    if (lost <= 0) continue;
    const k = l.reason || 'Not given';
    m.set(k, (m.get(k) ?? 0) + lost);
  }
  return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}


// ---- V3-12 step 3: supplier money ------------------------------------------------------------------------------------
/** One short line on a loaded truck: ordered − loaded × the PO line price, USD at the average rate of the loading month.
 *  That value stays with the supplier (Management → Supplier balances; the PO page). */
export interface ShortLoadRow { id: string; at: string; poId: ID; poRef: string; entityId: ID; supplierId: ID; productId: ID; ordered: number; loaded: number; short: number; value: number }
export function shortLoadRows(d: { loadings: Loading[]; pos: PurchaseOrder[]; plans: Plan[]; fxRates?: FxRate[] }): ShortLoadRow[] {
  const pos = new Map(d.pos.map((p) => [p.id, p]));
  const plans = new Map(d.plans.map((p) => [p.id, p]));
  const rows: ShortLoadRow[] = [];
  for (const l of d.loadings) {
    if (l.status !== 'Loaded' || !l.loadedAt) continue;
    const po = pos.get(l.poId); if (!po) continue;
    const plan = plans.get(po.planId);
    for (const x of l.lines) {
      const short = Math.max(0, x.orderedQty - x.loadedQty);
      if (!short || x.alternativeFor) continue;
      const price = plan?.lines.find((y) => y.id === x.planLineId)?.price ?? 0;
      const value = r2((short * price) / (po.currency === 'USD' ? 1 : fxFor(d.fxRates ?? [], po.currency, l.loadedAt, 'avg')));
      rows.push({ id: `${l.id}:${x.planLineId}`, at: l.loadedAt, poId: po.id, poRef: po.ref, entityId: po.entityId, supplierId: po.supplierId, productId: x.productId, ordered: x.orderedQty, loaded: x.loadedQty, short, value });
    }
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
/** What a supplier holds for one company (USD): short loads + credit notes − money used on advances. Pending uses are
 *  set aside, so the same money can't be used twice while a director decides. */
/** V3-41 (client, 5 Dec): an advance may be more than the pro-forma. What is paid above a PO's pro-forma stays with the
 *  supplier, like a short load: one held move per entry that crosses it, on that entry's date (USD). */
export function overPaidMoves(entries: SupplierEntry[]) {
  const out: { id: ID; poId: ID; entityId: ID; supplierId: ID; date: string; amountUsd: number }[] = [];
  const pos = [...new Set(entries.filter((e) => e.poId).map((e) => e.poId as ID))];
  for (const poId of pos) {
    const es = entries.filter((e) => e.poId === poId && e.status === 'Recorded');
    const proforma = es.filter((e) => e.kind === 'proforma').reduce((a, e) => a + e.amountUsd, 0);
    let paid = 0;
    for (const e of es.filter((x) => paidKind(x.kind)).sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1))) {
      const before = Math.max(0, paid - proforma); paid += e.amountUsd; const over = r2(Math.max(0, paid - proforma) - before);
      if (over > 0.005) out.push({ id: e.id, poId, entityId: e.entityId, supplierId: e.supplierId, date: e.date, amountUsd: over });
    }
  }
  return out;
}
export function supplierHeld(shorts: ShortLoadRow[], entries: SupplierEntry[], entityId: ID, supplierId: ID) {
  const mine = (x: { entityId: ID; supplierId: ID }) => x.entityId === entityId && x.supplierId === supplierId;
  const es = entries.filter(mine);
  const shortLoads = r2(shorts.filter(mine).reduce((a, x) => a + x.value, 0));
  const creditNotes = r2(es.filter((e) => e.kind === 'credit-note' && e.status === 'Recorded').reduce((a, e) => a + e.amountUsd, 0));
  const used = r2(es.filter((e) => e.kind === 'use' && e.status === 'Recorded').reduce((a, e) => a + e.amountUsd, 0));
  const pendingUse = r2(es.filter((e) => e.kind === 'use' && e.status === 'Pending approval').reduce((a, e) => a + e.amountUsd, 0));
  const overPaid = r2(overPaidMoves(es).reduce((a, x) => a + x.amountUsd, 0));
  const balance = r2(shortLoads + creditNotes + overPaid - used);
  return { shortLoads, creditNotes, overPaid, used, pendingUse, balance, available: r2(balance - pendingUse) };
}
/** V3-64: what pays the supplier: money paid now, supplier credit used, and a bank's credit (the bank paid; we owe the bank). */
export const paidKind = (k: SupplierEntry['kind']) => k === 'advance' || k === 'use' || k === 'bank-credit';
/** One PO's pro-forma and what is paid against it (PO currency): advances + uses + bank credit, recorded or waiting for a
 *  director. V3-64: bankOwed = approved bank credit less approved settlements; bankOpen also sets aside waiting settlements. */
export function poMoney(entries: SupplierEntry[], poId: ID) {
  const es = entries.filter((e) => e.poId === poId && e.status !== 'Rejected');
  const sumOf = (f: (e: SupplierEntry) => boolean) => r2(es.filter(f).reduce((a, e) => a + e.amount, 0));
  const proforma = sumOf((e) => e.kind === 'proforma');
  const advances = sumOf((e) => paidKind(e.kind) && e.status === 'Recorded');
  const pending = sumOf((e) => paidKind(e.kind) && e.status === 'Pending approval');
  const bankOwed = r2(Math.max(0, sumOf((e) => e.kind === 'bank-credit' && e.status === 'Recorded') - sumOf((e) => e.kind === 'bank-settle' && e.status === 'Recorded')));
  const bankOpen = r2(Math.max(0, bankOwed - sumOf((e) => e.kind === 'bank-settle' && e.status === 'Pending approval')));
  return { proforma, advances, pending, open: r2(Math.max(0, proforma - advances - pending)), bankOwed, bankOpen };
}
/** Who records supplier money: directors, accounts, the system administrator, and the planner of that buyer–supplier pair. */
export const canRecordSupplierMoney = (u: { roles: Role[]; pairs?: { entityId: ID; supplierId: ID }[] }, entityId: ID, supplierId: ID) =>
  has(u, 'director', 'accounts', 'admin') || (has(u, 'planner') && (!u.pairs?.length || u.pairs.some((p) => p.entityId === entityId && p.supplierId === supplierId)));
/** Checks a pro-forma / advance / credit note. `usd(x)` converts PO currency to USD at the entry date. Returns the error or null. */
export function supplierEntryError(input: Partial<SupplierEntryInput>, po: { proforma: number; open: number; bankOpen?: number }, available: number, usd: (x: number) => number): string | null {
  const amt = Number(input.amount ?? 0), use = Number(input.useHeld ?? 0), bank = Number(input.bankCredit ?? 0);
  if (!['proforma', 'advance', 'credit-note', 'bank-settle'].includes(String(input.kind))) return 'Pick what you are recording';
  if (!(amt >= 0) || !(use >= 0) || !(bank >= 0) || !Number.isFinite(amt) || !Number.isFinite(use) || !Number.isFinite(bank)) return 'Amounts must be numbers of zero or more';
  if (input.date && !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return 'Give the date as YYYY-MM-DD';
  if (input.kind === 'proforma' || input.kind === 'credit-note') return amt > 0 ? null : 'Enter the amount';
  // V3-64: paying the bank back: up to what is still owed to it on this order
  if (input.kind === 'bank-settle') {
    if (!(amt > 0)) return 'Enter the amount paid to the bank';
    if (amt > (po.bankOpen ?? 0) + 0.005) return `Bank credit owed on this order is ${(po.bankOpen ?? 0).toFixed(2)}`;
    return null;
  }
  if (!(amt + use + bank > 0)) return 'Enter the amount paid';
  if (bank > 0 && !String(input.bank ?? '').trim()) return 'Enter the bank that gave the credit';
  if (bank > 0) { const e = repayByError(input.repayBy, input.date); if (e) return e; }
  if (!(po.proforma > 0)) return 'Add the supplier\'s pro-forma first: a payment is made against it';
  if (use > 0 && usd(use) > available + 0.005) return `Supplier credit for this company is USD ${available.toFixed(2)}`;
  // V3-41: money paid now may go above the pro-forma (the rest stays with the supplier); held money only covers what is open
  if (use > po.open + 0.005) return `Supplier credit can cover only what is open on the pro-forma (${po.open.toFixed(2)})`;
  return null;
}

/** V3-91: the day a bank credit must be repaid: a real date (YYYY-MM-DD), not before the day the bank paid (`paidOn`). */
export function repayByError(repayBy: unknown, paidOn?: string): string | null {
  const v = String(repayBy ?? '').trim();
  if (!v) return 'Enter the date the bank must be repaid by';
  const ms = Date.parse(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== v) return 'Give the repay by date as YYYY-MM-DD';
  if (paidOn && v < paidOn.slice(0, 10)) return 'Repay by cannot be before the payment date';
  return null;
}

// ---- V3-12 step 4: warehouse cash ------------------------------------------------------------------------------------
/** Cash at start is a money decision: directors, accounts, the system administrator. */
export const canSetOpening = (u: { roles: Role[] }) => has(u, 'director', 'accounts', 'admin');
/** Send cash from `wh` to the company account: the warehouse's receiver, or a director (same as recording its expenses). */
export const canSendCash = (u: U, wh: ID) => canRecordWarehouse(u, wh);
/** Checks cash at start. A warehouse takes its company's date and currency; warehouse parts can't add up to more than the
 *  company amount, and the company amount can't go below them. Returns the error or null. */
export function openingError(input: Partial<CashOpeningInput>, company: CashEntry | null, others: CashEntry[]): string | null {
  const amt = Number(input.amount);
  if (!(amt >= 0) || !Number.isFinite(amt)) return 'Enter the cash at start (zero or more)';
  if (input.date && !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return 'Give the date as YYYY-MM-DD';
  if (input.currency && !CURRENCIES.includes(input.currency)) return 'Pick a currency';
  const split = others.filter((e) => e.warehouseId).reduce((a, e) => a + e.amount, 0);
  if (input.warehouseId) {
    if (company && split + amt > company.amount + 0.005) return `The warehouses would hold more than the company's cash at start (${company.currency} ${company.amount.toFixed(2)})`;
  } else if (amt + 0.005 < split) return `The warehouses already hold ${split.toFixed(2)} of it; the company amount can't be lower`;
  return null;
}
export function transferError(input: Partial<CashTransferInput>, today: string): string | null {
  const amt = Number(input.amount);
  if (!(amt > 0) || !Number.isFinite(amt)) return 'Enter the amount sent';
  if (!input.currency || !CURRENCIES.includes(input.currency)) return 'Pick a currency';
  if (input.date && (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date > today)) return 'The date can\'t be after today';
  return null;
}
// ---- Bank accounts and the trip statement (V3-22) ----------------------------------------------------------------------
export { confirmationError, expectedDates, expectedDaysError, expectedFor, hasSteps, loadBlock, loadBlockForTruck, poSteps, stopsForDays, truckBlocks, truckShares } from './po-steps';
export { coverLine, stepsTrucks, truckCover } from './po-cover';
export const maskBank = (a: BankAccount): BankAccount => { const { number: _n, ...rest } = a; return rest; };
export const bankLabel = (a: Pick<BankAccount, 'bank' | 'accountName' | 'last4'>) => `${a.bank} · ${a.accountName} · ending ${a.last4}`;
export function bankAccountError(x: Partial<BankAccountInput>, companyIds: ID[]): string | null {
  if (!companyIds.includes(x.companyId as ID)) return 'Pick the company';
  for (const [k, label] of [['bank', 'the bank'], ['accountName', 'the account name']] as const) { const v = text(x[k]); if (!v || v.length > 80) return `Enter ${label}`; }
  if (x.branch !== undefined && (typeof x.branch !== 'string' || x.branch.length > 80)) return 'The branch must be text (80 characters at most)';
  if (typeof x.number !== 'string' || !/^[A-Za-z0-9 \-/]{4,40}$/.test(x.number.trim()) || x.number.replace(/[^A-Za-z0-9]/g, '').length < 4) return 'Enter the account number (letters and digits, at least 4)';
  if (!x.currency || !CURRENCIES.includes(x.currency)) return 'Pick a currency';
  if (x.active !== undefined && typeof x.active !== 'boolean') return 'Active must be yes or no';
  return null;
}
export const last4 = (n: string) => n.replace(/[^A-Za-z0-9]/g, '').slice(-4);
export const PAY_KINDS = ['Deposit', 'Payment'] as const;
export const PAY_METHODS = ['Cheque', 'Bank transfer', 'Cash', 'Mobile money'] as const;
const dayOk = (v: unknown) => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v));
/** Problems with how a payment was made (null = fine). Nothing is required: older apps send none of it. */
export function payInfoError(x: TripPayInfo, today: string): string | null {
  if (x.kind !== undefined && !PAY_KINDS.includes(x.kind)) return 'Deposit or payment';
  if (x.method !== undefined && !PAY_METHODS.includes(x.method)) return 'Pick how it was paid';
  if (x.paidOn !== undefined && (!dayOk(x.paidOn) || x.paidOn > today)) return 'The payment date can\'t be after today';
  if (x.clearedOn !== undefined) {
    if (!dayOk(x.clearedOn) || x.clearedOn > today) return 'The clearing date can\'t be after today';
    if (x.clearedOn < (x.paidOn ?? today)) return 'It can\'t clear before it was paid';
  }
  return null;
}
export const paidDay = (p: Pick<TripPayment, 'at' | 'paidOn'>) => p.paidOn ?? p.at.slice(0, 10);
/** A trip like a bank statement: agreed price, then each payment with the balance after it. Payments waiting for approval
 *  are listed and do not move the balance, so the last balance equals the fee report. Other costs by type, then the total. */
export function tripStatement(costs: TripCost[], payments: TripPayment[], deductions?: Pick<TransportDeduction, 'amountUsd' | 'cases'>[]) {
  const usdOfCost = (c: TripCost) => c.amountUsd ?? c.amount, usdOfPay = (p: TripPayment) => p.amountUsd ?? p.amount;
  const transport = costs.filter((c) => c.kind === 'Transport');
  const ids = new Set(transport.map((c) => c.id));
  const currency: Currency = transport.length && transport.every((c) => c.currency === transport[0].currency) ? transport[0].currency : 'USD';
  const own = currency !== 'USD' || transport.every((c) => c.currency === 'USD');
  const agreed = r2(transport.reduce((a, c) => a + (own ? c.amount : usdOfCost(c)), 0)), agreedUsd = r2(transport.reduce((a, c) => a + usdOfCost(c), 0));
  // V3-70: missing cases charged to the provider come off the agreed price before the payments
  //         (`deductions`: this trip's)
  const deductedUsd = r2((deductions ?? []).reduce((a, d) => a + d.amountUsd, 0)), missingCases = (deductions ?? []).reduce((a, d) => a + d.cases, 0);
  const deducted = transport.length && currency !== 'USD' ? deductionIn(transport[0], deductedUsd) : deductedUsd;
  let balance = r2(agreed - deducted), balanceUsd = r2(agreedUsd - deductedUsd);
  const lines = payments.filter((p) => ids.has(p.costId)).sort((a, b) => (paidDay(a) === paidDay(b) ? Date.parse(a.at) - Date.parse(b.at) : paidDay(a) < paidDay(b) ? -1 : 1)).map((p) => {
    const waiting = p.status === 'Pending approval', amount = r2(own ? p.amount : usdOfPay(p));
    if (!waiting) { balance = r2(balance - amount); balanceUsd = r2(balanceUsd - usdOfPay(p)); }
    return { payment: p, day: paidDay(p), amount, waiting, balance, balanceUsd };
  });
  // FX-4: the cost sheet's lines, one by one; older costs stay grouped by type
  const items = costs.filter((c) => c.kind !== 'Transport' && c.item).map((c) => ({ id: c.id, item: c.item!, qty: c.qty ?? 1, unitPrice: c.unitPrice ?? c.amount, currency: c.currency, amount: c.amount, amountUsd: usdOfCost(c) }));
  const plain = costs.filter((c) => c.kind !== 'Transport' && !c.item);
  const kinds = [...new Set(plain.map((c) => c.kind))];
  const other = kinds.map((kind) => {
    const cs = plain.filter((c) => c.kind === kind), set = new Set(cs.map((c) => c.id));
    return { kind, amountUsd: r2(cs.reduce((a, c) => a + usdOfCost(c), 0)), paidUsd: r2(payments.filter((p) => set.has(p.costId) && p.status !== 'Pending approval').reduce((a, p) => a + usdOfPay(p), 0)) };
  }).sort((a, b) => b.amountUsd - a.amountUsd);
  const paid = lines.filter((l) => !l.waiting);
  return { recorded: transport.length > 0, currency, agreed, agreedUsd, deducted, deductedUsd, missingCases, lines, balance, balanceUsd, items, other, otherUsd: r2(other.reduce((a, x) => a + x.amountUsd, 0) + items.reduce((a, x) => a + x.amountUsd, 0)),
    totalUsd: r2(costs.reduce((a, c) => a + usdOfCost(c), 0)), deposit: r2(paid.filter((l) => l.payment.kind === 'Deposit').reduce((a, l) => a + l.amount, 0)),
    /** paid but the bank has not cleared it (cheques and transfers) */ notCleared: r2(paid.filter((l) => (l.payment.method === 'Cheque' || l.payment.method === 'Bank transfer') && !l.payment.clearedOn).reduce((a, l) => a + l.amount, 0)) };
}
// ---- FX-4: the cost sheet of a truck (the client's paper, 30 Nov) ---------------------------------------------------
/** The client's list. `on`: 'congo' lines are for goods that go on to Congo; `cases`: charged per case. CN-1 (11 Dec): plain
 *  names, no country or side; a cost paid twice on one truck (parking money on each side) is added as a second line. */
export const COST_ITEMS: { item: string; kind: TripCost['kind']; on?: 'congo'; cases?: true }[] = [
  { item: 'Entry cards', kind: 'Taxes & duties' }, { item: 'Parking money', kind: 'Other' }, { item: 'Clearing fees', kind: 'Clearing & forwarding' },
  { item: 'Tax clearance', kind: 'Taxes & duties', on: 'congo', cases: true }, { item: 'O.C.C', kind: 'Taxes & duties', on: 'congo' },
  { item: 'Manpower', kind: 'Loading & offloading', on: 'congo' }, { item: 'Road user', kind: 'Taxes & duties', on: 'congo' },
];
export const costItemsFor = (destination: { country?: string } | null | undefined) => {
  const c = (destination?.country ?? '').toLowerCase();
  return /congo/.test(c) ? COST_ITEMS : /rwanda/.test(c) ? COST_ITEMS.filter((x) => !x.on) : [];
};
/** CN-1: the country or side ending of a cost name ("Rwanda side", "Uganda to Rwanda"), before an optional " · product".
 *  The same pattern is in drizzle/0031_cost_names.sql (Postgres ARE), keep both alike. */
const PLACE = String.raw`kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi`;
export const COST_PLACE_PATTERN = String.raw`(\s*[,(-]\s*|\s+)(from\s+)?(${PLACE})(\s+side|\s+to\s+(${PLACE}))\)?(?=\s+·\s|\s*$)`;
const placeRe = new RegExp(COST_PLACE_PATTERN, 'i');
/** "Parking money Rwanda side" → "Parking money", "Entry cards Uganda to Rwanda" → "Entry cards"; other names as typed. */
export function plainCostName(name: string): string {
  const out = name.replace(placeRe, '').trim();
  return out || name.trim();
}
/** CN-1: which of the sheet's rows each line of another truck fills (same name, each row once), null = a new row. Two
 *  "Parking money" lines fill two rows, never the same one twice. */
export function pairCostLines(rows: string[], from: string[]): (number | null)[] {
  const used = new Set<number>(), key = (x: string) => x.trim().toLowerCase();
  return from.map((f) => { const i = rows.findIndex((r, j) => !used.has(j) && key(r) === key(f)); if (i < 0) return null; used.add(i); return i; });
}
/** The group a typed line counts under in the reports: the list's own, else by its words, else Other. */
export function costKindOf(item: string): TripCost['kind'] {
  const t = plainCostName(item).toLowerCase();
  return COST_ITEMS.find((x) => x.item.toLowerCase() === t)?.kind ?? (/\btax|\bdut(y|ies)\b|entry card|road user|permit/.test(t) ? 'Taxes & duties' : /clearing|forwarding/.test(t) ? 'Clearing & forwarding' : /loading|manpower/.test(t) ? 'Loading & offloading' : /storage/.test(t) ? 'Storage' : 'Other');
}
export const sheetAmount = (l: { qty: number; unitPrice: number }) => r2(Number(l.qty) * Number(l.unitPrice));
export function costSheetError(x: Partial<CostSheetInput> | null | undefined): string | null {
  if (!x || !Array.isArray(x.lines) || x.lines.length > 60) return 'Send the lines of the cost sheet (60 at most)';
  if (!CURRENCIES.includes(x.currency as Currency)) return 'Choose the currency';
  if (x.removed !== undefined && !(Array.isArray(x.removed) && x.removed.every((i) => typeof i === 'string'))) return 'Unknown lines to remove';
  if (x.grn !== undefined && x.grn !== null && (typeof x.grn !== 'string' || x.grn.trim().length > 40)) return 'GRN number: text, 40 characters at most';
  for (const l of x.lines) {
    if (!l || typeof l.item !== 'string' || !l.item.trim()) return 'Say what each cost was';
    if (l.item.trim().length > 80) return 'What it was: 80 characters at most';
    if (!(typeof l.qty === 'number' && Number.isFinite(l.qty) && l.qty > 0 && l.qty < 1e7)) return `${l.item.trim()}: enter the quantity`;
    if (!(typeof l.unitPrice === 'number' && Number.isFinite(l.unitPrice) && l.unitPrice > 0 && l.unitPrice < 1e9)) return `${l.item.trim()}: enter the price`;
    if (l.productId !== undefined && l.productId !== null && typeof l.productId !== 'string') return `${l.item.trim()}: choose the product`;
  }
  return null;
}
// ---- PM-1 PM-2: several transport payments at once, oldest first ---------------------------------------------------------
/** A trip that still has transport to pay: its Transport cost line, in that line's currency. `paid` counts every payment on
 *  the line, also those waiting for approval (the same balance a single payment is checked against). */
export interface PayableTrip { shipmentId: ID; ref: string; entityId: ID; truckId: ID; providerId: ID | null; routeId: ID; loadedAt: string | null; costId: ID; currency: Currency; fee: number; paid: number; balance: number; /** V3-70: missing cases charged to the provider, in the line's currency */ deducted?: number }
/** The trips with a balance to pay (unpaid and part paid), oldest loading first (no loading date last, then by reference). */
export function payableTrips(trips: (Omit<PayableTrip, 'costId' | 'currency' | 'fee' | 'paid' | 'balance' | 'deducted'> & { costs: Pick<TripCost, 'id' | 'kind' | 'amount' | 'currency' | 'fxRate'>[]; paidOf: (costId: ID) => number; /** V3-70: USD */ deductedUsd?: number })[]): PayableTrip[] {
  return oldestFirst(trips.flatMap(({ costs, paidOf, deductedUsd, ...t }) => {
    const c = costs.find((x) => x.kind === 'Transport'); if (!c) return [];
    const deducted = deductionIn(c, deductedUsd ?? 0), paid = r2(paidOf(c.id)), balance = r2(c.amount - deducted - paid);
    return balance > 0.005 ? [{ ...t, costId: c.id, currency: c.currency, fee: c.amount, paid, balance, ...(deducted ? { deducted } : {}) }] : [];
  }));
}
export const oldestFirst = <T extends { loadedAt: string | null; ref: string }>(xs: T[]) => [...xs].sort((a, b) => (a.loadedAt && b.loadedAt ? a.loadedAt.localeCompare(b.loadedAt) : a.loadedAt ? -1 : b.loadedAt ? 1 : 0) || a.ref.localeCompare(b.ref));
/** The amount paid to a provider, spread over its trips oldest first: each balance is paid in full before the next, the
 *  last one gets the rest as a part payment. Returns the share of each trip that gets money (key = shipmentId) and what is
 *  left over when the amount is more than all the balances. */
export function spreadOldestFirst(rows: Pick<PayableTrip, 'shipmentId' | 'balance' | 'loadedAt' | 'ref'>[], amount: number): { shares: Record<ID, number>; left: number } {
  const shares: Record<ID, number> = {};
  let left = Math.max(0, r2(Number(amount) || 0));
  for (const r of oldestFirst(rows)) {
    if (left <= 0) break;
    const x = r2(Math.min(left, r.balance)); if (x <= 0) continue;
    shares[r.shipmentId] = x; left = r2(left - x);
  }
  return { shares, left };
}
/** The form of several payments: the shared fields (as a single payment asks them) and each provider's trucks. */
export function payManyError(x: Partial<TripPayManyInput> | null | undefined, today: string): string | null {
  if (!x || !Array.isArray(x.groups) || !x.groups.length) return 'Pick a transport provider';
  if (typeof x.reference !== 'string' || !x.reference.trim()) return 'Enter the payment reference';
  if (x.reference.trim().length > 120) return 'Payment reference: 120 characters at most';
  if (x.note !== undefined && x.note !== null && (typeof x.note !== 'string' || x.note.length > 500)) return 'Note: 500 characters at most';
  const bad = payInfoError({ kind: x.kind, method: x.method, paidOn: x.paidOn || undefined, clearedOn: x.clearedOn || undefined }, today); if (bad) return bad;
  const seen = new Set<string>(); let n = 0;
  for (const g of x.groups) {
    if (!g || typeof g.providerId !== 'string' || !g.providerId || !Array.isArray(g.lines)) return 'Pick a transport provider';
    if (!g.lines.length) return 'Tick at least one truck for each provider';
    for (const l of g.lines) {
      if (!l || typeof l.shipmentId !== 'string' || !l.shipmentId) return 'Unknown truck';
      if (seen.has(l.shipmentId)) return 'The same truck is in the list twice';
      seen.add(l.shipmentId); n++;
      if (!(typeof l.amount === 'number' && Number.isFinite(l.amount) && l.amount > 0)) return 'Enter an amount above zero for each ticked truck';
    }
  }
  return n > 200 ? 'At most 200 trucks in one go' : null;
}
/** "USD 4,950" or "USD 4,950 + RWF 200,000": totals by currency, in the order met. */
export function moneyByCurrency(xs: { currency: Currency; amount: number }[]) {
  const by = new Map<Currency, number>(); for (const x of xs) by.set(x.currency, r2((by.get(x.currency) ?? 0) + x.amount));
  return [...by].map(([c, a]) => `${c} ${a.toLocaleString('en-US', { maximumFractionDigits: 2 })}`).join(' + ');
}

/** What each receiving company and warehouse has as cash at start, and the part of the company amount not split by warehouse. */
export function cashCompanies(entries: CashEntry[], warehouses: { id: ID; name: string; receivingCompanyId: ID }[], companies: { id: ID; name: string }[]) {
  const open = entries.filter((e) => e.kind === 'opening');
  return companies.map((rc) => {
    const company = open.find((e) => e.receivingCompanyId === rc.id && !e.warehouseId) ?? null;
    const whs = warehouses.filter((w) => w.receivingCompanyId === rc.id).map((w) => ({ warehouseId: w.id, name: warehouseName(w), opening: open.find((e) => e.warehouseId === w.id) ?? null }));
    const split = whs.reduce((a, w) => a + (w.opening?.amount ?? 0), 0);
    return { receivingCompanyId: rc.id, name: rc.name, opening: company, warehouses: whs, notSplit: company ? r2(company.amount - split) : null };
  }).filter((c) => c.warehouses.length);
}

// ---- V3-67: landing cost per product (landed.ts does the sums; these are the rules and words, kept out of the entry) ----
/** How the common costs of a truck (transport, entry cards...) reach each product. V3-72: default by cases (first). */
export const COMMON_SPLITS: { id: import('./types').CommonSplit; label: string }[] = [
  { id: 'cases', label: 'By cases' }, { id: 'full', label: 'Full on each product' }, { id: 'value', label: 'By value' }, { id: 'equal', label: 'Equally' },
];
export const isCommonSplit = (x: unknown): x is import('./types').CommonSplit => COMMON_SPLITS.some((s) => s.id === x);
/** Settings checks (server and demo): the split from the list, a target margin from 0 to 90 %. */
export function landingSettingsError(b: { commonSplit?: unknown; targetMargin?: unknown }, toThrow = false): string | undefined {
  const e = b.commonSplit !== undefined && !isCommonSplit(b.commonSplit) ? 'Choose how common costs are shared'
    : b.targetMargin !== undefined && !(typeof b.targetMargin === 'number' && b.targetMargin >= 0 && b.targetMargin <= 0.9) ? 'Target margin: 0 to 90%' : undefined;
  if (e && toThrow) throw Object.assign(new Error(e), { status: 422 }); // the demo
  return e;
}
/** The landing settings of a change (checked with landingSettingsError first). */
export const landingPatch = (b: { commonSplit?: unknown; targetMargin?: unknown }) => ({ ...(b.commonSplit !== undefined ? { commonSplit: b.commonSplit as import('./types').CommonSplit } : {}), ...(b.targetMargin !== undefined ? { targetMargin: Number(b.targetMargin) } : {}) });
/** The audit line of a landing setting change, else undefined (rules.moneySettingsSummary covers the rest). */
export function landingSettingsSummary(b: { commonSplit?: unknown; targetMargin?: unknown }, v: { commonSplit?: string; targetMargin?: number }): string | undefined {
  if (b.commonSplit !== undefined) return `Common trip costs on each product: ${(COMMON_SPLITS.find((x) => x.id === v.commonSplit)?.label ?? 'By cases').toLowerCase()}`;
  if (b.targetMargin !== undefined) return `Target margin: ${Math.round((v.targetMargin ?? 0) * 1000) / 10}%`;
}
/** A truck's trip costs are entered once it has a line of the cost sheet (the agreed transport alone is not enough), or
 *  V3-70: once it is marked "No extra costs" (`noExtra`). */
export const tripCostsEntered = (costs: { shipmentId: ID; kind: string; item?: string | null }[], shipmentId: ID, noExtra = false) =>
  noExtra || costs.some((c) => c.shipmentId === shipmentId && (!!c.item || c.kind !== 'Transport'));
/** V3-70: a cost line other than the agreed transport (adding one undoes "No extra costs"). */
export const hasCostLines = (costs: Parameters<typeof tripCostsEntered>[0], shipmentId: ID) => tripCostsEntered(costs, shipmentId);
/** V3-70: is the truck marked "No extra costs" (on any of its legs)? */
export const noExtraCosts = (sh: { legs: { noExtraCosts?: boolean | null }[] } | null | undefined) => !!sh?.legs.some((l) => l.noExtraCosts);
export const TRIP_COSTS_MISSING = 'Trip costs are not entered yet. Ask the transport manager to enter them.';
/** The demo's receipt check: throws 409 while the trip costs are not entered. */
export function tripCostsGate(costs: Parameters<typeof tripCostsEntered>[0], shipmentId: ID, err: (m: string, code: number) => Error, noExtra = false) { if (!tripCostsEntered(costs, shipmentId, noExtra)) throw err(TRIP_COSTS_MISSING, 409); }
/** The landing cost per case of each product on one shipment (rounded to cents). */
export function shipmentLanding(dt: LandingData, shipmentId: ID): Record<ID, number> {
  return Object.fromEntries(shipmentLandingLines(dt, shipmentId).map((x) => [x.productId, x.perCase]));
}
/** The products of one shipment: cases, price per case before this trip, share of the common costs, own costs, landing per case. */
export function shipmentLandingLines(dt: LandingData, shipmentId: ID): LandingLine[] {
  const sh = dt.shipments.find((s) => s.id === shipmentId);
  return sh ? [...landingOf(dt)(sh).values()].map((x) => ({ ...x, base: r2(x.base), common: r2(x.common), own: r2(x.own), perCase: r2(x.perCase) })) : [];
}
// ---- V3-68: tax on an expense, damaged goods from a receipt ------------------------------------------------------------
/** Net (as entered), tax at `rate` percent and the total with tax, in the expense's currency. */
export function expenseTax(net: number, rate?: number | null) {
  const taxRate = typeof rate === 'number' && Number.isFinite(rate) ? rate : 0;
  const taxAmount = r2((net * taxRate) / 100);
  return { net: r2(net), taxRate, taxAmount, total: r2(net + taxAmount) };
}
/** What was paid, tax included (older expenses have no tax). */
export const expenseTotal = (e: Pick<WarehouseExpense, 'amount'> & { taxAmount?: number | null }) => r2(e.amount + (e.taxAmount ?? 0));
type LandedData = Parameters<typeof landedCostMap>[0];
/** Landing cost per case (USD) of each product on shipment `_shipmentId`. The one place the damage expense reads landing cost:
 *  V3-67: per product on that shipment (landed.ts), else the average of landedCostMap. */
export function landingPerCase(dt: LandedData, shipmentId: ID): (productId: ID) => number {
  // V3-67: that product's landing cost per case on this shipment (common share + its own costs); else the average
  const own = shipmentLanding(dt, shipmentId); let avg: Map<ID, number> | null = null;
  return (pid) => own[pid] ?? (avg ??= landedCostMap(dt)).get(pid) ?? 0;
}
type AckL = Pick<Acknowledgement['lines'][number], 'expected' | 'received' | 'damaged'>;
/** Cases lost on a receipt line: damaged, plus short (expected but not received). */
export const lostCases = (l: AckL) => damagedCases(l) + shortCases(l);
/** V3-70: damaged cases (the warehouse's expense) and short cases (expected but not received: the transporter's). */
export const damagedCases = (l: AckL) => Math.max(0, l.damaged || 0);
export const shortCases = (l: AckL) => Math.max(0, (l.expected || 0) - (l.received || 0));
/** The "Damaged goods" expense of a receipt: damaged cases × landing cost per case, USD. Null when nothing was damaged.
 *  V3-70: short cases are charged to the transporter (transportDeductionOf), not to the warehouse. */
export function damageExpenseOf(lines: Acknowledgement['lines'], perCase: (productId: ID) => number, name: (productId: ID) => string) {
  const parts = lines.map((l) => ({ l, lost: damagedCases(l), each: perCase(l.productId) })).filter((x) => x.lost > 0);
  if (!parts.length) return null;
  const amount = r2(parts.reduce((a, x) => a + x.lost * x.each, 0));
  // no price per case in the words: receivers see the expense, not the landing cost (A-04)
  const note = parts.map(({ l, lost }) => `${name(l.productId)}: ${lost} damaged`).join('; ');
  return { cases: parts.reduce((a, x) => a + x.lost, 0), amount, note: note.slice(0, 1000) };
}
/** V3-70: the "Missing cases" charge of a receipt to the transport provider: short cases × landing cost per case, USD.
 *  Null when nothing is short. */
export function transportDeductionOf(lines: Acknowledgement['lines'], perCase: (productId: ID) => number, name: (productId: ID) => string) {
  const parts = lines.map((l) => ({ l, n: shortCases(l), each: perCase(l.productId) })).filter((x) => x.n > 0);
  if (!parts.length) return null;
  const amount = r2(parts.reduce((a, x) => a + x.n * x.each, 0));
  return { cases: parts.reduce((a, x) => a + x.n, 0), amountUsd: amount, note: `Missing cases: ${parts.map(({ l, n }) => `${name(l.productId)} ${n}`).join('; ')}`.slice(0, 1000) };
}
/** Fixed id of the receipt's missing cases charge, so running the receipt again replaces it. */
export const transportDeductionId = (ackId: ID) => `td-${ackId}`;
/** V3-70: USD of the charges on one trip. */
export const deductedOn = (ds: Pick<TransportDeduction, 'shipmentId' | 'amountUsd'>[] | null | undefined, shipmentId: ID) => r2((ds ?? []).filter((d) => d.shipmentId === shipmentId).reduce((a, d) => a + d.amountUsd, 0));
/** V3-70: a USD charge in the currency of the Transport line (at that line's rate). */
export const deductionIn = (c: { currency: Currency; fxRate?: number | null }, usd: number) => (usd ? r2(c.currency === 'USD' ? usd : usd * (c.fxRate || 1)) : 0);
/** Fixed id of the receipt's damage expense, so running the receipt again replaces it. */
export const damageExpenseId = (ackId: ID) => `wx-dmg-${ackId}`;
/** A trip row's landing per product and the split behind it (the demo's trips list, directors). */
export const tripLanding = (dt: LandingData) => (shipmentId: ID): { landingLines?: LandingLine[]; commonSplit?: import('./types').CommonSplit } => ({ landingLines: shipmentLandingLines(dt, shipmentId), commonSplit: dt.split ?? DEFAULT_SPLIT });
