// docs/14 (workstream B) — the mock's warehouse-money operations: warehouse expenses, stock counts / adjustments, re-export
// orders Asie → Yonas, selling prices, transport-fee tracking and the combined performance report. Same rules as the API
// (packages/api/src/money.ts, performance.ts). Lazily imported by mock-client.ts so it stays out of the apps' entry chunks.
import * as m from './db';
import * as seed from './seed';
import * as R from '../rules';
import { onTripError, partLoadText, type BusyTruck } from '../checks';
import { pairPlanners } from '../access';
import * as M from '../money';
import { placedWarehouse, warehouseName } from '../names';
import { performanceReport, type PerfFilter } from '../performance';
import { buildMoneyHistory } from './money-history';
import { transferBaseFor } from '../landed';
import { estTransferPerCase, pricesToApply, productsToPrice, transferEstimate as transferEstimateOf, transferPriceLines, transferQueueOps, transferStages, transferTruckBusy } from '../transfers';
import { seesPrices } from '../access';
import * as A from '../access';
import { mockSane } from './sanity';
import type { ReportData } from '../reports';
import type { Subject } from '../access';
import type {
  AckLine, AppConfig, ExpenseFilter, ID, TransferView, ReexportInput, ReexportLoadInput, ReexportOrder, Role, SellingPrice, SellingPriceInput, Shipment, StockAdjustInput, StockAdjustment, User,
  WarehouseExpense, WarehouseExpenseInput, WarehouseStockRow,
} from '../types';

export interface Ctx {
  current: User | null; me: () => Subject; ensure: () => void;
  log: (method: string, path: string, x?: Parameters<typeof m.audit>[3]) => void;
  commit: <T>(v: T) => Promise<T>; wait: <T>(v: T) => Promise<T>; httpErr: (msg: string, code: number) => Error;
  inScope: (e: ID | undefined | null) => boolean; writeEntity: (e?: ID | null) => ID; config: AppConfig;
  seesSh: (sh: Shipment) => boolean; reportData: () => ReportData;
  /** V3-87: the client payments list (built the first time it is needed) */ clientPayments?: () => import('../types').ClientPayment[];
}
/** Adds the three months of warehouse-money history to a dataset built without it (first boot / demo reset). */
export function fill() { if (!m.db.reexports) { buildMoneyHistory(m.db, m.db.builtAt ?? Date.now()); m.save(); } }
const start = (c: Ctx) => { c.ensure(); fill(); };
const feat = (c: Ctx, f: Parameters<typeof R.hasFeature>[1], msg = 'Not available for your role') => { if (!c.current || !R.hasFeature(c.current.roles, f)) throw c.httpErr(msg, 403); };
const u = (c: Ctx) => ({ ...c.me(), id: c.current?.id });
const wh = (id: ID) => placedWarehouse(seed.warehouses.find((w) => w.id === id));
const day = () => new Date().toISOString().slice(0, 10);

// ---- B-08 acknowledgement reasons -----------------------------------------------------------------------------------
export function checkAckReasons(c: Pick<Ctx, 'httpErr'>, lines: AckLine[]) {
  if (!lines.every((l) => M.validAckReason(l.reason))) throw c.httpErr(`Pick a reason from the list: ${M.ACK_REASONS.join(', ')}`, 422);
}

// ---- B-01 warehouse expenses ------------------------------------------------------------------------------------------
export async function expenses(c: Ctx, f: ExpenseFilter = {}): Promise<WarehouseExpense[]> {
  start(c); feat(c, 'warehouse-expenses', 'Warehouse expenses are recorded by the receivers and the directors');
  if (f.warehouseId && !M.seesWarehouse(u(c), f.warehouseId)) throw c.httpErr('Not your warehouse', 403);
  return c.wait(M.filterExpenses((m.db.expenses ?? []).filter((e) => M.seesWarehouse(u(c), e.warehouseId)), f));
}
/** audit words per input ("unusual amount confirmed …") */
const notes = new WeakMap<object, string>();
function expenseFrom(c: Ctx, input: Partial<WarehouseExpenseInput>, cur?: WarehouseExpense): WarehouseExpense {
  const v = { ...(cur ? { warehouseId: cur.warehouseId, date: cur.date, category: cur.category, amount: cur.amount, currency: cur.currency, reference: cur.reference, note: cur.note, detail: cur.detail, taxRate: cur.taxRate ?? 0 } : {}), ...input };
  const errs = M.validateExpense(v, { warehouseIds: seed.warehouses.map((w) => w.id) });
  if (errs.length) throw c.httpErr(errs.join('; '), 422);
  if (!M.canRecordWarehouse(u(c), v.warehouseId!)) throw c.httpErr('You record expenses for your own warehouses only', 403);
  // docs/17 F4: plausible amount for its currency (when the amount or currency is entered or changed)
  const sane = !cur || input.amount !== undefined || input.currency !== undefined ? mockSane('warehouse-expense', v.amount, v.currency, v.date!, input.confirmUnusual) : null;
  notes.set(input, sane?.note ?? '');
  const currency = v.currency!;
  const rate = R.fxFor(m.db.fxRates ?? seed.seedFxRates(), currency, v.date!);
  const tax = M.expenseTax(v.amount!, v.taxRate);
  const receipt = input.receiptFileId ? { id: input.receiptFileId, kind: 'receipt' as const, name: input.receiptName || 'receipt.jpg', ...(input.receiptUrl ? { url: input.receiptUrl } : {}) } : input.receiptFileId === null ? null : cur?.receipt ?? null;
  return {
    id: cur?.id ?? m.uid('wx'), warehouseId: v.warehouseId!, receivingCompanyId: wh(v.warehouseId!)!.receivingCompanyId, date: v.date!, category: v.category!, amount: v.amount!, currency, fxRate: rate,
    taxRate: tax.taxRate, taxAmount: tax.taxAmount, ackId: cur?.ackId ?? null, // V3-68: USD is the total with tax
    amountUsd: Math.round((tax.total / rate) * 100) / 100, reference: v.reference?.trim() || null, note: v.note?.trim() || null, detail: v.category === 'Other' ? v.detail!.trim() : null, receipt, byUserId: cur?.byUserId ?? c.current!.id, at: cur?.at ?? new Date().toISOString(),
  };
}
export async function addExpense(c: Ctx, input: WarehouseExpenseInput): Promise<WarehouseExpense> {
  start(c); feat(c, 'warehouse-expenses');
  const x = expenseFrom(c, input);
  await openMonth(c, x.warehouseId, `${x.date}T09:00:00Z`); // V3-87
  (m.db.expenses ??= []).push(x);
  c.log('POST', '/warehouse/expenses', { recordType: 'warehouse-expense', recordId: x.id, summary: `${wh(x.warehouseId)?.name}: ${x.category} ${x.currency} ${x.amount}${notes.get(input) ?? ''}`, after: { category: x.category, amount: x.amount, currency: x.currency, date: x.date } });
  return c.commit(x);
}
export async function updateExpense(c: Ctx, id: ID, input: Partial<WarehouseExpenseInput>): Promise<WarehouseExpense> {
  start(c); feat(c, 'warehouse-expenses');
  const cur = (m.db.expenses ?? []).find((e) => e.id === id);
  if (!cur || !M.seesWarehouse(u(c), cur.warehouseId)) throw c.httpErr('Expense not found', 404);
  if (!M.canEditExpense(u(c), cur)) throw c.httpErr('Only the person who recorded it or a director changes an expense', 403);
  const x = expenseFrom(c, input, cur);
  await openMonth(c, cur.warehouseId, `${cur.date}T09:00:00Z`); await openMonth(c, x.warehouseId, `${x.date}T09:00:00Z`); // V3-87
  Object.assign(cur, x);
  c.log('PATCH', `/warehouse/expenses/${id}`, { recordType: 'warehouse-expense', recordId: id, summary: `${x.category} ${x.currency} ${x.amount}${notes.get(input) ?? ''}` });
  return c.commit(cur);
}
export async function deleteExpense(c: Ctx, id: ID): Promise<boolean> {
  start(c); feat(c, 'warehouse-expenses');
  const cur = (m.db.expenses ?? []).find((e) => e.id === id);
  if (!cur || !M.seesWarehouse(u(c), cur.warehouseId)) throw c.httpErr('Expense not found', 404);
  if (!M.canEditExpense(u(c), cur)) throw c.httpErr('Only the person who recorded it or a director removes an expense', 403);
  await openMonth(c, cur.warehouseId, `${cur.date}T09:00:00Z`); // V3-87
  m.db.expenses = m.db.expenses!.filter((e) => e.id !== id);
  c.log('DELETE', `/warehouse/expenses/${id}`, { recordType: 'warehouse-expense', recordId: id, summary: `removed ${cur.category} ${cur.currency} ${cur.amount}`, before: { category: cur.category, amount: cur.amount, currency: cur.currency, date: cur.date } });
  return c.commit(true);
}
/** V3-68: the receipt's "Damaged goods" expense at the receiving warehouse (damaged cases × landing cost per case, USD; V3-70:
 *  short cases go to the transporter, recordShort). One per receipt: running it again replaces it, and a receipt with nothing
 *  damaged removes it. Same rule as the API. */
