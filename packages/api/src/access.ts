// Who may see and do what — the roles document §7 access matrix (docs/12-roles-access.md).
// Pure functions shared by the NestJS services and the in-browser mock, so both enforce the same rules.
// "Own" scopes live on the user: buyer–supplier `pairs` (plans, POs, loadings, shipments), `loadingPointIds`
// (where a loader records loadings), `warehouseIds` (what a receiver receives and stores) and optional `routeIds`.
import type { ID, Role, UserPair } from './types';

export interface Subject {
  id?: ID; roles: Role[]; entityIds?: ID[]; loadingPointIds: ID[]; warehouseIds: ID[];
  pairs?: UserPair[] | null; routeIds?: ID[] | null; driverId?: ID | null;
}
const has = (u: Pick<Subject, 'roles'>, ...roles: Role[]) => u.roles.some((r) => roles.includes(r));

/** Directors (and the unassigned admin role): every company, every record — read-only where §7 says "View". */
export const isDirector = (u: Pick<Subject, 'roles'>) => has(u, 'director', 'admin');
/** Office roles kept in code but not assigned to anyone today (docs/12): they keep their earlier company-wide reach. */
export const LEGACY_OFFICE: Role[] = ['fleet', 'operations', 'accounts', 'sales'];
/** Roles that update every trip (transport manager = `truck_planner`; the unassigned fleet / operations roles). */
export const TRIP_ROLES: Role[] = ['truck_planner', 'fleet', 'operations'];

// ---- Buyer–supplier pairs ------------------------------------------------------------------------------------
/** Kabonge works BTW–KBL, Nihna–UBL and Kivu–SBL but not Nihna–GBI. No pairs on the profile = no pair limit. */
export function seesPair(u: Pick<Subject, 'pairs'>, entityId: ID, supplierId: ID | null | undefined): boolean {
  const ps = u.pairs ?? [];
  return !ps.length || ps.some((p) => p.entityId === entityId && p.supplierId === supplierId);
}
export const pairLabel = (p: UserPair, code: (id: ID) => string) => `${code(p.entityId)}–${code(p.supplierId)}`;

// ---- Prices (A-04) --------------------------------------------------------------------------------------------
/** Loaders, receivers (and the re-export planner) and drivers see quantities and documents — never prices or payments. */
export const NO_PRICE_ROLES: Role[] = ['loader', 'receiver', 'reexport', 'driver'];
export const seesPrices = (u: Pick<Subject, 'roles'>) => u.roles.some((r) => !NO_PRICE_ROLES.includes(r));
/** An order without its prices (`pricesHidden: true`, every line's `price` removed). */
export function withoutPrices<T extends { lines: { price?: number }[] }>(o: T): T & { pricesHidden: true } {
  return { ...o, pricesHidden: true, lines: o.lines.map((l) => { const { price: _p, ...rest } = l; return rest as typeof l; }) };
}
/** A loading without the agreed transport price / currency. */
export function loadingWithoutPrice<T extends { agreedTransport?: number | null; transportCurrency?: string }>(l: T): Omit<T, 'agreedTransport' | 'transportCurrency'> {
  const { agreedTransport: _a, transportCurrency: _c, ...rest } = l; return rest;
}

// ---- Routes (A-06, optional scope) -------------------------------------------------------------------------------
export const seesRoute = (u: Pick<Subject, 'routeIds'>, routeId: ID) => !u.routeIds?.length || u.routeIds.includes(routeId);

// ---- Loading points, queues, loadings ------------------------------------------------------------------------------
/** Roles that view every loading point's queue and loadings (planners then narrow to their pairs). */
const ALL_LP_VIEW: Role[] = ['director', 'admin', 'planner', 'truck_planner', ...LEGACY_OFFICE];
/** May this user see the queue / loadings of loading point `lp`? Loaders: their own points only. */
export function seesLoadingPoint(u: Pick<Subject, 'roles' | 'loadingPointIds'>, lp: ID): boolean {
  return has(u, ...ALL_LP_VIEW) || u.loadingPointIds.includes(lp);
}
/** May record a loading (hand-over) at `lp`: loaders and the transport manager at the points on their profile
 *  (Joel/Eric KBL, Moses UBL, Testfie GBI). Directors and Kabonge only VIEW loadings (§7). */
