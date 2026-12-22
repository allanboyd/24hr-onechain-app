// V3-46 (RC-3): a stock drop (a sale, damage, a count, goods sent on) that brings a product into "Low" (metrics.stockRisk,
// the cover rule of the stock lists) tells the warehouse manager, the planner of that pair and the directors, once.
import { and, eq, sql } from 'drizzle-orm';
import { db, schema as t, type Tx } from '../db/client';
import { DAY } from '@btw/api/rules';
import { coverDays, lowStockCrossed } from '@btw/api/metrics';
import { pairPlanners, warehouseManagers } from '@btw/api/access';
import { warehouseName } from '@btw/api/names';
import type { NotifyService } from './notify.service';
import type { RefService } from './ref.service';

type Q = typeof db | Tx;
export interface StockKey { entityId: string; warehouseId: string; productId: string }
type Snap = { closing: number; perDay: number; daysSinceSale: number };
const k = (x: StockKey) => `${x.entityId}|${x.warehouseId}|${x.productId}`;

/** Cases held and the sales pace (30 days) of each key, from the stock moves (the same figures as the stock lists). */
export async function lowSnap(q: Q, keys: StockKey[], now = Date.now()): Promise<Map<string, Snap>> {
  const out = new Map<string, Snap>();
  const since = new Date(now - 30 * DAY).toISOString();
  for (const x of keys) {
    if (out.has(k(x))) continue;
    const [r] = await q.select({
      held: sql<number>`coalesce(sum(case when ${t.stockMoves.kind} in ('received','transferIn','adjustment','returned') then ${t.stockMoves.qty} else -${t.stockMoves.qty} end), 0)::int`,
      sold30: sql<number>`coalesce(sum(${t.stockMoves.qty}) filter (where ${t.stockMoves.kind} = 'sold' and ${t.stockMoves.at} >= ${since}), 0)::int`,
      last: sql<string | null>`max(${t.stockMoves.at}) filter (where ${t.stockMoves.kind} = 'sold')`,
    }).from(t.stockMoves).where(and(eq(t.stockMoves.entityId, x.entityId), eq(t.stockMoves.warehouseId, x.warehouseId), eq(t.stockMoves.productId, x.productId)));
    const last = r?.last ? Date.parse(String(r.last)) : 0;
    out.set(k(x), { closing: r?.held ?? 0, perDay: (r?.sold30 ?? 0) / 30, daysSinceSale: last ? (now - last) / DAY : 999 });
  }
  return out;
}

/** After the drop: one notice per product that went into Low (warehouse managers and the pair planner by name, directors). */
export async function notifyLowStock(q: Q, notify: NotifyService, ref: RefService, keys: StockKey[], before: Map<string, Snap>) {
  const after = await lowSnap(q, keys);
  const { bundle } = await ref.get();
  let people: Awaited<ReturnType<NotifyService['people']>> | null = null;
  for (const x of keys) {
    const b = before.get(k(x)), a = after.get(k(x));
    if (!b || !a || !lowStockCrossed(b, a)) continue;
    before.set(k(x), a); // once per key in one call
    const product = bundle.products.find((p) => p.id === x.productId);
    const wh = bundle.warehouses.find((w) => w.id === x.warehouseId);
    const days = coverDays(a.closing, a.perDay);
    const body = `${product ? `${product.brand} ${product.pack}` : x.productId} at ${wh ? warehouseName(wh) : x.warehouseId}: ${Math.max(0, a.closing).toLocaleString('en-US')} cases left${days === null ? '' : `, about ${days} d of sales`}`;
    people ??= await notify.people(q);
    const to = [...warehouseManagers(people, x.warehouseId), ...pairPlanners(people, x.entityId, product?.supplierId)].map((u) => u.id);
    await notify.notify(q, 'Low stock', body, '#/stock', ['director'], { entityId: x.entityId });
    await notify.notifyUsers(q, to, 'Low stock', body, '#/stock', x.entityId);
  }
}
