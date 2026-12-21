// V3-75: goods moved between warehouses (a goods transfer, or goods sent on). The base per case is the sending warehouse's
// landing (landed.ts, recorded on the shipment when it is loaded); the receiving warehouse's landing adds the transfer's
// own trip costs with the V3-72 formula. Here: the stages of a transfer and, per product, the figures behind the
// recommended selling price at the receiving warehouse. Server and demo use the same functions.
import { landingOf, suggestedPrice, type LandingData } from './landed';
import type { Acknowledgement, ID, ReexportOrder, SellingPrice, Shipment, TransferPriceLine, TransferStage } from './types';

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
export function transferPriceLines(dt: LandingData, sh: Shipment, prices: SellingPrice[], targetMargin: number, figures: boolean | 'full' | 'landing' | 'none', now?: string): TransferPriceLine[] {
  const lines = [...landingOf(dt)(sh).values()];
  return lines.map((x) => {
    const p = priceInForce(prices, sh.entityId, sh.warehouseId, x.productId, now);
    const out: TransferPriceLine = { productId: x.productId, cases: x.cases, recommended: suggestedPrice(x.perCase, targetMargin), price: p?.price ?? null, priceById: p?.byUserId ?? null, priceAt: p?.at ?? null, setHere: !!p && p.shipmentId === sh.id };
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

// ---- V3-85: the steps of a goods transfer, as the purchase order steps: raised → truck → loaded → on the road → trip costs →
// received → prices. Each step done or not; the first one not done is the next one. Who may press its button is the screen's.
export type TransferStepKey = 'raised' | 'truck' | 'loaded' | 'road' | 'costs' | 'received' | 'prices';
export interface TransferStep { key: TransferStepKey; label: string; state: 'done' | 'now' | 'todo'; at: string | null; by: string | null }
type StepOrder = Pick<ReexportOrder, 'status' | 'createdAt' | 'createdById' | 'truckId' | 'driverId' | 'loadedAt' | 'loadedById' | 'deliveredAt'>;
type StepView = { stages: TransferStage[]; received: boolean; costsEntered?: boolean; lines: Pick<TransferPriceLine, 'setHere' | 'priceAt' | 'priceById'>[] };
export const TRANSFER_STEP_LABEL: Record<TransferStepKey, string> = { raised: 'Raised', truck: 'Truck assigned', loaded: 'Loaded', road: 'On the road', costs: 'Trip costs entered', received: 'Received', prices: 'Prices set' };
export function transferSteps(o: StepOrder, v: StepView | null, name: (userId: ID) => string | null | undefined = () => null, truck: (truckId: ID) => string | null | undefined = () => null): TransferStep[] {
  const st = (k: TransferStage['key']) => v?.stages.find((s) => s.key === k);
  const loaded = o.status !== 'Open' && o.status !== 'Cancelled';
  const priced = !!v && v.lines.length > 0 && v.lines.every((l) => l.setHere);
  const lastPrice = priced ? v!.lines.map((l) => l.priceAt ?? '').sort().at(-1) || null : null;
  const steps: Omit<TransferStep, 'state'>[] = [
    { key: 'raised', label: TRANSFER_STEP_LABEL.raised, at: o.createdAt, by: name(o.createdById) ?? null },
    { key: 'truck', label: TRANSFER_STEP_LABEL.truck, at: null, by: o.truckId ? truck(o.truckId) ?? null : null },
    { key: 'loaded', label: TRANSFER_STEP_LABEL.loaded, at: o.loadedAt ?? null, by: o.loadedById ? name(o.loadedById) ?? null : null },
    { key: 'road', label: TRANSFER_STEP_LABEL.road, at: st('road')?.at ?? null, by: null },
    { key: 'costs', label: TRANSFER_STEP_LABEL.costs, at: null, by: null },
    { key: 'received', label: TRANSFER_STEP_LABEL.received, at: st('received')?.at ?? o.deliveredAt ?? null, by: st('received')?.byName ?? null },
    { key: 'prices', label: TRANSFER_STEP_LABEL.prices, at: lastPrice, by: priced ? name(v!.lines.find((l) => l.priceAt === lastPrice)?.priceById ?? '') ?? null : null },
  ];
  const done: Record<TransferStepKey, boolean> = {
    raised: true, truck: !!o.truckId || loaded, loaded, road: o.status === 'In transit' || o.status === 'Delivered' || !!st('road')?.at,
    costs: !!v?.costsEntered, received: o.status === 'Delivered' || !!v?.received, prices: priced,
  };
  const now = o.status === 'Cancelled' ? -1 : steps.findIndex((s) => !done[s.key]);
  return steps.map((s, i) => ({ ...s, state: done[s.key] ? 'done' : i === now ? 'now' : 'todo' }));
}
