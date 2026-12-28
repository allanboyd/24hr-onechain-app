// Pure business rules shared by the in-browser mock, the HTTP client (for derived values such as ETA)
// and the NestJS server. No I/O, no globals: every input is a parameter, `now` included.
import type {
  Acknowledgement, AppConfig, CheckpointPass, Currency, EtaInfo, FeatureKey, Flag, FxRate, ID, JourneyStep, Leg, LegStatus, Loading, LoadingAlternative, LoadingLine, PeriodKind, PeriodPlan, Plan, PlanLine, PlanLineContext, PoLineChange, PoLineSnap, PoRevisionChange, PoStage, Product, PurchaseOrder,
  MoneySettings, NotifyPrefs, PvThresholds, Role, RouteStop, Sale, Shipment, SizeUnit, StockRow, VelocityClass, VelocityRow, WarehouseInput,
} from './types';

export const H = 36e5;
const fmtN = (n: number) => n.toLocaleString('en-US');
export const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString();

// ---- Companies (tenants) ---------------------------------------------------------------------------
/** Roles that see every company and may open the consolidated Group view. */
export const GROUP_ROLES: Role[] = ['director', 'admin'];
/** Which companies a user may work in. Directors/admins: all three. Drivers with no company list drive for any
 *  company (their own trips scope them). Everyone else: exactly their `entityIds`. */
export function entityAccess(u: { roles: Role[]; entityIds: ID[]; warehouseIds?: ID[] | null }, allEntityIds: ID[]) {
  const group = u.roles.some((r) => GROUP_ROLES.includes(r));
  const driverOnly = u.roles.length > 0 && u.roles.every((r) => r === 'driver');
  // V3-85: warehouse people with no company on the profile work for every company (their warehouses still limit them)
  const warehouseAll = !u.entityIds.length && (u.roles.some((r) => r === 'receiver' || r === 'reexport') || (u.roles.includes('loader') && !!u.warehouseIds?.length));
  const allowedEntityIds = group || warehouseAll || (driverOnly && !u.entityIds.length) ? [...allEntityIds] : u.entityIds.filter((e) => allEntityIds.includes(e));
  return { allowedEntityIds, canGroup: group };
}
/** Effective company scope of one request: the active company (must be allowed), or every allowed company
 *  when none is active (Group for directors; the union for multi-company staff). `null` = refused. */
export function resolveScope(allowed: ID[], active: ID | null | undefined): ID[] | null {
  if (!active || active === 'GROUP') return [...allowed];
  return allowed.includes(active) ? [active] : null;
}

// ---- Currency (all reporting in USD) ------------------------------------------------------------------
export const monthOf = (at: string | number) => new Date(at).toISOString().slice(0, 7);
/** Units of `currency` per 1 USD for the month of `at` (falls back to the nearest earlier approved month).
 *  'avg' = month average (P&L, costs, sales); 'closing' = month-end (stock value, balances). */
export function fxFor(rates: FxRate[], currency: Currency | string, at: string | number, basis: 'avg' | 'closing' = 'avg'): number {
  if (currency === 'USD') return 1;
  const m = monthOf(at);
  const mine = rates.filter((r) => r.currency === currency).sort((a, b) => a.month.localeCompare(b.month));
  const hit = mine.filter((r) => r.month <= m).at(-1) ?? mine[0];
  if (!hit) throw new Error(`No approved ${currency} rate. A director must add one (Settings → Exchange rates)`);
  return basis === 'avg' ? hit.avg : hit.closing;
}
export const toUsd = (amount: number, currency: Currency | string, rates: FxRate[], at: string | number, basis: 'avg' | 'closing' = 'avg') =>
  currency === 'USD' ? amount : Math.round((amount / fxFor(rates, currency, at, basis)) * 100) / 100;

/** V3-47 (QA-11): for totals across many rows: a row whose currency has no approved rate counts as 0 instead of failing
 *  the whole screen (new rows in such a currency are refused, see saleCurrencyError). */
export const toUsdSoft = (amount: number, currency: Currency | string, rates: FxRate[], at: string | number, basis: 'avg' | 'closing' = 'avg') => {
  try { return toUsd(amount, currency, rates, at, basis); } catch { return 0; }
};

/** Amount = qty × price, rounded to cents (§7.2: never typed). */
export const amount = (qty: number, price: number) => Math.round(qty * price * 100) / 100;

/** Next sequential reference for an entity prefix and year, e.g. BTW-PO-2026-0003 (PO-02). */
export function nextRef(existingRefs: string[], prefix: string, year: number) {
  // revision refs (BTW-PO-2026-0002-rev001) share the number of their original and are skipped
  const nums = existingRefs.filter((r) => r.startsWith(`${prefix}-${year}-`)).map((r) => +r.slice(prefix.length + 6)).filter((n) => Number.isInteger(n));
  return `${prefix}-${year}-${String(Math.max(0, ...nums) + 1).padStart(4, '0')}`;
}

export function makePasses(stops: RouteStop[], departAt: number): CheckpointPass[] {
  return stops.map((s) => ({ checkpointId: s.checkpointId, plannedAt: iso(departAt + s.plannedHours * H) }));
}

/** TR-04 rule-based ETA: the delay at the last passed checkpoint carries forward; an overdue next check-in
 *  adds its lateness; an open issue with a new due date wins if later. */
export function etaOf(leg: Leg, stops: RouteStop[], now = Date.now()): EtaInfo {
  const lastIdx = leg.passes.reduce((acc, p, i) => (p.arrivedAt ? i : acc), -1);
  const plannedEnd = Date.parse(leg.plannedArrival);
  if (leg.status === 'Acknowledged' || leg.status === 'Arrived') {
    const arr = Date.parse(leg.passes.at(-1)!.arrivedAt ?? leg.plannedArrival);
    const h = (arr - plannedEnd) / H;
    return { state: h > 1 ? 'Late' : h < -1 ? 'Early' : 'On time', hours: Math.abs(Math.round(h)), eta: iso(arr) };
  }
  if (lastIdx < 0) return { state: 'On time', hours: 0, eta: leg.plannedArrival, nextCheckpointId: leg.passes[0]?.checkpointId };
  const p = leg.passes[lastIdx];
  const st = stops[lastIdx] ?? { plannedDwellHours: 0 };
  const actualOut = p.departedAt ? Date.parse(p.departedAt) : Math.max(now, Date.parse(p.arrivedAt!) + st.plannedDwellHours * H);
  const plannedOut = Date.parse(p.plannedAt) + st.plannedDwellHours * H;
  let delay = actualOut - plannedOut;
  const nx = leg.passes[lastIdx + 1];
  if (p.departedAt && nx && !nx.arrivedAt) { const due = Date.parse(nx.plannedAt) + delay; if (now > due) delay += now - due; }
  const issue = leg.issues.find((i) => !i.fixedAt && i.newDueDate);
  let eta = plannedEnd + delay;
  if (issue) { eta = Math.max(eta, Date.parse(issue.newDueDate!)); delay = eta - plannedEnd; }
  const h = delay / H;
  return { state: h > 1 ? 'Late' : h < -1 ? 'Early' : 'On time', hours: Math.abs(Math.round(h)), eta: iso(eta), nextCheckpointId: leg.passes[lastIdx + 1]?.checkpointId };
}

/** DS-05: shipment status derived from its legs. `finalCheckpointId` = checkpoint of the destination warehouse. */
export function deriveShipmentStatus(sh: Shipment, finalCheckpointId: ID | undefined, stopsOf: (routeId: ID) => RouteStop[], now = Date.now()): LegStatus {
  if (!sh.legs.length) return 'Planned';
  const last = sh.legs.at(-1)!;
  if (last.status === 'Acknowledged' && last.toId === finalCheckpointId) return 'Acknowledged';
  if (sh.legs.some((l) => { if (l.status === 'Delayed') return true; if (['Acknowledged', 'Arrived', 'Cancelled'].includes(l.status)) return false; /* V3-49 (UI-A2): an arrived truck is no longer late */ const e = etaOf(l, stopsOf(l.routeId), now); return e.state === 'Late' && e.hours >= 6; })) return 'Delayed';
  const active = sh.legs.find((l) => l.status !== 'Acknowledged') ?? last;
  return active.status;
}

/** Leg status after a checkpoint event (mirrors recordPass). */
export function applyPass(leg: Leg, checkpointId: ID, kind: 'arrived' | 'departed', source: CheckpointPass['source'], checkpointKind: string, at: number) {
  const p = leg.passes.find((x) => x.checkpointId === checkpointId);
  if (!p) throw new Error('Checkpoint is not on this leg’s route');
  if (kind === 'arrived') { p.arrivedAt = iso(at); p.source = source; } else { p.departedAt = iso(at); if (!p.arrivedAt) { p.arrivedAt = iso(at); p.source = source; } }
  const isFirst = leg.passes[0].checkpointId === checkpointId;
  const isLast = checkpointId === leg.toId;
  let event: 'dispatched' | 'arrived' | 'border' | 'moving' = 'moving';
  if (kind === 'departed' && isFirst) { leg.departedAt = iso(at); leg.status = 'In transit'; event = 'dispatched'; }
  else if (kind === 'arrived' && isLast) { leg.status = 'Arrived'; event = 'arrived'; }
  else if (kind === 'arrived' && checkpointKind === 'border') { leg.status = 'At border'; event = 'border'; }
  else if (kind === 'departed') leg.status = 'In transit';
  return event;
}

/** Correct the latest check-in on a leg (driver mis-tap synced before the local undo window closed).
 *  Only the most recent event can be undone; the leg status is recomputed from what remains. */
export function undoPass(leg: Leg, checkpointId: ID, kind: 'arrived' | 'departed', kindOf: (checkpointId: ID) => string) {
  const i = leg.passes.findIndex((x) => x.checkpointId === checkpointId);
  const p = leg.passes[i];
  if (!p) throw new Error('Checkpoint is not on this leg’s route');
  const lastIdx = leg.passes.reduce((a, x, k) => (x.arrivedAt ? k : a), -1);
  if (leg.status === 'Acknowledged') throw new Error('The delivery is already acknowledged');
  if (kind === 'departed') {
    if (!p.departedAt) throw new Error('There is no departure to undo here');
    if (i !== lastIdx) throw new Error('Only the latest check-in can be undone');
    p.departedAt = undefined;
    if (i === 0) { leg.departedAt = undefined; leg.status = 'Loaded'; }
    else leg.status = kindOf(checkpointId) === 'border' ? 'At border' : 'In transit';
  } else {
    if (!p.arrivedAt) throw new Error('There is no arrival to undo here');
    if (p.departedAt) throw new Error('Undo the departure first');
    if (i !== lastIdx) throw new Error('Only the latest check-in can be undone');
    p.arrivedAt = undefined; p.source = undefined;
    leg.status = i === 0 ? 'Loaded' : 'In transit';
  }
}

/** Truck stopped at a checkpoint: how long, versus planned dwell. */
export function dwell(leg: Leg, stops: RouteStop[], now = Date.now()) {
  const i = leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), -1);
  if (i < 0 || leg.passes[i].departedAt || i === leg.passes.length - 1) return null;
  const stop = stops[i] ?? { plannedDwellHours: 0 };
  const hours = (now - Date.parse(leg.passes[i].arrivedAt!)) / H;
  return { checkpointId: leg.passes[i].checkpointId, hours: Math.round(hours), plannedDwellHours: stop.plannedDwellHours, over: hours > stop.plannedDwellHours + 2 };
}

/** TR-05 "no check-in": next checkpoint expected more than `graceHours` ago with nothing recorded. */
export function overdue(leg: Leg, stops: RouteStop[], graceHours = 3, now = Date.now()) {
  if (['Acknowledged', 'Arrived', 'Cancelled', 'Planned', 'Loaded'].includes(leg.status)) return null;
  const i = leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), -1);
  if (i < 0 || !leg.passes[i].departedAt) return null;
  const next = leg.passes[i + 1]; if (!next) return null;
  const delay = Date.parse(leg.passes[i].departedAt!) - (Date.parse(leg.passes[i].plannedAt) + (stops[i]?.plannedDwellHours ?? 0) * H);
  const expected = Date.parse(next.plannedAt) + delay;
  const late = (now - expected) / H;
  return late > graceHours ? { checkpointId: next.checkpointId, expectedAt: iso(expected), hours: Math.round(late) } : null;
}

// ---- Inventory (§7.5) ----------------------------------------------------
export type MoveKind = 'received' | 'damaged' | 'sold' | 'transferIn' | 'transferOut' | 'adjustment' | /** V3-87: a customer return (ref = the sale) */ 'returned';
/** Stock is owned per company even inside a shared warehouse: every move carries its entity. */
export interface StockMove { entityId: ID; warehouseId: ID; productId: ID; kind: MoveKind; qty: number; at: string; ref: string; /** docs/14 B-02: why (adjustments, write-offs) */ reason?: string | null; note?: string | null; byUserId?: string | null; /** V3-87: a known cost per case (tests replaying the client sheet) */ cost?: number | null }

