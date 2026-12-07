// V3-23: whether the trucks of an order may be loaded, read in the caller's transaction (the base order of the chain decides).
import { eq, inArray, or } from 'drizzle-orm';
import { loadBlock, poMoney } from '@btw/api/money';
import { defaultMoneySettings } from '@btw/api/rules';
import type { ExpectedDays, SupplierEntry } from '@btw/api/types';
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
/** Base order id → why it may not be loaded, for the orders that have steps. */
export async function loadBlocks(q: Q, poIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!poIds.length) return out;
  const rows = await q.select().from(t.pos).where(or(inArray(t.pos.id, poIds), inArray(t.pos.revisionOf, poIds)));
  const ids = [...new Set(rows.map((r) => r.revisionOf ?? r.id))];
  const bases = (await q.select().from(t.pos).where(inArray(t.pos.id, ids))).filter((b) => b.steps && !b.loadOverride);
  if (!bases.length) return out;
  const es = await q.select().from(t.supplierEntries).where(inArray(t.supplierEntries.poId, bases.map((b) => b.id)));
  for (const b of bases) { const why = loadBlock(map.po(b), money(es, b.id)); if (why) out.set(b.id, why); }
  return out;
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
