// V3-75: goods moved between warehouses (a goods transfer, or goods sent on). The base per case is the sending warehouse's
// landing (landed.ts, recorded on the shipment when it is loaded); the receiving warehouse's landing adds the transfer's
// own trip costs with the V3-72 formula. Here: the stages of a transfer and, per product, the figures behind the
// recommended selling price at the receiving warehouse. Server and demo use the same functions.
import { landingOf, suggestedPrice, type LandingData } from './landed';
import type { Acknowledgement, ID, ReexportOrder, SellingPrice, Shipment, TransferEstimate, TransferPriceLine, TransferStage } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Raised (or loaded, for goods sent on), loaded, on the road, received: when, and by whom where it is known. */
export function transferStages(sh: Pick<Shipment, 'legs' | 'status'>, order: Pick<ReexportOrder, 'createdAt' | 'createdById' | 'loadedAt' | 'loadedById'> | null, ack: Pick<Acknowledgement, 'at' | 'receiverName'> | null, name: (userId: ID) => string | null | undefined): TransferStage[] {
  const leg = sh.legs[0];
  const left = leg?.passes?.[0]?.departedAt ?? leg?.departedAt ?? null;
  const out: TransferStage[] = [];
  if (order) out.push({ key: 'raised', label: 'Raised', at: order.createdAt, byName: name(order.createdById) ?? null });
  out.push({ key: 'loaded', label: 'Loaded', at: order?.loadedAt ?? null, byName: order?.loadedById ? name(order.loadedById) ?? null : null });
  out.push({ key: 'road', label: 'On the road', at: left });
  out.push({ key: 'received', label: 'Received', at: ack?.at ?? (sh.status === 'Acknowledged' ? sh.legs.at(-1)?.passes?.at(-1)?.arrivedAt ?? null : null), byName: ack?.receiverName ?? null });
  return out;
}

/** The newest price row in force at `warehouseId` for a product (the warehouse's own price, else the company-wide one). */
export function priceInForce(prices: SellingPrice[], entityId: ID, warehouseId: ID, productId: ID, now = new Date().toISOString()): SellingPrice | null {
  const day = now.slice(0, 10);
  const pick = (wh: ID | null) => prices.filter((p) => p.entityId === entityId && p.productId === productId && (p.warehouseId ?? null) === wh && p.from <= day)
    .sort((a, b) => (a.from === b.from ? Date.parse(b.at) - Date.parse(a.at) : a.from < b.from ? 1 : -1))[0];
  return pick(warehouseId) ?? pick(null) ?? null;
}

/** Per product on the transfer: cases, base (sending warehouse), transfer costs per case, landing at the receiving warehouse,
 *  recommended price (landing ÷ (1 − target margin)) and the price in force. `figures` false leaves the costs out (A-04). */
export function transferPriceLines(dt: LandingData, sh: Shipment, prices: SellingPrice[], targetMargin: number, figures: boolean | 'full' | 'landing' | 'none', now?: string, order?: Pick<ReexportOrder, 'lines'> | null): TransferPriceLine[] {
  const lines = [...landingOf(dt)(sh).values()];
  return lines.map((x) => {
    const p = priceInForce(prices, sh.entityId, sh.warehouseId, x.productId, now);
    const ol = order?.lines.find((l) => l.productId === x.productId); // V3-85: the new price set on the transfer
    const out: TransferPriceLine = { productId: x.productId, cases: x.cases, recommended: suggestedPrice(x.perCase, targetMargin), price: p?.price ?? null, priceById: p?.byUserId ?? null, priceAt: p?.at ?? null, setHere: !!p && p.shipmentId === sh.id,
      ...(ol ? { newPrice: ol.price ?? null, newPriceById: ol.priceById ?? null } : {}) };
    if (figures === true || figures === 'full') Object.assign(out, { base: r2(x.base), transferCosts: r2(x.perCase - x.base), landing: r2(x.perCase) });
    else if (figures === 'landing') out.landing = r2(x.perCase); // V3-85: the receiving warehouse's managers, landing per case only
    return out;
  });
}

/** Products received on a transfer with no price set for it at the receiving warehouse yet. Transfers loaded before V3-75
 *  (no recorded base) are not asked for. */
export const productsToPrice = (sh: Pick<Shipment, 'id' | 'status' | 'legs' | 'transferBase'>, prices: Pick<SellingPrice, 'shipmentId' | 'productId'>[]) =>
  sh.status !== 'Acknowledged' || !sh.transferBase ? 0 : new Set((sh.legs[0]?.lines ?? []).filter((l) => l.loadedQty > 0 && !prices.some((p) => p.shipmentId === sh.id && p.productId === l.productId)).map((l) => l.productId)).size;