export function recordDamage(ack: Pick<import('../types').Acknowledgement, 'id' | 'warehouseId' | 'shipmentId' | 'at' | 'lines'>, byUserId: ID) {
  fill();
  const list = (m.db.expenses ??= []); const id = M.damageExpenseId(ack.id);
  const i = list.findIndex((e) => e.ackId === ack.id || e.id === id);
  const sh = m.db.shipments.find((s) => s.id === ack.shipmentId); const w = wh(ack.warehouseId);
  const perCase = M.landingPerCase(m.landingData(), ack.shipmentId); // V3-67: per product, with the split of Settings
  const d = w ? M.damageExpenseOf(ack.lines, perCase, (pid) => seed.products.find((p) => p.id === pid)?.brand ?? pid) : null;
  if (!d || !(d.amount > 0)) { if (i >= 0) list.splice(i, 1); return null; }
  const x: WarehouseExpense = { id, warehouseId: w!.id, receivingCompanyId: w!.receivingCompanyId, date: ack.at.slice(0, 10), category: 'Damaged goods', amount: d.amount, currency: 'USD', fxRate: 1, amountUsd: d.amount,
    taxRate: 0, taxAmount: 0, reference: sh?.ref ?? null, note: d.note, detail: null, receipt: null, byUserId: i >= 0 ? list[i].byUserId : byUserId, at: i >= 0 ? list[i].at : new Date().toISOString(), ackId: ack.id };
  if (i >= 0) list[i] = x; else list.push(x);
  m.save();
  return x;
}

/** V3-70: the receipt's "Missing cases" charge to the transport provider of the trip (short cases × landing cost per case,
 *  USD), taken off what is owed for the trip. One per receipt: running it again replaces it, nothing short removes it. Same
 *  rule as the API (transport-deduction.ts). */
export function recordShort(ack: Pick<import('../types').Acknowledgement, 'id' | 'shipmentId' | 'lines'>, byUserId: ID) {
  const list = (m.db.deductions ??= []); const i = list.findIndex((x) => x.ackId === ack.id);
  const sh = m.db.shipments.find((s) => s.id === ack.shipmentId);
  const d = sh && ack.lines.some((l) => M.shortCases(l) > 0) ? M.transportDeductionOf(ack.lines, M.landingPerCase(m.landingData(), ack.shipmentId), (pid) => seed.products.find((p) => p.id === pid)?.brand ?? pid) : null;
  if (!d || !(d.amountUsd > 0)) { if (i >= 0) { list.splice(i, 1); m.save(); } return null; }
  const x: import('../types').TransportDeduction = { id: i >= 0 ? list[i].id : M.transportDeductionId(ack.id), entityId: sh!.entityId, shipmentId: sh!.id, ackId: ack.id, providerId: m.db.trucks.find((t) => t.id === sh!.legs[0]?.truckId)?.providerId ?? null,
    cases: d.cases, amountUsd: d.amountUsd, note: d.note, byUserId: i >= 0 ? list[i].byUserId : byUserId, at: i >= 0 ? list[i].at : new Date().toISOString() };
  if (i >= 0) list[i] = x; else list.push(x);
  m.save();
  return x;
}

// ---- B-02 warehouse inventory (quantities only) --------------------------------------------------------------------------
const myWarehouses = (c: Ctx) => seed.warehouses.filter((w) => M.seesWarehouse(u(c), w.id)).map((w) => w.id);
export async function warehouseStock(c: Ctx, f: { warehouseId?: ID; from?: string; to?: string } = {}): Promise<WarehouseStockRow[]> {
  start(c); if (!c.current?.roles.includes('truck_planner')) feat(c, 'warehouse-stock', 'Warehouse inventory is for the receivers and the directors'); // V3-85: the officer raises transfers
  if (f.warehouseId && !M.readsTransferStock(u(c), f.warehouseId)) throw c.httpErr('Not your warehouse', 403);
  const whs = f.warehouseId ? [f.warehouseId] : seed.warehouses.filter((w) => M.readsTransferStock(u(c), w.id)).map((w) => w.id);
  const from = f.from ? Date.parse(f.from) : Date.now() - 30 * 864e5;
  const rows = M.warehouseStock(m.db.stockMoves.filter((x) => c.inScope(x.entityId)), m.db.acks.filter((a) => c.inScope(a.entityId)), { warehouseIds: whs, from, to: f.to ? Date.parse(f.to) : undefined });
  return c.wait(rows.filter((r) => r.held || r.received || r.transfersIn || r.sold || r.opening));
}
const heldOf = (c: Ctx, e: ID, w: ID, p: ID) => M.warehouseStock(m.db.stockMoves.filter((x) => x.entityId === e && x.warehouseId === w && x.productId === p), [], { warehouseIds: [w] })[0]?.held ?? 0;
export async function adjust(c: Ctx, input: StockAdjustInput): Promise<StockAdjustment> {
  start(c); feat(c, 'warehouse-stock');
  if (!wh(input?.warehouseId)) throw c.httpErr('Pick the warehouse', 422);
  if (!M.canRecordWarehouse(u(c), input.warehouseId)) throw c.httpErr('You record stock for your own warehouses only', 403);
  const errs = M.validateAdjust(input); if (errs.length) throw c.httpErr(errs.join('; '), 422);
  if (!seed.products.some((p) => p.id === input.productId)) throw c.httpErr('Unknown product', 422);
  const entityId = input.entityId ?? seed.entityOfProduct(input.productId);
  if (!c.inScope(entityId)) throw c.httpErr('That belongs to another company', 403);
  const held = heldOf(c, entityId, input.warehouseId, input.productId);
  const mv = M.adjustmentMove(input, held);
  if (held + mv.effect < 0) throw c.httpErr(`Only ${held} cases held. You cannot take out ${-mv.effect}`, 422);
  const at = new Date().toISOString();
  await openMonth(c, input.warehouseId, at); // V3-87
  const ref = `ADJ-${at.slice(0, 10).replace(/-/g, '')}-${input.warehouseId.slice(2).toUpperCase()}`;
  const note = input.note?.trim() || null;
  const low = m.lowStockWatch([{ entityId, warehouseId: input.warehouseId, productId: input.productId }]); // V3-46 (RC-3)
  m.db.stockMoves.push({ entityId, warehouseId: input.warehouseId, productId: input.productId, kind: mv.kind, qty: mv.qty, at, ref, reason: mv.reason, note, byUserId: c.current!.id });
  if (mv.effect < 0) low();
  c.log('POST', '/warehouse/stock-adjustments', { recordType: 'stock', recordId: `${input.warehouseId}/${input.productId}`, entityId, summary: `${mv.reason}: ${mv.effect >= 0 ? '+' : ''}${mv.effect} ${seed.products.find((p) => p.id === input.productId)?.brand ?? ''}`, before: { held }, after: { held: held + mv.effect } });
  return c.commit({ entityId, warehouseId: input.warehouseId, productId: input.productId, kind: input.kind, qty: mv.effect, counted: input.kind === 'count' ? input.counted ?? null : null, reason: mv.reason, note, at, byUserId: c.current!.id, ref });
}
export async function adjustments(c: Ctx, f: { warehouseId?: ID } = {}): Promise<StockAdjustment[]> {
  start(c); feat(c, 'warehouse-stock');
  const whs = f.warehouseId ? [f.warehouseId] : myWarehouses(c);
  if (f.warehouseId && !M.seesWarehouse(u(c), f.warehouseId)) throw c.httpErr('Not your warehouse', 403);
  return c.wait(M.adjustmentsOf(m.db.stockMoves.filter((x) => whs.includes(x.warehouseId) && c.inScope(x.entityId))).slice(0, 200));
}