/** §7.5 rows keyed by (company, warehouse, product). */
/** Doc 08 §2: the chain of shipments (origin → … → last) containing `id`, with loaded / received / damaged per shipment. */
export function journeyOf(all: Shipment[], acks: Pick<Acknowledgement, 'id' | 'at' | 'lines'>[], id: ID): JourneyStep[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  const start = byId.get(id);
  if (!start) return [];
  const originId = start.originShipmentId ?? start.id;
  const chain = all.filter((s) => s.id === originId || s.originShipmentId === originId);
  const order: Shipment[] = [];
  for (let cur = byId.get(originId); cur && !order.includes(cur); cur = chain.find((s) => s.parentShipmentId === cur!.id)) order.push(cur);
  for (const s of chain) if (!order.includes(s)) order.push(s); // branches (goods split on to two places) follow in creation order
  return order.map((s) => {
    const first = s.legs[0], last = s.legs.at(-1);
    const ack = last?.ackId ? acks.find((a) => a.id === last.ackId) : undefined;
    return {
      shipmentId: s.id, ref: s.ref, status: s.status, fromWarehouseId: s.fromWarehouseId ?? null, warehouseId: s.warehouseId, parentShipmentId: s.parentShipmentId ?? null,
      loaded: first?.lines.reduce((n, l) => n + l.loadedQty, 0) ?? 0, received: ack?.lines.reduce((n, l) => n + l.received, 0) ?? 0,
      damaged: ack?.lines.reduce((n, l) => n + l.damaged, 0) ?? 0, ackedAt: ack?.at ?? null,
    };
  });
}

/** `landedOf`: landed cost per case of a product at a warehouse (landed.ts — docs/18 stock value); else list price × 1.21. */
export function computeStock(moves: StockMove[], shipments: (Shipment & { entityId: ID })[], priceOf: (productId: ID) => number, now = Date.now(), landedOf?: (productId: ID, warehouseId: ID, entityId: ID) => number | undefined): StockRow[] {
  const rows = new Map<string, StockRow>();
  const since = now - 30 * DAY;
  const get = (e: ID, w: ID, p: ID) => {
    const k = `${e}|${w}|${p}`;
    if (!rows.has(k)) rows.set(k, { entityId: e, warehouseId: w, productId: p, opening: 0, received: 0, transfersIn: 0, transfersOut: 0, damaged: 0, adjustments: 0, sold: 0, closing: 0, inTransit: 0, landedCostPerCase: 0 });
    return rows.get(k)!;
  };
  for (const m of moves) {
    const r = get(m.entityId, m.warehouseId, m.productId);
    const sign = m.kind === 'received' || m.kind === 'transferIn' || m.kind === 'adjustment' || m.kind === 'returned' ? 1 : -1;
    if (Date.parse(m.at) < since) { r.opening += sign * m.qty; continue; }
    if (m.kind === 'returned') r.returned = (r.returned ?? 0) + m.qty; // V3-87
    else if (m.kind === 'received') r.received += m.qty; else if (m.kind === 'sold') r.sold += m.qty;
    else if (m.kind === 'damaged') r.damaged += m.qty; else if (m.kind === 'transferIn') r.transfersIn += m.qty;
    else if (m.kind === 'transferOut') r.transfersOut += m.qty; else r.adjustments += m.qty;
  }
  for (const sh of shipments) {
    if (sh.status === 'Acknowledged') continue;
    const active = sh.legs.find((l) => l.status !== 'Acknowledged');
    if (!active) continue;
    for (const l of active.lines) get(sh.entityId, sh.warehouseId, l.productId).inTransit += l.loadedQty;
  }
  for (const r of rows.values()) {
    r.closing = r.opening + r.received + r.transfersIn - r.transfersOut - r.damaged + r.adjustments - r.sold + (r.returned ?? 0);
    r.landedCostPerCase = landedOf?.(r.productId, r.warehouseId, r.entityId) ?? Math.round(priceOf(r.productId) * 1.21 * 100) / 100;
  }
  return [...rows.values()];
}

// ---- Analytics (§9) ------------------------------------------------------
export interface Thresholds { fast: number; normal: number; slow: number; overstockDays: number; stockOutDays: number; deadDays: number }
export const defaultThresholds: Thresholds = { fast: 120, normal: 80, slow: 40, overstockDays: 60, stockOutDays: 7, deadDays: 30 };

/** A sale from one company in view to another one in view: the goods stay ours, so it is not customer demand (BUG-2). */
export const betweenCompanies = (s: { entityId?: ID | null; counterpartyEntityId?: ID | null }, scope: ID[]) =>
  scope.length > 1 && !!s.counterpartyEntityId && !!s.entityId && scope.includes(s.entityId) && scope.includes(s.counterpartyEntityId);
export function computeVelocity(stockRows: StockRow[], sales: Pick<Sale, 'entityId' | 'warehouseId' | 'at' | 'lines'>[], t: Thresholds, now = Date.now()): VelocityRow[] {
  const since = now - 30 * DAY;
  const sold = new Map<string, { q: number; last: number }>();
  const key = (e: ID, w: ID, p: ID) => `${e}|${w}|${p}`;
  for (const s of sales) for (const l of s.lines) {
    const k = key(s.entityId, s.warehouseId, l.productId); const at = Date.parse(s.at);
    const cur = sold.get(k) ?? { q: 0, last: 0 };
    if (at >= since) cur.q += l.qty;
    cur.last = Math.max(cur.last, at); sold.set(k, cur);
  }
  const rows = stockRows.filter((r) => r.closing > 0 || sold.has(key(r.entityId, r.warehouseId, r.productId))).map((r) => {
    const s = sold.get(key(r.entityId, r.warehouseId, r.productId)) ?? { q: 0, last: 0 };
    return { r, perDay: s.q / 30, sold30: s.q, days: s.last ? Math.floor((now - s.last) / DAY) : 99 };
  });
  const bench = new Map<ID, number>(); // average velocity of the same SKU across warehouses (Q-P7 placeholder)
  for (const pid of new Set(rows.map((x) => x.r.productId))) {
    const xs = rows.filter((x) => x.r.productId === pid); bench.set(pid, xs.reduce((a, x) => a + x.perDay, 0) / xs.length || 1);
  }
  const out: VelocityRow[] = rows.map(({ r, perDay, sold30, days }) => {
    const index = Math.round((perDay / bench.get(r.productId)!) * 100);
    const cover = perDay ? Math.round(r.closing / perDay) : 999;
    let cls: VelocityClass = index >= t.fast ? 'Fast' : index >= t.normal ? 'Normal' : index >= t.slow ? 'Slow' : 'Stagnant';
    if (days >= t.deadDays && r.closing > 0) cls = 'Stagnant';
    const flags: VelocityRow['flags'] = [];
    if (cover > t.overstockDays) flags.push('overstock');
    if (cls === 'Fast' && cover < t.stockOutDays) flags.push('stock-out-risk');
    if (days >= t.deadDays && r.closing > 0) flags.push('dead-stock');
    if (cls === 'Slow' || cls === 'Stagnant') flags.push('slow-moving');
    return { entityId: r.entityId, productId: r.productId, warehouseId: r.warehouseId, sold30, perDay: Math.round(perDay * 10) / 10, index, cover, daysSinceSale: days, cls, flags };
  });
  for (const row of out) if (row.cls === 'Slow' || row.cls === 'Stagnant')
    if (out.some((o) => o.productId === row.productId && o.entityId === row.entityId && o.cls === 'Fast')) row.flags.push('cross-compare'); // a transfer stays inside one company
  return out;
}

const FLAG_TEXT: Record<string, string> = { 'slow-moving': 'Slow moving', overstock: 'Overstock', 'stock-out-risk': 'Stock-out risk', 'dead-stock': 'Dead stock', 'cross-compare': 'Fast elsewhere, consider transfer' };
export function flagsFrom(rows: VelocityRow[], now = Date.now()): Flag[] {
  return rows.flatMap((v) => v.flags.map((f) => ({ id: `${v.entityId}-${v.warehouseId}-${v.productId}-${f}`, entityId: v.entityId, kind: f, productId: v.productId, warehouseId: v.warehouseId, text: FLAG_TEXT[f], at: iso(now) })));
}

/** Sale payment status from amount paid vs total (SL-03). */
export function saleStatus(lines: { qty: number; price: number }[], paid: number) {
  const total = lines.reduce((a, l) => a + amount(l.qty, l.price), 0);
  return paid >= total - 0.005 ? 'Paid' as const : paid > 0 ? 'Part-paid' as const : 'Unpaid' as const; // a cent of rounding counts as paid
}

/** V3-51: a place with a pin (lat and lng set). A checkpoint without one has no geofence and is left off maps. */
export const hasPin = <T extends { lat?: number | null; lng?: number | null }>(c: T | null | undefined): c is T & { lat: number; lng: number } => !!c && typeof c.lat === 'number' && typeof c.lng === 'number';
/** Checkpoint short code for SMS/USSD ("Malaba border (KE/UG)" → MALABA; warehouses use their town). */
export function checkpointCodes(name: string, kind: string): string[] {
  const words = name.replace(/\(.*?\)/g, '').split(/[\s/]+/).filter(Boolean).map((w) => w.toUpperCase());
  if (kind === 'warehouse') return [words.at(-1)!];
  if (kind === 'border') return words.filter((w) => w !== 'BORDER');
  return [words[0]];
}

// ---- Flexible warehouses & routes (doc 08 §3) -------------------------------------------------------
const COUNTRY_CODES: Record<string, string> = { rwanda: 'RW', congo: 'CD', 'dr congo': 'CD', drc: 'CD', uganda: 'UG', kenya: 'KE', 'south sudan': 'SS', tanzania: 'TZ', burundi: 'BI' };
export const countryCode = (country: string) => COUNTRY_CODES[country.trim().toLowerCase()] ?? country.trim().slice(0, 2).toUpperCase();
/** Problems with a warehouse form, empty when it can be saved. */
export function validateWarehouse(w: Partial<WarehouseInput>, receivingCompanyIds: ID[]): string[] {
  const e: string[] = [];
  for (const k of ['name', 'country', 'town'] as const) if (typeof w[k] !== 'string' || !w[k]!.trim()) e.push(`Enter the ${k === 'town' ? 'town or city' : k}`);
  if (!receivingCompanyIds.includes(w.receivingCompanyId as ID)) e.push('Pick who receives the goods');
  const pe = pinError(w); if (pe) e.push(pe); // V3-51: the pin is optional
  if (w.radiusM !== undefined && !(Number.isInteger(w.radiusM) && w.radiusM >= 50 && w.radiusM <= 20000)) e.push('Radius must be 50–20,000 m');
  return e;
}
/** V3-51: a pin is optional; when given, both latitude and longitude, in range. undefined / null = no pin. */
export function pinError(p: { lat?: number | null; lng?: number | null }): string | null {
  const none = (v: unknown) => v === undefined || v === null;
  if (none(p.lat) && none(p.lng)) return null;
  if (none(p.lat) || none(p.lng)) return 'The location is not valid. Search the place again or leave it empty';
  if (!(typeof p.lat === 'number' && Number.isFinite(p.lat) && p.lat >= -90 && p.lat <= 90)) return 'Latitude must be between -90 and 90';
  if (!(typeof p.lng === 'number' && Number.isFinite(p.lng) && p.lng >= -180 && p.lng <= 180)) return 'Longitude must be between -180 and 180';
  return null;
}
/** Checkpoint types a planner adds here. Warehouse checkpoints are kept by the warehouse form. */
export const CHECKPOINT_KINDS = ['loading', 'weighbridge', 'town', 'border'] as const;
export const CHECKPOINT_RADIUS = { min: 50, max: 5000, default: 500 };
export interface CheckpointForm { name?: string; kind?: string; country?: string; lat?: number | null; lng?: number | null; radiusM?: number }
/** V3-51: problems with a checkpoint form, empty when it can be saved. `others`: every checkpoint (the one edited included). */
export function validateCheckpoint(c: CheckpointForm, others: { id: ID; name: string; country: string }[], id: ID | null = null): string[] {
  const e: string[] = [];
  const name = typeof c.name === 'string' ? c.name.trim() : '', country = typeof c.country === 'string' ? c.country.trim() : '';
  if (!name) e.push('Enter the checkpoint name');
  if (!(CHECKPOINT_KINDS as readonly string[]).includes(c.kind as string)) e.push('Pick the type: loading, weighbridge, town or border');
  if (!country) e.push('Enter the country');
  const pe = pinError(c); if (pe) e.push(pe);
  if (c.radiusM !== undefined && !(Number.isInteger(c.radiusM) && c.radiusM >= CHECKPOINT_RADIUS.min && c.radiusM <= CHECKPOINT_RADIUS.max)) e.push('Radius must be 50 to 5,000 m');
  if (name && country && others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase() && countryCode(o.country) === countryCode(country))) e.push(`${name} is already a checkpoint in ${country}`);
  return e;
}
/** V3-51: SMS codes for a new checkpoint that no other checkpoint uses (MALABA, then MALABA2, MALABA3 …). */
export function uniqueCheckpointCodes(name: string, kind: string, taken: string[]): string[] {
  const used = new Set(taken.map((x) => x.toUpperCase()));
  const codes = checkpointCodes(name, kind).filter(Boolean);
  const free = codes.filter((c) => !used.has(c));
  if (free.length) return free;
  const base = codes[0] || 'CP';
  for (let n = 2; ; n++) if (!used.has(`${base}${n}`)) return [`${base}${n}`];
}
const ROUTE_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,11}$/;
/** Suggested route code: first three letters of the first and last stop codes ("NBO-GOM"). */
export const suggestRouteCode = (first?: { code?: string; name: string }, last?: { code?: string; name: string }) =>
  first && last ? `${(first.code || checkpointCodes(first.name, 'town')[0]).slice(0, 3)}-${(last.code || checkpointCodes(last.name, 'town')[0]).slice(0, 3)}` : '';
