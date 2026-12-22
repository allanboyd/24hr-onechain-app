// V3-87: the stock card (client sheet) on the server: a product's card per warehouse and month, the month profit per
// warehouse, closing a month, and the check that refuses entries dated in a closed month. The sums are the shared rule
// (@btw/api/stockcard), the same as the demo.
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import * as SC from '@btw/api/stockcard';
import { seesStockLanding } from '@btw/api/access';
import { hasFeature, toUsdSoft, type StockMove } from '@btw/api/rules';
import { canRecordWarehouse } from '@btw/api/money';
import { warehouseName } from '@btw/api/names';
import type { StockCard, StockProfit } from '@btw/api/types';
import { db, schema as t, type Tx } from '../db/client';
import { fail, forbidden } from '../common/errors';
import { auditNote } from '../common/audit-context';
import { canSeeWarehouse, has, isGlobal, type Principal } from '../auth/principal';
import { RefService } from './ref.service';
import { fxRates } from './companies';
import { landingData } from './landing';
import { loadShipments } from './store';

type Q = typeof db | Tx;
const iso = (x: string | Date) => new Date(x).toISOString();

/** Every stock move (oldest first), as the shared rule needs them. */
export async function loadMoves(q: Q = db, warehouseIds?: string[]): Promise<StockMove[]> {
  const rows = await q.select({ entityId: t.stockMoves.entityId, warehouseId: t.stockMoves.warehouseId, productId: t.stockMoves.productId, kind: t.stockMoves.kind, qty: t.stockMoves.qty, at: t.stockMoves.at, ref: t.stockMoves.ref, note: t.stockMoves.note })
    .from(t.stockMoves).where(warehouseIds ? inArray(t.stockMoves.warehouseId, warehouseIds) : undefined).orderBy(t.stockMoves.at, t.stockMoves.id);
  return rows.map((r) => ({ ...r, kind: r.kind as StockMove['kind'], at: iso(r.at) }));
}
/** What costs the moves: landing data, the receipts, the sales (prices in USD), the closed months and their balances. */
export async function costInputs(ref: RefService, q: Q = db, shipments?: Awaited<ReturnType<typeof loadShipments>>) {
  const [ld, acks, sales, rates, closes, balances] = await Promise.all([
    landingData(ref, shipments ?? await loadShipments(q)),
    q.select({ shipmentId: t.acks.shipmentId, warehouseId: t.acks.warehouseId, at: t.acks.at }).from(t.acks),
    q.select({ ref: t.sales.ref, lines: t.sales.lines, currency: t.sales.currency, at: t.sales.at, kind: t.sales.kind, customer: t.sales.customer, counterpartyEntityId: t.sales.counterpartyEntityId }).from(t.sales),
    fxRates(q), q.select().from(t.stockMonthCloses), q.select().from(t.stockMonthBalances),
  ]);
  const dt: SC.CostData & { targetMargin: number } = {
    ...ld, acks: acks.map((a) => ({ ...a, at: iso(a.at) })),
    // a returned line keeps its price; the card needs the cases sold, so the price per case is what matters
    sales: sales.map((s) => ({ ...s, at: iso(s.at), kind: s.kind as 'Cash', currency: s.currency as 'USD' })),
    usd: (a, c, at) => toUsdSoft(a, c, rates, at),
  };
  return { dt, closes: closes.map((c) => ({ ...c, at: iso(c.at) })), balances };
}
/** The running average of every company × warehouse × product now (stock rows, transfer base). */
export async function valuation(ref: RefService, q: Q = db, shipments?: Awaited<ReturnType<typeof loadShipments>>) {
  const [moves, x] = await Promise.all([loadMoves(q), costInputs(ref, q, shipments)]);
  return { moves, v: SC.stockValuation(x.dt, moves, SC.startsFrom(x.closes, x.balances)), targetMargin: x.dt.targetMargin };
}
/** 409 when `at` falls in a closed month of the warehouse (corrections go into the open month as adjusting entries). */
export async function assertMonthOpen(q: Q, ref: RefService, warehouseId: string, at: string | number | undefined | null) {
  if (at === undefined || at === null || at === '') at = Date.now();
  const closes = await q.select({ warehouseId: t.stockMonthCloses.warehouseId, month: t.stockMonthCloses.month }).from(t.stockMonthCloses).where(eq(t.stockMonthCloses.warehouseId, warehouseId));
  if (!closes.length) return;
  const w = (await ref.get()).bundle.warehouses.find((x) => x.id === warehouseId);
  const e = SC.closedMonthError(closes, warehouseId, at, w ? warehouseName(w) : 'this warehouse');
  if (e) fail(e, 409, 'month-closed');
}
/** An expense date (YYYY-MM-DD) as a moment inside that day (EAT). */
export const dayAt = (date: string | undefined | null) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? `${date.slice(0, 10)}T09:00:00Z` : undefined);