// ---- B-03 re-export orders -------------------------------------------------------------------------------------------------
const orderOut = (o: ReexportOrder): ReexportOrder => ({ ...o, status: M.reexportStatus(o, o.shipmentId ? m.db.shipments.find((s) => s.id === o.shipmentId) : null) });
const seesOrder = (c: Ctx, o: ReexportOrder) => c.inScope(o.entityId) && M.seesReexport(u(c), o);
export async function listReexports(c: Ctx, f: { all?: boolean } = {}): Promise<ReexportOrder[]> {
  start(c); feat(c, 're-export', 'Goods transfers are for Asie, Yonas, the transport manager and the directors');
  m.db.shipments.forEach((s) => (s.status = m.deriveShipmentStatus(s)));
  const prices = m.db.sellingPrices ?? [];
  const toPrice = (o: ReexportOrder) => { const sh = o.shipmentId ? m.db.shipments.find((s) => s.id === o.shipmentId) : undefined; return sh ? { toPrice: productsToPrice(sh, prices) } : {}; }; // V3-75
  // V3-85: `all` = every company the person works for (people without the Group view)
  const allowed = (c.current as (User & { allowedEntityIds?: ID[] }) | null)?.allowedEntityIds ?? [];
  const sees = (o: ReexportOrder) => (f.all ? allowed.includes(o.entityId) && M.seesReexport(u(c), o) : seesOrder(c, o));
  const strip = (o: ReexportOrder) => (M.seesTransferPrices(u(c)) ? o : M.withoutTransferPrices(o)); // V3-85: loaders see no prices
  return c.wait((m.db.reexports ?? []).filter(sees).map((o) => strip({ ...orderOut(o), ...toPrice(o) })).reverse());
}
export async function getReexport(c: Ctx, id: ID): Promise<ReexportOrder | null> {
  start(c); feat(c, 're-export');
  const o = (m.db.reexports ?? []).find((x) => x.id === id);
  return c.wait(o && seesOrder(c, o) ? (M.seesTransferPrices(u(c)) ? orderOut(o) : M.withoutTransferPrices(orderOut(o))) : null);
}
function checkLines(c: Ctx, entityId: ID, from: ID, lines: { productId: ID; qty: number }[]) {
  if (!Array.isArray(lines) || !lines.length) throw c.httpErr('Add at least one product', 422);
  const seen = new Set<ID>();
  for (const l of lines) {
    if (!seed.products.some((p) => p.id === l?.productId)) throw c.httpErr('Unknown product', 422);
    if (seen.has(l.productId)) throw c.httpErr('Each product once per order', 422); seen.add(l.productId);
    if (!(Number.isInteger(l.qty) && l.qty > 0)) throw c.httpErr('Each line needs a whole number of cases above zero', 422);
    const held = heldOf(c, entityId, from, l.productId);
    if (l.qty > held) throw c.httpErr(`Only ${held} cases of ${seed.products.find((p) => p.id === l.productId)?.brand} in stock at ${wh(from)?.name}`, 422);
  }
}
export async function createReexport(c: Ctx, input: ReexportInput): Promise<ReexportOrder> {
  start(c); feat(c, 're-export');
  const from = wh(input?.fromWarehouseId); if (!from) throw c.httpErr('Pick the warehouse the goods leave from', 422);
  if (!M.canRaiseReexport(u(c), from.id)) throw c.httpErr('Goods transfers are raised by the warehouse that sends them', 403);
  const dest = input.toWarehouseId ? wh(input.toWarehouseId) : undefined;
  if (input.toWarehouseId && (!dest || dest.id === from.id)) throw c.httpErr('Pick the warehouse the goods go to', 422);
  const routeId = input.routeId ?? (dest ? M.transferRoute(m.db.routes, from, dest)?.id : M.REEXPORT_ROUTE);
  if (!routeId) throw c.httpErr(`There is no route from ${warehouseName(from)} to ${warehouseName(dest!)} yet. Add it in Master data, Routes & checkpoints`, 422);
  const route = m.db.routes.find((r) => r.id === routeId); if (!route) throw c.httpErr('Route not found', 422);
  const to = seed.warehouses.find((w) => w.id === (input.toWarehouseId ?? '') || (!input.toWarehouseId && w.checkpointId === route.stops.at(-1)!.checkpointId));
  if (!to || to.id === from.id) throw c.httpErr('Pick the warehouse the goods go to', 422);
  if (route.stops[0].checkpointId !== from.checkpointId || route.stops.at(-1)!.checkpointId !== to.checkpointId) throw c.httpErr(`The route must run from ${warehouseName(from)} to ${warehouseName(to)}`, 422);
  const entityId = c.writeEntity(input.entityId ?? null);
  checkLines(c, entityId, from.id, input.lines);
  { const e = M.transferPriceError(input.lines, warehouseName(to)); if (e) throw c.httpErr(e, 422); } // V3-85: the new prices there, set now
  if (input.truckId !== undefined || input.driverId !== undefined) checkTruck(c, input.truckId, input.driverId, input.lines.reduce((a, l) => a + l.qty, 0), { fromWarehouseId: from.id }); // V3-85
  if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 500)) throw c.httpErr('Note must be text (500 characters at most)', 422);
  const at = new Date().toISOString();
  const rc = seed.receivingCompanies.find((x) => x.id === from.receivingCompanyId)?.name ?? 'RX';
  const o: ReexportOrder = { id: m.uid('rx'), ref: M.nextReexportRef((m.db.reexports ?? []).map((x) => x.ref), rc, new Date().getFullYear()), entityId, fromWarehouseId: from.id, toWarehouseId: to.id, routeId,
    lines: input.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: Math.round(Number(l.price) * 100) / 100, priceById: c.current!.id })), status: 'Open', note: input.note?.trim() || null, createdById: c.current!.id, createdAt: at,
    followUpById: seed.users.find((x) => x.roles.includes('truck_planner'))?.id ?? null, truckId: input.truckId ?? null, driverId: input.driverId ?? null };
  (m.db.reexports ??= []).push(o);
  if (o.truckId) queueOps(from.id, { kind: 'assign', truckId: o.truckId }, o); // V3-93: the truck waits there for it
  m.notify('Goods transfer raised', `${o.ref}: ${o.lines.reduce((a, l) => a + l.qty, 0).toLocaleString('en-US')} cases ${warehouseName(from)} → ${warehouseName(to)}`, `#/re-exports`, ['truck_planner', 'director'], entityId);
  c.log('POST', '/reexports', { recordType: 'reexport', recordId: o.id, entityId, summary: `${o.ref} raised`, after: { lines: o.lines } });
  return c.commit(o);
}
export async function loadReexport(c: Ctx, id: ID, input: ReexportLoadInput): Promise<ReexportOrder> {
  start(c); feat(c, 're-export');
  const o = (m.db.reexports ?? []).find((x) => x.id === id);
  if (!o || !seesOrder(c, o)) throw c.httpErr('Goods transfer not found', 404);
  if (!M.canLoadReexport(u(c), o.fromWarehouseId)) throw c.httpErr('The warehouse that sends it loads it', 403);
  if (o.status !== 'Open') throw c.httpErr('This order is already loaded', 409);
  let truckId = input?.truckId, driverId = input?.driverId;
  // V3-88: the agreed transport price at loading (people with truck expenses only, like Record loading)
  const price = R.hasFeature(u(c).roles, 'truck-expenses') && Number(input?.agreedTransport) > 0 ? Number(input!.agreedTransport) : null;
  const priced = price === null ? null : mockSane('transport', price, input?.transportCurrency, Date.now(), input?.confirmUnusual);
  if (input?.market) {
    const reg = R.normReg(input.market.reg);
    if (!reg || !input.market.driverName?.trim()) throw c.httpErr('Truck registration and driver name are required', 422);
    if (m.db.trucks.some((t) => R.normReg(t.reg).replace(/\s/g, '') === reg.replace(/\s/g, ''))) throw c.httpErr(`${reg} is already registered. Pick it from the list`, 409);
    const name = input.market.company?.trim() || 'Market truck';
    const provider = m.db.providers.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? (() => { const p = { id: m.uid('pr'), name, kind: 'market' as const, regular: false, phone: '', active: true }; m.db.providers.push(p); return p; })();
    const driver = { id: m.uid('d'), name: input.market.driverName.trim(), phone: input.market.driverPhone?.trim() ?? '', licence: '', providerId: provider.id, hasApp: false };
    m.db.drivers.push(driver);
    const truck = { id: m.uid('t'), providerId: provider.id, reg, trailer: (input.market.trailer ?? '').trim().toUpperCase(), capacityCases: input.market.capacityCases || R.TRUCK_CASES, defaultDriverId: driver.id };
    m.db.trucks.push(truck); truckId = truck.id; driverId = driver.id;
  }
  if (!m.db.trucks.some((t) => t.id === truckId)) throw c.httpErr('Pick the truck', 422);
  if (!m.db.drivers.some((d) => d.id === driverId)) throw c.httpErr('Pick the driver', 422);
  if (!input?.market) { const lim = M.transferTruckError(m.db.trucks.find((x) => x.id === truckId)!, o.lines.reduce((a, l) => a + (Number(input?.loadedQty?.[l.productId] ?? l.qty) || 0), 0), false, m.db.moneySettings); if (lim) throw c.httpErr(lim, 422); if (truckBusy(truckId!, o)) throw c.httpErr(M.transferTruckError(m.db.trucks.find((x) => x.id === truckId)!, 0, 'queued')!, 409); } // V3-85, V3-88
  { const t = m.db.trucks.find((x) => x.id === truckId)!; const e = onTripError(t, m.db.shipments.flatMap((s) => s.legs)); if (e) throw c.httpErr(e, 409); } // V3-47 (QA-9)
  const lines = o.lines.map((l) => { const q = input.loadedQty?.[l.productId]; return { productId: l.productId, qty: q === undefined ? l.qty : Math.round(Number(q)) }; });
  if (lines.some((l) => !(Number.isInteger(l.qty) && l.qty >= 0))) throw c.httpErr('Loaded cases must be whole numbers ≥ 0', 422);
  const loaded = lines.filter((l) => l.qty > 0);
  checkLines(c, o.entityId, o.fromWarehouseId, loaded);
  const to = wh(o.toWarehouseId)!, from = wh(o.fromWarehouseId)!;
  const at = Date.now();
  await m.landedReady; const av = m.valuation(); const transferBase = transferBaseFor(m.landingData(), from.id, loaded.map((l) => l.productId), (pid) => av?.of(pid, from.id, o.entityId)); // V3-87: the running average // V3-75: the sending warehouse's landing, recorded
  const sh: Shipment = { id: m.uid('shp'), entityId: o.entityId, ref: o.ref, poId: o.id, truckNo: 1, receivingCompanyId: to.receivingCompanyId, warehouseId: to.id, legs: [], status: 'Loaded', fromWarehouseId: from.id, parentShipmentId: null, originShipmentId: null, transferBase };
  m.db.shipments.push(sh);
  const low = m.lowStockWatch(loaded.map((l) => ({ entityId: o.entityId, warehouseId: from.id, productId: l.productId }))); // V3-47 (QA-10)
  for (const l of loaded) m.db.stockMoves.push({ entityId: o.entityId, warehouseId: from.id, productId: l.productId, kind: 'transferOut', qty: l.qty, at: new Date(at).toISOString(), ref: o.ref });
  low();
  const leg = m.addLeg(sh.id, o.routeId, truckId!, driverId!, at + 2 * 36e5, loaded.map((l) => ({ productId: l.productId, loadedQty: l.qty })));
  leg.status = 'Loaded'; sh.status = m.deriveShipmentStatus(sh);
  if (price !== null) { const cur = priced!.check.currency as import('../types').Currency; const rate = R.fxFor(m.db.fxRates ?? seed.seedFxRates(), cur, at); m.db.costs.push({ id: m.uid('cost'), entityId: sh.entityId, shipmentId: sh.id, legId: leg.id, kind: 'Transport', amount: price, currency: cur, docRef: `Agreed at loading ${new Date(at).toISOString().slice(0, 10)}`, fxRate: rate, amountUsd: Math.round((price / rate) * 100) / 100 }); }
  queueOps(from.id, { kind: 'load', truckId, prevTruckId: o.truckId }, { entityId: o.entityId, driverId }); // V3-93: the truck leaves the warehouse queue
  Object.assign(o, { status: 'Loaded', shipmentId: sh.id, truckId, driverId, loadedById: c.current!.id, loadedAt: new Date(at).toISOString(), lines: o.lines.map((l) => ({ ...l, loadedQty: lines.find((x) => x.productId === l.productId)!.qty })) });
  m.notify('Goods transfer loaded', `${o.ref}: ${m.truckReg(truckId!)} loaded at ${warehouseName(from)} for ${warehouseName(to)}`, `#/shipments/${sh.id}`, ['receiver', 'truck_planner', 'director'], o.entityId);
  c.log('POST', `/reexports/${id}/load`, { recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref} loaded on ${m.truckReg(truckId!)}` });
  return c.commit(M.seesTransferPrices(u(c)) ? orderOut(o) : M.withoutTransferPrices(orderOut(o)));
}
export async function cancelReexport(c: Ctx, id: ID, reason?: string): Promise<ReexportOrder> {
  start(c); feat(c, 're-export');
  const o = (m.db.reexports ?? []).find((x) => x.id === id);
  if (!o || !seesOrder(c, o)) throw c.httpErr('Goods transfer not found', 404);
  if (!(M.canRaiseReexport(u(c), o.fromWarehouseId) || A_isDirector(c))) throw c.httpErr('Only the warehouse that sends it or a director cancels it', 403);
  if (o.status !== 'Open') throw c.httpErr('Only an order not loaded yet can be cancelled', 409);
  o.status = 'Cancelled'; o.note = [o.note, reason ? `Cancelled: ${reason}` : 'Cancelled'].filter(Boolean).join(' · ');
  queueOps(o.fromWarehouseId, { kind: 'cancel', truckId: o.truckId }, o); // V3-93: its truck waits again
  c.log('POST', `/reexports/${id}/cancel`, { recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref} cancelled` });
  return c.commit(orderOut(o));
}
/** V3-75: stages and prices at the receiving warehouse of a transfer (goods transfer or goods sent on), as the server. */
export async function transferView(c: Ctx, shipmentId: ID): Promise<TransferView> {
  start(c); feat(c, 're-export');
  await m.landedReady;
  const sh = m.db.shipments.find((s) => s.id === shipmentId);
  if (!sh || !sh.fromWarehouseId || !c.inScope(sh.entityId) || !M.seesReexport(u(c), { fromWarehouseId: sh.fromWarehouseId, toWarehouseId: sh.warehouseId })) throw c.httpErr('Goods transfer not found', 404);
  sh.status = m.deriveShipmentStatus(sh);
  const o = (m.db.reexports ?? []).find((x) => x.shipmentId === sh.id) ?? null;
  const ack = m.db.acks.find((a) => a.id === sh.legs.at(-1)?.ackId) ?? null;
  const dt = m.landingData(), figures = M.transferFigures(u(c), sh.fromWarehouseId, sh.warehouseId), received = sh.status === 'Acknowledged'; // V3-85
  return c.wait({
    shipmentId: sh.id, ref: sh.ref, entityId: sh.entityId, fromWarehouseId: sh.fromWarehouseId, toWarehouseId: sh.warehouseId, received, orderId: o?.id ?? null,
    stages: transferStages(sh, o, ack, (id) => seed.users.find((x) => x.id === id)?.name),
    lines: transferPriceLines(dt, sh, m.db.sellingPrices ?? [], dt.targetMargin ?? 0.2, figures, undefined, o && M.seesTransferPrices(u(c)) ? o : null),
    canSetPrice: false, showsLanding: figures !== 'none', showsBuildUp: figures === 'full', ...(figures !== 'none' ? { targetMargin: dt.targetMargin ?? 0.2 } : {}),
    costsEntered: M.tripCostsEntered(m.db.costs, sh.id, M.noExtraCosts(sh)),
  });
}
/** V3-85: a truck from the list for a transfer (same checks as the API). */
function checkTruck(c: Ctx, truckId: unknown, driverId: unknown, cases: number, o: { fromWarehouseId: ID; truckId?: ID | null }) {
  const t = m.db.trucks.find((x) => x.id === truckId); if (!t) throw c.httpErr('Pick the truck', 422);
  if (!m.db.drivers.some((d) => d.id === driverId)) throw c.httpErr('Pick the driver', 422);
  const e = M.transferTruckError(t, cases, truckBusy(t.id, o) ?? m.db.shipments.some((s) => s.legs.some((l) => l.truckId === t.id && l.status !== 'Acknowledged' && l.status !== 'Cancelled')), m.db.moneySettings);
  if (e) throw c.httpErr(e, 409);
}
/** V3-88, V3-93: waiting in another queue or assigned to another open transfer (the API's truckBusy). */
const truckBusy = (truckId: ID, o: { fromWarehouseId: ID; truckId?: ID | null }): 'queued' | undefined => transferTruckBusy(m.db.waiting, truckId, o);
/** V3-93: a transfer's changes to the queue at its sending warehouse (as the API), then the queue renumbered. */
function queueOps(wh: ID, ev: Parameters<typeof transferQueueOps>[2], add: { entityId: ID; driverId?: ID | null }) {
  for (const op of transferQueueOps(m.db.waiting, wh, ev)) {
    if (op.kind === 'add') { m.db.waiting.push({ id: m.uid('wl'), entityId: add.entityId, loadingPointId: wh, truckId: op.truckId, driverId: add.driverId ?? '', arrivedAt: new Date().toISOString(), position: 0, status: op.status }); continue; }
    const e = m.db.waiting.find((w) => w.id === op.id)!; e.status = op.status; if (op.position !== undefined) e.position = op.position; if (op.status === 'Assigned') e.entityId = add.entityId;
  }
  m.db.waiting.filter((w) => w.loadingPointId === wh && w.status === 'Waiting').sort((a, b) => a.position - b.position || a.arrivedAt.localeCompare(b.arrivedAt)).forEach((w, k) => (w.position = k + 1));
}
/** V3-85: change the new prices of an open transfer (the people who raise it; same rules as the API). */
export async function setReexportPrices(c: Ctx, id: ID, input: { prices?: Record<ID, number> }): Promise<ReexportOrder> {
  start(c); feat(c, 're-export');
  const o = (m.db.reexports ?? []).find((x) => x.id === id);
  if (!o || !seesOrder(c, o)) throw c.httpErr('Goods transfer not found', 404);
  if (!M.canRaiseReexport(u(c), o.fromWarehouseId)) throw c.httpErr('The prices are set by the warehouse that sends it, the transport manager or a director', 403);
  if (o.status !== 'Open') throw c.httpErr('This transfer is already loaded. Change the prices in Selling prices', 409);
  const lines = o.lines.map((l) => (input?.prices && l.productId in input.prices ? { ...l, price: Number(input.prices[l.productId]), priceById: c.current!.id } : l));
  { const e = M.transferPriceError(lines, warehouseName(wh(o.toWarehouseId)!)); if (e) throw c.httpErr(e, 422); }
  const before = Object.fromEntries(o.lines.map((l) => [l.productId, l.price ?? null]));
  o.lines = lines.map((l) => ({ ...l, price: Math.round(Number(l.price) * 100) / 100 }));
  c.log('POST', `/reexports/${id}/prices`, { recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref}: new prices at ${warehouseName(wh(o.toWarehouseId)!)}`, before: { prices: before }, after: { prices: Object.fromEntries(o.lines.map((l) => [l.productId, l.price])) } });
  return c.commit(orderOut(o));
}
/** V3-85: pricing a transfer (information), as the API. */
export async function transferEstimate(c: Ctx, q: { from: ID; to: ID; entityId?: ID; productIds: ID[] }): Promise<import('../types').TransferEstimate> {
  start(c); feat(c, 're-export');
  if (!wh(q.from) || !wh(q.to)) throw c.httpErr('Pick the warehouses', 422);
  if (!M.canRaiseReexport(u(c), q.from)) throw c.httpErr('Goods transfers are raised by the warehouse that sends them', 403);
  await m.landedReady;
  const entityId = q.entityId ?? c.writeEntity(null), dt = m.landingData();
  const av = m.valuation(); // V3-87
  return c.wait(transferEstimateOf(transferBaseFor(dt, q.from, q.productIds, (pid) => av?.of(pid, q.from, entityId)), estTransferPerCase(m.db.shipments, m.db.costs, q.from, q.to), m.db.sellingPrices ?? [], { from: q.from, to: q.to, entityId, productIds: q.productIds }, dt.targetMargin ?? 0.2));
}
/** V3-85: a received transfer puts its new prices in force at the receiving warehouse (as the API). */
export function applyTransferPrices(sh: Shipment, at: string) {
  const o = (m.db.reexports ?? []).find((x) => x.shipmentId === sh.id); if (!o) return;
  for (const x of pricesToApply(o)) {
    (m.db.sellingPrices ??= []).push({ id: m.uid('sp'), entityId: sh.entityId, productId: x.productId, warehouseId: sh.warehouseId, price: x.price, currency: 'USD', from: at.slice(0, 10), note: `Set on transfer ${o.ref}`, byUserId: x.byUserId, at, shipmentId: sh.id });
    m.audit(x.byUserId, 'POST', '/selling-prices', { recordType: 'selling-price', recordId: `${x.productId}/${sh.warehouseId}`, entityId: sh.entityId, summary: `Price at ${warehouseName(wh(sh.warehouseId)!)} set on transfer ${o.ref} by ${seed.users.find((y) => y.id === x.byUserId)?.name ?? x.byUserId}: USD ${x.price}` });
  }
}
/** V3-85: the truck and driver of an open transfer, before loading (the people who raise it). */
export async function assignReexportTruck(c: Ctx, id: ID, input: { truckId?: ID; driverId?: ID }): Promise<ReexportOrder> {
  start(c); feat(c, 're-export');
  const o = (m.db.reexports ?? []).find((x) => x.id === id);
  if (!o || !seesOrder(c, o)) throw c.httpErr('Goods transfer not found', 404);
  if (!M.canRaiseReexport(u(c), o.fromWarehouseId)) throw c.httpErr('The truck is assigned by the warehouse that sends it, the transport manager or a director', 403);
  if (o.status !== 'Open') throw c.httpErr('This transfer is already loaded', 409);
  checkTruck(c, input?.truckId, input?.driverId, o.lines.reduce((a, l) => a + l.qty, 0), o);
  const before = { truckId: o.truckId ?? null, driverId: o.driverId ?? null };
  queueOps(o.fromWarehouseId, { kind: 'assign', truckId: input.truckId, prevTruckId: o.truckId }, { entityId: o.entityId, driverId: input.driverId }); // V3-93: from the warehouse queue
  Object.assign(o, { truckId: input.truckId, driverId: input.driverId });
  c.log('POST', `/reexports/${id}/truck`, { recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref}: truck ${m.truckReg(input.truckId!)}`, before, after: { truckId: o.truckId, driverId: o.driverId } });
  return c.commit(orderOut(o));
}
const A_isDirector = (c: Ctx) => !!c.current?.roles.some((r) => r === 'director' || r === 'admin');