export const canRecordLoading = (u: Pick<Subject, 'roles' | 'loadingPointIds'>, lp: ID) => has(u, 'admin') || (has(u, 'loader', 'truck_planner') && u.loadingPointIds.includes(lp)); // V3-33: the administrator anywhere
/** Change a loading queue at `lp` (add, reorder, remove): the transport manager anywhere, a planner on the loading
 *  points of their pairs (Q11 — both Testfie and Kabonge, to confirm), a loader at their own point (a truck arrives). */
export function canEditQueue(u: Pick<Subject, 'roles' | 'loadingPointIds' | 'pairs'>, lp: ID): boolean {
  if (has(u, 'truck_planner', 'fleet', 'operations')) return true;
  if (has(u, 'planner') && (!u.pairs?.length || u.pairs.some((p) => p.supplierId === lp))) return true;
  return has(u, 'loader') && u.loadingPointIds.includes(lp);
}
// ---- V3-93: warehouses are loading points for goods transfers -------------------------------------------------------
// A loading point is a supplier (PO trucks) or a warehouse (goods transfers leaving it). A loader at a warehouse has it in
// `warehouseIds` (V3-85); the warehouse's managers (receiver, reexport) load there without any setup.
type WhSubject = Pick<Subject, 'roles' | 'loadingPointIds' | 'warehouseIds'>;
/** Loads goods transfers leaving warehouse `wh`: the administrator, the warehouse's managers, the loaders of that warehouse. */
export const loadsAtWarehouse = (u: WhSubject, wh: ID) => has(u, 'admin') || (has(u, 'receiver', 'reexport', 'loader') && u.warehouseIds.includes(wh));
/** Sees the queue at warehouse `wh`: every office role that sees queues, and the people who load there. */
export const seesWarehouseQueue = (u: WhSubject, wh: ID) => has(u, ...ALL_LP_VIEW) || loadsAtWarehouse(u, wh);
/** Changes the queue at warehouse `wh` (add, reorder, remove): the transport manager and directors anywhere, and the
 *  people who load there (a truck arrives). */
export const canEditWarehouseQueue = (u: WhSubject, wh: ID) => isDirector(u) || has(u, ...TRIP_ROLES) || loadsAtWarehouse(u, wh);
/** The queue rules at any loading point: `warehouse` true when `lp` is a warehouse. */
export const seesQueueAt = (u: WhSubject, lp: ID, warehouse: boolean) => (warehouse ? seesWarehouseQueue(u, lp) : seesLoadingPoint(u, lp));
export const canEditQueueAt = (u: WhSubject & Pick<Subject, 'pairs'>, lp: ID, warehouse: boolean) => (warehouse ? canEditWarehouseQueue(u, lp) : canEditQueue(u, lp));

// ---- Purchase plans and orders --------------------------------------------------------------------------------------
export interface OrderLike { entityId: ID; supplierId: ID; lines?: { deliveredToId: ID }[] }
/** 'edit' (raise / change / issue), 'view' or null. Directors all; planners their pairs; loaders and the
 *  transport manager the orders loading at their points (no prices for loaders); receivers the orders delivering to
 *  their receiving company (`myReceivingCompanies`), only their lines, no prices. */