@Injectable()
export class StockCardService {
  constructor(private ref: RefService) {}

  private feat(p: Principal) {
    if (!hasFeature(p.roles, 'inventory') && !hasFeature(p.roles, 'warehouse-stock')) forbidden('The stock card is for the warehouses and the directors');
  }
  private month(m?: string) { const x = m || SC.monthOf(Date.now()); if (!SC.MONTH.test(x)) fail('Pick the month (YYYY-MM)', 422); return x; }

  /** GET /warehouse/stock-card?warehouseId&month[&productId&entityId]: every product's month, one product's rows. */
  async card(p: Principal, q: { warehouseId?: string; month?: string; productId?: string; entityId?: string }): Promise<StockCard> {
    this.feat(p);
    const wh = q.warehouseId;
    if (!wh) fail('Pick the warehouse', 422);
    if (!(await this.ref.get()).bundle.warehouses.some((w) => w.id === wh)) fail('Unknown warehouse', 422);
    if (!canSeeWarehouse(p, wh!)) forbidden('Not your warehouse');
    const month = this.month(q.month);
    const figures = seesStockLanding(p, wh!);
    const [moves, x, exps] = await Promise.all([loadMoves(db, [wh!]), costInputs(this.ref), db.select().from(t.warehouseExpenses).where(and(eq(t.warehouseExpenses.warehouseId, wh!), like(t.warehouseExpenses.date, `${month}%`)))]);
    const mine = moves.filter((m) => p.scope.includes(m.entityId));
    const want = q.productId ? (k: string) => k.endsWith(`|${wh}|${q.productId}`) && (!q.entityId || k.startsWith(`${q.entityId}|`)) : undefined;
    const cards = SC.stockCards(mine, SC.costing(x.dt), { ...SC.monthRange(month), starts: SC.startsFrom(x.closes, x.balances.filter((b) => p.scope.includes(b.entityId)), month), rows: want });
    const shown = [...cards.values()].filter((r) => r.begin.qty || r.end.qty || r.inQty || r.outQty);
    const closes = x.closes.filter((c) => c.warehouseId === wh);
    const through = SC.closedThrough(closes, wh!);
    const closed = !!through && month <= through;
    const own = closes.find((c) => c.month === month) ?? (closed ? closes.find((c) => c.month === through) : undefined);
    const card: StockCard = {
      warehouseId: wh!, month, closed, closedAt: own?.at ?? null, closedById: own?.byUserId ?? null,
      closedMonths: closes.map((c) => c.month).sort().reverse(), figures,
      canClose: (has(p, 'director', 'admin') || isGlobal(p)) && !closed && !SC.closeMonthError(month), canRecord: canRecordWarehouse(p, wh!),
      lines: shown.map((r) => ({ entityId: r.entityId, productId: r.productId, begin: SC.balanceOut(r.begin, r.lastAvg, figures), end: SC.balanceOut(r.end, r.lastAvg, figures), inQty: r.inQty, outQty: r.outQty,
        inValue: figures ? Math.round(r.inValue * 100) / 100 : null, outValue: figures ? Math.round(r.outValue * 100) / 100 : null, soldQty: r.soldQty, damagedQty: r.damagedQty, returnedQty: r.returnedQty })),
      profit: figures ? SC.monthProfit(wh!, month, shown, exps) : null,
    };
    if (want) {
      const r = [...cards.values()].find((c) => want(SC.cardKey(c.entityId, c.warehouseId, c.productId)));
      card.entries = (r?.rows ?? []).map((e) => (figures ? e : { ...e, inCost: null, inAmount: null, outCost: null, outAmount: null, avg: null, value: null, sale: e.sale ? { kind: e.sale.kind } as never : undefined }));
    }
    return card;
  }