// ---- B-05 selling prices --------------------------------------------------------------------------------------------------
export async function listPrices(c: Ctx): Promise<SellingPrice[]> {
  const own = !!c.current && !R.hasFeature(c.current.roles, 'selling-prices') && R.sellsOwnOnly(c.current.roles);
  start(c); if (!own) feat(c, 'selling-prices', 'Selling prices are set by the directors');
  return c.wait((m.db.sellingPrices ?? []).filter((p) => c.inScope(p.entityId) && (!own || !p.warehouseId || c.current!.warehouseIds.includes(p.warehouseId))).slice().sort((a, b) => (a.from < b.from ? 1 : -1)));
}
export async function setPrice(c: Ctx, input: SellingPriceInput): Promise<SellingPrice> {
  start(c);
  // V3-75: directors any price; a warehouse manager for their own warehouse only (never company-wide)
  if (!c.current) throw c.httpErr('Sign in first', 401);
  if (!R.hasFeature(c.current.roles, 'selling-prices')) { const e = M.sellingPriceAccessError(c.current, input?.warehouseId ?? null); if (e) throw c.httpErr(e, 403); }
  const errs = M.validateSellingPrice(input ?? {}, { productIds: seed.products.map((p) => p.id), warehouseIds: seed.warehouses.map((w) => w.id) });
  if (errs.length) throw c.httpErr(errs.join('; '), 422);
  let shipmentId: ID | null = null;
  if (input.shipmentId) {
    const sh = m.db.shipments.find((s) => s.id === input.shipmentId);
    if (!sh || !sh.fromWarehouseId || sh.warehouseId !== input.warehouseId || !c.inScope(sh.entityId)) throw c.httpErr('That transfer did not come to this warehouse', 422);
    shipmentId = sh.id; input = { ...input, entityId: input.entityId ?? sh.entityId };
  }
  const entityId = c.writeEntity(input.entityId ?? null);
  const x: SellingPrice = { id: m.uid('sp'), entityId, productId: input.productId, warehouseId: input.warehouseId ?? null, price: Math.round(input.price * 100) / 100, currency: 'USD', from: input.from ?? day(), note: input.note?.trim() || null, byUserId: c.current!.id, at: new Date().toISOString(), shipmentId };
  const before = M.sellingPriceFor(m.db.sellingPrices ?? [], entityId, x.warehouseId, x.productId, x.from);
  (m.db.sellingPrices ??= []).push(x);
  const rec = typeof input.recommended === 'number' ? `, recommended USD ${input.recommended}` : '', where = x.warehouseId ? ` at ${warehouseName(wh(x.warehouseId)!)}` : '';
  c.log('POST', '/selling-prices', { recordType: 'selling-price', recordId: `${x.productId}/${x.warehouseId ?? 'all'}`, entityId, summary: `${seed.products.find((p) => p.id === x.productId)?.brand}: USD ${x.price}${where} from ${x.from}${rec}`, before: { price: before }, after: { price: x.price, from: x.from, ...(shipmentId ? { shipmentId } : {}), ...(rec ? { recommended: input.recommended } : {}) } });
  return c.commit(x);
}

