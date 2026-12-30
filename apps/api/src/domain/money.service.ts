// docs/14 (workstream B) — warehouse expenses, warehouse inventory recording, re-export orders, selling prices, transport
// fees and the combined performance report. The rules and the math are the shared ones (@btw/api/money, /performance),
// so the server and the in-browser mock give the same answers.
import { lowSnap, notifyLowStock } from './low-stock';
import { fullAccess, sellsOwnOnly } from '@btw/api/rules';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db, schema as t, type Tx } from '../db/client';
import * as M from '@btw/api/money';
import { warehouseName } from '@btw/api/names';
import { performanceReport, type PerfFilter } from '@btw/api/performance';
import { DEFAULT_SPLIT, transferBaseFor } from '@btw/api/landed';
import { assertMonthOpen, dayAt, valuation } from './stockcard.service';
import { landingData, moneySettingsNow } from './landing';
import { estTransferPerCase, productsToPrice, transferEstimate, transferPriceLines, transferQueueOps, transferStages, transferTruckBusy, type QueueOp } from '@btw/api/transfers';
import { deductionsOf } from './transport-deduction';
import { hasFeature, normReg, TRUCK_CASES, type StockMove } from '@btw/api/rules';
import { orderAccess, seesPrices, seesShipment } from '@btw/api/access';
import { defaultMoneySettings, fxFor } from '@btw/api/rules';
import type { TransferView } from '@btw/api/types';
import type { BankAccount, BankAccountInput, CashEntry, CashOpeningInput, CashOverview, CashTransferInput, MoneySettings, SupplierEntry, SupplierEntryInput, SupplierMoney, ExpenseFilter, FeatureKey, ReexportInput, ReexportLoadInput, ReexportOrder, SellingPrice, SellingPriceInput, StockAdjustInput, StockAdjustment, WarehouseExpense, WarehouseExpenseInput } from '@btw/api/types';
import { auditNote } from '../common/audit-context';
import { fail, forbidden, notFound } from '../common/errors';
import { iso, uid } from '../common/ids';
import { canSeeEntity, isGlobal, writeEntity, type Principal } from '../auth/principal';
import { appConfig } from '../config/app-config';
import { fxRates, saneAmount, usdOf } from './companies';
import { unusualNote } from '@btw/api/amounts';
import { assertNotOnTrip, LogisticsService } from './logistics.service';
import { NotifyService } from './notify.service';
import { RefService } from './ref.service';
import { ReportsService } from './reports.service';
import { loadShipments, map, publicShipment, saveShipment, type ShipmentRow } from './store';

type Q = typeof db | Tx;
const H = 36e5;
const whName = (w?: Parameters<typeof warehouseName>[0]) => (w ? warehouseName(w) : 'the warehouse');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isoDay = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);

const toExpense = (r: typeof t.warehouseExpenses.$inferSelect): WarehouseExpense => ({ ...r, category: r.category as WarehouseExpense['category'], currency: r.currency as WarehouseExpense['currency'], at: new Date(r.at).toISOString(), receipt: r.receipt ?? null });
const toPrice = (r: typeof t.sellingPrices.$inferSelect): SellingPrice => ({ ...r, currency: r.currency as SellingPrice['currency'], at: new Date(r.at).toISOString() });
const toOrder = (r: typeof t.reexportOrders.$inferSelect): ReexportOrder => ({
  ...r, status: r.status as ReexportOrder['status'], createdAt: new Date(r.createdAt).toISOString(),
  loadedAt: r.loadedAt ? new Date(r.loadedAt).toISOString() : null, deliveredAt: r.deliveredAt ? new Date(r.deliveredAt).toISOString() : null,
});
const toMove = (m: typeof t.stockMoves.$inferSelect): StockMove => ({ entityId: m.entityId, warehouseId: m.warehouseId, productId: m.productId, kind: m.kind as StockMove['kind'], qty: m.qty, at: new Date(m.at).toISOString(), ref: m.ref, reason: m.reason, note: m.note, byUserId: m.byUserId });

@Injectable()
export class MoneyService {
  constructor(private ref: RefService, private notify: NotifyService, private logistics: LogisticsService, private reports: ReportsService) {}

  private feat(p: Principal, f: FeatureKey, msg?: string) { if (!hasFeature(p.roles, f)) forbidden(msg); }
  private async warehouse(id: unknown) { const w = (await this.ref.get()).bundle.warehouses.find((x) => x.id === id); return w ?? fail('Pick the warehouse', 422); }
  private async myWarehouses(p: Principal) { return (await this.ref.get()).bundle.warehouses.filter((w) => M.seesWarehouse(p, w.id)).map((w) => w.id); }

  // ---- B-01 warehouse expenses --------------------------------------------------------------------------------------
  async expenses(p: Principal, f: ExpenseFilter) {
    this.feat(p, 'warehouse-expenses', 'Warehouse expenses are recorded by the receivers and the directors');
    if (f.warehouseId && !M.seesWarehouse(p, f.warehouseId)) forbidden('Not your warehouse');
    const whs = f.warehouseId ? [f.warehouseId] : await this.myWarehouses(p);
    if (!whs.length) return [];
    const rows = (await db.select().from(t.warehouseExpenses).where(inArray(t.warehouseExpenses.warehouseId, whs)).orderBy(desc(t.warehouseExpenses.date))).map(toExpense);
    return M.filterExpenses(rows, { from: isoDay(f.from), to: isoDay(f.to), category: typeof f.category === 'string' ? f.category : undefined });
  }
  private async expenseRow(p: Principal, input: Partial<WarehouseExpenseInput>, cur?: WarehouseExpense) {
    const { bundle } = await this.ref.get();
    const v = { ...(cur ? { warehouseId: cur.warehouseId, date: cur.date, category: cur.category, amount: cur.amount, currency: cur.currency, reference: cur.reference, note: cur.note, detail: cur.detail, taxRate: cur.taxRate ?? 0 } : {}), ...(input ?? {}) };
    const errs = M.validateExpense(v, { warehouseIds: bundle.warehouses.map((w) => w.id) });
    if (errs.length) fail(errs.join('; '));
    if (!M.canRecordWarehouse(p, v.warehouseId!)) forbidden('You record expenses for your own warehouses only');
    // docs/17 F4: plausible amount for its currency (checked when the amount or currency is entered or changed)
    const check = !cur || input?.amount !== undefined || input?.currency !== undefined ? await saneAmount(db, 'warehouse-expense', v.amount, v.currency, v.date!, input?.confirmUnusual) : null;
    const currency = v.currency!;
    const tax = M.expenseTax(v.amount!, v.taxRate); // V3-68: USD is the total with tax
    const fx = await usdOf(db, tax.total, currency, v.date!);
    const receipt = input?.receiptFileId ? { id: input.receiptFileId, kind: 'receipt' as const, name: input.receiptName || 'receipt.jpg', ...(typeof input.receiptUrl === 'string' && input.receiptUrl.length < 2000 ? { url: input.receiptUrl } : {}) } : input?.receiptFileId === null ? null : cur?.receipt ?? null;
    const row = {
      id: cur?.id ?? uid('wx'), warehouseId: v.warehouseId!, receivingCompanyId: bundle.warehouses.find((w) => w.id === v.warehouseId)!.receivingCompanyId, date: v.date!, category: v.category!, amount: v.amount!, currency,
      fxRate: fx.fxRate, amountUsd: fx.amountUsd, reference: v.reference?.trim() || null, note: v.note?.trim() || null, detail: v.category === 'Other' ? v.detail!.trim() : null, receipt, byUserId: cur?.byUserId ?? p.id, at: cur?.at ?? iso(),
      taxRate: tax.taxRate, taxAmount: tax.taxAmount, ackId: cur?.ackId ?? null,
    };
    /** audit words when an unusual amount was confirmed */
    return [row, check ? unusualNote(check) : ''] as const;
  }
  async addExpense(p: Principal, input: WarehouseExpenseInput) {
    this.feat(p, 'warehouse-expenses');
    const [x, note] = await this.expenseRow(p, input);
    await assertMonthOpen(db, this.ref, x.warehouseId, dayAt(x.date)); // V3-87
    await db.insert(t.warehouseExpenses).values(x);
    auditNote({ recordType: 'warehouse-expense', recordId: x.id, summary: `${x.warehouseId}: ${x.category}${x.detail ? ` (${x.detail})` : ''} ${x.currency} ${x.amount}${note}`, after: { category: x.category, amount: x.amount, currency: x.currency, date: x.date } });
    return toExpense({ ...x, at: x.at } as typeof t.warehouseExpenses.$inferSelect);
  }
  private async expenseOf(p: Principal, id: string) {
    const [r] = await db.select().from(t.warehouseExpenses).where(eq(t.warehouseExpenses.id, id));
    if (!r || !M.seesWarehouse(p, r.warehouseId)) return notFound('Expense');
    const e = toExpense(r);
    if (!M.canEditExpense(p, e)) forbidden('Only the person who recorded it or a director changes an expense');
    return e;
  }
  async updateExpense(p: Principal, id: string, input: Partial<WarehouseExpenseInput>) {
    this.feat(p, 'warehouse-expenses');
    const cur = await this.expenseOf(p, id);
    const [x, note] = await this.expenseRow(p, input, cur);
    await assertMonthOpen(db, this.ref, cur.warehouseId, dayAt(cur.date)); await assertMonthOpen(db, this.ref, x.warehouseId, dayAt(x.date)); // V3-87
    await db.update(t.warehouseExpenses).set(x).where(eq(t.warehouseExpenses.id, id));
    auditNote({ recordType: 'warehouse-expense', recordId: id, summary: `${x.category} ${x.currency} ${x.amount}${note}`, before: { amount: cur.amount, category: cur.category, date: cur.date }, after: { amount: x.amount, category: x.category, date: x.date } });
    return toExpense(x as typeof t.warehouseExpenses.$inferSelect);
  }
  async deleteExpense(p: Principal, id: string) {
    this.feat(p, 'warehouse-expenses');
    const cur = await this.expenseOf(p, id);
    await assertMonthOpen(db, this.ref, cur.warehouseId, dayAt(cur.date)); // V3-87
    await db.delete(t.warehouseExpenses).where(eq(t.warehouseExpenses.id, id));
    auditNote({ recordType: 'warehouse-expense', recordId: id, summary: `removed ${cur.category} ${cur.currency} ${cur.amount}`, before: { category: cur.category, amount: cur.amount, currency: cur.currency, date: cur.date } });
  }