  /** GET /warehouse/profit?month: the Profit sheet of every warehouse the person sees the figures of, and their total. */
  async profit(p: Principal, m?: string): Promise<StockProfit> {
    this.feat(p);
    const month = this.month(m);
    const whs = (await this.ref.get()).bundle.warehouses.filter((w) => canSeeWarehouse(p, w.id) && seesStockLanding(p, w.id)).map((w) => w.id);
    if (!whs.length) return { month, rows: [], total: null };
    const [moves, x, exps] = await Promise.all([loadMoves(db, whs), costInputs(this.ref), db.select().from(t.warehouseExpenses).where(and(inArray(t.warehouseExpenses.warehouseId, whs), like(t.warehouseExpenses.date, `${month}%`)))]);
    const cards = [...SC.stockCards(moves.filter((mv) => p.scope.includes(mv.entityId)), SC.costing(x.dt), { ...SC.monthRange(month), starts: SC.startsFrom(x.closes, x.balances, month) }).values()];
    const rows = whs.map((w) => SC.monthProfit(w, month, cards, exps)).filter((r) => r.grossSales || r.cogs || r.totalExpenses || cards.some((c) => c.warehouseId === r.warehouseId && (c.end.qty || c.begin.qty)));
    return { month, rows, total: rows.length > 1 ? SC.profitTotal(rows, month) : null };
  }

  /** POST /warehouse/months/close { month, warehouseId? }: a director closes the month (and the open months before it) for
   *  one warehouse or all; each month's ending balance is stored. */
  async close(p: Principal, b: { month?: string; warehouseId?: string | null }) {
    if (!has(p, 'director', 'admin') && !isGlobal(p)) forbidden('Months are closed by the directors');
    const err = SC.closeMonthError(b?.month); if (err) fail(err, 422);
    const month = b.month!;
    const all = (await this.ref.get()).bundle.warehouses;
    if (b.warehouseId && !all.some((w) => w.id === b.warehouseId)) fail('Unknown warehouse', 422);
    const whs = b.warehouseId ? [b.warehouseId] : all.map((w) => w.id);
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('stock-month-close'))`);
      const [moves, x] = await Promise.all([loadMoves(tx, whs), costInputs(this.ref, tx)]);
      const c = SC.costing(x.dt);
      const closes = [...x.closes], balances = [...x.balances];
      const done: { warehouseId: string; month: string }[] = [];
      for (const w of whs) {
        const through = SC.closedThrough(closes, w);
        if (through && through >= month) continue;
        const first = through ? SC.nextMonth(through) : SC.monthOf(moves.find((mv) => mv.warehouseId === w)?.at ?? SC.monthRange(month).from);
        for (const m of SC.monthsBetween(first < month ? first : month, month)) {
          const cards = SC.stockCards(moves.filter((mv) => mv.warehouseId === w), c, { to: SC.monthRange(m).to, starts: SC.startsFrom(closes, balances, m) });
          const snap = SC.monthEndBalances(cards, w).map((r) => ({ ...r, month: m }));
          if (snap.length) await tx.insert(t.stockMonthBalances).values(snap).onConflictDoNothing();
          await tx.insert(t.stockMonthCloses).values({ warehouseId: w, month: m, byUserId: p.id }).onConflictDoNothing();
          closes.push({ warehouseId: w, month: m, byUserId: p.id, at: new Date().toISOString() }); balances.push(...snap);
          done.push({ warehouseId: w, month: m });
        }
      }
      if (done.length) auditNote({ recordType: 'stock-month', recordId: `${b.warehouseId ?? 'all'}/${month}`, summary: `Closed ${SC.monthLabel(month)} for ${b.warehouseId ? warehouseName(all.find((w) => w.id === b.warehouseId)!) : 'every warehouse'}`, after: { closed: done } });
      return { month, closed: done };
    });
  }
}
