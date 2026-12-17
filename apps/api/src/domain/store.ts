// Aggregate persistence: rows ↔ the shared domain shapes in @btw/api/types (so the shared rules apply unchanged).
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { db, schema as t, type Tx } from '../db/client';
import type { Acknowledgement, Leg, Loading, PeriodPlan, Plan, PoVersion, PurchaseOrder, Sale, Shipment, TripCost, TripPayment, WaitingEntry } from '@btw/api/types';
import { notFound } from '../common/errors';

type Q = typeof db | Tx;
export const toIso = (x: string | null | undefined) => (x ? new Date(x).toISOString() : undefined);
const und = <T>(x: T | null | undefined) => (x ?? undefined) as T | undefined;

export type ShipmentRow = Shipment & { entityId: string; loadingPointId: string };

export const map = {
  plan: (r: typeof t.plans.$inferSelect): Plan => {
    const { revisionOf, revision, supersededById, ...x } = r;
    return { ...x, poId: und(x.poId), currency: x.currency as Plan['currency'], status: x.status as Plan['status'], ...(revisionOf ? { revisionOf, revision: revision ?? 1 } : {}), ...(supersededById ? { supersededById } : {}) } as Plan;
  },
  periodPlan: (r: typeof t.periodPlans.$inferSelect): PeriodPlan => {
    const { updatedAt: _u, copiedFromId, amendReason: _a, replacedById, ...x } = r;
    return { ...x, periodKind: x.periodKind as PeriodPlan['periodKind'], status: x.status as PeriodPlan['status'], ...(copiedFromId ? { copiedFromId } : {}), ...(replacedById ? { replacedById } : {}) };
  },
  po: (r: typeof t.pos.$inferSelect): PurchaseOrder => {
    const { revisionOf, revision, changes, revisionReason, createdBy, onBehalfOfId, supersededById, status, deletedAt, deletedById, deleteReason, revisionKind, lineChanges, ...x } = r;
    return {
      ...x, sentAt: toIso(x.sentAt), approvedAt: toIso(x.approvedAt)!, signature: und(x.signature), currency: x.currency as PurchaseOrder['currency'], approval: x.approval as PurchaseOrder['approval'],
      status: (status ?? 'Issued') as PurchaseOrder['status'],
      ...(revisionOf ? { revisionOf, revision: revision ?? 1, changes: changes ?? [], revisionReason: revisionReason ?? undefined, revisionKind: (revisionKind ?? 'revised at loading') as PurchaseOrder['revisionKind'], lineChanges: lineChanges ?? [], ...(createdBy ? { createdBy: createdBy as 'system' } : {}), onBehalfOfId: onBehalfOfId ?? undefined } : {}),
      ...(supersededById ? { supersededById } : {}),
      ...(deletedAt ? { deletedAt: toIso(deletedAt), deletedById: deletedById ?? undefined, deleteReason: deleteReason ?? undefined } : {}),
    };
  },
  poVersion: (r: typeof t.poVersions.$inferSelect): PoVersion => ({ ...r, kind: r.kind as PoVersion['kind'], currency: r.currency as PoVersion['currency'], at: toIso(r.at)!, reason: r.reason ?? null }),
  waiting: (r: typeof t.waitingEntries.$inferSelect): WaitingEntry => ({ ...r, arrivedAt: toIso(r.arrivedAt)!, status: r.status as WaitingEntry['status'] }),
  loading: (r: typeof t.loadings.$inferSelect): Loading => ({ ...r, loadedAt: toIso(r.loadedAt), status: r.status as Loading['status'], transportCurrency: r.transportCurrency as Loading['transportCurrency'] }),
  leg: (r: typeof t.legs.$inferSelect): Leg => {
    const { shipmentId: _s, noExtraCosts, ...l } = r;
    return { ...l, status: l.status as Leg['status'], departedAt: toIso(l.departedAt), plannedArrival: toIso(l.plannedArrival)!, lastPing: und(l.lastPing), ackId: und(l.ackId), ...(noExtraCosts ? { noExtraCosts } : {}) }; // V3-70
  },
  ack: (r: typeof t.acks.$inferSelect): Acknowledgement => { const { byUserId: _b, ...a } = r; return { ...a, at: toIso(a.at)!, signature: und(a.signature) }; },
  sale: (r: typeof t.sales.$inferSelect): Sale => ({ ...r, counterpartyEntityId: und(r.counterpartyEntityId), clientId: und(r.clientId), at: toIso(r.at)!, kind: r.kind as Sale['kind'], currency: r.currency as Sale['currency'], status: r.status as Sale['status'] }),
  cost: (r: typeof t.tripCosts.$inferSelect): TripCost => ({ ...r, amountUsd: r.amountUsd ?? undefined, legId: und(r.legId), docRef: und(r.docRef), kind: r.kind as TripCost['kind'], currency: r.currency as TripCost['currency'] }),
  payment: (r: typeof t.tripPayments.$inferSelect): TripPayment => ({ id: r.id, entityId: r.entityId, shipmentId: r.shipmentId, costId: r.costId, amount: r.amount, at: toIso(r.at)!, reference: r.reference, approvedById: und(r.approvedById), status: r.status as TripPayment['status'], fxRate: r.fxRate, amountUsd: r.amountUsd ?? undefined, kind: und(r.kind) as TripPayment['kind'], method: und(r.method) as TripPayment['method'], paidOn: und(r.paidOn), clearedOn: und(r.clearedOn) }),
};