export interface RouteForm { name?: string; code?: string; distanceKm?: number; stops?: RouteStop[] }
/** Problems with a route: at least two known checkpoints, none twice, planned hours increasing (including dwell);
 *  V3-51: a code (when given) of capitals, digits and dashes, unique; distance a whole number of km. */
export function validateRoute(r: RouteForm, checkpointIds: ID[], others: { id: ID; code: string }[] = [], id: ID | null = null): string[] {
  const e: string[] = [];
  if (typeof r.name !== 'string' || !r.name.trim()) e.push('Enter the route name');
  const st = Array.isArray(r.stops) && r.stops.every((s) => s && typeof s === 'object') ? r.stops : [];
  if (st.length < 2) e.push('A route needs at least two checkpoints');
  if (st.some((s) => !checkpointIds.includes(s?.checkpointId))) e.push('Unknown checkpoint on the route');
  if (new Set(st.map((s) => s.checkpointId)).size !== st.length) e.push('A checkpoint can be on the route only once');
  if (st.some((s, i) => !(s.plannedHours >= 0 && s.plannedDwellHours >= 0) || (i > 0 && s.plannedHours < st[i - 1].plannedHours + st[i - 1].plannedDwellHours))) e.push('Planned hours must increase along the route (including dwell)');
  if (st.length && st[0].plannedHours !== 0) e.push('The first checkpoint starts at hour 0');
  const code = typeof r.code === 'string' ? r.code.trim().toUpperCase() : '';
  if (code && !ROUTE_CODE_RE.test(code)) e.push('Code: 2 to 12 capital letters, digits or dashes (e.g. NBO-GOM)');
  else if (code && others.some((o) => o.id !== id && o.code.toUpperCase() === code)) e.push(`Code ${code} is already used by another route`);
  if (r.distanceKm !== undefined && !(Number.isInteger(r.distanceKm) && r.distanceKm >= 0 && r.distanceKm <= 20000)) e.push('Distance must be a whole number of km (0 to 20,000)');
  return e;
}
/** V3-51: true when the checkpoints or their order differ (not only the timings). */
export const routeStopsChanged = (a: { checkpointId: ID }[], b: { checkpointId: ID }[]) => a.length !== b.length || a.some((s, i) => s.checkpointId !== b[i].checkpointId);
/** V3-51: trucks on a route now: a leg on it that is not Arrived, Acknowledged or Cancelled. */
export const trucksOnRoute = (legs: { routeId: ID; truckId: ID; status: LegStatus }[], routeId: ID) =>
  new Set(legs.filter((l) => l.routeId === routeId && !['Arrived', 'Acknowledged', 'Cancelled'].includes(l.status)).map((l) => l.truckId)).size;
export const routeBusyText = (n: number) => `${n} truck${n === 1 ? ' is' : 's are'} on this route now. The checkpoints can change once ${n === 1 ? 'it has' : 'they have'} arrived; the timings can change now.`;
/** V3-51: coordinates from a pasted Google Maps link or "lat, lng". 'short' = a maps.app.goo.gl / goo.gl link (the browser cannot open it). */
export function parseMapLink(text: string): { lat: number; lng: number } | 'short' | null {
  const s = (text ?? '').trim();
  if (!s) return null;
  if (/^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(s)) return 'short';
  let t = s; try { t = decodeURIComponent(s); } catch { /* keep */ }
  const num = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const tries = [new RegExp(String.raw`!3d${num}!4d${num}`), new RegExp(String.raw`@${num},\s*${num}`), new RegExp(String.raw`[?&](?:q|query|ll|center|destination|daddr)=(?:loc:)?${num},\s*${num}`), new RegExp(String.raw`^${num}\s*,\s*${num}$`)];
  for (const re of tries) {
    const m = t.match(re);
    if (m) { const lat = Number(m[1]), lng = Number(m[2]); if (!pinError({ lat, lng })) return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) }; }
  }
  return null;
}

// ---- Role × feature matrix (roles document §7, docs/12-roles-access.md) ---------------------------------------
/** Who may open each feature. The API enforces the same keys plus the "Own" scopes in ./access.ts (pairs, loading
 *  points, warehouses, routes). Roles: director (Daniel, Michael), planner (Kabonge), truck_planner (Testfie — "Truck
 *  follow-up officer"), loader (Joel, Eric, Moses), receiver (Asie, Yonas), reexport (Asie), driver. The fleet,
 *  operations, accounts, sales and admin roles stay in code, unassigned. */
export const FEATURES: Record<FeatureKey, Role[]> = {
  'dashboard': ['director', 'admin', 'fleet', 'operations', 'accounts', 'sales'],
  'period-plans': ['director', 'admin', 'planner', 'fleet', 'operations', 'accounts'],
  'purchase-orders': ['director', 'admin', 'planner', 'truck_planner', 'loader', 'receiver', 'fleet', 'operations', 'accounts'],
  'purchase-orders.approve': ['director', 'admin'],
  'planned-vs-actual': ['director', 'admin', 'planner', 'accounts'],
  // shipments & legs (Dispatch and multi-leg shipments): everyone but drivers, each within their scope
  'logistics': ['director', 'admin', 'planner', 'truck_planner', 'loader', 'receiver', 'reexport', 'fleet', 'operations', 'accounts'],
  'loading': ['director', 'admin', 'planner', 'truck_planner', 'loader', 'fleet', 'operations', 'accounts'],
  'fleet': ['director', 'admin', 'planner', 'truck_planner', 'receiver', 'fleet', 'operations'],
  'inventory': ['director', 'admin', 'receiver', 'accounts', 'sales'],
  // sales, selling prices and trip financials: directors only until someone else is named (§7)
  'sales': ['director', 'admin', 'accounts', 'sales'],
  'sales.own': ['receiver'],
  'finance': ['director', 'admin', 'fleet', 'operations', 'accounts'],
  'finance.approve': ['director', 'admin'],
  'reports': ['director', 'admin', 'fleet', 'operations', 'accounts'],
  // the Master data screen (read); edits need .static or .transport
  'master-data': ['director', 'admin', 'planner', 'truck_planner', 'loader', 'reexport', 'receiver', 'fleet'],
  'master-data.transport': ['director', 'admin', 'planner', 'fleet'],
  'master-data.static': ['director', 'admin', 'planner'],
  'users': ['director', 'admin'],
  'integrations': ['director', 'admin'],
  'trucks': ['director', 'admin', 'planner', 'truck_planner', 'fleet', 'operations'],
  'truck-expenses': ['director', 'admin', 'truck_planner', 'fleet', 'operations'],
  'audit': ['director', 'admin'],
  // workstream B (docs/14): directors only for money; receivers their own warehouses (no values)
  'performance': ['director', 'admin'],
  'selling-prices': ['director', 'admin'],
  'warehouse-expenses': ['director', 'admin', 'receiver'],
  'warehouse-stock': ['director', 'admin', 'receiver'],
  // re-export orders: Asie raises and loads (reexport); Yonas sees what comes to Juba; Testfie follows up (Q3, to confirm)
  're-export': ['director', 'admin', 'reexport', 'receiver', 'truck_planner', 'loader'], // V3-85: loaders load from their warehouse
  'transport-fees': ['director', 'admin', 'truck_planner'],
};
export const featuresFor = (roles: Role[]): FeatureKey[] => (Object.keys(FEATURES) as FeatureKey[]).filter((k) => FEATURES[k].some((r) => roles.includes(r)));
export const hasFeature = (roles: Role[], f: FeatureKey) => FEATURES[f].some((r) => roles.includes(r));

// ---- Truck desk (V3-44): transport money lives only on the Truck desk Costs tab ---------------------------------
/** Features that handle transport money: trip costs and payments (finance), the fee list (transport-fees), agreed prices
 *  and trip expenses (truck-expenses). Any of them opens the Costs tab; none of them is needed for the Board or Queues. */
export const TRANSPORT_MONEY: FeatureKey[] = ['finance', 'transport-fees', 'truck-expenses'];
/** Who may open the Truck desk at all (its menu entry and the route): the truck board, the queues, or transport money. */
export const TRUCK_DESK_FEATURES: FeatureKey[] = ['trucks', 'loading', ...TRANSPORT_MONEY];
export type TruckDeskTab = 'board' | 'queues' | 'costs' | 'transfers';
/** The Truck desk tabs a person sees, in order: Board ('trucks'), Queues ('loading'), Costs (any transport money), Goods
 *  transfers (V3-88: 're-export' with the truck board or transport money: directors, admin, the truck follow-up officer).
 *  A finance-only role opens the desk on Costs alone; the planner and the loader never get Costs; loaders keep the Goods
 *  transfers screen. */
export function truckDeskTabs(features: Iterable<FeatureKey>): TruckDeskTab[] {
  const f = new Set(features);
  const money = TRANSPORT_MONEY.some((k) => f.has(k));
  return ([['board', f.has('trucks')], ['queues', f.has('loading')], ['costs', money], ['transfers', f.has('re-export') && (f.has('trucks') || money)]] as const).filter((x) => x[1]).map((x) => x[0]);
}
/** What the Costs tab shows (the same rules the server checks): the fee list ('transport-fees', GET /finance/fees), the
 *  trips with their cost lines and payments ('finance' or 'truck-expenses', GET /finance/trips), the trip financials list
 *  with landing cost ('finance'), recording agreed prices and costs ('truck-expenses'). */
export function transportMoney(features: Iterable<FeatureKey>) {
  const f = new Set(features);
  return { fees: f.has('transport-fees'), trips: f.has('finance') || f.has('truck-expenses'), financials: f.has('finance'), record: f.has('truck-expenses'), approve: f.has('finance.approve') };
}
/** Server and mock: may this person read the trips (cost lines and payments)? */
export const seesTrips = (roles: Role[]) => hasFeature(roles, 'finance') || hasFeature(roles, 'truck-expenses');

// ---- Period plans (§8.3 PL-06..PL-12) ------------------------------------------------------------------
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
/** 'YYYY-MM' shifted by n months. */
export function shiftMonth(ym: string, n: number) { const [y, m] = ym.split('-').map(Number); const d = utc(y, m - 1 + n, 1); return d.toISOString().slice(0, 7); }
/** Months a date range touches, inclusive ('YYYY-MM'). */
export function monthsIn(from: string, to: string): string[] {
  const out: string[] = []; let m = from.slice(0, 7); const end = to.slice(0, 7);
  for (let i = 0; m <= end && i < 60; i++) { out.push(m); m = shiftMonth(m, 1); }
  return out;
}
/** Preset period containing `anchor` (YYYY-MM-DD): calendar month, quarter, half or year. 'custom' returns the anchor day. */
export function periodRange(kind: PeriodKind, anchor: string): { from: string; to: string } {
  const a = new Date(anchor.slice(0, 10) + 'T00:00:00Z'); const y = a.getUTCFullYear(); const m = a.getUTCMonth();
  const span = (m0: number, n: number) => ({ from: ymd(utc(y, m0, 1)), to: ymd(utc(y, m0 + n, 0)) });
  if (kind === 'month') return span(m, 1);
  if (kind === 'quarter') return span(Math.floor(m / 3) * 3, 3);
  if (kind === 'half') return span(m < 6 ? 0 : 6, 6);
  if (kind === 'year') return span(0, 12);
  return { from: anchor.slice(0, 10), to: anchor.slice(0, 10) };
}
/** Spread `cases` evenly over the months; the remainder goes to the first months (whole cases). */
export function evenSplit(cases: number, months: string[]): Record<string, number> {
  const n = Math.max(1, months.length); const base = Math.floor(cases / n); let rest = cases - base * n;
  return Object.fromEntries(months.map((mo) => [mo, base + (rest-- > 0 ? 1 : 0)]));
}
/** Problems that stop a period plan from being submitted (empty = OK). */
export function validatePeriodPlan(p: Pick<PeriodPlan, 'from' | 'to' | 'lines'>, products: Pick<Product, 'id' | 'supplierId'>[]): string[] {
  const errs: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.from) || !/^\d{4}-\d{2}-\d{2}$/.test(p.to)) errs.push('Give the period as dates (YYYY-MM-DD)');
  else if (p.from > p.to) errs.push('The period ends before it starts');
  if (!p.lines.length) errs.push('Add at least one line');
  const months = monthsIn(p.from, p.to);
  p.lines.forEach((l, i) => {
    const n = `Line ${i + 1}`;
    const prod = products.find((x) => x.id === l.productId);
    if (!prod) errs.push(`${n}: unknown brand/package`);
    else if (prod.supplierId !== l.supplierId) errs.push(`${n}: that brand is not supplied by the chosen supplier`);
    if (!(l.cases > 0) || !Number.isInteger(l.cases)) errs.push(`${n}: planned cases must be a whole number above zero`);
    if (!(l.price >= 0)) errs.push(`${n}: price must be zero or more`);
    if (!l.destinationId) errs.push(`${n}: choose a destination`);
    if (l.months) {
      const keys = Object.keys(l.months);
      if (keys.some((k) => !months.includes(k))) errs.push(`${n}: monthly split has a month outside the period`);
      const sum = keys.reduce((a, k) => a + (Number(l.months![k]) || 0), 0);
      if (keys.some((k) => !(Number(l.months![k]) >= 0))) errs.push(`${n}: monthly quantities cannot be negative`);
      else if (sum !== l.cases) errs.push(`${n}: monthly split adds up to ${sum}, not ${l.cases}`);
    }
  });
  return errs;
}
/** Who saves period plans (they are suggestions: no approval) and who raises / issues purchase orders. */
export const PERIOD_PLAN_EDITORS: Role[] = ['planner', 'director', 'admin']; // + pairs (access.periodLineVisible)
export const PO_EDITORS: Role[] = ['planner', 'director', 'admin'];
/** Plans never overlap: the Active plans of the same company whose [from, to] overlaps this one (itself excluded). */
export function overlapsOf(plan: Pick<PeriodPlan, 'id' | 'entityId' | 'from' | 'to'>, all: PeriodPlan[]): PeriodPlan[] {
  return all.filter((o) => o.id !== plan.id && o.entityId === plan.entityId && o.status === 'Active' && o.from <= plan.to && plan.from <= o.to);
}
/** "BTW-PP-2026-0001 already covers 2026-08-01 – 2026-10-31" — the 409 text when a new/changed plan overlaps. */
export const overlapMessage = (conflicts: Pick<PeriodPlan, 'ref' | 'from' | 'to'>[]) =>
  `${conflicts.map((c) => `${c.ref} already covers ${c.from} – ${c.to}`).join('; ')}. Replace it?`;