// ---- B-04 transport fees ----------------------------------------------------------------------------------------------------
export async function fees(c: Ctx) {
  start(c);
  if (!c.current || !R.hasFeature(c.current.roles, 'transport-fees')) throw c.httpErr('Transport fees are for the transport manager and the directors', 403);
  const shs = m.db.shipments.filter((s) => c.inScope(s.entityId) && c.seesSh(s) && s.legs.length);
  shs.forEach((s) => (s.status = m.deriveShipmentStatus(s)));
  const rx = new Map((m.db.reexports ?? []).filter((o) => o.shipmentId).map((o) => [o.shipmentId!, o]));
  const loadedAt = (id: ID) => {
    const s = shs.find((x) => x.id === id)!;
    return rx.get(id)?.loadedAt ?? m.db.loadings.find((l) => l.poId === s.poId && l.truckNo === s.truckNo && l.status === 'Loaded' && !s.fromWarehouseId)?.loadedAt ?? s.legs[0].passes[0]?.departedAt ?? s.legs[0].departedAt ?? null;
  };
  return c.wait(M.feeRows({ shipments: shs, costs: m.db.costs, payments: m.db.payments, loadedAt, providerOf: (t) => m.db.trucks.find((x) => x.id === t)?.providerId ?? null, now: Date.now(), cfg: c.config, reexportIds: new Set(rx.keys()), deductions: m.db.deductions ?? [] }).reverse());
}

