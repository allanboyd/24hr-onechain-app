// V3-23: whether the trucks of an order may be loaded, read in the caller's transaction (the base order of the chain decides).
import { eq, inArray, or } from 'drizzle-orm';
import { loadBlock, poMoney, stepsTrucks, truckBlocks } from '@btw/api/money';
import { defaultMoneySettings } from '@btw/api/rules';
import type { ExpectedDays, PlanLine, PurchaseOrder, SupplierEntry } from '@btw/api/types';
import { db, schema as t } from '../db/client';
import type { Tx } from '../db/client';
import { map } from './store';

type Q = typeof db | Tx;
const money = (rows: (typeof t.supplierEntries.$inferSelect)[], id: string) => poMoney(rows as unknown as SupplierEntry[], id);
export async function loadState(q: Q, poId: string) {
  const [r] = await q.select().from(t.pos).where(eq(t.pos.id, poId));
  const [base] = r?.revisionOf ? await q.select().from(t.pos).where(eq(t.pos.id, r.revisionOf)) : [r];
  const m = money(await q.select().from(t.supplierEntries).where(eq(t.supplierEntries.poId, base.id)), base.id);
  return { base: map.po(base), money: m, block: loadBlock(map.po(base), m) };
}
/** V3-62: per order (base id), what the per-truck rule needs: the base, its money, the effective version's lines, its trucks. */
async function orderFacts(q: Q, baseIds: string[]) {
  const out = new Map<string, { base: PurchaseOrder; money: ReturnType<typeof money>; lines: PlanLine[]; trucks: { truckNo: number; loaded: boolean }[] }>();
  if (!baseIds.length) return out;
  const rows = await q.select().from(t.pos).where(or(inArray(t.pos.id, baseIds), inArray(t.pos.revisionOf, baseIds)));
  const bases = rows.filter((b) => !b.revisionOf && b.steps && !b.loadOverride);
  if (!bases.length) return out;
  const chainOf = (id: string) => rows.filter((x) => x.id === id || x.revisionOf === id);
  const eff = bases.map((b) => { const c = chainOf(b.id); return c.find((x) => !x.supersededById) ?? c.at(-1)!; });
  const [es, plans, lds] = await Promise.all([
    q.select().from(t.supplierEntries).where(inArray(t.supplierEntries.poId, bases.map((b) => b.id))),
    q.select({ id: t.plans.id, lines: t.plans.lines }).from(t.plans).where(inArray(t.plans.id, eff.map((x) => x.planId))),
    q.select({ poId: t.loadings.poId, truckNo: t.loadings.truckNo, status: t.loadings.status }).from(t.loadings).where(inArray(t.loadings.poId, bases.flatMap((b) => chainOf(b.id).map((x) => x.id)))),
  ]);
  bases.forEach((b, i) => {
    const ids = chainOf(b.id).map((x) => x.id);
    out.set(b.id, { base: map.po(b), money: money(es, b.id), lines: plans.find((p) => p.id === eff[i].planId)?.lines ?? [], trucks: lds.filter((l) => ids.includes(l.poId)).map((l) => ({ truckNo: l.truckNo, loaded: l.status === 'Loaded' })) });
  });
  return out;
}
/** Base order id → truck number → why that truck may not be loaded yet, for the orders that have steps (V3-62: per truck). */
export async function loadBlocks(q: Q, poIds: string[]): Promise<Map<string, Map<number, string>>> {
  const out = new Map<string, Map<number, string>>();
  if (!poIds.length) return out;
  const rows = await q.select({ id: t.pos.id, revisionOf: t.pos.revisionOf }).from(t.pos).where(inArray(t.pos.id, poIds));
  for (const [id, f] of await orderFacts(q, [...new Set(rows.map((r) => r.revisionOf ?? r.id))])) out.set(id, truckBlocks(f.base, f.money, f.lines, f.trucks));
  return out;
}
/** V3-62 (TS-1): why this truck may not be loaded now. In a transaction: locks the base order first, so two trucks of one
 *  order are checked one after the other and cannot both count the same money. */
export async function truckBlock(tx: Tx, poId: string, truckNo: number): Promise<string | null> {
  const [r] = await tx.select({ id: t.pos.id, revisionOf: t.pos.revisionOf }).from(t.pos).where(eq(t.pos.id, poId));
  if (!r) return null;
  const baseId = r.revisionOf ?? r.id;
  await tx.select({ id: t.pos.id }).from(t.pos).where(eq(t.pos.id, baseId)).for('update');
  const f = (await orderFacts(tx, [baseId])).get(baseId);
  return f ? truckBlocks(f.base, f.money, f.lines, f.trucks).get(truckNo) ?? null : null;
}
/** V3-62 (TS-2): the steps card's block and paid line for an order (base id). */
export async function stepsState(q: Q, baseId: string) {
  const f = (await orderFacts(q, [baseId])).get(baseId);
  return f ? stepsTrucks(f.base, f.money, f.lines, f.trucks) : { block: null, cover: null };
}
export async function expectedDays(q: Q = db): Promise<ExpectedDays> {
  const [r] = await q.select().from(t.settings).where(eq(t.settings.key, 'expectedDays'));
  return { rows: ((r?.value as ExpectedDays | undefined)?.rows ?? []) };
}

/** V3-41: the maximum cases per truck (Settings & alerts → Thresholds); 0 = no limit. */
export async function maxTruckCases(): Promise<number> {
  return (await truckSettings()).maxTruckCases;
}
/** V3-46 (TF-1): the default maximum and minimum cases per truck (0 = none); a truck's own values win (rules.truckLimits). */
export async function truckSettings(): Promise<{ maxTruckCases: number; minTruckCases: number }> {
  const [r] = await db.select().from(t.settings).where(eq(t.settings.key, 'money'));
  const v = r?.value as { maxTruckCases?: number; minTruckCases?: number } | undefined;
  return { maxTruckCases: Number(v?.maxTruckCases ?? defaultMoneySettings.maxTruckCases) || 0, minTruckCases: Number(v?.minTruckCases ?? defaultMoneySettings.minTruckCases) || 0 };
}
