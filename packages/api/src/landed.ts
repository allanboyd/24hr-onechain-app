// Landed cost per case per product (docs/17 F-0b: the one figure behind every "stock value"). Small module so the mock's
// stock list (entry chunk) can use it without the reports bundle.
// V3-67: trip costs are common (product empty) or belong to one product. Each product of a truck gets its own landing
// cost per case: the price per case before this trip (PO price, or the landing cost at the previous warehouse) plus
// (its share of the common costs + its own costs) ÷ its cases on the truck. The share follows the Settings choice.
import type { CommonSplit, ID, Plan, PriceListItem, Product, PurchaseOrder, Shipment, TripCost } from './types';

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** How the common costs of a truck (transport, entry cards...) reach each product. Default: each carries all of it. */
export const COMMON_SPLITS: { id: CommonSplit; label: string }[] = [
  { id: 'full', label: 'Full on each product' }, { id: 'cases', label: 'By cases' }, { id: 'value', label: 'By value' }, { id: 'equal', label: 'Equally' },
];
export const DEFAULT_SPLIT: CommonSplit = 'full';
export const isCommonSplit = (x: unknown): x is CommonSplit => COMMON_SPLITS.some((s) => s.id === x);

export interface LandingIn { productId: ID; cases: number; /** price per case before this trip */ base: number }
export interface LandingLine extends LandingIn { /** its share of the common costs */ common: number; /** its own costs */ own: number; /** landing cost per case */ perCase: number }

/** The landing cost per case of each product on one truck. `own`: costs per product; a product not on the truck counts as common. */
export function landingPerProduct(lines: LandingIn[], common: number, own: Record<ID, number> | Map<ID, number>, split: CommonSplit = DEFAULT_SPLIT): LandingLine[] {
  const by = new Map<ID, LandingIn>();
  for (const l of lines) {
    if (!(l.cases > 0)) continue;
    const cur = by.get(l.productId);
    if (cur) { cur.base = (cur.base * cur.cases + l.base * l.cases) / (cur.cases + l.cases); cur.cases += l.cases; } else by.set(l.productId, { ...l });
  }
  const ownOf = own instanceof Map ? own : new Map(Object.entries(own));
  let shared = common;
  for (const [pid, amt] of ownOf) if (!by.has(pid)) shared += amt;
  const xs = [...by.values()], cases = sum(xs, (x) => x.cases), value = sum(xs, (x) => x.cases * x.base);
  return xs.map((x) => {
    const share = split === 'full' ? shared : split === 'equal' ? shared / xs.length
      : split === 'value' && value > 0 ? (shared * x.cases * x.base) / value : (shared * x.cases) / cases;
    const mine = ownOf.get(x.productId) ?? 0;
    return { ...x, common: share, own: mine, perCase: x.base + (share + mine) / x.cases };
  });
}

type Data = { shipments: Shipment[]; costs: TripCost[]; plans: Plan[]; pos: PurchaseOrder[]; priceList: PriceListItem[]; products: Product[]; split?: CommonSplit };

/** Landing cost per case per product of every shipment (memoised), chained along onward shipments (doc 08 §2). */
function landingOf(dt: Data) {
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

/** The landing cost per case of each product on one shipment (rounded to cents). */
export function shipmentLanding(dt: Data, shipmentId: ID): Record<ID, number> {
  const sh = dt.shipments.find((s) => s.id === shipmentId);
  if (!sh) return {};
  return Object.fromEntries([...landingOf(dt)(sh)].map(([pid, x]) => [pid, r2(x.perCase)]));
}

/** Delivered shipments' landing cost, averaged by cases, one entry per `key`. */
function averaged(dt: Data, key: (sh: Shipment, productId: ID) => string) {
  const of = landingOf(dt), acc = new Map<string, { cost: number; cases: number }>();
  for (const sh of dt.shipments) {
    if (sh.status !== 'Acknowledged' || !sh.legs.length) continue;
    for (const x of of(sh).values()) {
      const k = key(sh, x.productId), a = acc.get(k) ?? { cost: 0, cases: 0 };
      a.cost += x.cases * x.perCase; a.cases += x.cases; acc.set(k, a);
    }
  }
  return acc;
}

/** Landing cost per case per SKU from delivered trucks (fallback: list price × 1.21). Doc 08 §2: an onward shipment
 *  carries the per-case cost of the shipments before it plus its own. */
export function landedCostMap(dt: Data): Map<ID, number> {
  const acc = averaged(dt, (_sh, pid) => pid);
  const out = new Map<ID, number>();
  for (const p of dt.products) {
    const a = acc.get(p.id);
    out.set(p.id, a?.cases ? r2(a.cost / a.cases) : r2((dt.priceList.find((x) => x.productId === p.id)?.price ?? 0) * 1.21));
  }
  return out;
}

/** V3-67: landing cost per case per product and warehouse (key `warehouseId|productId`), from the trucks delivered there. */
export function landedByWarehouse(dt: Data): Map<string, number> {
  const acc = averaged(dt, (sh, pid) => `${sh.warehouseId}|${pid}`);
  return new Map([...acc].filter(([, a]) => a.cases > 0).map(([k, a]) => [k, r2(a.cost / a.cases)]));
}

/** V3-67: a truck's trip costs are entered once it has a line of the cost sheet (the agreed transport alone is not enough). */
export const tripCostsEntered = (costs: { shipmentId: ID; kind: string; item?: string | null }[], shipmentId: ID) =>
  costs.some((c) => c.shipmentId === shipmentId && (!!c.item || c.kind !== 'Transport'));
export const TRIP_COSTS_MISSING = 'Trip costs are not entered yet. Ask the truck follow-up officer to enter them.';

/** V3-67: the price to suggest on a sale: landing cost ÷ (1 − target margin), or the landing cost with no target. */
export const suggestedPrice = (landedPerCase: number, targetMargin = 0) =>
  landedPerCase > 0 ? r2(targetMargin > 0 && targetMargin < 1 ? landedPerCase / (1 - targetMargin) : landedPerCase) : null;
/** Settings checks (server and demo): the split from the list, a target margin from 0 to 90 %. */
export function landingSettingsError(b: { commonSplit?: unknown; targetMargin?: unknown }): string | undefined {
  if (b.commonSplit !== undefined && !isCommonSplit(b.commonSplit)) return 'Choose how common costs are shared';
  if (b.targetMargin !== undefined && !(typeof b.targetMargin === 'number' && b.targetMargin >= 0 && b.targetMargin <= 0.9)) return 'Target margin: 0 to 90%';
}
/** The products of one shipment: cases, price per case before this trip, share of the common costs, own costs, landing per case. */
export function shipmentLandingLines(dt: Data, shipmentId: ID): LandingLine[] {
  const sh = dt.shipments.find((s) => s.id === shipmentId);
  return sh ? [...landingOf(dt)(sh).values()].map((x) => ({ ...x, base: r2(x.base), common: r2(x.common), own: r2(x.own), perCase: r2(x.perCase) })) : [];
}