// ---- B-06/B-07 combined performance report (directors) ----------------------------------------------------------------------
export async function performance(c: Ctx, f: PerfFilter = {}) {
  start(c); feat(c, 'performance', 'The combined performance report is for the directors');
  if (f.entityId && !c.inScope(f.entityId)) throw c.httpErr('That belongs to another company', 403);
  return c.wait(performanceReport({ ...c.reportData(), expenses: m.db.expenses ?? [], sellingPrices: m.db.sellingPrices ?? [], allocation: c.config.costs?.allocation ?? 'quantity', split: m.db.moneySettings?.commonSplit ?? 'cases' }, f)); // V3-70: the landing cost split
}

/** V3-47 (UI-A1, FA-2): trucks in a queue or on a trip in any company, only where they are (the API's GET /trucks/busy). */
export function busyTrucks(roles: Role[]): BusyTruck[] {
  if (!R.hasFeature(roles, 'loading') && !R.hasFeature(roles, 'trucks') && !R.hasFeature(roles, 're-export')) return []; // V3-85: the transfer truck picker
  const out = new Map<ID, BusyTruck>();
  const cp = (id: ID) => (seed.checkpoints.find((c) => c.id === id)?.name ?? '').split(' (')[0];
  for (const sh of m.db.shipments) for (const l of sh.legs) if (l.truckId && l.status !== 'Acknowledged' && l.status !== 'Cancelled') out.set(l.truckId, { truckId: l.truckId, why: 'trip', place: `on a trip to ${cp(l.toId)}`.trim() });
  // V3-93: one source: PO queues and warehouse queues (a truck assigned to an open goods transfer is Assigned there)
  for (const w of m.db.waiting) if (w.status === 'Waiting' || w.status === 'Assigned') { const s = seed.suppliers.find((x) => x.id === w.loadingPointId), x = wh(w.loadingPointId); out.set(w.truckId, { truckId: w.truckId, why: 'queued', place: x ? (w.status === 'Assigned' ? `waiting to load at ${warehouseName(x)}` : `in the ${warehouseName(x)} queue`) : `in the ${s?.code ?? ''} ${s?.city ?? ''} queue`.replace(/\s+/g, ' '), at: w.loadingPointId }); }
  return [...out.values()];
}