/** PL-11: start a new draft from an earlier plan; monthly splits move with the period. */
export function copyPeriodPlan(src: PeriodPlan, to: { from: string; to: string; title?: string }, ids: { id: string; ref: string; lineId: () => string }, byUserId: ID): PeriodPlan {
  const shift = (Number(to.from.slice(0, 4)) - Number(src.from.slice(0, 4))) * 12 + (Number(to.from.slice(5, 7)) - Number(src.from.slice(5, 7)));
  const months = monthsIn(to.from, to.to);
  return {
    id: ids.id, ref: ids.ref, entityId: src.entityId, title: to.title ?? `${src.title} (copy)`, periodKind: src.periodKind, from: to.from, to: to.to,
    status: 'Active', version: 1, history: [{ at: new Date().toISOString(), byUserId, action: 'created', comment: `copied from ${src.ref}` }], createdById: byUserId, copiedFromId: src.id,
    lines: src.lines.map((l) => {
      let split: Record<string, number> | undefined = l.months ? Object.fromEntries(Object.entries(l.months).map(([k, v]) => [shiftMonth(k, shift), v] as [string, number]).filter(([k]) => months.includes(k))) : undefined;
      if (split && Object.values(split).reduce((a, v) => a + v, 0) !== l.cases) split = evenSplit(l.cases, months);
      return { ...l, id: ids.lineId(), months: split };
    }),
  };
}

// ---- Purchase orders against the plan (§8.4 PO-06..PO-08) ---------------------------------------------
/** Orders that count as "already ordered" against a plan: submitted or issued/approved, and not superseded by a
 *  later revision (the latest revision stands for the whole order, so nothing is counted twice). */
export const ORDER_COUNTS = (o: Plan['status'] | Pick<Plan, 'status' | 'supersededById'>) => {
  const x = typeof o === 'string' ? { status: o } as Pick<Plan, 'status' | 'supersededById'> : o; // a bare status: superseded copies can't be told apart
  return (x.status === 'Submitted' || x.status === 'Approved') && !x.supersededById;
};
/** Active period plans of the order's company whose period covers the order date (informational only — plans gate nothing). */
export const coveringPlans = (order: Pick<Plan, 'entityId' | 'date'>, plans: PeriodPlan[]) =>
  plans.filter((p) => p.status === 'Active' && p.entityId === order.entityId && p.from <= order.date.slice(0, 10) && order.date.slice(0, 10) <= p.to);
/**
 * PO-06/07: each order line against the plan. A line links to the period-plan line of the same supplier and SKU in an
 * approved plan covering the order date (its stored link wins; a matching destination is preferred). Remaining =
 * planned − ordered on other submitted/approved orders − this order so far. No plan line → 'unplanned'; below zero → 'over'.
 * `destOf` maps an order line to its destination warehouse (from the route), when known.
 */
export function planContext(order: Plan, periodPlans: PeriodPlan[], orders: Plan[], destOf: (l: Plan['lines'][number]) => ID | undefined = () => undefined): PlanLineContext[] {
  const cover = coveringPlans(order, periodPlans);
  const cands = cover.flatMap((pp) => pp.lines.filter((l) => l.supplierId === order.supplierId).map((l) => ({ pp, l })));
  const pick = (line: Plan['lines'][number]) => {
    const same = cands.filter((c) => c.l.productId === line.productId);
    return same.find((c) => c.l.id === line.periodLineId) ?? same.find((c) => c.l.destinationId === destOf(line)) ?? same[0];
  };
  const linkOf = (o: Plan, line: Plan['lines'][number]) => {
    if (line.periodLineId) return line.periodLineId;
    if (o.entityId !== order.entityId || o.supplierId !== order.supplierId) return undefined;
    const hit = coveringPlans(o, periodPlans).flatMap((pp) => pp.lines).find((l) => l.supplierId === o.supplierId && l.productId === line.productId);
    return hit?.id;
  };
  const before = new Map<string, number>();
  for (const o of orders) if (o.id !== order.id && ORDER_COUNTS(o) && !(order.revisionOf && (o.id === order.revisionOf || o.revisionOf === order.revisionOf))) for (const l of o.lines) {
    const k = linkOf(o, l); if (k) before.set(k, (before.get(k) ?? 0) + l.qty);
  }
  const running = new Map<string, number>();
  return order.lines.map((line) => {
    const c = pick(line);
    if (!c) return { lineId: line.id, planned: 0, orderedBefore: 0, thisPo: line.qty, remaining: -line.qty, exception: 'unplanned' as const, reason: line.exceptionReason };
    const cum = (running.get(c.l.id) ?? 0) + line.qty; running.set(c.l.id, cum);
    const ob = before.get(c.l.id) ?? 0;
    const remaining = c.l.cases - ob - cum;
    return { lineId: line.id, periodLineId: c.l.id, periodPlanId: c.pp.id, periodPlanRef: c.pp.ref, planned: c.l.cases, orderedBefore: ob, thisPo: line.qty, remaining,
      ...(remaining < 0 ? { exception: 'over' as const, reason: line.exceptionReason } : {}) };
  });
}
/** Stamp each order line with its plan link and exception mark (reasons kept only where an exception remains). */
export function applyPlanLinks<T extends Plan>(order: T, periodPlans: PeriodPlan[], orders: Plan[], destOf?: (l: Plan['lines'][number]) => ID | undefined): T {
  const ctx = planContext(order, periodPlans, orders, destOf);
  return { ...order, lines: order.lines.map((l, i) => {
    const c = ctx[i];
    const out = { ...l, periodLineId: c.periodLineId, exception: c.exception };
    if (!c.exception) { delete out.exceptionReason; delete out.exception; }
    if (!out.periodLineId) delete out.periodLineId;
    return out;
  }) };
}
/** PO-07 (informational): lines over plan or unplanned without a note. Nothing is refused for it — plans are suggestions. */
export const missingReasons = (ctx: PlanLineContext[]) => ctx.filter((c) => c.exception && !c.reason?.trim());

// ---- Server config (apps/api/config.toml) ---------------------------------------------------------------
/** Defaults when config.toml is missing or a key is absent. The mock client uses the same. */
export const defaultConfig: AppConfig = { approvals: { purchaseOrders: false }, loading: { allowancePct: 10, allowAlternatives: true, revisionSuffix: '-rev' }, fees: { amberDays: 14, redDays: 30 }, costs: { allocation: 'quantity' } };
/** Cases one truck may carry. Used on a purchase order and as the size of a new truck. */
export const TRUCK_CASES = 3500;
/** Label of an order's state for the UI. POs are not drafted: Issued (approved automatically or by a director), Awaiting
 *  approval (approvals on), Revised (a later revision replaced it) or Deleted. */
export function planStatusLabel(p: Pick<Plan, 'status' | 'history' | 'revision' | 'supersededById'>, _cfg: AppConfig = defaultConfig): string {
  if (p.status === 'Approved') return p.supersededById ? 'Revised' : 'Issued';
  if (p.status === 'Submitted') return 'Awaiting approval';
  if (p.status === 'Deleted' || p.status === 'Rejected') return 'Deleted';
  return p.status;
}

// ---- Purchase orders: create, update (= revision), delete (docs/09 §4) ------------------------------------------------
/** The supplier-facing part of an order line. */
export const poLineSnap = (l: Pick<PlanLine, 'truckNo' | 'productId' | 'qty' | 'price' | 'routeId' | 'deliveredToId'>): PoLineSnap =>
  ({ truckNo: l.truckNo, productId: l.productId, qty: l.qty, ...(l.price !== undefined ? { price: l.price } : {}), routeId: l.routeId, deliveredToId: l.deliveredToId });
/**
 * Line-by-line difference between two versions (matched by line id): `kind` for a changed line is 'updated' (office edit)
 * or 'revised at loading'; lines only in `next` are 'added', lines only in `prev` are 'removed'. Unchanged lines are left out.
 */
export function diffPoLines(prev: PlanLine[], next: PlanLine[], kind: 'updated' | 'revised at loading'): PoLineChange[] {
  const out: PoLineChange[] = [];
  const same = (a: PlanLine, b: PlanLine) => a.truckNo === b.truckNo && a.productId === b.productId && a.qty === b.qty && (a.price ?? null) === (b.price ?? null) && a.routeId === b.routeId && a.deliveredToId === b.deliveredToId;
  for (const b of next) {
    const a = prev.find((x) => x.id === b.id);
    if (!a) out.push({ lineId: b.id, truckNo: b.truckNo, kind: 'added', after: poLineSnap(b) });
    else if (!same(a, b)) out.push({ lineId: b.id, truckNo: b.truckNo, kind, before: poLineSnap(a), after: poLineSnap(b) });
  }
  for (const a of prev) if (!next.some((x) => x.id === a.id)) out.push({ lineId: a.id, truckNo: a.truckNo, kind: 'removed', before: poLineSnap(a) });
  return out.sort((x, y) => x.truckNo - y.truckNo);
}
/** "Truck 4: Tusker 2,000 → 1,800; Truck 5 added: Pilsner 1,000" — one text per change (letters, notifications). */
export function lineChangeText(c: PoLineChange, name: (productId: ID) => string): string {
  const a = c.before, b = c.after;
  if (c.kind === 'added' && b) return `Truck ${c.truckNo}: ${name(b.productId)} ${fmtN(b.qty)} cases added`;
  if (c.kind === 'removed' && a) return `Truck ${c.truckNo}: ${name(a.productId)} ${fmtN(a.qty)} cases removed`;
  if (!a || !b) return `Truck ${c.truckNo}: changed`;
  const parts: string[] = [];
  if (a.productId !== b.productId) parts.push(`${name(a.productId)} → ${name(b.productId)}`);
  if (a.qty !== b.qty) parts.push(`${a.productId === b.productId ? name(b.productId) + ' ' : ''}${fmtN(a.qty)} → ${fmtN(b.qty)} cases`);
  if ((a.price ?? null) !== (b.price ?? null) && a.price !== undefined && b.price !== undefined) parts.push(`price ${a.price} → ${b.price}`);
  if (a.routeId !== b.routeId) parts.push('route changed');
  if (a.deliveredToId !== b.deliveredToId) parts.push('delivered-to changed');
  if (a.truckNo !== b.truckNo) parts.push(`moved from truck ${a.truckNo}`);
  return `Truck ${c.truckNo}: ${parts.join(', ') || 'changed'}${c.kind === 'revised at loading' ? ' (at loading)' : ''}`;
}
/** Next revision number of a PO chain: one counter for office updates and loading revisions, from the ORIGINAL ref. */
export const nextRevisionNo = (chain: Pick<PurchaseOrder, 'revision'>[]) => chain.reduce((a, x) => Math.max(a, x.revision ?? 0), 0) + 1;
/** Where a PO stands: Deleted / Awaiting approval (stored), else Delivered (every truck acknowledged), On the road (a truck
 *  left), Loading (a truck loaded), Sent (emailed to the supplier) or Created. Loadings and shipments are those of the chain. */
