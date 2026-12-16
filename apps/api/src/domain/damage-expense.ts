// V3-68: cases damaged on a receipt are an expense of the receiving warehouse ("Damaged goods", USD): damaged cases ×
// landing cost per case of each product (money.ts landingPerCase). V3-70: short cases are charged to the transporter
// (transport-deduction.ts), not to the warehouse. One row per receipt (ack_id unique): running it again
// replaces the row, and a receipt with nothing lost removes it. Same rule as the demo (mock/money.ts recordDamage).
import { eq } from 'drizzle-orm';
import * as M from '@btw/api/money';
import type { Acknowledgement, ID, PriceListItem, Product, Warehouse } from '@btw/api/types';
import { schema as t, type Tx } from '../db/client';
import { iso } from '../common/ids';
import { loadShipments, map } from './store';
import { moneySettingsNow } from './landing';

type Ack = Pick<Acknowledgement, 'id' | 'warehouseId' | 'shipmentId' | 'at' | 'lines'>;
type Bundle = { warehouses: Warehouse[]; products: Product[]; priceList: PriceListItem[] };

export async function recordDamageExpense(tx: Tx, ack: Ack, shipmentRef: string, byUserId: ID, bundle: Bundle) {
  const w = bundle.warehouses.find((x) => x.id === ack.warehouseId);
  const [cur] = await tx.select().from(t.warehouseExpenses).where(eq(t.warehouseExpenses.ackId, ack.id));
  const lost = ack.lines.some((l) => M.damagedCases(l) > 0);
  let d: ReturnType<typeof M.damageExpenseOf> = null;
  if (w && lost) {
    const [shipments, costs, plans, pos] = await Promise.all([loadShipments(tx), tx.select().from(t.tripCosts), tx.select().from(t.plans), tx.select().from(t.pos)]);
    const perCase = M.landingPerCase({ shipments, costs: costs.map(map.cost), plans: plans.map(map.plan), pos: pos.map(map.po), priceList: bundle.priceList, products: bundle.products, split: (await moneySettingsNow()).commonSplit }, ack.shipmentId);
    d = M.damageExpenseOf(ack.lines, perCase, (pid) => bundle.products.find((p) => p.id === pid)?.brand ?? pid);
  }
  if (!d || !(d.amount > 0)) { if (cur) await tx.delete(t.warehouseExpenses).where(eq(t.warehouseExpenses.id, cur.id)); return null; }
  const row = {
    id: cur?.id ?? M.damageExpenseId(ack.id), warehouseId: w!.id, receivingCompanyId: w!.receivingCompanyId, date: ack.at.slice(0, 10), category: 'Damaged goods', amount: d.amount, currency: 'USD',
    fxRate: 1, amountUsd: d.amount, taxRate: 0, taxAmount: 0, reference: shipmentRef, note: d.note, detail: null, receipt: null, byUserId: cur?.byUserId ?? byUserId, at: cur?.at ?? iso(), ackId: ack.id,
  };
  if (cur) await tx.update(t.warehouseExpenses).set(row).where(eq(t.warehouseExpenses.id, cur.id));
  else await tx.insert(t.warehouseExpenses).values(row);
  return row;
}