/** V3-84: the shipment left a warehouse (a goods transfer, or goods sent on), so the receiving warehouse is asked for its
 * prices after the receipt. A truck from the supplier has no transfer view (the server answers 404). */
export const isTransfer = (sh: Pick<Shipment, 'fromWarehouseId'> | null | undefined) => !!sh?.fromWarehouseId;

// ---- V3-85: the steps of a goods transfer, as the purchase order steps: raised (with the new prices) → truck → loaded → on
// the road → trip costs → received (the new prices apply). Each step done or not; the first one not done is the next one. Who may press its button is the screen's.
export type TransferStepKey = 'raised' | 'truck' | 'loaded' | 'road' | 'costs' | 'received';
export interface TransferStep { key: TransferStepKey; label: string; state: 'done' | 'now' | 'todo'; at: string | null; by: string | null }
type StepOrder = Pick<ReexportOrder, 'status' | 'createdAt' | 'createdById' | 'truckId' | 'driverId' | 'loadedAt' | 'loadedById' | 'deliveredAt'>;
type StepView = { stages: TransferStage[]; received: boolean; costsEntered?: boolean };
export const TRANSFER_STEP_LABEL: Record<TransferStepKey, string> = { raised: 'Raised', truck: 'Truck assigned', loaded: 'Loaded', road: 'On the road', costs: 'Trip costs entered', received: 'Received' };
export function transferSteps(o: StepOrder, v: StepView | null, name: (userId: ID) => string | null | undefined = () => null, truck: (truckId: ID) => string | null | undefined = () => null): TransferStep[] {
  const st = (k: TransferStage['key']) => v?.stages.find((s) => s.key === k);
  const loaded = o.status !== 'Open' && o.status !== 'Cancelled';
  const steps: Omit<TransferStep, 'state'>[] = [
    { key: 'raised', label: TRANSFER_STEP_LABEL.raised, at: o.createdAt, by: name(o.createdById) ?? null },
    { key: 'truck', label: TRANSFER_STEP_LABEL.truck, at: null, by: o.truckId ? truck(o.truckId) ?? null : null },
    { key: 'loaded', label: TRANSFER_STEP_LABEL.loaded, at: o.loadedAt ?? null, by: o.loadedById ? name(o.loadedById) ?? null : null },
    { key: 'road', label: TRANSFER_STEP_LABEL.road, at: st('road')?.at ?? null, by: null },
    { key: 'costs', label: TRANSFER_STEP_LABEL.costs, at: null, by: null },
    { key: 'received', label: TRANSFER_STEP_LABEL.received, at: st('received')?.at ?? o.deliveredAt ?? null, by: st('received')?.byName ?? null },
  ];
  const done: Record<TransferStepKey, boolean> = {
    raised: true, truck: !!o.truckId || loaded, loaded, road: o.status === 'In transit' || o.status === 'Delivered' || !!st('road')?.at,
    costs: !!v?.costsEntered, received: o.status === 'Delivered' || !!v?.received,
  };
  const now = o.status === 'Cancelled' ? -1 : steps.findIndex((s) => !done[s.key]);
  return steps.map((s, i) => ({ ...s, state: done[s.key] ? 'done' : i === now ? 'now' : 'todo' }));
}

// ---- V3-85: pricing a transfer when it is raised (for information: the landing, estimated before the trip costs) ----------
/** Transfer cost per case on a warehouse route, estimated from its recent trips (all their costs ÷ their cases, the last
 *  `n` trips with costs). Null when the route has none. */
export function estTransferPerCase(shipments: Pick<Shipment, 'id' | 'fromWarehouseId' | 'warehouseId' | 'legs'>[], costs: { shipmentId: ID; amountUsd?: number | null; amount: number }[], from: ID, to: ID, n = 5): { perCase: number | null; trips: number } {
  const trips = shipments.filter((sh) => sh.fromWarehouseId === from && sh.warehouseId === to)
    .map((sh) => ({ sh, cost: costs.filter((c) => c.shipmentId === sh.id).reduce((a, c) => a + (c.amountUsd ?? c.amount), 0), cases: (sh.legs[0]?.lines ?? []).reduce((a, l) => a + l.loadedQty, 0), at: sh.legs[0]?.departedAt ?? sh.legs[0]?.passes?.[0]?.departedAt ?? '' }))
    .filter((x) => x.cost > 0 && x.cases > 0).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, n);
  if (!trips.length) return { perCase: null, trips: 0 };
  return { perCase: r2(trips.reduce((a, x) => a + x.cost, 0) / trips.reduce((a, x) => a + x.cases, 0)), trips: trips.length };
}
/** Per product: the landing at the sending warehouse (`base`), the estimated landing at the receiving one, the price there
 *  now and the recommended price from the estimate (or from the base when there is no estimate). */