export function poStage(po: Pick<PurchaseOrder, 'status' | 'sentAt'>, loadings: Pick<Loading, 'status'>[], shipments: Pick<Shipment, 'status' | 'fromWarehouseId' | 'legs'>[]): PoStage {
  if (po.status === 'Deleted') return 'Deleted';
  if (po.status === 'Awaiting approval') return 'Awaiting approval';
  const shs = shipments.filter((s) => !s.fromWarehouseId);
  const loaded = loadings.filter((l) => l.status === 'Loaded');
  if (loadings.length && loaded.length === loadings.length && shs.length >= loadings.length && shs.every((s) => s.status === 'Acknowledged')) return 'Delivered';
  const left = (s: (typeof shs)[number]) => (s.status !== 'Loaded' && s.status !== 'Planned') || s.legs.some((l) => !!l.departedAt);
  if (shs.some(left)) return 'On the road';
  if (loaded.length) return 'Loading';
  return po.sentAt ? 'Sent' : 'Created';
}
/** A PO may be deleted only while nothing was loaded against it (no loading Loaded, no shipment). `null` = allowed. */
export function poDeleteBlock(po: Pick<PurchaseOrder, 'status'>, loadings: Pick<Loading, 'status'>[], shipments: unknown[]): string | null {
  if (po.status === 'Deleted') return 'This purchase order is already deleted';
  if (loadings.some((l) => l.status === 'Loaded') || shipments.length) return 'Trucks have been loaded against this purchase order. It can no longer be deleted. Update it instead (the change is kept as a revision).';
  return null;
}
/**
 * May the office change the order to `next`? Every truck loaded → refused. On a loaded truck no line may drop below the
 * cases loaded, change product / route / delivered-to, or be added. `loaded` = cases loaded per order line id; `loadedTrucks`
 * = truck numbers already loaded. `null` = allowed.
 */
export function poUpdateBlock(po: Pick<PurchaseOrder, 'status'>, prev: PlanLine[], next: Pick<PlanLine, 'id' | 'truckNo' | 'productId' | 'qty' | 'routeId' | 'deliveredToId'>[], loadedTrucks: number[], loaded: Record<ID, number>, truckCount: number): string | null {
  if (po.status === 'Deleted') return 'A deleted purchase order cannot be updated';
  if (truckCount > 0 && loadedTrucks.length >= truckCount) return 'Every truck of this purchase order is loaded. It can no longer be updated';
  for (const a of prev) {
    if (!loadedTrucks.includes(a.truckNo)) continue;
    const b = next.find((x) => x.id === a.id);
    const got = loaded[a.id] ?? 0;
    if (!b) { if (got > 0) return `Truck ${a.truckNo} is already loaded. Its ${fmtN(got)} loaded cases can't be removed`; continue; }
    if (b.qty < got) return `Truck ${a.truckNo} already loaded ${fmtN(got)} cases on this line. The quantity can't go below that`;
    if (b.productId !== a.productId || b.routeId !== a.routeId || b.deliveredToId !== a.deliveredToId || b.truckNo !== a.truckNo) return `Truck ${a.truckNo} is already loaded. Its lines can't change product, truck, route or destination`;
  }
  for (const b of next) if (!prev.some((a) => a.id === b.id) && loadedTrucks.includes(b.truckNo)) return `Truck ${b.truckNo} is already loaded. Add the goods on another truck`;
  return null;
}
/** The "Prepared by" title on the PO letter, from the preparer's roles (the planner prepares most orders). */
export const preparedByTitle = (roles: readonly string[] = []) =>
  roles.includes('planner') ? 'Purchase planner' : roles.includes('director') ? 'Director' : roles.includes('admin') ? 'System administrator' : 'Purchase planner';
/** The audit / letter line of how a PO was approved: "Approved automatically · Kabonge · 26 Oct 2026". */
export const approvalText = (po: Pick<PurchaseOrder, 'approval' | 'approvedAt'>, name: string) =>
  po.approval === 'director' ? `Approved by ${name} · ${po.approvedAt.slice(0, 10)}`
    : po.approval === 'revision' ? `Revised at loading · ${name} · ${po.approvedAt.slice(0, 10)}`
      : po.approval === 'update' ? `Updated by ${name} · ${po.approvedAt.slice(0, 10)}`
        : `Approved automatically · ${name} · ${po.approvedAt.slice(0, 10)}`;

// ---- Loading against the PO: allowance, alternatives, automatic revisions -----------------------------------
/** BTW-PO-2026-0002 + "-rev" + 1 → BTW-PO-2026-0002-rev001 (always numbered from the ORIGINAL ref). */
export const revisionRef = (baseRef: string, suffix: string, n: number) => `${baseRef}${suffix}${String(n).padStart(3, '0')}`;
export interface LoadingCheck {
  ordered: number; loaded: number; diff: number; diffPct: number; allowancePct: number; min: number; max: number; capacity: number;
  within: boolean; overCapacity: boolean; deviates: boolean; changes: Omit<PoRevisionChange, 'truckNo'>[]; error?: string;
  /** V3-46 (TF-1): the truck's own range (0 = none) and the range that applies: the stricter of the allowance and the truck. */
  truckMin: number; truckMax: number; lo: number; hi: number;
  /** V3-47 (QA-14): the load is below the truck minimum; `needsReason` = it loads once a part-load reason is picked. */
  underMin: boolean; needsReason: boolean; partLoadReason?: string;
}
/**
 * What the loader is about to record against the PO truck: the loaded total may differ from the ordered total by at most
 * ±allowancePct (more than the truck's usual capacity is allowed, and shown as a note). Any difference (a quantity, a missing item, an alternative) is a
 * deviation → the server writes a PO revision in the same transaction. `error` is the refusal text (nothing recorded).
 */
export function loadingCheck(
  lines: Pick<LoadingLine, 'planLineId' | 'productId' | 'orderedQty'>[], loadedQty: Record<ID, number> | undefined, alternatives: LoadingAlternative[] | undefined,
  capacity: number, cfg: AppConfig['loading'] = defaultConfig.loading,
  opts: { supplierId?: ID; products?: Pick<Product, 'id' | 'supplierId' | 'brand' | 'pack'>[]; maxCases?: number; minCases?: number; partLoadReason?: string | null } = {},
): LoadingCheck {
  // V3-47 (QA-14): below the truck minimum loads when the loader says why (the minimum still applies to the order)
  const minCases = Number(opts.minCases) || 0;
  const reason = typeof opts.partLoadReason === 'string' && opts.partLoadReason.trim() ? opts.partLoadReason : undefined; // the list: checks.PART_LOAD_REASONS
  const strict = loadingCheckStrict(lines, loadedQty, alternatives, capacity, cfg, opts);
  if (minCases <= 0 || strict.loaded >= minCases) return { ...strict, underMin: false, needsReason: false };
  const free = loadingCheckStrict(lines, loadedQty, alternatives, capacity, cfg, { ...opts, minCases: 0 });
  if (free.error) return { ...free, truckMin: minCases, underMin: true, needsReason: false };
  if (reason) return { ...free, truckMin: minCases, underMin: true, needsReason: false, partLoadReason: reason };
  return { ...strict, underMin: true, needsReason: true, error: belowMin(minCases) };
}
const belowMin = (n: number) => `Below the ${fmtN(n)}-case minimum for this truck. Pick why it loads less, or fill the truck`;
function loadingCheckStrict(
  lines: Pick<LoadingLine, 'planLineId' | 'productId' | 'orderedQty'>[], loadedQty: Record<ID, number> | undefined, alternatives: LoadingAlternative[] | undefined,
  capacity: number, cfg: AppConfig['loading'],
  opts: { supplierId?: ID; products?: Pick<Product, 'id' | 'supplierId' | 'brand' | 'pack'>[]; maxCases?: number; minCases?: number },
): Omit<LoadingCheck, 'underMin' | 'needsReason'> {
  const alts = (alternatives ?? []).filter((a) => a && Number(a.qty) > 0);
  let error: string | undefined;
  const qty = (l: Pick<LoadingLine, 'planLineId' | 'orderedQty'>) => { const v = loadedQty?.[l.planLineId]; return v === undefined || v === null || !Number.isFinite(Number(v)) ? l.orderedQty : Math.max(0, Math.round(Number(v))); };
  const changes: LoadingCheck['changes'] = [];
  for (const l of lines) { const q = qty(l); if (q !== l.orderedQty) changes.push({ planLineId: l.planLineId, productId: l.productId, ordered: l.orderedQty, loaded: q, kind: q === 0 ? 'missing' : 'qty' }); }
  for (const a of alts) {
    const q = Math.round(Number(a.qty));
    if (!cfg.allowAlternatives) error ??= 'Alternatives are switched off. Load what the PO says, or ask the planner to change the PO';
    if (!Number.isInteger(Number(a.qty)) || q <= 0) error ??= 'An alternative needs a whole number of cases above zero';
    const prod = opts.products?.find((x) => x.id === a.productId);
    if (opts.products && !prod) error ??= 'Unknown alternative product';
    else if (prod && opts.supplierId && prod.supplierId !== opts.supplierId) error ??= `${prod.brand} ${prod.pack} is not on this supplier's price list`;
    if (a.replacesPlanLineId && !lines.some((l) => l.planLineId === a.replacesPlanLineId)) error ??= 'The line an alternative replaces is not on this truck';
    changes.push({ productId: a.productId, ordered: 0, loaded: q, kind: 'alternative', ...(a.replacesPlanLineId ? { replacesPlanLineId: a.replacesPlanLineId } : {}) });
  }
  const ordered = lines.reduce((s, l) => s + l.orderedQty, 0);
  const loaded = lines.reduce((s, l) => s + qty(l), 0) + alts.reduce((s, a) => s + Math.max(0, Math.round(Number(a.qty))), 0);
  const pct = Math.max(0, Number(cfg.allowancePct) || 0);
  const min = Math.ceil(ordered * (1 - pct / 100)), max = Math.floor(ordered * (1 + pct / 100));
  const diff = loaded - ordered; const diffPct = ordered ? Math.round((diff / ordered) * 1000) / 10 : 0;
  const overCapacity = capacity > 0 && loaded > capacity;
  // V3-46 (TF-1): the truck's minimum and maximum (its own or the defaults); the stricter of them and the allowance wins
  const truckMin = Math.max(0, Number(opts.minCases) || 0), truckMax = Math.max(0, Number(opts.maxCases) || 0);
  const lo = Math.max(min, truckMin), hi = truckMax > 0 ? Math.min(max, truckMax) : max;
  const within = loaded >= lo && loaded <= hi;
  // V3-41 (client, 5 Dec): a truck's capacity no longer stops a loading (small packs fit many more cases); it is a note
  if (!error && loaded <= 0) error = 'Loaded quantity must be above zero';
  if (!error && lo > hi) error = truckMin > max
    ? `This truck needs at least ${fmtN(truckMin)} cases but the order allows at most ${fmtN(max)} (${pct}% allowance on ${fmtN(ordered)}). Ask the planner to change the PO`
    : `This truck carries at most ${fmtN(truckMax)} cases but the order needs at least ${fmtN(min)} (${pct}% allowance on ${fmtN(ordered)}). Ask the planner to change the PO`;
  if (!error && loaded > hi) error = truckMax > 0 && truckMax <= max ? `Above the ${fmtN(truckMax)}-case limit`
    : `Over the ${pct}% loading allowance. Ask the planner to change the PO (${fmtN(loaded)} loaded vs ${fmtN(ordered)} ordered; at most ${fmtN(max)})`;
  if (!error && loaded < lo) error = truckMin > 0 && truckMin >= min ? belowMin(truckMin)
    : `Below the ${pct}% loading allowance. Ask the planner to change the PO (${fmtN(loaded)} loaded vs ${fmtN(ordered)} ordered; at least ${fmtN(min)})`;
  return { ordered, loaded, diff, diffPct, allowancePct: pct, min, max, capacity, within, overCapacity, deviates: changes.length > 0, changes, truckMin, truckMax, lo, hi, ...(error ? { error } : {}) };
}
/** "Tusker −200, Tusker Lite +200": net change per product of a revision. */
export function revisionSummary(changes: Pick<PoRevisionChange, 'productId' | 'ordered' | 'loaded'>[], name: (productId: ID) => string) {
  const net = new Map<ID, number>();
  for (const c of changes) net.set(c.productId, (net.get(c.productId) ?? 0) + c.loaded - c.ordered);
  return [...net].filter(([, d]) => d !== 0).map(([pid, d]) => `${name(pid)} ${d > 0 ? '+' : '−'}${fmtN(Math.abs(d))}`).join(', ');
}
/**
 * The order behind the next PO revision: a copy of the LATEST revision (so it reflects everything loaded so far) where
 * this truck's lines carry what was actually loaded (missing lines dropped) plus any alternatives; other trucks unchanged.
 * Line ids are kept, so loadings keep pointing at the right lines.
 */