export async function loadShipments(q: Q, ids?: string[]): Promise<ShipmentRow[]> {
  const shs = ids ? (ids.length ? await q.select().from(t.shipments).where(inArray(t.shipments.id, ids)) : []) : await q.select().from(t.shipments).orderBy(asc(t.shipments.createdAt));
  if (!shs.length) return [];
  const legs = await q.select().from(t.legs).where(inArray(t.legs.shipmentId, shs.map((s) => s.id))).orderBy(asc(t.legs.seq));
  return shs.map((s) => ({ id: s.id, ref: s.ref, grn: s.grn, poId: s.poId, truckNo: s.truckNo, receivingCompanyId: s.receivingCompanyId, warehouseId: s.warehouseId, status: s.status as Shipment['status'], entityId: s.entityId, loadingPointId: s.loadingPointId, parentShipmentId: s.parentShipmentId, originShipmentId: s.originShipmentId, fromWarehouseId: s.fromWarehouseId, plannedWarehouseId: s.plannedWarehouseId, transferBase: s.transferBase ?? null, legs: legs.filter((l) => l.shipmentId === s.id).map(map.leg) }));
}

export async function loadShipment(q: Q, id: string, lock = false): Promise<ShipmentRow> {
  if (lock) await q.execute(sql`SELECT 1 FROM shipments WHERE id = ${id} FOR UPDATE`);
  const [sh] = await loadShipments(q, [id]);
  return sh ?? notFound('Shipment');
}

export async function shipmentIdOfLeg(q: Q, legId: string) {
  const [l] = await q.select({ shipmentId: t.legs.shipmentId }).from(t.legs).where(eq(t.legs.id, legId));
  return l?.shipmentId ?? notFound('Leg');
}

export async function saveShipment(q: Q, sh: ShipmentRow) {
  await q.update(t.shipments).set({ status: sh.status, warehouseId: sh.warehouseId, receivingCompanyId: sh.receivingCompanyId, plannedWarehouseId: sh.plannedWarehouseId ?? null }).where(eq(t.shipments.id, sh.id));
  for (const l of sh.legs) {
    const row = { id: l.id, shipmentId: sh.id, seq: l.seq, routeId: l.routeId, fromId: l.fromId, toId: l.toId, truckId: l.truckId, driverId: l.driverId, status: l.status, departedAt: l.departedAt ?? null, plannedArrival: l.plannedArrival, passes: l.passes, lastPing: l.lastPing ?? null, lines: l.lines, ackId: l.ackId ?? null, issues: l.issues };
    await q.insert(t.legs).values(row).onConflictDoUpdate({ target: t.legs.id, set: row });
  }
}

/** Strip server-only scope columns before sending a shipment out (the owning company stays: clients group by it). */
export const publicShipment = ({ loadingPointId: _l, transferBase: _b, ...s }: ShipmentRow): Shipment => s; // V3-75: the transfer base is a landing figure (A-04), server only