/** V3-46 (PL-1): cases the truck did not take are not lost, the planner of the pair decides whether to order them again.
 *  V3-47 (QA-14): a truck loaded below its minimum with nothing left behind: the planner is told too. */
export function loadNotices(po: { id: ID; ref: string; entityId: ID; supplierId: ID }, ld: { truckNo: number; status: string; lines: { orderedQty: number; loadedQty: number }[] }, reg: string, rev: { id: ID; ref: string } | null, check: { loaded: number; truckMin: number; partLoadReason?: string }) {
  const short = R.notLoaded([ld]).byTruck[0];
  const planners = () => pairPlanners(m.people(), po.entityId, po.supplierId).map((u) => u.id);
  if (rev && short) m.notifyUsers(planners(), 'Cases not loaded', `${rev.ref}: ${R.notLoadedText(short.truckNo, short.ordered, short.loaded)} (${reg})${check.partLoadReason ? `, below the truck minimum: ${check.partLoadReason}` : ''}. Order them again if they are still needed`, `#/pos/${rev.id}`, po.entityId);
  else if (check.partLoadReason) m.notifyUsers(planners(), 'Part load', partLoadText(po.ref, ld.truckNo, reg, check.loaded, check.truckMin, check.partLoadReason), `#/pos/${po.id}`, po.entityId);
}
/** V3-47 (QA-9): send-on takes a known truck that is not on a trip. */
export function freeTruck(c: Pick<Ctx, 'httpErr'>, truckId: unknown) {
  const t = m.db.trucks.find((x) => x.id === truckId); if (!t) throw c.httpErr('Unknown truck', 422);
  const e = onTripError(t, m.db.shipments.flatMap((s) => s.legs)); if (e) throw c.httpErr(e, 409);
}