export function revisePlan(prev: Plan, truckNo: number, loading: Pick<LoadingLine, 'planLineId' | 'productId' | 'orderedQty'>[], loadedQty: Record<ID, number> | undefined,
  alternatives: LoadingAlternative[] | undefined, ids: { id: ID; ref: string; poId: ID; lineId: () => ID; basePlanId: ID; revision: number }, priceOf: (productId: ID) => number, byUserId: ID, at: string): { plan: Plan; altLines: { planLineId: ID; productId: ID; qty: number; alternativeFor?: ID }[] } {
  const qty = (id: ID, ordered: number) => { const v = loadedQty?.[id]; return v === undefined || v === null || !Number.isFinite(Number(v)) ? ordered : Math.max(0, Math.round(Number(v))); };
  const truck = prev.lines.filter((l) => l.truckNo === truckNo);
  const lines = prev.lines.flatMap((l) => {
    if (l.truckNo !== truckNo) return [{ ...l }];
    const ld = loading.find((x) => x.planLineId === l.id);
    const q = ld ? qty(l.id, ld.orderedQty) : l.qty;
    return q > 0 ? [{ ...l, qty: q }] : [];
  });
  const altLines: { planLineId: ID; productId: ID; qty: number; alternativeFor?: ID }[] = [];
  for (const a of alternatives ?? []) {
    if (!(Number(a.qty) > 0)) continue;
    const like = truck.find((l) => l.id === a.replacesPlanLineId) ?? truck[0];
    const id = ids.lineId();
    lines.push({ id, truckNo, productId: a.productId, qty: Math.round(Number(a.qty)), price: priceOf(a.productId), deliveredToId: like.deliveredToId, routeId: like.routeId, ...(a.replacesPlanLineId ? { alternativeFor: a.replacesPlanLineId } : {}) });
    altLines.push({ planLineId: id, productId: a.productId, qty: Math.round(Number(a.qty)), ...(a.replacesPlanLineId ? { alternativeFor: a.replacesPlanLineId } : {}) });
  }
  const plan: Plan = {
    ...prev, id: ids.id, ref: ids.ref, lines, status: 'Approved', poId: ids.poId, revisionOf: ids.basePlanId, revision: ids.revision,
    history: [{ at, byUserId, action: 'revised', comment: `Revised at loading (truck ${truckNo})` }],
  };
  delete plan.supersededById;
  return { plan, altLines };
}
export const defaultPvThresholds: PvThresholds = { behind: 0.85, over: 1.05 };

// ---- V3-14: my profile ------------------------------------------------------------------------------------------------
/** Name and email a person may set on their own account. Returns the error or null. */
export function profileError(input: { name?: unknown; email?: unknown }): string | null {
  if (input.name !== undefined && (typeof input.name !== 'string' || input.name.trim().length < 2 || input.name.trim().length > 80)) return 'Enter your name (2 to 80 characters)';
  if (input.email !== undefined && input.email !== null && input.email !== '' && (typeof input.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()))) return 'Enter a valid email, or leave it empty';
  return null;
}
/** A new password (web) or PIN (field app), the same rules as Users & access. Returns the error or null. */
export function secretError(input: { password?: unknown; pin?: unknown }): string | null {
  if (input.password === undefined && input.pin === undefined) return 'Enter the new password or PIN';
  if (input.pin !== undefined && !/^\d{4,6}$/.test(String(input.pin))) return 'The PIN must be 4 to 6 digits';
  if (input.password !== undefined && (typeof input.password !== 'string' || input.password.length < 8)) return 'The password must be at least 8 characters';
  return null;
}

// ---- V3-12 step 2: client payments ---------------------------------------------------------------------------------------
export const PAYMENT_METHODS = ['Cash', 'Mobile money', 'Bank'] as const;
/** What is still owed on a sale (never below zero). */
export const saleBalance = (s: { lines: { qty: number; price: number }[]; paid: number }) => Math.max(0, Math.round((s.lines.reduce((a, l) => a + amount(l.qty, l.price), 0) - s.paid) * 100) / 100);
/** A payment against a sale: above zero, not more than the balance (a cent of rounding allowed), a known method. Returns the error or null. */
export function paymentError(balance: number, input: { amount?: unknown; method?: unknown }): string | null {
  const a = Number(input.amount);
  if (!(a > 0)) return 'Enter the amount received';
  if (a > balance + 0.005) return `That is more than the balance of USD ${balance.toFixed(2)}`;
  if (!PAYMENT_METHODS.includes(input.method as (typeof PAYMENT_METHODS)[number])) return 'Pick how the client paid';
  return null;
}

// ---- V3-12 step 1: clients ----------------------------------------------------------------------------------------------
/** Same client whatever the spacing or capitals: "kimironko  wholesale" = "Kimironko Wholesale". */
export const clientKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
export const cleanClientName = (name: string) => name.trim().replace(/\s+/g, ' ');
/** Credit days: a whole number from 0 (pay at once) to 180. */
export const validTermsDays = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 180;
/** Who changes a client's credit days: money decisions (directors, accounts). Anyone who sells may add a client. */
export const canSetCreditDays = (roles: Role[]) => roles.includes('director') || roles.includes('accounts') || roles.includes('admin');

// ---- V3-12 step 0: Management settings and money notifications -------------------------------------------------------
// V3-42 (the human, 5 Dec): 5,000 cases per truck until a director or the administrator changes it
// V3-46 (TF-1): no default minimum (0) until a director or the administrator sets one, so orders made before keep loading
export const defaultMoneySettings: MoneySettings = { advanceApproval: false, maxTruckCases: 5000, minTruckCases: 0 }; // V3-67: no targetMargin = 20 %; V3-72: no commonSplit = by cases
/** V3-41: the maximum cases per truck (Settings & alerts → Thresholds): a whole number, 0 = no limit. */
export function maxTruckCasesError(v: unknown): string | undefined {
  const n = Number(v);
  if (v === null || v === '' || !Number.isInteger(n) || n < 0 || n > 1e5) return 'Enter whole cases, 0 for no limit';
}
/** V3-46 (TF-1): a minimum and a maximum of cases per truck. `allowEmpty`: a truck's own value may be left empty (= the
 *  default). 0 = no minimum / no limit. The minimum may not be above the maximum. */
export function truckLimitsError(min: unknown, max: unknown, allowEmpty = false): string | undefined {
  const empty = (v: unknown) => v === null || v === undefined || v === '';
  for (const [v, what] of [[min, 'minimum'], [max, 'maximum']] as const) {
    if (empty(v)) { if (allowEmpty) continue; return `Enter the ${what} in whole cases, 0 for none`; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 1e5) return `Enter the ${what} in whole cases, 0 for none`;
  }
  if (!empty(min) && !empty(max) && Number(max) > 0 && Number(min) > Number(max)) return `The minimum (${fmtN(Number(min))}) is above the maximum (${fmtN(Number(max))})`;
}
export interface TruckLimits { min: number; max: number; minFrom: 'truck' | 'default'; maxFrom: 'truck' | 'default' }
/** V3-46 (TF-1): the cases one truck must and may carry: the truck's own minimum / maximum (Master data, Trucks) when set,
 *  else the defaults (Settings). 0 = no minimum / no limit. */
export function truckLimits(truck: { minCases?: number | null; maxCases?: number | null } | null | undefined, s: Partial<Pick<MoneySettings, 'maxTruckCases' | 'minTruckCases'>> = defaultMoneySettings): TruckLimits {
  const own = (v: number | null | undefined) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const max = own(truck?.maxCases) ? Number(truck!.maxCases) : Number(s.maxTruckCases ?? defaultMoneySettings.maxTruckCases) || 0;
  const min = own(truck?.minCases) ? Number(truck!.minCases) : Number(s.minTruckCases ?? 0) || 0;
  return { min, max, minFrom: own(truck?.minCases) ? 'truck' : 'default', maxFrom: own(truck?.maxCases) ? 'truck' : 'default' };
}
/** V3-46 (TF-1): what the loader sees: "This truck: at least 4,900 and at most 5,000 cases" ('' when there is no limit). */
export function truckRangeText(l: { min: number; max: number }): string {
  if (l.min > 0 && l.max > 0) return `This truck: at least ${fmtN(l.min)} and at most ${fmtN(l.max)} cases`;
  if (l.min > 0) return `This truck: at least ${fmtN(l.min)} cases`;
  return l.max > 0 ? `This truck: at most ${fmtN(l.max)} cases` : '';
}
/** V3-46 (TF-1): each truck of an order with its cases and how far it is from the range: `short` cases to add to reach the
 *  minimum, `extra` cases above the maximum. Trucks in order of their number. */
export function truckFill(lines: { truckNo: number; qty: number | string }[], lim: { min: number; max: number }) {
  const nos = [...new Set(lines.map((l) => +l.truckNo))].sort((a, b) => a - b);
  return nos.map((no) => {
    const cases = lines.reduce((a, l) => a + (+l.truckNo === no ? +l.qty || 0 : 0), 0);
    const short = lim.min > 0 && cases < lim.min ? lim.min - cases : 0;
    const extra = lim.max > 0 && cases > lim.max ? cases - lim.max : 0;
    return { truckNo: no, cases, short, extra };
  });
}
/** "Truck 2: 3,200 cases, below the 4,900 minimum, add 1,700 cases or remove the truck" (TF-1). */
export const truckShortText = (t: { truckNo: number; cases: number; short: number }, min: number) =>
  `Truck ${t.truckNo}: ${fmtN(t.cases)} cases, below the ${fmtN(min)} minimum, add ${fmtN(t.short)} cases or remove the truck`;
/** V3-46 (TF-1): how many whole trucks `cases` fill: as few trucks as the maximum allows; `fits` = each of them can be
 *  filled to the minimum. Otherwise `add` cases fill one more truck to the minimum, or `remove` cases make one truck less. */
export function trucksFor(cases: number, lim: { min: number; max: number }) {
  if (!(cases > 0)) return { trucks: 0, fits: true, add: 0, remove: 0 };
  const trucks = lim.max > 0 ? Math.ceil(cases / lim.max) : 1;
  const fits = cases >= trucks * lim.min;
  return { trucks, fits, add: fits ? 0 : trucks * lim.min - cases, remove: fits ? 0 : lim.max > 0 ? cases - (trucks - 1) * lim.max : 0 };
}
/** V3-41: trucks of an order above the maximum cases per truck; V3-46 (TF-1): and below the minimum (a truck that is not
 *  full lets the bottles move and break). On an update, a truck whose total did not change is left alone, so an older
 *  order can still be edited. */
export function truckCasesError(lines: { truckNo: number; qty: number | string }[], max: number, prev: { truckNo: number; qty: number }[] = [], min = 0): string | undefined {
  const sum = (ls: typeof lines, no: number) => ls.reduce((a, l) => a + (+l.truckNo === no ? +l.qty || 0 : 0), 0);
  const changed = (no: number) => sum(prev, no) !== sum(lines, no);
  const over = [...new Set(lines.map((l) => +l.truckNo))].filter((no) => sum(lines, no) > max && changed(no));
  if (max > 0 && over.length) return `Truck ${over.join(', ')}: over the ${fmtN(max)}-case limit`;
  const short = truckFill(lines, { min, max: 0 }).filter((t) => t.short > 0 && changed(t.truckNo));
  if (min > 0 && short.length) return short.map((t) => truckShortText(t, min)).join('; ');
}
export const defaultNotifyPrefs: NotifyPrefs = { email: false, sms: false };
/** Directors and the system administrator change the Management settings. */
export const DRIVER_PAPER_KINDS = ['ID', 'Licence', 'Passport', 'Other'] as const;
/** Driver papers (V3-24): the people who edit drivers, and the warehouse managers. The others never see them. */
export const mayDriverPapers = (roles: readonly Role[]) => hasFeature(roles as Role[], 'master-data.transport') || roles.includes('receiver');
export const PAPER_WARN_DAYS = 30;
export function driverPaperError(x: { kind?: unknown; number?: unknown; fileId?: unknown; fileName?: unknown; expires?: unknown }): string | null {
  if (!DRIVER_PAPER_KINDS.includes(x?.kind as never)) return 'Pick what the paper is';
  if (typeof x.fileId !== 'string' || !x.fileId || x.fileId.length > 100) return 'Choose the file';
  if (typeof x.fileName !== 'string' || !x.fileName.trim() || x.fileName.length > 200) return 'Choose the file';
  if (x.number !== undefined && (typeof x.number !== 'string' || x.number.length > 60)) return 'The number must be text (60 characters at most)';
  if (x.expires !== undefined && (typeof x.expires !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.expires) || Number.isNaN(Date.parse(x.expires)))) return 'Give the expiry as a date';
  return null;
}
/** 'expired', 'soon' (within 30 days) or 'ok'; papers without an end date are fine. */
export function paperState(expires: string | undefined, today: string): 'expired' | 'soon' | 'ok' {
  if (!expires) return 'ok';
  const days = (Date.parse(expires) - Date.parse(today)) / 864e5;
  return days < 0 ? 'expired' : days <= PAPER_WARN_DAYS ? 'soon' : 'ok';
}
/** May record and see sales: everywhere (`sales`) or in their own warehouses only (`sales.own`, V3-24). */
export const maySell = (roles: readonly Role[]) => hasFeature(roles as Role[], 'sales') || hasFeature(roles as Role[], 'sales.own');
export const sellsOwnOnly = (roles: readonly Role[]) => !hasFeature(roles as Role[], 'sales') && hasFeature(roles as Role[], 'sales.own');
/** A new sale is cash or credit (the client, 30 Nov). Earlier batch sales stay as they are. */
export const saleKindError = (kind: unknown): string | null => (kind === 'Cash' || kind === 'Credit' ? null : 'Pick cash or credit');
/** A sale by someone who sells from their own warehouse only: cash or credit, the directors' price, nothing between our
 *  companies, not more paid than it is worth. `priceOf` is the directors' selling price. Returns the error or null. */