  // ---- B-02 warehouse inventory (quantities only) --------------------------------------------------------------------------
  async stock(p: Principal, f: { warehouseId?: string; from?: string; to?: string }) {
    if (!p.roles.includes('truck_planner')) this.feat(p, 'warehouse-stock', 'Warehouse inventory is for the receivers and the directors'); // V3-85: the officer raises transfers
    if (f.warehouseId && !M.readsTransferStock(p, f.warehouseId)) forbidden('Not your warehouse');
    const whs = f.warehouseId ? [f.warehouseId] : (await this.ref.get()).bundle.warehouses.filter((w) => M.readsTransferStock(p, w.id)).map((w) => w.id);
    if (!whs.length) return [];
    const [moves, acks] = await Promise.all([
      db.select().from(t.stockMoves).where(and(inArray(t.stockMoves.warehouseId, whs), inArray(t.stockMoves.entityId, p.scope))),
      db.select().from(t.acks).where(and(inArray(t.acks.warehouseId, whs), inArray(t.acks.entityId, p.scope))),
    ]);
    const from = f.from && !Number.isNaN(Date.parse(f.from)) ? Date.parse(f.from) : Date.now() - 30 * 864e5;
    const to = f.to && !Number.isNaN(Date.parse(f.to)) ? Date.parse(f.to) : undefined;
    return M.warehouseStock(moves.map(toMove), acks.map(map.ack), { warehouseIds: whs, from, to }).filter((r) => r.held || r.received || r.transfersIn || r.sold || r.opening);
  }
  private async held(q: Q, entityId: string, warehouseId: string, productId: string) {
    const [r] = await q.select({ n: sql<number>`coalesce(sum(case when ${t.stockMoves.kind} in ('received','transferIn','adjustment','returned') then ${t.stockMoves.qty} else -${t.stockMoves.qty} end), 0)::int` })
      .from(t.stockMoves).where(and(eq(t.stockMoves.entityId, entityId), eq(t.stockMoves.warehouseId, warehouseId), eq(t.stockMoves.productId, productId)));
    return r?.n ?? 0;
  }
  async adjust(p: Principal, input: StockAdjustInput): Promise<StockAdjustment> {
    this.feat(p, 'warehouse-stock');
    const w = await this.warehouse(input?.warehouseId);
    if (!M.canRecordWarehouse(p, w.id)) forbidden('You record stock for your own warehouses only');
    const errs = M.validateAdjust(input); if (errs.length) fail(errs.join('; '));
    const { bundle } = await this.ref.get();
    const product = bundle.products.find((x) => x.id === input.productId); if (!product) fail('Unknown product');
    const entityId = writeEntity(p, typeof input.entityId === 'string' ? input.entityId : null);
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'stock:' + w.id}))`);
      const held = await this.held(tx, entityId, w.id, input.productId);
      const keys = [{ entityId, warehouseId: w.id, productId: input.productId }];
      const before = await lowSnap(tx, keys); // V3-46 (RC-3)
      const mv = M.adjustmentMove(input, held);
      if (held + mv.effect < 0) fail(`Only ${held} cases held. You cannot take out ${-mv.effect}`);
      const at = iso();
      await assertMonthOpen(tx, this.ref, w.id, at); // V3-87
      const ref = `ADJ-${at.slice(0, 10).replace(/-/g, '')}-${w.id.slice(2).toUpperCase()}`;
      const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : null;
      await tx.insert(t.stockMoves).values({ entityId, warehouseId: w.id, productId: input.productId, kind: mv.kind, qty: mv.qty, at, ref, reason: mv.reason, note, byUserId: p.id });
      auditNote({ recordType: 'stock', recordId: `${w.id}/${input.productId}`, entityId, summary: `${mv.reason}: ${mv.effect >= 0 ? '+' : ''}${mv.effect} ${product!.brand}`, before: { held }, after: { held: held + mv.effect } });
      if (mv.effect < 0) await notifyLowStock(tx, this.notify, this.ref, keys, before);
      return { entityId, warehouseId: w.id, productId: input.productId, kind: input.kind, qty: mv.effect, counted: input.kind === 'count' ? input.counted ?? null : null, reason: mv.reason, note, at, byUserId: p.id, ref };
    });
  }
  async adjustments(p: Principal, f: { warehouseId?: string }) {
    this.feat(p, 'warehouse-stock');
    if (f.warehouseId && !M.seesWarehouse(p, f.warehouseId)) forbidden('Not your warehouse');
    const whs = f.warehouseId ? [f.warehouseId] : await this.myWarehouses(p);
    if (!whs.length) return [];
    const rows = await db.select().from(t.stockMoves).where(and(inArray(t.stockMoves.warehouseId, whs), inArray(t.stockMoves.entityId, p.scope), sql`${t.stockMoves.reason} is not null`)).orderBy(desc(t.stockMoves.at)).limit(200);
    return M.adjustmentsOf(rows.map(toMove));
  }

  // ---- B-03 re-export orders ---------------------------------------------------------------------------------------------------
  private async orderOut(o: ReexportOrder, q: Q = db) {
    if (!o.shipmentId) return o;
    const [sh] = await loadShipments(q, [o.shipmentId]);
    if (sh) await this.logistics.derive(sh);
    return { ...o, status: M.reexportStatus(o, sh) };
  }
  async listReexports(p: Principal, all = false) {
    this.feat(p, 're-export', 'Goods transfers are for Asie, Yonas, the transport manager and the directors');
    // V3-85: `all` = every company the person works for, not only the active one (people without the Group view)
    const inCo = (e: string) => (all ? p.allowedEntityIds.includes(e) : canSeeEntity(p, e));
    const rows = (await db.select().from(t.reexportOrders).orderBy(desc(t.reexportOrders.createdAt))).map(toOrder).filter((o) => inCo(o.entityId) && M.seesReexport(p, o));
    const ships = new Map((await loadShipments(db, rows.map((o) => o.shipmentId).filter((x): x is string => !!x))).map((s) => [s.id, s]));
    const out = [];
    // V3-75: products received and not priced at the receiving warehouse yet
    const priced = ships.size ? await db.select({ shipmentId: t.sellingPrices.shipmentId, productId: t.sellingPrices.productId }).from(t.sellingPrices).where(inArray(t.sellingPrices.shipmentId, [...ships.keys()])) : [];
    const strip = !M.seesTransferPrices(p); // V3-85: loaders see no prices
    for (const o0 of rows) { const o = strip ? M.withoutTransferPrices(o0) : o0; const sh = o.shipmentId ? ships.get(o.shipmentId) : undefined; if (sh) await this.logistics.derive(sh); out.push({ ...o, status: M.reexportStatus(o, sh), ...(sh ? { toPrice: productsToPrice(sh, priced) } : {}) }); }
    return out;
  }
  private async order(p: Principal, id: string, q: Q = db) {
    const [r] = await q.select().from(t.reexportOrders).where(eq(t.reexportOrders.id, id));
    const o = r ? toOrder(r) : null;
    if (!o || !canSeeEntity(p, o.entityId) || !M.seesReexport(p, o)) return notFound('Goods transfer');
    return o;
  }
  async getReexport(p: Principal, id: string) { this.feat(p, 're-export'); const o = await this.orderOut(await this.order(p, id)); return M.seesTransferPrices(p) ? o : M.withoutTransferPrices(o); }
  private async checkLines(q: Q, entityId: string, fromWh: string, lines: { productId: string; qty: number }[]) {
    const { bundle } = await this.ref.get();
    if (!Array.isArray(lines) || !lines.length) fail('Add at least one product');
    const seen = new Set<string>();
    for (const l of lines) {
      if (!bundle.products.some((x) => x.id === l?.productId)) fail('Unknown product');
      if (seen.has(l.productId)) fail('Each product once per order'); seen.add(l.productId);
      if (!(Number.isInteger(l.qty) && l.qty > 0)) fail('Each line needs a whole number of cases above zero');
      const held = await this.held(q, entityId, fromWh, l.productId);
      if (l.qty > held) fail(`Only ${held} cases of ${bundle.products.find((x) => x.id === l.productId)?.brand} in stock at ${whName(bundle.warehouses.find((w) => w.id === fromWh))}`);
    }
  }
  async createReexport(p: Principal, input: ReexportInput) {
    this.feat(p, 're-export');
    const { bundle } = await this.ref.get();
    const from = bundle.warehouses.find((w) => w.id === input?.fromWarehouseId); if (!from) fail('Pick the warehouse the goods leave from');
    if (!M.canRaiseReexport(p, from!.id)) forbidden('Goods transfers are raised by the warehouse that sends them');
    const dest = typeof input.toWarehouseId === 'string' ? bundle.warehouses.find((w) => w.id === input.toWarehouseId) : undefined;
    if (input.toWarehouseId && (!dest || dest.id === from!.id)) fail('Pick the warehouse the goods go to');
    const routeId = typeof input.routeId === 'string' ? input.routeId : dest ? M.transferRoute(bundle.routes, from!, dest)?.id : M.REEXPORT_ROUTE;
    if (!routeId) fail(`There is no route from ${warehouseName(from!)} to ${warehouseName(dest!)} yet. Add it in Master data, Routes & checkpoints`);
    const route = bundle.routes.find((r) => r.id === routeId); if (!route) fail('Route not found');
    const to = bundle.warehouses.find((w) => (input.toWarehouseId ? w.id === input.toWarehouseId : w.checkpointId === route!.stops.at(-1)!.checkpointId));
    if (!to || to.id === from!.id) fail('Pick the warehouse the goods go to');
    if (route!.stops[0].checkpointId !== from!.checkpointId || route!.stops.at(-1)!.checkpointId !== to!.checkpointId) fail(`The route must run from ${warehouseName(from!)} to ${warehouseName(to!)}`);
    if (input.note !== undefined && input.note !== null && (typeof input.note !== 'string' || input.note.length > 500)) fail('Note must be text (500 characters at most)');
    const entityId = writeEntity(p, typeof input.entityId === 'string' ? input.entityId : null);
    if (input.truckId !== undefined || input.driverId !== undefined) await this.checkTruck(input.truckId, input.driverId, (input.lines ?? []).reduce((a, l) => a + (Number(l?.qty) || 0), 0), { fromWarehouseId: from!.id }); // V3-85
    const rc = bundle.receivingCompanies.find((x) => x.id === from!.receivingCompanyId)?.name ?? 'RX';
    const testfie = (await db.select({ id: t.users.id, roles: t.users.roles }).from(t.users).where(eq(t.users.active, true))).find((u) => u.roles.includes('truck_planner'))?.id ?? null;
    const o = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'stock:' + from!.id}))`);
      await this.checkLines(tx, entityId, from!.id, input.lines);
      { const e = M.transferPriceError(input.lines, warehouseName(to!)); if (e) fail(e); } // V3-85: the new prices there, set now
      const refs = (await tx.select({ ref: t.reexportOrders.ref }).from(t.reexportOrders)).map((r) => r.ref);
      const row = { id: uid('rx'), ref: M.nextReexportRef(refs, rc, new Date().getFullYear()), entityId, fromWarehouseId: from!.id, toWarehouseId: to!.id, routeId: routeId!,
        lines: input.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: Math.round(Number(l.price) * 100) / 100, priceById: p.id })), status: 'Open', note: input.note?.trim() || null, createdById: p.id, createdAt: iso(), followUpById: testfie,
        truckId: typeof input.truckId === 'string' ? input.truckId : null, driverId: typeof input.driverId === 'string' ? input.driverId : null };
      await tx.insert(t.reexportOrders).values(row);
      if (row.truckId) await this.queueOps(tx, from!.id, { kind: 'assign', truckId: row.truckId }, { entityId, driverId: row.driverId }); // V3-93: the truck waits there for it
      await this.notify.notify(tx, 'Goods transfer raised', `${row.ref}: ${row.lines.reduce((a, l) => a + l.qty, 0).toLocaleString('en-US')} cases ${warehouseName(from!)} → ${warehouseName(to!)}`, '#/re-exports', ['truck_planner', 'director'], { entityId });
      return row;
    });
    auditNote({ recordType: 'reexport', recordId: o.id, entityId, summary: `${o.ref} raised`, after: { lines: o.lines } });
    return toOrder(o as typeof t.reexportOrders.$inferSelect);
  }
  async loadReexport(p: Principal, id: string, input: ReexportLoadInput) {
    this.feat(p, 're-export');
    const { bundle } = await this.ref.get();
    let truckId = typeof input?.truckId === 'string' ? input.truckId : undefined, driverId = typeof input?.driverId === 'string' ? input.driverId : undefined;
    // V3-88: the agreed transport price at loading, like Record loading: only from people with truck expenses (else ignored)
    const price = hasFeature(p.roles, 'truck-expenses') && Number(input?.agreedTransport) > 0 ? Number(input!.agreedTransport) : null;
    const priceCheck = price === null ? null : await saneAmount(db, 'transport', price, input?.transportCurrency, Date.now(), input?.confirmUnusual);
    const result = await db.transaction(async (tx) => {
      const [r] = await tx.select().from(t.reexportOrders).where(eq(t.reexportOrders.id, id)).for('update');
      const o = r ? toOrder(r) : null;
      if (!o || !canSeeEntity(p, o.entityId) || !M.seesReexport(p, o)) return notFound('Goods transfer');
      if (!M.canLoadReexport(p, o.fromWarehouseId)) forbidden('The warehouse that sends it loads it');
      if (o.status !== 'Open') fail('This order is already loaded', 409, 'state');
      if (input?.market) {
        const reg = normReg(input.market.reg);
        if (!reg || typeof input.market.driverName !== 'string' || !input.market.driverName.trim()) fail('Truck registration and driver name are required');
        if ((await tx.select({ id: t.trucks.id }).from(t.trucks).where(sql`upper(replace(${t.trucks.reg}, ' ', '')) = ${reg.replace(/\s/g, '')}`)).length) fail(`${reg} is already registered. Pick it from the list`, 409, 'duplicate');
        const company = (typeof input.market.company === 'string' && input.market.company.trim()) || 'Market truck';
        let [provider] = await tx.select().from(t.providers).where(sql`lower(${t.providers.name}) = ${company.toLowerCase()}`);
        if (!provider) { provider = { id: uid('pr'), name: company, regular: false, phone: '', kind: 'market', contactName: '', email: '', notes: '', active: true }; await tx.insert(t.providers).values(provider); }
        const driver = { id: uid('d'), name: input.market.driverName.trim(), phone: typeof input.market.driverPhone === 'string' ? input.market.driverPhone.trim() : '', licence: '', providerId: provider.id, hasApp: false };
        await tx.insert(t.drivers).values(driver);
        const cap = Number.isInteger(input.market.capacityCases) && input.market.capacityCases! > 0 ? input.market.capacityCases! : TRUCK_CASES;
        const truck = { id: uid('t'), providerId: provider.id, reg, trailer: typeof input.market.trailer === 'string' ? input.market.trailer.trim().toUpperCase() : '', capacityCases: cap, defaultDriverId: driver.id };
        await tx.insert(t.trucks).values(truck);
        truckId = truck.id; driverId = driver.id;
      } else {
        if (!bundle.trucks.some((x) => x.id === truckId)) fail('Pick the truck');
        if (!bundle.drivers.some((x) => x.id === driverId)) fail('Pick the driver');
        const lim = M.transferTruckError(bundle.trucks.find((x) => x.id === truckId)!, o.lines.reduce((a, l) => a + (Number(input?.loadedQty?.[l.productId] ?? l.qty) || 0), 0), false, await moneySettingsNow()); // V3-85
        if (lim) fail(lim, 422, 'truck-limit');
        if (await this.truckBusy(tx, truckId!, o)) fail(M.transferTruckError(bundle.trucks.find((x) => x.id === truckId)!, 0, 'queued')!, 409, 'truck'); // V3-88
      }
      const lines = o.lines.map((l) => { const q = input?.loadedQty?.[l.productId]; return { productId: l.productId, qty: q === undefined ? l.qty : Number(q) }; });
      if (lines.some((l) => !(Number.isInteger(l.qty) && l.qty >= 0))) fail('Loaded cases must be whole numbers ≥ 0');
      const loaded = lines.filter((l) => l.qty > 0);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'stock:' + o.fromWarehouseId}))`);
      await this.checkLines(tx, o.entityId, o.fromWarehouseId, loaded);
      if (!input?.market) await assertNotOnTrip(tx, bundle.trucks.find((x) => x.id === truckId)!); // V3-47 (QA-9)
      const to = bundle.warehouses.find((w) => w.id === o.toWarehouseId)!;
      const stops = bundle.routes.find((x) => x.id === o.routeId)?.stops ?? [];
      if (!stops.length) fail('Route not found');
      const at = Date.now();
      // V3-75: the goods leave at the sending warehouse's landing per case (recorded, so later costs there don't rewrite it)
      // V3-87: the sending warehouse's running average at this moment (its stock card)
      const { v } = await valuation(this.ref, tx);
      const transferBase = transferBaseFor(await landingData(this.ref), o.fromWarehouseId, loaded.map((l) => l.productId), (pid) => v.of(pid, o.fromWarehouseId, o.entityId));
      const sh: ShipmentRow = { id: uid('shp'), ref: o.ref, poId: o.id, truckNo: 1, receivingCompanyId: to.receivingCompanyId, warehouseId: to.id, legs: [], status: 'Loaded', entityId: o.entityId, loadingPointId: o.fromWarehouseId, parentShipmentId: null, originShipmentId: null, fromWarehouseId: o.fromWarehouseId, transferBase };
      await tx.insert(t.shipments).values({ id: sh.id, ref: sh.ref, poId: sh.poId, truckNo: 1, receivingCompanyId: sh.receivingCompanyId, warehouseId: sh.warehouseId, status: 'Loaded', entityId: sh.entityId, loadingPointId: sh.loadingPointId, fromWarehouseId: sh.fromWarehouseId, transferBase });
      const lowKeys = loaded.map((l) => ({ entityId: o.entityId, warehouseId: o.fromWarehouseId, productId: l.productId }));
      const lowBefore = await lowSnap(tx, lowKeys); // V3-47 (QA-10): a transfer out can bring stock into Low, like a sale
      for (const l of loaded) await tx.insert(t.stockMoves).values({ entityId: o.entityId, warehouseId: o.fromWarehouseId, productId: l.productId, kind: 'transferOut', qty: l.qty, at: iso(at), ref: o.ref, byUserId: p.id });
      await notifyLowStock(tx, this.notify, this.ref, lowKeys, lowBefore);
      const leg = this.logistics.newLeg(sh, o.routeId, stops, truckId!, driverId!, at + 2 * H, loaded.map((l) => ({ productId: l.productId, loadedQty: l.qty })));
      leg.status = 'Loaded';
      await this.logistics.derive(sh); await saveShipment(tx, sh);
      if (price !== null) await tx.insert(t.tripCosts).values({ id: uid('cost'), entityId: sh.entityId, shipmentId: sh.id, legId: leg.id, kind: 'Transport', amount: price, currency: priceCheck!.currency, docRef: `Agreed at loading ${iso(at).slice(0, 10)}`, ...(await usdOf(tx, price, priceCheck!.currency, at)) });
      const next = { status: 'Loaded', shipmentId: sh.id, truckId, driverId, loadedById: p.id, loadedAt: iso(at), lines: o.lines.map((l) => ({ ...l, loadedQty: lines.find((x) => x.productId === l.productId)!.qty })) };
      await tx.update(t.reexportOrders).set(next).where(eq(t.reexportOrders.id, id));
      await this.queueOps(tx, o.fromWarehouseId, { kind: 'load', truckId, prevTruckId: o.truckId }, { entityId: o.entityId, driverId }); // V3-93: the truck leaves the warehouse queue
      const reg = input?.market ? normReg(input.market.reg) : bundle.trucks.find((x) => x.id === truckId)?.reg ?? '';
      await this.notify.notify(tx, 'Goods transfer loaded', `${o.ref}: ${reg} loaded at ${whName(bundle.warehouses.find((w) => w.id === o.fromWarehouseId))} for ${warehouseName(to)}`, `#/shipments/${sh.id}`, ['receiver', 'truck_planner', 'director'], { entityId: o.entityId });
      auditNote({ recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref} loaded on ${reg}${price !== null ? `, agreed transport ${priceCheck!.currency} ${price}${unusualNote(priceCheck!)}` : ''}` });
      return { ...o, ...next, status: 'Loaded' as const };
    });
    if (input?.market) this.ref.invalidate();
    void this.notify.pushToDriver(driverId!, 'Trip assigned', `${result.ref}: goods transfer to ${whName(bundle.warehouses.find((w) => w.id === result.toWarehouseId))}. Open My trip and tap Start trip when you leave.`, `#/trip/${result.shipmentId}`);
    return (M.seesTransferPrices(p) ? result : M.withoutTransferPrices(result)) as ReexportOrder; // V3-85: loaders see no prices
  }
  async cancelReexport(p: Principal, id: string, reason?: string) {
    this.feat(p, 're-export');
    const o = await this.order(p, id);
    if (!(M.canRaiseReexport(p, o.fromWarehouseId) || isGlobal(p))) forbidden('Only the warehouse that sends it or a director cancels it');
    if (o.status !== 'Open') fail('Only an order not loaded yet can be cancelled', 409, 'state');
    const note = [o.note, typeof reason === 'string' && reason.trim() ? `Cancelled: ${reason.trim().slice(0, 200)}` : 'Cancelled'].filter(Boolean).join(' · ');
    await db.transaction(async (tx) => {
      await tx.update(t.reexportOrders).set({ status: 'Cancelled', note }).where(eq(t.reexportOrders.id, id));
      await this.queueOps(tx, o.fromWarehouseId, { kind: 'cancel', truckId: o.truckId }, { entityId: o.entityId }); // V3-93: its truck waits again
    });
    auditNote({ recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref} cancelled` });
    return { ...o, status: 'Cancelled' as const, note };
  }

  /** V3-75: a transfer between warehouses (goods transfer or goods sent on): stages, and per product the recommended price
   *  at the receiving warehouse and the price in force. Base, transfer costs and landing only for people who see prices. */
  async transferView(p: Principal, shipmentId: string): Promise<TransferView> {
    this.feat(p, 're-export');
    const [sh] = await loadShipments(db, [shipmentId]);
    if (!sh || !sh.fromWarehouseId || !canSeeEntity(p, sh.entityId) || !M.seesReexport(p, { fromWarehouseId: sh.fromWarehouseId, toWarehouseId: sh.warehouseId })) return notFound('Goods transfer');
    await this.logistics.derive(sh);
    const [orderRow] = await db.select().from(t.reexportOrders).where(eq(t.reexportOrders.shipmentId, sh.id));
    const ackId = sh.legs.at(-1)?.ackId;
    const [ack] = ackId ? await db.select({ at: t.acks.at, receiverName: t.acks.receiverName }).from(t.acks).where(eq(t.acks.id, ackId)) : [];
    const users = new Map((await db.select({ id: t.users.id, name: t.users.name }).from(t.users)).map((u) => [u.id, u.name]));
    const dt = await landingData(this.ref);
    const prices = (await db.select().from(t.sellingPrices).where(and(eq(t.sellingPrices.entityId, sh.entityId), inArray(t.sellingPrices.productId, (sh.legs[0]?.lines ?? []).map((l) => l.productId).concat(''))))).map(toPrice);
    const figures = M.transferFigures(p, sh.fromWarehouseId, sh.warehouseId); // V3-85: directors, the officer, the managers of either end
    const received = sh.status === 'Acknowledged';
    const costs = await db.select({ shipmentId: t.tripCosts.shipmentId, kind: t.tripCosts.kind, item: t.tripCosts.item }).from(t.tripCosts).where(eq(t.tripCosts.shipmentId, sh.id));
    return {
      shipmentId: sh.id, ref: sh.ref, entityId: sh.entityId, fromWarehouseId: sh.fromWarehouseId, toWarehouseId: sh.warehouseId, received, orderId: orderRow?.id ?? null,
      stages: transferStages(sh, orderRow ? toOrder(orderRow) : null, ack ? { at: new Date(ack.at).toISOString(), receiverName: ack.receiverName } : null, (id) => users.get(id)),
      lines: transferPriceLines({ ...dt, shipments: dt.shipments.map((x) => (x.id === sh.id ? sh : x)) }, sh, prices, dt.targetMargin, figures, undefined, orderRow && M.seesTransferPrices(p) ? toOrder(orderRow) : null),
      // V3-85: prices may be set from loading (the truck is on its way), not only at receipt
      // V3-85: prices are set when the transfer is raised, not here (directors still change them in Selling prices)
      canSetPrice: false, showsLanding: figures !== 'none', showsBuildUp: figures === 'full', ...(figures !== 'none' ? { targetMargin: dt.targetMargin } : {}),
      costsEntered: M.tripCostsEntered(costs, sh.id, M.noExtraCosts(sh)),
    };
  }
  /** V3-85: a truck from the list for a transfer: known, active driver, not on a trip, within its cases limit. */
  private async checkTruck(truckId: unknown, driverId: unknown, cases: number, o: { fromWarehouseId: string; truckId?: string | null }, q: Q = db) {
    const { bundle } = await this.ref.get();
    const truck = bundle.trucks.find((x) => x.id === truckId); if (!truck) fail('Pick the truck');
    if (!bundle.drivers.some((x) => x.id === driverId)) fail('Pick the driver');
    const legs = await q.select({ truckId: t.legs.truckId, status: t.legs.status }).from(t.legs).where(eq(t.legs.truckId, truck!.id));
    const e = M.transferTruckError(truck!, cases, (await this.truckBusy(q, truck!.id, o)) ?? legs.some((l) => l.status !== 'Acknowledged' && l.status !== 'Cancelled'), await moneySettingsNow());
    if (e) fail(e, 409, 'truck');
  }
  /** V3-88, V3-93: a truck waiting in another queue or assigned to another open transfer is in a waiting list ('queued');
   *  waiting in the sending warehouse's own queue, or this transfer's own truck, it is free. */
  private async truckBusy(q: Q, truckId: string, o: { fromWarehouseId: string; truckId?: string | null }): Promise<'queued' | undefined> {
    const queued = await q.select({ loadingPointId: t.waitingEntries.loadingPointId, truckId: t.waitingEntries.truckId, status: t.waitingEntries.status }).from(t.waitingEntries).where(and(eq(t.waitingEntries.truckId, truckId), inArray(t.waitingEntries.status, ['Waiting', 'Assigned'])));
    return transferTruckBusy(queued, truckId, o);
  }
  /** V3-93: apply a transfer's queue changes at its sending warehouse (rules: transfers.transferQueueOps), then renumber the queue. */
  private async queueOps(tx: Tx, wh: string, ev: Parameters<typeof transferQueueOps>[2], add: { entityId: string; driverId?: string | null }) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'queue:' + wh}))`);
    const rows = await tx.select().from(t.waitingEntries).where(and(eq(t.waitingEntries.loadingPointId, wh), inArray(t.waitingEntries.status, ['Waiting', 'Assigned'])));
    const ops: QueueOp[] = transferQueueOps(rows, wh, ev);
    for (const op of ops) {
      if (op.kind === 'set') await tx.update(t.waitingEntries).set({ status: op.status, ...(op.position !== undefined ? { position: op.position } : {}), ...(op.status === 'Assigned' ? { entityId: add.entityId } : {}) }).where(eq(t.waitingEntries.id, op.id));
      else await tx.insert(t.waitingEntries).values({ id: uid('wl'), entityId: add.entityId, loadingPointId: wh, truckId: op.truckId, driverId: add.driverId ?? '', arrivedAt: iso(), position: 0, status: op.status });
    }
    const q = (await tx.select().from(t.waitingEntries).where(and(eq(t.waitingEntries.loadingPointId, wh), eq(t.waitingEntries.status, 'Waiting')))).sort((a, b) => a.position - b.position || +new Date(a.arrivedAt) - +new Date(b.arrivedAt));
    for (const [k, w] of q.entries()) if (w.position !== k + 1) await tx.update(t.waitingEntries).set({ position: k + 1 }).where(eq(t.waitingEntries.id, w.id));
  }
  /** V3-85: change the new prices of an open transfer (before loading). The people who raise it. */
  async setReexportPrices(p: Principal, id: string, input: { prices?: Record<string, number> }) {
    this.feat(p, 're-export');
    const o = await this.order(p, id);
    if (!M.canRaiseReexport(p, o.fromWarehouseId)) forbidden('The prices are set by the warehouse that sends it, the transport manager or a director');
    if (o.status !== 'Open') fail('This transfer is already loaded. Change the prices in Selling prices', 409, 'state');
    const { bundle } = await this.ref.get();
    const lines = o.lines.map((l) => (input?.prices && l.productId in input.prices ? { ...l, price: Number(input.prices[l.productId]), priceById: p.id } : l));
    { const e = M.transferPriceError(lines, warehouseName(bundle.warehouses.find((w) => w.id === o.toWarehouseId)!)); if (e) fail(e); }
    const next = lines.map((l) => ({ ...l, price: Math.round(Number(l.price) * 100) / 100 }));
    await db.update(t.reexportOrders).set({ lines: next }).where(eq(t.reexportOrders.id, id));
    auditNote({ recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref}: new prices at ${warehouseName(bundle.warehouses.find((w) => w.id === o.toWarehouseId)!)}`, before: { prices: Object.fromEntries(o.lines.map((l) => [l.productId, l.price ?? null])) }, after: { prices: Object.fromEntries(next.map((l) => [l.productId, l.price])) } });
    return { ...o, lines: next };
  }
  /** V3-85: for pricing a transfer: landing at the sending warehouse, estimated landing at the receiving one (recent trips on
   *  that route), the price there now and the recommended price. The people who raise from that warehouse. */
  async transferEstimate(p: Principal, q: { from?: string; to?: string; entityId?: string; productIds?: string }) {
    this.feat(p, 're-export');
    const { bundle } = await this.ref.get();
    if (!q.from || !bundle.warehouses.some((w) => w.id === q.from) || !q.to || !bundle.warehouses.some((w) => w.id === q.to)) fail('Pick the warehouses');
    if (!M.canRaiseReexport(p, q.from!)) forbidden('Goods transfers are raised by the warehouse that sends them');
    const entityId = q.entityId && p.allowedEntityIds.includes(q.entityId) ? q.entityId : writeEntity(p, null);
    const ids = (q.productIds ?? '').split(',').filter((x) => bundle.products.some((b) => b.id === x)).slice(0, 50);
    const dt = await landingData(this.ref);
    const costs = await db.select({ shipmentId: t.tripCosts.shipmentId, amount: t.tripCosts.amount, amountUsd: t.tripCosts.amountUsd }).from(t.tripCosts);
    const prices = (await db.select().from(t.sellingPrices).where(and(eq(t.sellingPrices.entityId, entityId), inArray(t.sellingPrices.productId, ids.concat(''))))).map(toPrice);
    const { v } = await valuation(this.ref); // V3-87: the sending warehouse's running average
    return transferEstimate(transferBaseFor(dt, q.from!, ids, (pid) => v.of(pid, q.from!, entityId)), estTransferPerCase(dt.shipments, costs, q.from!, q.to!), prices, { from: q.from!, to: q.to!, entityId, productIds: ids }, dt.targetMargin);
  }
  /** V3-85: assign the truck and driver of an open transfer (before loading). The people who raise it. */
  async assignReexportTruck(p: Principal, id: string, input: { truckId?: string; driverId?: string }) {
    this.feat(p, 're-export');
    const o = await this.order(p, id);
    if (!M.canRaiseReexport(p, o.fromWarehouseId)) forbidden('The truck is assigned by the warehouse that sends it, the transport manager or a director');
    if (o.status !== 'Open') fail('This transfer is already loaded', 409, 'state');
    await db.transaction(async (tx) => {
      await this.checkTruck(input?.truckId, input?.driverId, o.lines.reduce((a, l) => a + l.qty, 0), o, tx);
      await tx.update(t.reexportOrders).set({ truckId: input.truckId!, driverId: input.driverId! }).where(eq(t.reexportOrders.id, id));
      await this.queueOps(tx, o.fromWarehouseId, { kind: 'assign', truckId: input.truckId, prevTruckId: o.truckId }, { entityId: o.entityId, driverId: input.driverId }); // V3-93: from the warehouse queue
    });
    const { bundle } = await this.ref.get();
    const reg = bundle.trucks.find((x) => x.id === input.truckId)?.reg ?? '';
    auditNote({ recordType: 'reexport', recordId: id, entityId: o.entityId, summary: `${o.ref}: truck ${reg}`, before: { truckId: o.truckId ?? null, driverId: o.driverId ?? null }, after: { truckId: input.truckId, driverId: input.driverId } });
    return { ...o, truckId: input.truckId!, driverId: input.driverId! };
  }

  // ---- B-05 selling prices ------------------------------------------------------------------------------------------------------------
  async prices(p: Principal) {
    // own-warehouse sellers read the prices they sell at: company-wide ones and their warehouses', never other warehouses'
    const own = !hasFeature(p.roles, 'selling-prices') && sellsOwnOnly(p.roles);
    if (!own) this.feat(p, 'selling-prices', 'Selling prices are set by the directors');
    return (await db.select().from(t.sellingPrices).where(inArray(t.sellingPrices.entityId, p.scope)).orderBy(desc(t.sellingPrices.from), desc(t.sellingPrices.at))).map(toPrice).filter((x) => !own || !x.warehouseId || p.warehouseIds.includes(x.warehouseId));
  }
  async setPrice(p: Principal, input: SellingPriceInput) {
    // V3-75: directors any price; a warehouse manager for their own warehouse only (never company-wide)
    if (!hasFeature(p.roles, 'selling-prices')) { const e = M.sellingPriceAccessError(p, typeof input?.warehouseId === 'string' ? input.warehouseId : null); if (e) forbidden(e); }
    const { bundle } = await this.ref.get();
    const errs = M.validateSellingPrice(input ?? {}, { productIds: bundle.products.map((x) => x.id), warehouseIds: bundle.warehouses.map((w) => w.id) });
    if (errs.length) fail(errs.join('; '));
    // V3-75: a price set on receiving a transfer names it; the transfer must have come to that warehouse
    let shipmentId: string | null = null;
    if (input.shipmentId !== undefined && input.shipmentId !== null) {
      const [sh] = typeof input.shipmentId === 'string' ? await db.select({ id: t.shipments.id, warehouseId: t.shipments.warehouseId, entityId: t.shipments.entityId, fromWarehouseId: t.shipments.fromWarehouseId }).from(t.shipments).where(eq(t.shipments.id, input.shipmentId)) : [];
      if (!sh || !sh.fromWarehouseId || sh.warehouseId !== input.warehouseId || !canSeeEntity(p, sh.entityId)) fail('That transfer did not come to this warehouse');
      shipmentId = sh!.id; input.entityId ??= sh!.entityId;
    }
    const entityId = writeEntity(p, typeof input.entityId === 'string' ? input.entityId : null);
    const all = (await db.select().from(t.sellingPrices).where(and(eq(t.sellingPrices.entityId, entityId), eq(t.sellingPrices.productId, input.productId)))).map(toPrice);
    const row = { id: uid('sp'), entityId, productId: input.productId, warehouseId: input.warehouseId ?? null, price: Math.round(input.price * 100) / 100, currency: 'USD', from: input.from && DATE.test(input.from) ? input.from : iso().slice(0, 10), note: typeof input.note === 'string' && input.note.trim() ? input.note.trim() : null, byUserId: p.id, at: iso(), shipmentId };
    await db.insert(t.sellingPrices).values(row);
    const rec = typeof input.recommended === 'number' && Number.isFinite(input.recommended) ? `, recommended USD ${input.recommended}` : '';
    const where = row.warehouseId ? ` at ${whName(bundle.warehouses.find((w) => w.id === row.warehouseId))}` : '';
    auditNote({ recordType: 'selling-price', recordId: `${row.productId}/${row.warehouseId ?? 'all'}`, entityId, summary: `${bundle.products.find((x) => x.id === row.productId)?.brand}: USD ${row.price}${where} from ${row.from}${rec}`, before: { price: M.sellingPriceFor(all, entityId, row.warehouseId, row.productId, row.from) }, after: { price: row.price, from: row.from, ...(shipmentId ? { shipmentId } : {}), ...(rec ? { recommended: input.recommended } : {}) } });
    return toPrice(row as typeof t.sellingPrices.$inferSelect);
  }

  // ---- B-04 transport fees -----------------------------------------------------------------------------------------------------------------
  async fees(p: Principal) {
    if (!hasFeature(p.roles, 'transport-fees')) forbidden('Transport fees are for the transport manager and the directors');
    const { bundle } = await this.ref.get();
    const cps = bundle.warehouses.filter((w) => p.warehouseIds.includes(w.id)).map((w) => w.checkpointId);
    const shs = (await loadShipments(db)).filter((s) => canSeeEntity(p, s.entityId) && s.legs.length && seesShipment(p, s, { loadingPointId: s.loadingPointId, myWarehouseCps: cps }));
    for (const s of shs) await this.logistics.derive(s);
    const ids = shs.map((s) => s.id);
    if (!ids.length) return [];
    const [costs, pays, loadings, orders, deductions] = await Promise.all([
      db.select().from(t.tripCosts).where(inArray(t.tripCosts.shipmentId, ids)), db.select().from(t.tripPayments).where(inArray(t.tripPayments.shipmentId, ids)),
      db.select({ poId: t.loadings.poId, truckNo: t.loadings.truckNo, loadedAt: t.loadings.loadedAt, status: t.loadings.status }).from(t.loadings), db.select({ shipmentId: t.reexportOrders.shipmentId, loadedAt: t.reexportOrders.loadedAt }).from(t.reexportOrders),
      deductionsOf(db, ids), // V3-70: missing cases charged to the providers
    ]);
    const rx = new Map(orders.filter((o) => o.shipmentId).map((o) => [o.shipmentId!, o.loadedAt]));
    const byId = new Map(shs.map((s) => [s.id, s]));
    const loadedAt = (id: string) => {
      const s = byId.get(id)!;
      const r = rx.get(id); if (r) return new Date(r).toISOString();
      const ld = !s.fromWarehouseId ? loadings.find((l) => l.poId === s.poId && l.truckNo === s.truckNo && l.status === 'Loaded') : undefined;
      return ld?.loadedAt ? new Date(ld.loadedAt).toISOString() : s.legs[0].passes[0]?.departedAt ?? s.legs[0].departedAt ?? null;
    };
    return M.feeRows({ shipments: shs.map(publicShipment), costs: costs.map(map.cost), payments: pays.map(map.payment), loadedAt, providerOf: (tid) => bundle.trucks.find((x) => x.id === tid)?.providerId ?? null, now: Date.now(), cfg: appConfig, reexportIds: new Set(rx.keys()), deductions }).reverse();
  }

  // ---- B-06/B-07 combined performance report ---------------------------------------------------------------------------------------------
  async performance(p: Principal, f: PerfFilter) {
    this.feat(p, 'performance', 'The combined performance report is for the directors');
    const data = await this.reports.data(p, { entityId: f.entityId, report: 'reports' });
    const [expenses, prices] = await Promise.all([db.select().from(t.warehouseExpenses).orderBy(asc(t.warehouseExpenses.date)), db.select().from(t.sellingPrices).where(inArray(t.sellingPrices.entityId, p.scope))]);
    // V3-70: truck costs per product with the landing cost split of Settings (config.toml allocation: warehouse share only)
    const split = (await moneySettingsNow()).commonSplit ?? DEFAULT_SPLIT;
    return performanceReport({ ...data, expenses: expenses.map(toExpense), sellingPrices: prices.map(toPrice), allocation: appConfig.costs?.allocation ?? 'quantity', split }, f);
  }

  // ---- Supplier money (V3-12 step 3) ---------------------------------------------------------------------------------
  private entryOut(r: typeof t.supplierEntries.$inferSelect): SupplierEntry {
    return { id: r.id, entityId: r.entityId, supplierId: r.supplierId, poId: r.poId ?? undefined, poRef: r.poRef ?? undefined, kind: r.kind as SupplierEntry['kind'],
      amount: r.amount, currency: r.currency as SupplierEntry['currency'], fxRate: r.fxRate, amountUsd: r.amountUsd, date: r.date, reference: r.reference ?? undefined, note: r.note ?? undefined,
      document: r.document ?? null, status: r.status as SupplierEntry['status'], linkedId: r.linkedId ?? undefined, byUserId: r.byUserId, at: new Date(r.at).toISOString(), decidedById: r.decidedById ?? undefined, decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : undefined, ...(r.bank ? { bank: r.bank } : {}), ...(r.repayBy ? { repayBy: r.repayBy } : {}) };
  }
  /** The base PO of the chain (revisions share one pro-forma), after the same access check as the PO page; prices only. */
  private async supplierPo(p: Principal, poId: string) {
    const [r] = await db.select().from(t.pos).where(eq(t.pos.id, poId));
    const [b] = r?.revisionOf ? await db.select().from(t.pos).where(eq(t.pos.id, r.revisionOf)) : [r];
    if (!b || !canSeeEntity(p, b.entityId) || !hasFeature(p.roles, 'purchase-orders') || !seesPrices(p)) notFound('Purchase order');
    const [plan] = await db.select().from(t.plans).where(eq(t.plans.id, b!.planId));
    const { bundle } = await this.ref.get();
    const rc = [...new Set(bundle.warehouses.filter((w) => p.warehouseIds.includes(w.id)).map((w) => w.receivingCompanyId))];
    if (!orderAccess(p, { entityId: b!.entityId, supplierId: b!.supplierId, lines: plan ? map.plan(plan).lines : [] }, rc)) notFound('Purchase order');
    return map.po(b!);
  }
  private async moneySettings(): Promise<MoneySettings> {
    const [r] = await db.select().from(t.settings).where(eq(t.settings.key, 'money'));
    return { ...defaultMoneySettings, ...(r?.value as Partial<MoneySettings> | undefined) };
  }
  private async supplierMoneyOf(p: Principal, poId: string, q: Q = db): Promise<{ po: Awaited<ReturnType<MoneyService['supplierPo']>>; money: SupplierMoney }> {
    const po = await this.supplierPo(p, poId);
    const pair = and(eq(t.supplierEntries.entityId, po.entityId), eq(t.supplierEntries.supplierId, po.supplierId));
    const [rows, pos, loadings, rates, st] = await Promise.all([
      q.select().from(t.supplierEntries).where(pair),
      q.select().from(t.pos).where(and(eq(t.pos.entityId, po.entityId), eq(t.pos.supplierId, po.supplierId))),
      q.select().from(t.loadings).where(eq(t.loadings.entityId, po.entityId)),
      fxRates(), this.moneySettings(),
    ]);
    const poList = pos.map(map.po);
    const plans = poList.length ? (await q.select().from(t.plans).where(inArray(t.plans.id, [...new Set(poList.map((x) => x.planId))]))).map(map.plan) : [];
    const entries = rows.map((r) => this.entryOut(r));
    const shorts = M.shortLoadRows({ loadings: loadings.map(map.loading).filter((l) => poList.some((x) => x.id === l.poId)), pos: poList, plans, fxRates: rates });
    return { po, money: { entityId: po.entityId, supplierId: po.supplierId, currency: po.currency, po: M.poMoney(entries, po.id), held: M.supplierHeld(shorts, entries, po.entityId, po.supplierId),
      entries: entries.filter((e) => e.poId === po.id || e.kind === 'credit-note' || e.kind === 'use').sort((a, b) => (a.at < b.at ? 1 : -1)),
      canRecord: M.canRecordSupplierMoney(p, po.entityId, po.supplierId), canDecide: fullAccess(p.roles), approvalOn: st.advanceApproval } };
  }
  async supplierMoney(p: Principal, poId: string) { return (await this.supplierMoneyOf(p, poId)).money; }
  /** Pro-forma, advance (with any part from supplier credit) or credit note, on the PO. Advances wait for a director
   *  when Management → Settings says so. Advances and credit notes tell the directors (in-app; email / SMS as they chose). */
  async recordSupplierMoney(p: Principal, poId: string, input: SupplierEntryInput) {
    const out = await db.transaction(async (tx) => {
      const base = await this.supplierPo(p, poId);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'supplier:' + base.entityId + ':' + base.supplierId}))`);
      const { po, money } = await this.supplierMoneyOf(p, poId, tx);
      if (!money.canRecord) forbidden('Supplier money is recorded by the directors, accounts and the planner of this supplier');
      if (po.status === 'Deleted' || po.status === 'Awaiting approval') fail('Record supplier money on an issued purchase order', 422);
      const date = input?.date ?? iso().slice(0, 10);
      const rate = po.currency === 'USD' ? 1 : fxFor(await fxRates(), po.currency, `${date}T12:00:00Z`);
      const usd = (x: number) => Math.round((x / rate) * 100) / 100;
      const err = M.supplierEntryError({ ...(input ?? {}), date }, money.po, money.held.available, usd);
      if (err) fail(err, 422);
      const status = (input.kind === 'advance' || input.kind === 'bank-settle') && money.approvalOn ? 'Pending approval' : 'Recorded';
      const doc = input.documentFileId ? { id: input.documentFileId, kind: 'invoice' as const, name: input.documentName ?? 'Document', url: input.documentUrl ?? undefined } : null;
      const common = { entityId: po.entityId, supplierId: po.supplierId, poId: po.id, poRef: po.ref, currency: po.currency, fxRate: rate, date, reference: input.reference?.trim() || null, note: input.note?.trim() || null, status, byUserId: p.id };
      const amt = Number(input.amount ?? 0), use = Number(input.useHeld ?? 0), bankAmt = input.kind === 'advance' ? Number(input.bankCredit ?? 0) : 0;
      const ids = { main: uid('se'), use: uid('se') };
      const rows: (typeof t.supplierEntries.$inferInsert)[] = [];
      // V3-64: the bank of a settlement is the one that gave the latest credit on this order
      const bankName = input.kind === 'bank-settle' ? money.entries.find((e) => e.kind === 'bank-credit' && e.poId === po.id && e.status === 'Recorded')?.bank ?? null : input.bank?.trim() || null;
      if (input.kind !== 'advance' || amt > 0) rows.push({ ...common, id: ids.main, kind: input.kind, amount: amt, amountUsd: usd(amt), document: doc, linkedId: input.kind === 'advance' && use > 0 ? ids.use : null, bank: input.kind === 'bank-settle' ? bankName : null });
      if (input.kind === 'advance' && use > 0) rows.push({ ...common, id: ids.use, kind: 'use', amount: use, amountUsd: usd(use), document: null, linkedId: amt > 0 ? ids.main : null });
      // V3-64: the part a bank paid on credit; approved or rejected with the payment it was recorded with
      if (bankAmt > 0) rows.push({ ...common, id: uid('se'), kind: 'bank-credit', amount: bankAmt, amountUsd: usd(bankAmt), bank: bankName, repayBy: String(input.repayBy).trim(), document: rows.length ? null : doc, linkedId: rows[0]?.id ?? null });
      // V3-60: a pro-forma already paid in full records its payment at once (a director approves it when approvals are on)
      const paidNow = input.kind === 'proforma' && input.paidInFull === true && amt > 0;
      const payStatus = money.approvalOn ? 'Pending approval' : 'Recorded';
      if (paidNow) rows.push({ ...common, id: uid('se'), kind: 'advance', amount: amt, amountUsd: usd(amt), status: payStatus, document: doc, linkedId: null });
      const saved = (await tx.insert(t.supplierEntries).values(rows).returning()).map((r) => this.entryOut(r));
      const what = input.kind === 'proforma' ? 'Pro-forma' : input.kind === 'credit-note' ? 'Credit note' : input.kind === 'bank-settle' ? 'Bank credit payment' : 'Payment';
      const total = amt + use + bankAmt;
      const bankNote = bankAmt > 0 ? ` (${po.currency} ${bankAmt.toLocaleString('en-US')} bank credit from ${bankName}, repay by ${String(input.repayBy).trim()})` : '';
      auditNote({ recordType: 'po', recordId: po.id, entityId: po.entityId, summary: `${po.ref}: ${what.toLowerCase()} ${po.currency} ${total}${use ? ` (${po.currency} ${use} from supplier credit)` : ''}${bankNote}${status === 'Pending approval' ? ' · waiting for a director' : ''}`, after: saved });
      if (paidNow) {
        auditNote({ recordType: 'po', recordId: po.id, entityId: po.entityId, summary: `${po.ref}: payment ${po.currency} ${amt} (pro-forma paid in full)${payStatus === 'Pending approval' ? ' · waiting for a director' : ''}` });
        const sup = (await this.ref.get()).bundle.suppliers.find((x) => x.id === po.supplierId)?.code ?? '';
        await this.notify.notifyMoney(tx, payStatus === 'Pending approval' ? 'Payment to approve' : 'Payment recorded', `${po.ref} · ${sup}: ${po.currency} ${amt.toLocaleString('en-US')} by ${p.name}`, `#/pos/${po.id}`, po.entityId);
      }
      if (input.kind !== 'proforma') {
        const sup = (await this.ref.get()).bundle.suppliers.find((x) => x.id === po.supplierId)?.code ?? '';
        await this.notify.notifyMoney(tx, status === 'Pending approval' ? `${what} to approve` : `${what} recorded`,
          `${po.ref} · ${sup}: ${po.currency} ${total.toLocaleString('en-US')} by ${p.name}${use ? ` (${po.currency} ${use.toLocaleString('en-US')} from supplier credit)` : ''}${bankNote}`, `#/pos/${po.id}`, po.entityId);
      }
      return saved;
    });
    return out;
  }
  /** A director approves or rejects a waiting advance (and the held money it uses). */
  async decideSupplierEntry(p: Principal, id: string, approve: boolean) {
    if (!fullAccess(p.roles)) forbidden('A director approves payments to suppliers');
    return db.transaction(async (tx) => {
      const [e] = await tx.select().from(t.supplierEntries).where(eq(t.supplierEntries.id, id));
      if (!e || !canSeeEntity(p, e.entityId)) notFound('Payment');
      if (e!.status !== 'Pending approval') fail('Already decided', 409, 'conflict');
      const ids = [e!.id, e!.linkedId].filter((x): x is string => !!x);
      // V3-64: and every row recorded with it (supplier credit used, bank credit), which link to the payment
      const rows = await tx.update(t.supplierEntries).set({ status: approve ? 'Recorded' : 'Rejected', decidedById: p.id, decidedAt: iso() })
        .where(and(eq(t.supplierEntries.status, 'Pending approval'), or(inArray(t.supplierEntries.id, ids), inArray(t.supplierEntries.linkedId, ids)))).returning();
      auditNote({ recordType: 'po', recordId: e!.poId ?? e!.id, entityId: e!.entityId, summary: `${e!.poRef ?? ''}: advance ${approve ? 'approved' : 'rejected'}` });
      return rows.map((r) => this.entryOut(r));
    });
  }
  /** V3-91: change the day a bank credit must be repaid, by whoever may record payments on that PO. Audited. */
  async setRepayBy(p: Principal, id: string, repayBy: unknown) {
    return db.transaction(async (tx) => {
      const [e] = await tx.select().from(t.supplierEntries).where(eq(t.supplierEntries.id, id));
      if (!e || !canSeeEntity(p, e.entityId) || e.kind !== 'bank-credit' || !e.poId) notFound('Bank credit');
      const { po, money } = await this.supplierMoneyOf(p, e!.poId!, tx); // the PO page's access check (prices, pairs)
      if (!money.canRecord) forbidden('Repay by is changed by whoever records payments on this order');
      if (e!.status === 'Rejected') fail('This bank credit was rejected', 422);
      const err = M.repayByError(repayBy, e!.date);
      if (err) fail(err, 422);
      const v = String(repayBy).trim();
      const [row] = await tx.update(t.supplierEntries).set({ repayBy: v }).where(eq(t.supplierEntries.id, e!.id)).returning();
      auditNote({ recordType: 'po', recordId: po.id, entityId: po.entityId, summary: `${po.ref}: bank credit from ${e!.bank ?? 'the bank'} repay by ${v}`, before: { repayBy: e!.repayBy ?? null }, after: { repayBy: v } });
      return this.entryOut(row);
    });
  }
  async supplierEntries(p: Principal) {
    if (!seesPrices(p) || !hasFeature(p.roles, 'purchase-orders')) return [];
    return (await db.select().from(t.supplierEntries).where(inArray(t.supplierEntries.entityId, p.scope)).orderBy(desc(t.supplierEntries.at)).limit(1000)).map((r) => this.entryOut(r));
  }


  // ---- Warehouse cash (V3-12 step 4) ---------------------------------------------------------------------------------
  private cashOut(r: typeof t.cashEntries.$inferSelect): CashEntry {
    return { id: r.id, kind: r.kind as CashEntry['kind'], receivingCompanyId: r.receivingCompanyId, warehouseId: r.warehouseId ?? null, amount: r.amount, currency: r.currency as CashEntry['currency'],
      fxRate: r.fxRate, amountUsd: r.amountUsd, date: r.date, reference: r.reference ?? undefined, note: r.note ?? undefined, slip: r.slip ?? null, bankAccountId: r.bankAccountId ?? null, bankAccount: r.bankAccount ?? undefined, byUserId: r.byUserId, at: new Date(r.at).toISOString() };
  }
  async cashOverview(p: Principal): Promise<CashOverview> {
    this.feat(p, 'warehouse-expenses', 'Warehouse cash is for the warehouses and the directors');
    const { bundle } = await this.ref.get();
    const whs = bundle.warehouses.filter((w) => M.seesWarehouse(p, w.id));
    const es = (await db.select().from(t.cashEntries)).map((r) => this.cashOut(r));
    return { companies: M.cashCompanies(es, whs, bundle.receivingCompanies), transfers: es.filter((e) => e.kind === 'transfer' && !!e.warehouseId && whs.some((w) => w.id === e.warehouseId)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.at < b.at ? 1 : -1)),
      canSetOpening: M.canSetOpening(p), canSend: whs.filter((w) => M.canSendCash(p, w.id)).map((w) => w.id),
      accounts: (await this.accounts()).filter((a) => a.active).map(M.maskBank) };
  }
  // ---- Bank accounts (V3-22): kept by the directors and the administrator; the full number reaches nobody else ----------
  private async accounts(): Promise<BankAccount[]> {
    return (await db.select().from(t.bankAccounts)).map((r) => ({ id: r.id, companyId: r.companyId, bank: r.bank, branch: r.branch ?? undefined, accountName: r.accountName, number: r.number, last4: M.last4(r.number), currency: r.currency as BankAccount['currency'], active: r.active }))
      .sort((a, b) => a.bank.localeCompare(b.bank) || a.accountName.localeCompare(b.accountName));
  }
  private keepsAccounts(p: Principal) { if (!fullAccess(p.roles)) forbidden('Bank accounts are kept by the directors and the administrator'); }
  async bankAccounts(p: Principal) { this.keepsAccounts(p); return this.accounts(); }
  async saveBankAccount(p: Principal, id: string | null, input: Partial<BankAccountInput>) {
    this.keepsAccounts(p);
    const { bundle } = await this.ref.get();
    const cur = id ? (await this.accounts()).find((x) => x.id === id) ?? notFound('Bank account') : null;
    const v = { companyId: cur?.companyId, bank: cur?.bank, branch: cur?.branch, accountName: cur?.accountName, number: cur?.number, currency: cur?.currency, active: cur?.active ?? true, ...(input ?? {}) } as BankAccountInput;
    const err = M.bankAccountError(v, [...bundle.entities, ...bundle.receivingCompanies].map((x) => x.id));
    if (err) fail(err, 422);
    const row = { id: cur?.id ?? uid('ba'), companyId: v.companyId, bank: v.bank.trim(), branch: v.branch?.trim() || null, accountName: v.accountName.trim(), number: v.number.trim(), currency: v.currency, active: v.active !== false, byUserId: p.id, at: iso() };
    if ((await this.accounts()).some((x) => x.id !== row.id && x.bank.toLowerCase() === row.bank.toLowerCase() && x.number!.replace(/[^A-Za-z0-9]/g, '').toLowerCase() === row.number.replace(/[^A-Za-z0-9]/g, '').toLowerCase())) fail('That account is already listed', 409, 'duplicate');
    if (cur) await db.update(t.bankAccounts).set(row).where(eq(t.bankAccounts.id, cur.id)); else await db.insert(t.bankAccounts).values(row);
    const label = M.bankLabel({ ...row, last4: M.last4(row.number) }); // the audit log never holds the full number
    auditNote({ recordType: 'bank-account', recordId: row.id, summary: `${label}${row.active ? '' : ' (off)'}`, before: cur ? { account: M.bankLabel(cur), active: cur.active } : null, after: { account: label, active: row.active } });
    return (await this.accounts()).find((x) => x.id === row.id)!;
  }
  /** Cash at start of a receiving company (sets the date and currency for its warehouses) or a warehouse's part of it. */
  async setOpening(p: Principal, input: CashOpeningInput) {
    if (!M.canSetOpening(p)) forbidden('Cash at start is set by the directors or accounts');
    const { bundle } = await this.ref.get();
    if (!bundle.receivingCompanies.some((x) => x.id === input?.receivingCompanyId)) fail('Pick the company', 422);
    if (input.warehouseId && bundle.warehouses.find((w) => w.id === input.warehouseId)?.receivingCompanyId !== input.receivingCompanyId) fail('That warehouse is not this company\'s', 422);
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'cash:' + input.receivingCompanyId}))`);
      const es = (await tx.select().from(t.cashEntries).where(and(eq(t.cashEntries.kind, 'opening'), eq(t.cashEntries.receivingCompanyId, input.receivingCompanyId)))).map((r) => this.cashOut(r));
      const company = es.find((e) => !e.warehouseId) ?? null;
      const err = M.openingError(input, company, es.filter((e) => e.warehouseId && e.warehouseId !== input.warehouseId));
      if (err) fail(err, 422);
      const currency = input.warehouseId && company ? company.currency : input.currency ?? 'USD';
      const date = input.warehouseId && company ? company.date : input.date ?? iso().slice(0, 10);
      const rate = currency === 'USD' ? 1 : fxFor(await fxRates(), currency, `${date}T12:00:00Z`);
      const amount = Math.round(Number(input.amount) * 100) / 100;
      const cur = es.find((e) => (e.warehouseId ?? null) === (input.warehouseId ?? null));
      const row = { id: cur?.id ?? uid('ce'), kind: 'opening', receivingCompanyId: input.receivingCompanyId, warehouseId: input.warehouseId ?? null, amount, currency, fxRate: rate,
        amountUsd: Math.round((amount / rate) * 100) / 100, date, note: input.note?.trim() || null, byUserId: p.id, at: iso() };
      if (cur) await tx.update(t.cashEntries).set(row).where(eq(t.cashEntries.id, cur.id)); else await tx.insert(t.cashEntries).values(row);
      // a company's new date and currency carry to its warehouse parts
      if (!input.warehouseId) for (const e of es.filter((x) => x.warehouseId)) await tx.update(t.cashEntries).set({ date, currency, fxRate: rate, amountUsd: Math.round((e.amount / rate) * 100) / 100 }).where(eq(t.cashEntries.id, e.id));
      const where = input.warehouseId ? whName(bundle.warehouses.find((w) => w.id === input.warehouseId)) : bundle.receivingCompanies.find((x) => x.id === input.receivingCompanyId)?.name;
      auditNote({ recordType: 'cash', recordId: row.id, summary: `Cash at start ${where}: ${currency} ${amount} on ${date}`, before: cur ?? null, after: row });
      return this.cashOut(row as typeof t.cashEntries.$inferSelect);
    });
  }
  /** Cash sent from a warehouse to the company account (bank slip). Tells the directors. */
  async sendCash(p: Principal, input: CashTransferInput) {
    this.feat(p, 'warehouse-expenses');
    const w = (await this.ref.get()).bundle.warehouses.find((x) => x.id === input?.warehouseId);
    if (!w) fail('Pick the warehouse', 422);
    if (!M.canSendCash(p, w!.id)) forbidden('Cash is sent by the warehouse\'s receiver or a director');
    const err = M.transferError(input, iso().slice(0, 10));
    if (err) fail(err, 422);
    // V3-22: the account it goes to, asked for once there is one to choose
    const open = (await this.accounts()).filter((a) => a.active);
    const account = input.bankAccountId ? open.find((a) => a.id === input.bankAccountId) : undefined;
    if (input.bankAccountId ? !account : open.length > 0) fail('Pick the bank account', 422);
    const date = input.date ?? iso().slice(0, 10);
    const rate = input.currency === 'USD' ? 1 : fxFor(await fxRates(), input.currency, `${date}T12:00:00Z`);
    const amount = Math.round(Number(input.amount) * 100) / 100;
    const slip = input.slipFileId ? { id: input.slipFileId, kind: 'receipt' as const, name: input.slipName ?? 'Bank slip', ...(typeof input.slipUrl === 'string' && input.slipUrl.length < 2000 ? { url: input.slipUrl } : {}) } : null;
    const row = { id: uid('ce'), kind: 'transfer', receivingCompanyId: w!.receivingCompanyId, warehouseId: w!.id, amount, currency: input.currency, fxRate: rate, amountUsd: Math.round((amount / rate) * 100) / 100,
      date, reference: input.reference?.trim() || null, note: input.note?.trim() || null, slip, bankAccountId: account?.id ?? null, bankAccount: account ? M.bankLabel(account) : null, byUserId: p.id, at: iso() };
    await db.transaction(async (tx) => {
      await tx.insert(t.cashEntries).values(row);
      await this.notify.notifyMoney(tx, 'Cash sent to the company account', `${w!.name}: ${row.currency} ${amount.toLocaleString('en-US')}${account ? ` to ${M.bankLabel(account)}` : ''} by ${p.name}${row.reference ? ` · ${row.reference}` : ''}`, '#/warehouse-expenses?view=cash', null);
    });
    auditNote({ recordType: 'cash', recordId: row.id, summary: `${w!.name}: sent ${row.currency} ${amount} to the company account${row.reference ? ` · ${row.reference}` : ''}`, after: row });
    return this.cashOut(row as typeof t.cashEntries.$inferSelect);
  }
  async cashEntries(p: Principal) {
    if (!hasFeature(p.roles, 'warehouse-expenses') && !fullAccess(p.roles)) return [];
    return (await db.select().from(t.cashEntries)).map((r) => this.cashOut(r));
  }

}
