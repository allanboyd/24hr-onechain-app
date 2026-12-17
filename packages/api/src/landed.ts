// Landed cost per case per product (docs/17 F-0b: the one figure behind every "stock value"). Small module so the mock's
// stock list (entry chunk) can use it without the reports bundle.
// V3-67: trip costs are common (product empty) or belong to one product. Each product of a truck gets its own landing
// cost per case: the price per case before this trip (PO price, or the landing cost at the previous warehouse) plus
// (its share of the common costs + its own costs) ÷ its cases on the truck. The share follows the Settings choice.
// V3-72 (user, 17 Dec): the default is by cases, so per case: price + (common lines + agreed transport) ÷ all cases on the
// truck + its own costs ÷ its cases. The agreed transport is a trip cost without a product, so it is common.
import type { CommonSplit, ID, Plan, PriceListItem, Product, PurchaseOrder, Shipment, TripCost } from './types';

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** How the common costs of a truck reach each product (money.ts COMMON_SPLITS). V3-72: default by cases (the user's formula). */
export const DEFAULT_SPLIT: CommonSplit = 'cases';

export interface LandingIn { productId: ID; cases: number; /** price per case before this trip */ base: number }
export interface LandingLine extends LandingIn { /** its share of the common costs */ common: number; /** its own costs */ own: number; /** landing cost per case */ perCase: number }

/** The landing cost per case of each product on one truck. `own`: costs per product; a product not on the truck counts as common. */
export function landingPerProduct(lines: LandingIn[], common: number, own: Map<ID, number>, split: CommonSplit = DEFAULT_SPLIT): LandingLine[] {
  const by = new Map<ID, LandingIn>();
  for (const l of lines) if (l.cases > 0) { const cur = by.get(l.productId); if (cur) cur.cases += l.cases; else by.set(l.productId, { ...l }); }
  let shared = common;
  for (const [pid, amt] of own) if (!by.has(pid)) shared += amt;
  const xs = [...by.values()], cases = sum(xs, (x) => x.cases), value = sum(xs, (x) => x.cases * x.base);
  return xs.map((x) => {
    const share = split === 'full' ? shared : split === 'equal' ? shared / xs.length : split === 'value' && value > 0 ? (shared * x.cases * x.base) / value : (shared * x.cases) / cases;
    const mine = own.get(x.productId) ?? 0;
    return { ...x, common: share, own: mine, perCase: x.base + (share + mine) / x.cases };
  });
}

export type LandingData = { shipments: Shipment[]; costs: TripCost[]; plans: Plan[]; pos: PurchaseOrder[]; priceList: PriceListItem[]; products: Product[]; split?: CommonSplit };

/** Landing cost per case per product of every shipment (memoised), chained along onward shipments (doc 08 §2). */
export function landingOf(dt: LandingData) {
  const planOfPo = new Map(dt.pos.map((p) => [p.id, dt.plans.find((x) => x.id === p.planId)]));
  const byId = new Map(dt.shipments.map((s) => [s.id, s]));
  const costsOf = new Map<ID, TripCost[]>();
  for (const c of dt.costs) { const xs = costsOf.get(c.shipmentId); if (xs) xs.push(c); else costsOf.set(c.shipmentId, [c]); }
  const listPrice = (pid: ID) => dt.priceList.find((x) => x.productId === pid)?.price ?? 0;
  const memo = new Map<ID, Map<ID, LandingLine>>();
  const of = (sh: Shipment, depth = 0): Map<ID, LandingLine> => {
    const hit = memo.get(sh.id); if (hit) return hit;
    const parent = sh.parentShipmentId ? byId.get(sh.parentShipmentId) : undefined;
    const before = parent && depth < 10 ? of(parent, depth + 1) : null;
    const plan = planOfPo.get(sh.poId);
    const base = (pid: ID) => before?.get(pid)?.perCase ?? plan?.lines.find((x) => x.productId === pid)?.price ?? listPrice(pid);
    const own = new Map<ID, number>();
    let common = 0;
    for (const c of costsOf.get(sh.id) ?? []) { const usd = c.amountUsd ?? c.amount; if (c.productId) own.set(c.productId, (own.get(c.productId) ?? 0) + usd); else common += usd; }
    const lines = (sh.legs[0]?.lines ?? []).map((l) => ({ productId: l.productId, cases: l.loadedQty, base: base(l.productId) }));
    const out = new Map(landingPerProduct(lines, common, own, dt.split ?? DEFAULT_SPLIT).map((x) => [x.productId, x]));
    memo.set(sh.id, out);
    return out;
  };
  return of;
}

/** Landing cost per case per SKU from delivered trucks, averaged by cases (fallback: list price × 1.21). Doc 08 §2: an
 *  onward shipment carries the per-case cost of the shipments before it plus its own. V3-67: `byWarehouse` gets the same
 *  per warehouse (key `warehouseId|productId`), from the trucks delivered there. */
export function landedCostMap(dt: LandingData, byWarehouse?: Map<string, number>): Map<ID, number> {
  const of = landingOf(dt), acc = new Map<string, [number, number]>();
  const add = (k: string, x: LandingLine) => { const a = acc.get(k) ?? [0, 0]; a[0] += x.cases * x.perCase; a[1] += x.cases; acc.set(k, a); };
  for (const sh of dt.shipments) if (sh.status === 'Acknowledged') for (const x of of(sh).values()) { add(x.productId, x); add(`${sh.warehouseId}|${x.productId}`, x); }
  const avg = (k: string) => { const a = acc.get(k); return a?.[1] ? r2(a[0] / a[1]) : undefined; };
  if (byWarehouse) for (const k of acc.keys()) if (k.includes('|')) byWarehouse.set(k, avg(k)!);
  return new Map(dt.products.map((p) => [p.id, avg(p.id) ?? r2((dt.priceList.find((x) => x.productId === p.id)?.price ?? 0) * 1.21)]));
}
/** V3-67: landing cost per case per product and warehouse (key `warehouseId|productId`). */
export function landedByWarehouse(dt: LandingData): Map<string, number> { const m = new Map<string, number>(); landedCostMap(dt, m); return m; }

/** V3-67: the price to suggest on a sale: landing cost ÷ (1 − target margin), or the landing cost with no target. */
export const suggestedPrice = (landedPerCase: number, targetMargin = 0.2) =>
  landedPerCase > 0 ? r2(targetMargin > 0 && targetMargin < 1 ? landedPerCase / (1 - targetMargin) : landedPerCase) : null;
/** V3-67 (stock rows): landing per case at a warehouse, else the product's average; and the suggested price. */
export function stockLanding(dt: LandingData & { targetMargin?: number }) {
  const byWh = new Map<string, number>(), all = landedCostMap(dt, byWh);
  return { of: (pid: ID, wid: ID) => byWh.get(`${wid}|${pid}`) ?? all.get(pid), suggest: <R extends { landedCostPerCase: number }>(r: R) => ({ ...r, suggestedPrice: suggestedPrice(r.landedCostPerCase, dt.targetMargin) }) };
}