export function ownSaleError(input: { kind?: string; paid?: number; counterpartyEntityId?: unknown; lines?: { productId: ID; qty: number; price: number }[] }, priceOf: (productId: ID) => number | null, name: (productId: ID) => string): string | null {
  const bad = saleKindError(input.kind); if (bad) return bad;
  if (input.counterpartyEntityId) return 'Sales between our companies are recorded by the directors';
  let total = 0;
  for (const l of input.lines ?? []) {
    const p = priceOf(l.productId);
    if (p === null) return `${name(l.productId)} has no selling price here yet. Ask a director to set it`;
    if (Math.abs(Number(l.price) - p) > 0.005) return `The price of ${name(l.productId)} is USD ${p.toFixed(2)}, set by the directors`;
    total += l.qty * p;
  }
  if (Number(input.paid ?? 0) > total + 0.005) return 'The amount paid is more than the sale';
  return null;
}
/** Everything, every company: directors and the system administrator (V3-31). Ask this, never one of the two roles alone. */
export const fullAccess = (roles: readonly Role[]) => roles.includes('director') || roles.includes('admin');
export const canChangeSettings = (roles: Role[]) => roles.includes('director') || roles.includes('admin');
/** Who hears about a money record (an advance, a credit note, cash sent to the company): every active director of the
 *  company in-app; by email / SMS only the directors who turned that on and have an address / phone. */
export function moneyRecipients<U extends { id: string; roles: Role[]; active?: boolean; email?: string | null; phone?: string | null; notifyEmail?: boolean; notifySms?: boolean }>(users: U[]) {
  const dirs = users.filter((u) => u.roles.includes('director') && u.active !== false); // who may be emailed or texted about money: directors only
  return {
    inApp: dirs.map((u) => u.id),
    email: dirs.filter((u) => u.notifyEmail && u.email).map((u) => u.email!),
    sms: dirs.filter((u) => u.notifySms && u.phone).map((u) => u.phone!),
  };
}
/** Reports a role may open: the general Reports feature, or the feature the report belongs to (e.g. a sales clerk's sales overview). */
export const REPORT_FEATURES: Record<string, FeatureKey[]> = {
  // inventory shows stock values (purchase prices): not for receivers (A-04) — their own reports come with the dashboards
  dashboard: ['dashboard'], sales: ['reports', 'sales'], quarterly: ['reports'], logistics: ['reports', 'trucks'], inventory: ['reports'],
  // finance shows sales margins: the general Reports feature only (the truck planner reads trip costs, not sales)
  planning: ['reports', 'period-plans'], finance: ['reports'], 'period-plan': ['reports', 'period-plans'], 'capture-check': ['reports'],
  'planned-vs-actual': ['planned-vs-actual'],
};
export const canOpenReport = (roles: Role[], report: string) => (REPORT_FEATURES[report] ?? ['reports']).some((f) => hasFeature(roles, f));

// ---- Truck planning (docs/10-truck-planner-role.md, reshaped by docs/12) ------------------------------------------
/** Who onboards transport providers, trucks and drivers (add / edit / deactivate). The truck follow-up officer views only (§7). */
export const TRANSPORT_EDITORS: Role[] = ['planner', 'fleet', 'director', 'admin'];
export const canEditTransport = (roles: Role[]) => roles.some((r) => TRANSPORT_EDITORS.includes(r));
/** WH-1 (V3-54): who adds, edits and deactivates warehouses: static master data (Kabonge), the directors and the administrator. */
export const canEditWarehouses = (roles: Role[]) => hasFeature(roles, 'master-data.static') || roles.some((r) => r === 'director' || r === 'admin');
/** Who may change a loading queue at all (scope per point: access.canEditQueue). Directors view (§7 Loading = View). */
export const QUEUE_EDITORS: Role[] = ['loader', 'truck_planner', 'planner', 'fleet', 'operations'];
/** May this user see the queue / loadings of loading point `lp`? (access.seesLoadingPoint; loaders: their own points.) */
export { seesLoadingPoint } from './access';
/** Notifications meant for fleet follow-up also reach truck planners (they took over the trucks). */
export const withTruckPlanner = (roles: Role[]): Role[] => (roles.includes('fleet') && !roles.includes('truck_planner') ? [...roles, 'truck_planner'] : roles);

/** Feature area of an API path for the audit log ("/v1/masterdata/products/p-1" → "masterdata"). */
export const auditFeature = (path: string) => path.replace(/^\/?(v1\/)?/, '').split('/')[0] || 'other';

export const PROVIDER_KINDS: { kind: import('./types').ProviderKind; label: string }[] = [
  { kind: 'company', label: 'Transport company' }, { kind: 'sacco', label: 'Sacco' }, { kind: 'individual', label: 'Individual owner' }, { kind: 'market', label: 'Market (hired on the spot)' },
];
/** "kbv  894t" → "KBV 894T" (registrations compare case- and space-insensitively). */
export const normReg = (reg: unknown) => (typeof reg === 'string' ? reg.trim().toUpperCase().replace(/\s+/g, ' ') : '');
const regKey = (reg: string) => normReg(reg).replace(/\s/g, '');
/** Phone to E.164: "0712 345 678" → "+254712345678" (Kenyan local numbers assumed), "+256 711…" kept. */
export function normPhone(phone: unknown): string {
  if (typeof phone !== 'string') return '';
  const p = phone.replace(/[^\d+]/g, '');
  if (!p) return '';
  if (p.startsWith('+')) return p;
  if (p.startsWith('00')) return `+${p.slice(2)}`;
  if (p.startsWith('0')) return `+254${p.slice(1)}`;
  return `+${p}`;
}
export const PHONE_RE = /^\+\d{9,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** Problems with a provider form (empty = can be saved). `others` = the other providers (unique name). */
export function validateProvider(p: Partial<import('./types').ProviderInput>, others: { id: ID; name: string }[], id?: ID | null): string[] {
  const e: string[] = [];
  const name = str(p.name);
  if (!name) e.push('Enter the provider name');
  else if (name.length > 120) e.push('The name is too long');
  else if (others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase())) e.push(`${name} is already registered`);
  if (!PROVIDER_KINDS.some((k) => k.kind === p.kind)) e.push('Pick the kind: company, sacco, individual or market');
  if (str(p.phone) && !PHONE_RE.test(normPhone(p.phone))) e.push('Phone must be a full number, e.g. +254712345678');
  if (str(p.email) && !EMAIL_RE.test(str(p.email))) e.push('Email does not look right');
  if (p.notes !== undefined && typeof p.notes !== 'string') e.push('Notes must be text');
  if (typeof p.notes === 'string' && p.notes.length > 2000) e.push('Notes are too long (2,000 characters at most)');
  if (p.active !== undefined && typeof p.active !== 'boolean') e.push('active must be true or false');
  return e;
}
/** Problems with a truck form. Registrations are unique (case/space-insensitive); the default driver must exist. */
export function validateTruck(t: Partial<import('./types').TruckInput>, ctx: { providers: { id: ID }[]; trucks: { id: ID; reg: string }[]; drivers: { id: ID; providerId: ID }[] }, id?: ID | null): string[] {
  const e: string[] = [];
  const reg = normReg(t.reg);
  if (!ctx.providers.some((p) => p.id === t.providerId)) e.push('Pick the transport provider');
  if (!reg) e.push('Enter the truck registration');
  else if (!/^[A-Z0-9][A-Z0-9 -]{2,14}$/.test(reg)) e.push('Registration looks wrong (letters and digits, e.g. KBV 894T)');
  else if (ctx.trucks.some((x) => x.id !== id && regKey(x.reg) === regKey(reg))) e.push(`${reg} is already registered`);
  if (t.trailer !== undefined && t.trailer !== null && typeof t.trailer !== 'string') e.push('Trailer must be text');
  if (!(Number.isInteger(t.capacityCases) && (t.capacityCases as number) > 0 && (t.capacityCases as number) <= 10000)) e.push('Capacity must be a whole number of cases (1–10,000)');
  if (t.defaultDriverId && !ctx.drivers.some((d) => d.id === t.defaultDriverId)) e.push('Unknown default driver');
  if (t.active !== undefined && typeof t.active !== 'boolean') e.push('active must be true or false');
  if (t.documents !== undefined && !(Array.isArray(t.documents) && t.documents.length <= 20 && t.documents.every((d) => d && typeof d.name === 'string'))) e.push('Documents must be a list of named files (20 at most)');
  return e;
}
/** Problems with a driver form. Phone numbers are unique among drivers (it is how they sign in and SMS). */
export function validateDriver(d: Partial<import('./types').DriverInput>, ctx: { providers: { id: ID }[]; drivers: { id: ID; phone: string }[] }, id?: ID | null): string[] {
  const e: string[] = [];
  const phone = normPhone(d.phone);
  if (!ctx.providers.some((p) => p.id === d.providerId)) e.push('Pick the transport provider');
  if (!str(d.name)) e.push("Enter the driver's name");
  if (!PHONE_RE.test(phone)) e.push('Phone must be a full number, e.g. +254712345678');
  else if (ctx.drivers.some((x) => x.id !== id && normPhone(x.phone) === phone)) e.push('Another driver already uses this phone number');
  if (d.licence !== undefined && typeof d.licence !== 'string') e.push('Licence must be text');
  if (d.hasApp !== undefined && typeof d.hasApp !== 'boolean') e.push('hasApp must be true or false');
  if (d.active !== undefined && typeof d.active !== 'boolean') e.push('active must be true or false');
  return e;
}
/** Removing a truck from a queue: why (shown to the loader and kept in the audit log). */
export const QUEUE_REMOVE_REASONS = ['Left the queue', 'Breakdown', 'Driver not available', 'Documents not in order', 'Sent to another loading point', 'Duplicate entry', 'Other'] as const;
/** V3-44: the place of each waiting truck = its order in the live queue of its loading point (1 = next to load). Stored
 *  positions can keep gaps after a truck loads or leaves, so every view (queue list, Truck desk board, drawer, Record
 *  loading) reads this number instead. Entries that are not waiting keep their stored position. Returns new objects. */
export function liveQueue<T extends { id: ID; loadingPointId: ID; status: string; position: number; arrivedAt: string }>(rows: T[]): T[] {
  const place = new Map<ID, number>();
  const byLp = new Map<ID, T[]>();
  for (const w of rows) if (w.status === 'Waiting') { const a = byLp.get(w.loadingPointId) ?? []; a.push(w); byLp.set(w.loadingPointId, a); }
  for (const q of byLp.values()) q.sort((a, b) => a.position - b.position || Date.parse(a.arrivedAt) - Date.parse(b.arrivedAt)).forEach((w, k) => place.set(w.id, k + 1));
  return rows.map((w) => (place.has(w.id) ? { ...w, position: place.get(w.id)! } : { ...w }));
}
/** New queue order with `entryId` moved to `position` (1-based, clamped). Returns the ids in order. */
export function reorderQueue(ids: ID[], entryId: ID, position: number): ID[] {
  const i = ids.indexOf(entryId);
  if (i < 0) return ids;
  const rest = ids.filter((x) => x !== entryId);
  const to = Math.max(0, Math.min(rest.length, Math.round(position) - 1));
  rest.splice(to, 0, entryId);
  return rest;
}

// ---- V3-46: queues take free trucks only (QO-1) ------------------------------------------------------------------------
/** Legs that keep a truck busy: loaded and not yet received (a truck waiting at the warehouse still carries the goods). */
const BUSY_LEG = (status: string) => status !== 'Acknowledged' && status !== 'Cancelled';
/** Trucks that may not join a loading queue: already waiting or assigned in a queue, or on a trip. */
export function busyTrucks(waiting: { truckId: ID; status: string }[], legs: { truckId: ID; status: string }[]): Map<ID, 'queued' | 'trip'> {
  const out = new Map<ID, 'queued' | 'trip'>();
  for (const l of legs) if (l.truckId && BUSY_LEG(l.status)) out.set(l.truckId, 'trip');
  for (const w of waiting) if (w.status === 'Waiting' || w.status === 'Assigned') out.set(w.truckId, 'queued');
  return out;
}
/** V3-88: an open goods transfer with a truck waits to load at its sending warehouse, like a truck in a loading queue:
 *  its truck counts as queued (busyTrucks, queueAddError). `except` = the transfer being changed (its own truck is free). */
export function transferWaiting(orders: { id: ID; status: string; truckId?: ID | null; fromWarehouseId: ID }[], except?: ID): { truckId: ID; status: 'Waiting'; warehouseId: ID; orderId: ID }[] {
  return orders.filter((o) => o.status === 'Open' && o.truckId && o.id !== except).map((o) => ({ truckId: o.truckId!, status: 'Waiting' as const, warehouseId: o.fromWarehouseId, orderId: o.id }));
}
/** Why a truck may not join a queue, or undefined. The server, the mock and the pickers use the same text. */
export function queueAddError(truck: { id: ID; reg: string }, waiting: { truckId: ID; status: string }[], legs: { truckId: ID; status: string }[]): string | undefined {
  const why = busyTrucks(waiting, legs).get(truck.id);
  if (why === 'queued') return `${truck.reg} is already in a waiting list`;
  if (why === 'trip') return `${truck.reg} is on a trip. It can join a queue once its goods are received`;
}

