// V3-70: cases missing on a receipt (expected − received) are charged to the transport provider of the trip: a "Missing
// cases" deduction on what is owed for the trip, short cases × landing cost per case of each product (money.ts
// transportDeductionOf). Not a trip cost: the landing cost of the goods stays as if the whole trip was paid. One row per
// receipt (ack_id unique): running it again replaces the row, a receipt with nothing short removes it. Same rule as the
// demo (mock/money.ts recordShort).
import { eq, inArray } from 'drizzle-orm';
import * as M from '@btw/api/money';
import type { Acknowledgement, ID, PriceListItem, Product, Shipment, TransportDeduction } from '@btw/api/types';
import { schema as t, type Tx } from '../db/client';
import { iso } from '../common/ids';
import { loadShipments, map } from './store';
import { moneySettingsNow } from './landing';

type Ack = Pick<Acknowledgement, 'id' | 'shipmentId' | 'at' | 'lines'>;
type Bundle = { products: Product[]; priceList: PriceListItem[] };

export async function recordTransportDeduction(tx: Tx, ack: Ack, sh: Pick<Shipment, 'entityId' | 'legs'>, byUserId: ID, bundle: Bundle) {
  const [cur] = await tx.select().from(t.transportDeductions).where(eq(t.transportDeductions.ackId, ack.id));
  let d: ReturnType<typeof M.transportDeductionOf> = null;
  if (ack.lines.some((l) => M.shortCases(l) > 0)) {
    const [shipments, costs, plans, pos] = await Promise.all([loadShipments(tx), tx.select().from(t.tripCosts), tx.select().from(t.plans), tx.select().from(t.pos)]);
    const perCase = M.landingPerCase({ shipments, costs: costs.map(map.cost), plans: plans.map(map.plan), pos: pos.map(map.po), priceList: bundle.priceList, products: bundle.products, split: (await moneySettingsNow()).commonSplit }, ack.shipmentId);
    d = M.transportDeductionOf(ack.lines, perCase, (pid) => bundle.products.find((p) => p.id === pid)?.brand ?? pid);
  }
  if (!d || !(d.amountUsd > 0)) { if (cur) await tx.delete(t.transportDeductions).where(eq(t.transportDeductions.id, cur.id)); return null; }
  const truckId = sh.legs[0]?.truckId;
  const [truck] = truckId ? await tx.select({ providerId: t.trucks.providerId }).from(t.trucks).where(eq(t.trucks.id, truckId)) : [];
  const row = {
    id: cur?.id ?? M.transportDeductionId(ack.id), entityId: sh.entityId, shipmentId: ack.shipmentId, ackId: ack.id, providerId: truck?.providerId ?? null,
    cases: d.cases, amountUsd: d.amountUsd, note: d.note, byUserId: cur?.byUserId ?? byUserId, at: cur?.at ?? iso(),
  };
  if (cur) await tx.update(t.transportDeductions).set(row).where(eq(t.transportDeductions.id, cur.id));
  else await tx.insert(t.transportDeductions).values(row);
  return toDeduction(row);
}
export const toDeduction = (r: typeof t.transportDeductions.$inferSelect): TransportDeduction => ({ ...r, at: new Date(r.at).toISOString() });
/** The charges of some trips (all when `shipmentIds` is not given). */
export async function deductionsOf(q: Pick<Tx, 'select'>, shipmentIds?: ID[]): Promise<TransportDeduction[]> {
  if (shipmentIds && !shipmentIds.length) return [];
  const rows = shipmentIds ? await q.select().from(t.transportDeductions).where(inArray(t.transportDeductions.shipmentId, shipmentIds)) : await q.select().from(t.transportDeductions);
  return rows.map(toDeduction);
}