export function transferEstimate(base: Map<ID, number> | Record<ID, number>, est: { perCase: number | null; trips: number }, prices: SellingPrice[], q: { from: ID; to: ID; entityId: ID; productIds: ID[] }, targetMargin: number, now?: string): TransferEstimate {
  const b = (id: ID) => (base instanceof Map ? base.get(id) : base[id]);
  return { fromWarehouseId: q.from, toWarehouseId: q.to, entityId: q.entityId, trips: est.trips, lines: q.productIds.map((productId) => {
    const at = b(productId); const land = at === undefined ? null : est.perCase === null ? null : r2(at + est.perCase);
    return { productId, base: at === undefined ? null : r2(at), estTransfer: est.perCase, estLanding: land, priceHere: priceInForce(prices, q.entityId, q.to, productId, now)?.price ?? null, recommended: land !== null ? suggestedPrice(land, targetMargin) : at !== undefined ? suggestedPrice(at, targetMargin) : null };
  }) };
}
/** The prices a received transfer puts in force at the receiving warehouse (one per product priced on the transfer). */
export const pricesToApply = (o: Pick<ReexportOrder, 'lines' | 'createdById'>) => o.lines.filter((l) => typeof l.price === 'number' && l.price > 0).map((l) => ({ productId: l.productId, price: l.price!, byUserId: l.priceById ?? o.createdById }));

// ---- V3-88: the Truck desk Goods transfers tab ----------------------------------------------------------------------------
export type DeskTransferKey = 'load' | 'road' | 'costs' | 'received';
/** The money side of a transfer's trip: trip costs entered (or "No extra costs") and its fee status ('Not recorded' = no agreed price). */
export interface DeskTransferMoney { costsEntered: boolean; status: 'Paid' | 'Part paid' | 'Unpaid' | 'Not recorded' }
export interface DeskTransfer { order: ReexportOrder; money: DeskTransferMoney | null; tabs: DeskTransferKey[] }
export interface DeskTransferTiles { toLoad: number; noTruck: number; road: number; costsMissing: number; unpaid: number; noPrice: number }
/** Trip costs entered on a trip: a cost line other than the agreed transport (or one with an item), or "No extra costs". */
const costsIn = (t: { shipment: { id: ID; legs: { noExtraCosts?: boolean | null }[] }; costs: { kind: string; item?: string | null }[] }) =>
  t.shipment.legs.some((l) => l.noExtraCosts) || t.costs.some((c) => !!c.item || c.kind !== 'Transport');
/** Per shipment, the money of the transfer trips from GET /finance/trips (costs, and the fee status when there is no fee list)
 *  and GET /finance/fees (the fee status). */
export function transferMoney(trips: { shipment: { id: ID; legs: { noExtraCosts?: boolean | null }[] }; costs: { kind: string; item?: string | null; amount: number; amountUsd?: number; id: ID }[]; payments: { costId: ID; status: string; amount: number; amountUsd?: number }[]; deductedUsd?: number }[] | null,
  fees: { shipmentId: ID; status: DeskTransferMoney['status'] }[] | null): Map<ID, DeskTransferMoney> {
  const out = new Map<ID, DeskTransferMoney>();
  const fee = new Map((fees ?? []).map((f) => [f.shipmentId, f.status]));
  for (const t of trips ?? []) {
    const tr = t.costs.filter((c) => c.kind === 'Transport'); const ids = new Set(tr.map((c) => c.id));
    const agreed = tr.reduce((a, c) => a + (c.amountUsd ?? c.amount), 0);
    const paid = t.payments.filter((p) => ids.has(p.costId) && p.status !== 'Pending approval').reduce((a, p) => a + (p.amountUsd ?? p.amount), 0);
    const own: DeskTransferMoney['status'] = !tr.length ? 'Not recorded' : paid >= agreed - (t.deductedUsd ?? 0) - 0.005 ? 'Paid' : paid > 0 ? 'Part paid' : 'Unpaid';
    out.set(t.shipment.id, { costsEntered: costsIn(t), status: fee.get(t.shipment.id) ?? own });
  }
  return out;
}
/** The desk's transfers with their sub-tabs and the five tiles. To load = open; On the road = loaded or on the way; Trip costs
 *  = a trip with costs not entered, no agreed price or a balance; Received. Cancelled transfers are left out. */