export function orderAccess(u: Subject, o: OrderLike, myReceivingCompanies: ID[] = []): 'edit' | 'view' | null {
  if (isDirector(u)) return 'edit';
  if (has(u, 'planner') && seesPair(u, o.entityId, o.supplierId)) return 'edit';
  if (has(u, 'fleet', 'operations', 'accounts')) return 'view';
  if (has(u, 'loader', 'truck_planner') && u.loadingPointIds.includes(o.supplierId)) return 'view';
  if (has(u, 'receiver') && (o.lines ?? []).some((l) => myReceivingCompanies.includes(l.deliveredToId))) return 'view';
  return null;
}
/** What one reader gets of an order: receivers only their own lines; prices removed for no-price roles. */
export function orderFor<T extends { entityId: ID; supplierId: ID; lines: { deliveredToId: ID; price?: number }[] }>(u: Subject, o: T, myReceivingCompanies: ID[] = []): T {
  let out = o;
  if (!isDirector(u) && has(u, 'receiver') && !has(u, 'planner', 'loader', 'truck_planner', ...LEGACY_OFFICE)) out = { ...out, lines: out.lines.filter((l) => myReceivingCompanies.includes(l.deliveredToId)) };
  return seesPrices(u) ? out : withoutPrices(out);
}
/** Period plans are per company; a pair-scoped planner sees and edits only the lines of their pairs. */
export const periodLineVisible = (u: Subject, entityId: ID, supplierId: ID) => isDirector(u) || seesPair(u, entityId, supplierId);

// ---- Shipments, trips, acknowledgement ----------------------------------------------------------------------------
export interface ShipmentLike {
  entityId: ID; warehouseId: ID; fromWarehouseId?: ID | null; legs: { driverId: ID; toId: ID; fromId: ID; routeId: ID }[];
}
/** `loadingPointId` = the supplier the goods were loaded at; `myWarehouseCps` = checkpoints of the user's warehouses. */
export function seesShipment(u: Subject, sh: ShipmentLike, ctx: { loadingPointId?: ID | null; myWarehouseCps: ID[] }): boolean {
  const routeOk = !u.routeIds?.length || sh.legs.some((l) => u.routeIds!.includes(l.routeId));
  if (isDirector(u) || has(u, ...TRIP_ROLES, 'accounts')) return routeOk;
  if (has(u, 'planner') && seesPair(u, sh.entityId, ctx.loadingPointId) && routeOk) return true;
  if (has(u, 'loader') && ctx.loadingPointId && u.loadingPointIds.includes(ctx.loadingPointId) && !sh.fromWarehouseId) return true;
  if (has(u, 'loader') && sh.fromWarehouseId && u.warehouseIds.includes(sh.fromWarehouseId)) return true; // V3-85: a transfer he loaded at his warehouse
  if (has(u, 'receiver', 'reexport', 'sales')) {
    if (u.warehouseIds.includes(sh.warehouseId)) return true;
    if (sh.fromWarehouseId && u.warehouseIds.includes(sh.fromWarehouseId)) return true; // own onward moves (re-exports)
    if (sh.legs.some((l) => ctx.myWarehouseCps.includes(l.toId))) return true;
  }
  if (has(u, 'driver') && u.driverId && sh.legs.some((l) => l.driverId === u.driverId)) return true;
  return false;
}
/** Check-ins, issues, fixes, undo and GPS on a leg: the transport manager (all trucks) or the leg's own driver. */
export const canUpdateTrip = (u: Subject, leg: { driverId: ID }) => has(u, 'admin', ...TRIP_ROLES) || (has(u, 'driver') && !!u.driverId && leg.driverId === u.driverId);
/** Dispatch (leaves the first checkpoint): also the loader at that loading point and the re-export planner at that warehouse. */
export const canDispatch = (u: Subject, leg: { driverId: ID; fromId: ID }, ctx: { myLoadingCps: ID[]; myWarehouseCps: ID[] }) =>
  canUpdateTrip(u, leg) || (has(u, 'loader', 'truck_planner') && ctx.myLoadingCps.includes(leg.fromId)) || (has(u, 'reexport', 'receiver', 'loader') && ctx.myWarehouseCps.includes(leg.fromId)); // V3-85: warehouse loaders too