// ---- V3-46: part loads (PL-1) --------------------------------------------------------------------------------------------
/** Cases ordered but not loaded, per truck: what each loaded truck took less than its order lines (a quantity cut, a
 *  missing line; an alternative loaded instead counts as loaded). Pending trucks are not counted; only short trucks listed. */
export function notLoaded(loadings: { truckNo: number; status: string; lines: { orderedQty: number; loadedQty: number }[] }[]): { total: number; byTruck: { truckNo: number; ordered: number; loaded: number; cases: number }[] } {
  const byTruck = loadings.filter((l) => l.status === 'Loaded').map((l) => {
    const ordered = l.lines.reduce((a, x) => a + x.orderedQty, 0), loaded = l.lines.reduce((a, x) => a + x.loadedQty, 0);
    return { truckNo: l.truckNo, ordered, loaded, cases: ordered - loaded };
  }).filter((x) => x.cases > 0).sort((a, b) => a.truckNo - b.truckNo);
  return { total: byTruck.reduce((a, x) => a + x.cases, 0), byTruck };
}
/** "Truck 2 took 1,700 of 1,800 cases: 100 cases not loaded" for the planner's notice. */
export const notLoadedText = (truckNo: number, ordered: number, loaded: number) =>
  `Truck ${truckNo} took ${fmtN(loaded)} of ${fmtN(ordered)} cases: ${fmtN(ordered - loaded)} cases not loaded`;

// ---- V3-46: receiving (RC-1) ------------------------------------------------------------------------------------------
/** What stops a receipt from being sent, the same on the phone and on the web: received and damaged are whole cases,
 *  damaged not above received; a line that is short or damaged needs the reason and what happened; the signer's name. */
export function ackProblems(lines: { productId: ID; expected: number; received: number; damaged: number; reason?: string | null; remarks?: string | null }[], receiverName?: string): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (![l.received, l.damaged].every((n) => Number.isInteger(n) && n >= 0) || l.damaged > l.received) { out.push('Received and damaged are whole cases, damaged not more than received'); break; }
  }
  if (lines.some((l) => l.received > l.expected)) out.push('More received than loaded. Count again');
  if (lines.some((l) => (l.received !== l.expected || l.damaged > 0) && (!l.reason || !l.remarks?.trim()))) out.push('Pick the reason and say what happened for each line');
  if (receiverName !== undefined && !receiverName.trim()) out.push('Write your name');
  return out;
}
/** Cases that go into stock: received less damaged. */
export const goodCases = (lines: { received: number; damaged: number }[]) => lines.reduce((a, l) => a + l.received - l.damaged, 0);
/** V3-71: the office phone drivers call. Spaces, dashes and brackets are dropped; '' clears it. */
export const normOfficePhone = (v: unknown) => String(v ?? '').trim().replace(/[\s\-().]/g, '');
export function officePhoneError(v: unknown): string | undefined {
  if (v === undefined) return;
  if (typeof v !== 'string') return 'Write the phone number';
  const n = normOfficePhone(v);
  if (n && !/^\+?\d{7,15}$/.test(n)) return 'Phone number: 7 to 15 digits, + and the country code first (e.g. +254 700 000 000)';
}
/** The audit line of a Settings change (server and mock). */
export function moneySettingsSummary(b: Partial<MoneySettings>, v: MoneySettings): string {
  if (b.officePhone !== undefined) return `Office phone: ${v.officePhone || 'none'}`;
  if (b.maxTruckCases !== undefined || b.minTruckCases !== undefined) return `Cases per truck: at least ${v.minTruckCases ? fmtN(v.minTruckCases) : 'no minimum'}, at most ${v.maxTruckCases ? fmtN(v.maxTruckCases) : 'no limit'}`;
  return `Advance payments need director approval: ${v.advanceApproval ? 'on' : 'off'}`;
}
/** V3-46 (TF-1): a truck's own minimum / maximum (Master data, Trucks): only directors and the administrator change them
 *  (planners and fleet still edit the rest of the truck); empty = the default; the minimum not above the maximum.
 *  `cur` = the truck as stored. Returns the error and the status (403 or 422). */
export function truckOverrideError(input: { minCases?: unknown; maxCases?: unknown }, cur: { minCases?: number | null; maxCases?: number | null } | null, roles: readonly Role[]): { error: string; status: 403 | 422 } | undefined {
  const norm = (v: unknown) => (v === '' || v === undefined || v === null ? null : Number(v));
  const touched = (['minCases', 'maxCases'] as const).filter((k) => input[k] !== undefined && norm(input[k]) !== (cur?.[k] ?? null));
  if (!touched.length) return;
  if (!fullAccess(roles)) return { error: "Only directors and the administrator set a truck's minimum and maximum", status: 403 };
  const e = truckLimitsError(input.minCases !== undefined ? input.minCases : cur?.minCases ?? null, input.maxCases !== undefined ? input.maxCases : cur?.maxCases ?? null, true);
  if (e) return { error: e, status: 422 };
}
/** The stored value of a truck's own minimum / maximum (null = the default). */
export const truckOverride = (v: unknown, cur: number | null | undefined): number | null => (v === undefined ? cur ?? null : v === '' || v === null ? null : Math.round(Number(v)));

// ---- V3-52 (MD-4, MD-5): sizes with a unit of measure, the package label ------------------------------------------
/** Units a size can be entered and shown in, with how many ml one of them is. */
export const SIZE_UNITS: readonly SizeUnit[] = ['ml', 'cl', 'L'];
const ML_PER: Record<SizeUnit, number> = { ml: 1, cl: 10, L: 1000 }; // V3-65: units the admin adds join through registerSizeUnits
export const isSizeUnit = (u: unknown): u is SizeUnit => typeof u === 'string' && u in ML_PER;
/** 33 cl → 330, 1.5 L → 1500 (whole ml; NaN for a value that is not a number). */
export const sizeToMl = (value: number, unit: SizeUnit = 'ml') => Math.round(Number(value) * ML_PER[isSizeUnit(unit) ? unit : 'ml']);
/** 330 ml in cl → 33, 1500 ml in L → 1.5 (at most 3 decimals). */
export const sizeFromMl = (ml: number, unit: SizeUnit = 'ml') => Math.round((ml / ML_PER[isSizeUnit(unit) ? unit : 'ml']) * 1000) / 1000;
/** The unit an older record (no unit stored) is shown in: whole litres in L, everything else in ml. */
export const defaultSizeUnit = (ml: number): SizeUnit => (ml >= 1000 && ml % 1000 === 0 ? 'L' : 'ml');
/** "330 ml", "1 L", "75 cl", "1.5 L"; "-" without a size. `sizeUnit` missing → `defaultSizeUnit`. */
export function fmtSize(p: { sizeMl?: number | null; sizeUnit?: SizeUnit | null }): string {
  if (!p.sizeMl || !(p.sizeMl > 0)) return '-';
  const u = isSizeUnit(p.sizeUnit) ? p.sizeUnit : defaultSizeUnit(p.sizeMl);
  return `${sizeFromMl(p.sizeMl, u).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false })} ${u}`;
}
/** The package label built from the case: `packLabel(24, 330, 'ml')` = "24 x 330 ml" (the "x" the client's list uses). */
export const packLabel = (unitsPerCase: number, sizeMl: number, unit?: SizeUnit | null) => `${unitsPerCase} x ${fmtSize({ sizeMl, sizeUnit: unit })}`;
/** V3-57: goods never say "to confirm" (migration 0030 does the same on the database). "1 L, case size to confirm" gives "1 L"; "to confirm" gives "". */
export const cleanPack = (pack: string | null | undefined) => { const t = (pack ?? '').replace(/\s*[,\u2014\u2013-]?\s*case size to confirm\s*$/i, '').trim(); return /^to confirm$/i.test(t) ? '' : t; };

// ---- V3-65 (UM-1..3, GD-1): units of measure kept by the admin, goods deleted only when unused ------------------------
/** Makes units from Settings known to `fmtSize`, `sizeToMl` and `isSizeUnit` (called when the reference data loads).
 *  A unit deleted later stays known, so an old label still reads right. */
export function registerSizeUnits(list?: readonly { code: string; factor: number }[] | null) {
  for (const u of list ?? []) if (u?.code && u.factor > 0) ML_PER[u.code] = +u.factor;
}

// ---- V3-74: My trips on the driver's phone -----------------------------------------------------------------------------
/** The receipt on a driver's finished trip, in cases only (no prices, no photos). Several receipts on one leg add up. */
export function driverReceipt(acks: readonly Pick<Acknowledgement, 'at' | 'receiverName' | 'lines'>[]): { at: string; receiverName: string; expected: number; received: number; damaged: number } | null {
  if (!acks.length) return null;
  const last = [...acks].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const sum = (k: 'expected' | 'received' | 'damaged') => acks.reduce((s, a) => s + a.lines.reduce((x, l) => x + (Number(l[k]) || 0), 0), 0);
  return { at: last.at, receiverName: last.receiverName, expected: sum('expected'), received: sum('received'), damaged: sum('damaged') };
}
/** When a trip started: it left its first stop, else the leg's departure, else the planned arrival (not left yet). */
export const tripStartOf = (leg: Pick<Leg, 'departedAt' | 'plannedArrival' | 'passes'>) => leg.passes[0]?.departedAt ?? leg.departedAt ?? leg.plannedArrival;
/** Trips still on the go first (on the road before loaded), then the newest first. */
export function sortDriverTrips<T extends { leg: Pick<Leg, 'status' | 'departedAt' | 'plannedArrival' | 'passes'> }>(list: readonly T[]): T[] {
  const rank = (s: LegStatus) => (['Acknowledged', 'Cancelled'].includes(s) ? 2 : ['Planned', 'Loaded'].includes(s) ? 1 : 0);
  return [...list].sort((a, b) => rank(a.leg.status) - rank(b.leg.status) || Date.parse(tripStartOf(b.leg)) - Date.parse(tripStartOf(a.leg)));
}

// ---- V3-83: a sale price under the suggested price -------------------------------------------------------------------
/** True when a sale price is under the suggested price (by at least a cent). No suggested price: never under. The sale is
 *  not refused for it; the New sale form warns and asks once before saving. */
export const belowSuggested = (price: number, suggested: number | null | undefined) =>
  !!suggested && suggested > 0 && Number.isFinite(+price) && Math.round(+price * 100) < Math.round(suggested * 100);

// ---- V3-87: customer returns ---------------------------------------------------------------------------------------------
type RetSale = { lines: { productId: ID; qty: number; price: number; returned?: number }[]; paid: number };
/** Why a return can't be recorded (cases per product ≤ what is still sold on the sale), else null. */
export function returnError(s: RetSale, input: { lines?: unknown }, name: (productId: ID) => string = () => 'this product'): string | null {
  const lines = Array.isArray(input?.lines) ? (input.lines as { productId?: unknown; qty?: unknown }[]).filter((l) => Number(l?.qty) !== 0) : [];
  if (!lines.length) return 'Enter the cases returned';
  const want = new Map<ID, number>();
  for (const l of lines) {
    if (typeof l?.productId !== 'string' || !Number.isInteger(l.qty) || (l.qty as number) <= 0) return 'Each line needs a whole number of cases above zero';
    want.set(l.productId, (want.get(l.productId) ?? 0) + (l.qty as number));
  }
  for (const [pid, n] of want) {
    const left = s.lines.filter((l) => l.productId === pid).reduce((a, l) => a + l.qty, 0);
    if (!left && !s.lines.some((l) => l.productId === pid)) return 'That product was not on this sale';
    if (n > left) return `Only ${left} cases of ${name(pid)} are left on this sale`;
  }
  return null;
}
/** The sale after a return: cases taken off its lines (kept in `returned`), what came back per line at its price, its
 *  value and the money to give back (paid above the new total). */
export function applyReturn<S extends RetSale>(s: S, lines: { productId: ID; qty: number }[]) {
  const next = s.lines.map((l) => ({ ...l }));
  const back: { productId: ID; qty: number; price: number }[] = [];
  for (const r of lines) {
    let n = r.qty;
    for (const l of next) {
      if (!n) break;
      if (l.productId !== r.productId || l.qty <= 0) continue;
      const k = Math.min(n, l.qty); l.qty -= k; l.returned = (l.returned ?? 0) + k; n -= k;
      const same = back.find((b) => b.productId === l.productId && b.price === l.price); if (same) same.qty += k; else back.push({ productId: l.productId, qty: k, price: l.price });
    }
  }
  const value = Math.round(back.reduce((a, b) => a + amount(b.qty, b.price), 0) * 100) / 100;
  const total = next.reduce((a, l) => a + amount(l.qty, l.price), 0);
  const refund = Math.max(0, Math.round((s.paid - total) * 100) / 100);
  return { lines: next, returned: back, value, refund };
}