// ---- V3-87: the stock card (client sheet), month profit, month close, customer returns ---------------------------------
/** 409 when `at` is in a closed month of the warehouse (the same words as the API). */
export async function openMonth(c: Pick<Ctx, 'httpErr'>, warehouseId: ID, at?: string | number | null) {
  await m.landedReady; const e = m.closedError(warehouseId, at); if (e) throw c.httpErr(e, 409);
}
const SCm = () => import('../stockcard');
export async function stockCard(c: Ctx, q: { warehouseId: ID; month?: string; productId?: ID; entityId?: ID }): Promise<import('../types').StockCard> {
  start(c);
  if (!c.current || !(R.hasFeature(c.current.roles, 'inventory') || R.hasFeature(c.current.roles, 'warehouse-stock'))) throw c.httpErr('The stock card is for the warehouses and the directors', 403);
  if (!wh(q.warehouseId)) throw c.httpErr('Pick the warehouse', 422);
  if (!A.seesWarehouseStock(c.me(), q.warehouseId)) throw c.httpErr('Not your warehouse', 403);
  const SC = await SCm(); await m.landedReady;
  const month = q.month || SC.monthOf(Date.now()); if (!SC.MONTH.test(month)) throw c.httpErr('Pick the month (YYYY-MM)', 422);
  const figures = A.seesStockLanding(c.me(), q.warehouseId);
  const closes = (m.db.monthCloses ?? []).filter((x) => x.warehouseId === q.warehouseId);
  const want = q.productId ? (k: string) => k.endsWith(`|${q.warehouseId}|${q.productId}`) && (!q.entityId || k.startsWith(`${q.entityId}|`)) : undefined;
  const moves = m.db.stockMoves.filter((x) => x.warehouseId === q.warehouseId && c.inScope(x.entityId));
  const cards = SC.stockCards(moves, SC.costing(m.costData()), { ...SC.monthRange(month), starts: SC.startsFrom(m.db.monthCloses ?? [], m.db.monthBalances ?? [], month), rows: want });
  const shown = [...cards.values()].filter((r) => r.begin.qty || r.end.qty || r.inQty || r.outQty);
  const through = SC.closedThrough(closes, q.warehouseId), closed = !!through && month <= through;
  const own = closes.find((x) => x.month === month) ?? (closed ? closes.find((x) => x.month === through) : undefined);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const out: import('../types').StockCard = {
    warehouseId: q.warehouseId, month, closed, closedAt: own?.at ?? null, closedById: own?.byUserId ?? null, closedMonths: closes.map((x) => x.month).sort().reverse(), figures,
    canClose: c.current.roles.some((r) => r === 'director' || r === 'admin') && !closed && !SC.closeMonthError(month), canRecord: M.canRecordWarehouse(u(c), q.warehouseId),
    lines: shown.map((r) => ({ entityId: r.entityId, productId: r.productId, begin: SC.balanceOut(r.begin, r.lastAvg, figures), end: SC.balanceOut(r.end, r.lastAvg, figures), inQty: r.inQty, outQty: r.outQty,
      inValue: figures ? r2(r.inValue) : null, outValue: figures ? r2(r.outValue) : null, soldQty: r.soldQty, damagedQty: r.damagedQty, returnedQty: r.returnedQty })),
    profit: figures ? SC.monthProfit(q.warehouseId, month, shown, m.db.expenses ?? []) : null,
  };
  if (want) {
    const r = [...cards.values()].find((x) => want(SC.cardKey(x.entityId, x.warehouseId, x.productId)));
    out.entries = (r?.rows ?? []).map((e) => (figures ? e : { ...e, inCost: null, inAmount: null, outCost: null, outAmount: null, avg: null, value: null, sale: e.sale ? { kind: e.sale.kind } as never : undefined }));
  }
  return c.wait(out);
}
export async function stockProfit(c: Ctx, month?: string): Promise<import('../types').StockProfit> {
  start(c);
  if (!c.current || !(R.hasFeature(c.current.roles, 'inventory') || R.hasFeature(c.current.roles, 'warehouse-stock'))) throw c.httpErr('The stock card is for the warehouses and the directors', 403);
  const SC = await SCm(); await m.landedReady;
  const mo = month || SC.monthOf(Date.now());
  const whs = seed.warehouses.filter((w) => A.seesWarehouseStock(c.me(), w.id) && A.seesStockLanding(c.me(), w.id)).map((w) => w.id);
  const cards = [...SC.stockCards(m.db.stockMoves.filter((x) => whs.includes(x.warehouseId) && c.inScope(x.entityId)), SC.costing(m.costData()), { ...SC.monthRange(mo), starts: SC.startsFrom(m.db.monthCloses ?? [], m.db.monthBalances ?? [], mo) }).values()];
  const rows = whs.map((w) => SC.monthProfit(w, mo, cards, m.db.expenses ?? [])).filter((r) => r.grossSales || r.cogs || r.totalExpenses || cards.some((x) => x.warehouseId === r.warehouseId && (x.end.qty || x.begin.qty)));
  return c.wait({ month: mo, rows, total: rows.length > 1 ? SC.profitTotal(rows, mo) : null });
}
export async function closeMonth(c: Ctx, b: { month: string; warehouseId?: ID | null }) {
  start(c);
  if (!c.current || !c.current.roles.some((r) => r === 'director' || r === 'admin')) throw c.httpErr('Months are closed by the directors', 403);
  const SC = await SCm(); await m.landedReady;
  const err = SC.closeMonthError(b?.month); if (err) throw c.httpErr(err, 422);
  if (b.warehouseId && !wh(b.warehouseId)) throw c.httpErr('Unknown warehouse', 422);
  const whs = b.warehouseId ? [b.warehouseId] : seed.warehouses.map((w) => w.id);
  const closes = (m.db.monthCloses ??= []), bal = (m.db.monthBalances ??= []);
  const cost = SC.costing(m.costData()); const done: { warehouseId: ID; month: string }[] = [];
  for (const w of whs) {
    const through = SC.closedThrough(closes, w); if (through && through >= b.month) continue;
    const firstMove = m.db.stockMoves.filter((x) => x.warehouseId === w).reduce<string | null>((a, x) => (!a || x.at < a ? x.at : a), null);
    const first = through ? SC.nextMonth(through) : SC.monthOf(firstMove ?? SC.monthRange(b.month).from);
    for (const mo of SC.monthsBetween(first < b.month ? first : b.month, b.month)) {
      const cards = SC.stockCards(m.db.stockMoves.filter((x) => x.warehouseId === w), cost, { to: SC.monthRange(mo).to, starts: SC.startsFrom(closes, bal, mo) });
      bal.push(...SC.monthEndBalances(cards, w).map((x) => ({ ...x, month: mo })));
      closes.push({ warehouseId: w, month: mo, byUserId: c.current.id, at: new Date().toISOString() }); done.push({ warehouseId: w, month: mo });
    }
  }
  if (done.length) c.log('POST', '/warehouse/months/close', { recordType: 'stock-month', recordId: `${b.warehouseId ?? 'all'}/${b.month}`, summary: `Closed ${SC.monthLabel(b.month)} for ${b.warehouseId ? wh(b.warehouseId)?.name : 'every warehouse'}`, after: { closed: done } });
  return c.commit({ month: b.month, closed: done });
}
/** Goods a client brings back (the same rule as the API: stockcard cost, the sale's cases, a cash refund). */
export async function saleReturn(c: Ctx, saleId: ID, input: import('../types').SaleReturnInput): Promise<{ sale: import('../types').Sale; ret: import('../types').SaleReturn }> {
  start(c);
  const s = m.db.sales.find((x) => x.id === saleId && c.inScope(x.entityId) && A.seesWarehouseStock(c.me(), x.warehouseId));
  if (!s) throw c.httpErr('Sale not found', 404);
  if (!A.canSell(c.me(), s.warehouseId)) throw c.httpErr('Returns are recorded by the people who sell', 403);
  if (s.counterpartyEntityId) throw c.httpErr('Goods sold to one of our companies come back as a goods transfer', 422);
  const err = R.returnError(s, input, (pid) => seed.products.find((p) => p.id === pid)?.brand ?? 'this product'); if (err) throw c.httpErr(err, 422);
  const at = input.at ?? new Date().toISOString();
  if (!(Date.parse(at) >= Date.parse(s.at)) || Date.parse(at) > Date.now() + 60_000) throw c.httpErr('The return date must be between the sale and today', 422);
  await openMonth(c, s.warehouseId, at);
  const x = R.applyReturn(s, input.lines);
  const list = (m.db.saleReturns ??= []);
  const ref = `RET-${String(list.length + 1).padStart(5, '0')}`;
  const pays = c.clientPayments?.() ?? (m.db.clientPayments ??= []);
  if (x.refund > 0) {
    const rate = R.fxFor(m.db.fxRates ?? seed.seedFxRates(), s.currency, at);
    pays.push({ id: m.uid('cp'), entityId: s.entityId, saleId: s.id, saleRef: s.ref, clientId: s.clientId, customer: s.customer, warehouseId: s.warehouseId, amount: -x.refund, currency: s.currency, amountUsd: Math.round((-x.refund / rate) * 100) / 100, at, method: 'Cash', reference: `Refund ${ref}`, byUserId: c.current?.id });
  }
  s.lines = x.lines; s.paid = Math.round((s.paid - x.refund) * 100) / 100; s.status = R.saleStatus(s.lines, s.paid);
  const ret: import('../types').SaleReturn = { id: m.uid('ret'), ref, entityId: s.entityId, saleId: s.id, saleRef: s.ref, warehouseId: s.warehouseId, clientId: s.clientId ?? null, customer: s.customer, at, lines: x.returned, value: x.value, currency: s.currency, refund: x.refund, note: input.note?.trim() || null, byUserId: c.current!.id };
  list.push(ret);
  for (const l of x.returned) m.db.stockMoves.push({ entityId: s.entityId, warehouseId: s.warehouseId, productId: l.productId, kind: 'returned', qty: l.qty, at, ref: s.ref, reason: 'Return', note: ref, byUserId: c.current!.id });
  c.log('POST', `/sales/${s.id}/returns`, { recordType: 'sale', recordId: s.id, entityId: s.entityId, summary: `${s.ref}: ${ref} ${x.returned.map((l) => `${l.qty} ${seed.products.find((p) => p.id === l.productId)?.brand ?? l.productId}`).join(', ')} returned by ${s.customer} (${s.currency} ${x.value}${x.refund ? `, ${s.currency} ${x.refund} paid back` : ''})`, after: ret });
  return c.commit({ sale: s, ret });
}
export async function saleReturns(c: Ctx, saleId?: ID): Promise<import('../types').SaleReturn[]> {
  start(c); if (!c.current || !R.maySell(c.current.roles)) return c.wait([]);
  return c.wait((m.db.saleReturns ?? []).filter((r) => c.inScope(r.entityId) && A.seesWarehouseStock(c.me(), r.warehouseId) && (!saleId || r.saleId === saleId)).sort((a, b) => (a.at < b.at ? 1 : -1)));
}