export function transferDesk(orders: ReexportOrder[], money: Map<ID, DeskTransferMoney>): { rows: DeskTransfer[]; tiles: DeskTransferTiles } {
  const rows: DeskTransfer[] = [];
  const tiles: DeskTransferTiles = { toLoad: 0, noTruck: 0, road: 0, costsMissing: 0, unpaid: 0, noPrice: 0 };
  for (const o of orders) {
    if (o.status === 'Cancelled') continue;
    const m = o.shipmentId ? money.get(o.shipmentId) ?? null : null;
    const tabs: DeskTransferKey[] = [];
    if (o.status === 'Open') { tabs.push('load'); tiles.toLoad++; if (!o.truckId) tiles.noTruck++; }
    if (o.status === 'Loaded' || o.status === 'In transit') { tabs.push('road'); tiles.road++; }
    if (o.status === 'Delivered') tabs.push('received');
    if (m) {
      if (!m.costsEntered && o.status !== 'Delivered') tiles.costsMissing++;
      if (m.status !== 'Paid') tiles.unpaid++;
      if (m.status === 'Not recorded') tiles.noPrice++;
      if (!m.costsEntered || m.status !== 'Paid') tabs.push('costs');
    }
    rows.push({ order: o, money: m, tabs });
  }
  return { rows, tiles };
}
/** To load, per sending warehouse ("Waiting to load at <warehouse>"): trucks assigned first, then oldest first; the warehouse
 *  with the oldest transfer first. */
export function waitingByWarehouse<T extends { order: Pick<ReexportOrder, 'fromWarehouseId' | 'truckId' | 'createdAt'> }>(rows: T[]): { warehouseId: ID; rows: T[] }[] {
  const by = new Map<ID, T[]>();
  for (const r of rows) { const k = r.order.fromWarehouseId; (by.get(k) ?? by.set(k, []).get(k)!).push(r); }
  const sorted = [...by.entries()].map(([warehouseId, l]) => ({ warehouseId, rows: l.sort((a, b) => Number(!!b.order.truckId) - Number(!!a.order.truckId) || a.order.createdAt.localeCompare(b.order.createdAt)) }));
  const oldest = (g: { rows: T[] }) => g.rows.reduce((m, r) => (r.order.createdAt < m ? r.order.createdAt : m), '\uffff');
  return sorted.sort((a, b) => oldest(a).localeCompare(oldest(b)));
}

// ---- V3-93: warehouses are loading points; a goods transfer takes its truck from the warehouse queue -------------------
type QEntry = { id: ID; loadingPointId: ID; truckId: ID; status: string; position: number };
/** A change to a warehouse queue: `set` an entry's status (position 0 = the front of the queue, renumbered after), or
 *  `add` an entry for a truck that was not in that queue. */
export type QueueOp = { kind: 'set'; id: ID; status: 'Waiting' | 'Assigned' | 'Loaded'; position?: number } | { kind: 'add'; truckId: ID; status: 'Assigned' | 'Loaded' };
/** What a goods transfer does to the queue at its sending warehouse `wh`:
 *  - assign: the truck's Waiting entry there becomes Assigned (a truck not in that queue gets one); the transfer's previous
 *    truck goes back to the front of the queue (it was waiting there);
 *  - load: the truck's entry becomes Loaded (one is added when it was not queued there); another assigned truck goes back
 *    to the front;
 *  - cancel: the assigned truck goes back to the front. */
export function transferQueueOps(waiting: QEntry[], wh: ID, ev: { kind: 'assign' | 'load' | 'cancel'; truckId?: ID | null; prevTruckId?: ID | null }): QueueOp[] {
  const ops: QueueOp[] = [];
  const at = (truckId: ID, ...st: string[]) => waiting.find((w) => w.loadingPointId === wh && w.truckId === truckId && st.includes(w.status));
  const back = (truckId: ID | null | undefined) => { const e = truckId ? at(truckId, 'Assigned') : undefined; if (e) ops.push({ kind: 'set', id: e.id, status: 'Waiting', position: 0 }); };
  if (ev.kind === 'cancel') { back(ev.prevTruckId ?? ev.truckId); return ops; }
  if (ev.prevTruckId && ev.prevTruckId !== ev.truckId) back(ev.prevTruckId);
  if (!ev.truckId) return ops;
  const status = ev.kind === 'assign' ? 'Assigned' : 'Loaded';
  const e = at(ev.truckId, 'Waiting', 'Assigned');
  if (e) { if (e.status !== status) ops.push({ kind: 'set', id: e.id, status }); } else ops.push({ kind: 'add', truckId: ev.truckId, status });
  return ops;
}
/** May `truckId` take a goods transfer leaving `o.fromWarehouseId`? Busy ('queued') when it waits in another queue or is
 *  assigned to another transfer; free when it waits in that warehouse's queue or is this transfer's own truck. */
export function transferTruckBusy(waiting: Pick<QEntry, 'loadingPointId' | 'truckId' | 'status'>[], truckId: ID, o: { fromWarehouseId: ID; truckId?: ID | null }): 'queued' | undefined {
  return waiting.some((w) => w.truckId === truckId && (w.status === 'Waiting' ? w.loadingPointId !== o.fromWarehouseId : w.status === 'Assigned' && !(o.truckId === truckId && w.loadingPointId === o.fromWarehouseId))) ? 'queued' : undefined;
}