/** Unload at a transfer point (split a leg): truck follow-up only. */
export const canSplitLeg = (u: Subject) => has(u, ...TRIP_ROLES);
/** V3-66: change a shipment's truck, driver or route (reroute): truck follow-up, directors and the administrator. */
export const canEditShipment = (u: Subject) => isDirector(u) || has(u, ...TRIP_ROLES);
/** Send goods on from a warehouse (a new shipment): truck follow-up, or the re-export planner from their own warehouse. */
export const canSendOn = (u: Subject, fromWarehouseId: ID) => has(u, ...TRIP_ROLES) || (has(u, 'reexport') && u.warehouseIds.includes(fromWarehouseId));
/** Acknowledge a delivery: the receiver of that warehouse; V3-46 (RC-1): directors and the administrator anywhere (they
 *  receive on a computer when the warehouse manager cannot). The planner views. */
export const canAcknowledge = (u: Subject, leg: { toId: ID }, myWarehouseCps: ID[]) => isDirector(u) || (has(u, 'receiver') && myWarehouseCps.includes(leg.toId));

// ---- Who is told (V3-46) -------------------------------------------------------------------------------------------
type Person = { id: ID; roles: Role[]; active?: boolean; pairs?: UserPair[] | null; warehouseIds?: ID[]; entityIds?: ID[] };
/** RC-2, RC-3, PL-1: the active purchase planners who cover this company and supplier (a planner without pairs covers
 *  every pair of their companies). */
export const pairPlanners = <U extends Person>(users: U[], entityId: ID, supplierId: ID | null | undefined): U[] =>
  users.filter((u) => u.active !== false && has(u, 'planner') && (!u.entityIds?.length || u.entityIds.includes(entityId)) && !!supplierId && seesPair(u, entityId, supplierId));
/** RC-3: the active warehouse managers of a warehouse. */
export const warehouseManagers = <U extends Person>(users: U[], warehouseId: ID): U[] =>
  users.filter((u) => u.active !== false && has(u, 'receiver') && (u.warehouseIds ?? []).includes(warehouseId));
/** RC-2: who hears about goods received short or damaged: directors and the office roles by role; by name the planner of
 *  that pair (to order again) and every transport manager (they deal with the transporter). */
export function discrepancyRecipients<U extends Person>(users: U[], entityId: ID, supplierId: ID | null | undefined) {
  const named = [...pairPlanners(users, entityId, supplierId), ...users.filter((u) => u.active !== false && has(u, 'truck_planner') && !isDirector(u))];
  return { roles: ['director', 'operations', 'accounts'] as Role[], userIds: [...new Set(named.map((u) => u.id))] };
}

// ---- Stock, sales, money ------------------------------------------------------------------------------------------
/** Warehouse stock: directors; receivers their own warehouses (the unassigned accounts / sales roles as before). */
/** V3-86: the landing cost and suggested price on a stock row: anyone who sees prices, and warehouse managers on their own warehouses. */
export const seesStockLanding = (u: Subject, wh: ID) => seesPrices(u) || (has(u, 'receiver') && u.warehouseIds.includes(wh));
export const seesWarehouseStock = (u: Subject, wh: ID) => isDirector(u) || has(u, 'accounts', 'fleet', 'operations') || (has(u, 'receiver', 'sales') && u.warehouseIds.includes(wh)) || (has(u, 'sales') && !u.warehouseIds.length);
/** Record a sale: directors (sales, selling prices and trip financials are directors-only, §7); the unassigned sales/accounts roles. */
export const canSell = (u: Subject, wh: ID) => (has(u, 'receiver') && u.warehouseIds.includes(wh)) || isDirector(u) || has(u, 'accounts') || (has(u, 'sales') && (!u.warehouseIds.length || u.warehouseIds.includes(wh)));
/** Record payments of trip costs (transport): directors, the transport manager (V3-80, 17 Dec) and the unassigned
 *  accounts role, in their own companies. Approving one above the limit stays with the directors ('finance.approve'). */
export const canRecordPayment = (u: Subject) => has(u, 'director', 'admin', 'accounts', 'truck_planner');
