// Operational schema. Aggregates mirror packages/api/src/types.ts; nested value objects (plan lines, leg passes,
// issues) are JSONB so the shared rules in @btw/api/rules run on them unchanged. Every scoped record carries its
// entity / loading point / warehouse / receiving company for UA-02 filtering.
import { sql } from 'drizzle-orm';
import {
  bigserial, boolean, customType, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  AckLine, ApprovalEvent, PeriodPlanLine, UserPair, CheckpointPass, DocumentRef, LoadingLine, PlanLine, PoLineChange, PoConfirmation, PurchaseOrder, PoRevisionChange, RouteStop, SaleLine, TruckIssue,
} from '@btw/api/types';

/** PostGIS geography(Point, 4326). Written with sql`ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography`. */
export const geography = customType<{ data: string }>({ dataType: () => 'geography(Point, 4326)' });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });
const now = () => sql`now()`;

// ---- Master data -----------------------------------------------------------
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  name: text('name').notNull(),
  phone: text('phone').notNull().unique(),
  email: text('email'),
  passwordHash: text('password_hash'),
  pinHash: text('pin_hash'),
  roles: text('roles').array().notNull(),
  entityIds: text('entity_ids').array().notNull().default(sql`'{}'`),
  loadingPointIds: text('loading_point_ids').array().notNull().default(sql`'{}'`),
  warehouseIds: text('warehouse_ids').array().notNull().default(sql`'{}'`),
  /** docs/12: buyer–supplier pairs this user works on (empty = no pair limit) and optional route scope (empty = all). */
  pairs: jsonb('pairs').$type<UserPair[]>().notNull().default(sql`'[]'`),
  routeIds: text('route_ids').array().notNull().default(sql`'{}'`),
  driverId: text('driver_id'),
  active: boolean('active').notNull().default(true),
  tokenVersion: integer('token_version').notNull().default(0),
  createdAt: ts('created_at').notNull().default(now()),
  /** docs/12 A-08: last successful sign-in. */
  lastLoginAt: ts('last_login_at'),
  /** V3-12: money notifications by email / SMS (in-app is always on); off until the person turns them on. */
  notifyEmail: boolean('notify_email').notNull().default(false),
  notifySms: boolean('notify_sms').notNull().default(false),
});

/** The three sibling companies (tenants). Legal/contact fields are the source for letterheads; brand assets live in
 *  packages/ui/src/assets/brand/entities/<logoKey>/. Placeholders read "… — to confirm". */
export const entities = pgTable('entities', {
  id: text('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), shortName: text('short_name').notNull().default(''),
  poPrefix: text('po_prefix').notNull(), address: text('address').array().notNull().default(sql`'{}'`), phones: text('phones').array().notNull().default(sql`'{}'`),
  email: text('email').notNull().default(''), website: text('website'), tagline: text('tagline').notNull().default(''), footerLine: text('footer_line').notNull().default(''),
  colors: jsonb('colors').$type<{ primary: string; accent: string; ink: string }>().notNull().default(sql`'{"primary":"#062953","accent":"#FE7514","ink":"#0B1B33"}'`),
  logoKey: text('logo_key').notNull().default('btw'), kraPin: text('kra_pin').notNull().default('to confirm'), registrationNo: text('registration_no').notNull().default('to confirm'),
  registeredOffice: text('registered_office').notNull().default('to confirm'), reportingCurrency: text('reporting_currency').notNull().default('USD'),
  letterhead: jsonb('letterhead').$type<{ header: string; footer: string; watermark?: string }>().notNull().default(sql`'{"header":"","footer":""}'`),
  /** docs/12 A-05: deactivated companies are kept for history. */
  active: boolean('active').notNull().default(true),
  /** FX-7: the company's own logo, a small data URL. */
  logo: text('logo'),
});
/** Director-approved exchange rates: units of `currency` per 1 USD. avg → P&L, closing → stock/balances. */
export const fxRates = pgTable('fx_rates', {
  currency: text('currency').notNull(), month: text('month').notNull(), avg: doublePrecision('avg').notNull(), closing: doublePrecision('closing').notNull(),
  byUserId: text('by_user_id'), at: ts('at').notNull().default(now()),
}, (t) => [primaryKey({ columns: [t.currency, t.month] })]);
export const receivingCompanies = pgTable('receiving_companies', { id: text('id').primaryKey(), name: text('name').notNull(), countries: text('countries').array().notNull(), active: boolean('active').notNull().default(true) });
export const warehouses = pgTable('warehouses', { id: text('id').primaryKey(), name: text('name').notNull(), receivingCompanyId: text('receiving_company_id').notNull(), checkpointId: text('checkpoint_id').notNull(), country: text('country').notNull().default(''), town: text('town').notNull().default(''), active: boolean('active').notNull().default(true) });
export const suppliers = pgTable('suppliers', { id: text('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), city: text('city').notNull(), country: text('country').notNull(), checkpointId: text('checkpoint_id').notNull(), email: text('email').notNull(), /** V3-51: every address, main first (email = the first) */ emails: text('emails').array().notNull().default(sql`'{}'`), active: boolean('active').notNull().default(true) });
export const products = pgTable('products', { id: text('id').primaryKey(), sku: text('sku').notNull().unique(), brand: text('brand').notNull(), pack: text('pack').notNull(), unitsPerCase: integer('units_per_case').notNull(), sizeMl: integer('size_ml').notNull(), /** V3-52 (MD-5) ml | cl | L */ sizeUnit: text('size_unit').notNull().default('ml'), /* V3-65: a code from size_units */ supplierId: text('supplier_id').notNull(),
  category: text('category'), packConfirmed: boolean('pack_confirmed').notNull().default(true), sheetNo: integer('sheet_no'), active: boolean('active').notNull().default(true) });
export const priceList = pgTable('price_list', {
  productId: text('product_id').notNull(), supplierId: text('supplier_id').notNull(), price: doublePrecision('price').notNull(), currency: text('currency').notNull(), from: text('from').notNull(), note: text('note'),
}, (t) => [primaryKey({ columns: [t.productId, t.supplierId, t.from] })]);
/** Transport providers (docs/10): kind = company | sacco | individual | market; inactive = kept for history. */
export const providers = pgTable('providers', { id: text('id').primaryKey(), name: text('name').notNull(), regular: boolean('regular').notNull(), phone: text('phone').notNull().default(''),
  kind: text('kind').notNull().default('company'), contactName: text('contact_name').notNull().default(''), email: text('email').notNull().default(''), notes: text('notes').notNull().default(''),
  active: boolean('active').notNull().default(true) });
export const trucks = pgTable('trucks', { id: text('id').primaryKey(), providerId: text('provider_id').notNull(), reg: text('reg').notNull().unique(), trailer: text('trailer').notNull(), capacityCases: integer('capacity_cases').notNull(), defaultDriverId: text('default_driver_id'),
  fleetNo: integer('fleet_no'), note: text('note'),
  active: boolean('active').notNull().default(true), documents: jsonb('documents').$type<DocumentRef[]>().notNull().default(sql`'[]'`),
  /** V3-46 (TF-1): this truck's own minimum / maximum cases; null = the defaults in Settings */
  minCases: integer('min_cases'), maxCases: integer('max_cases') });
export const drivers = pgTable('drivers', { id: text('id').primaryKey(), name: text('name').notNull(), phone: text('phone').notNull(), licence: text('licence').notNull().default(''), providerId: text('provider_id').notNull(), hasApp: boolean('has_app').notNull().default(false),
  localPhone: text('local_phone'), phoneNote: text('phone_note'), active: boolean('active').notNull().default(true) });

export const checkpoints = pgTable('checkpoints', {
  id: text('id').primaryKey(), name: text('name').notNull(), kind: text('kind').notNull(), country: text('country').notNull(),
  // V3-51: a checkpoint may have no pin yet (no geofence; marked by check-in, SMS or the office)
  lat: doublePrecision('lat'), lng: doublePrecision('lng'), radiusM: integer('radius_m').notNull(),
  code: text('code').notNull(), aliases: text('aliases').array().notNull().default(sql`'{}'`),
  geog: geography('geog'),
}, (t) => [index('checkpoints_geog_idx').using('gist', t.geog)]);
export const routes = pgTable('routes', { id: text('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), distanceKm: integer('distance_km').notNull(), stops: jsonb('stops').$type<RouteStop[]>().notNull() });

// ---- Planning & purchase orders ---------------------------------------------
export const plans = pgTable('plans', {
  id: text('id').primaryKey(), ref: text('ref').notNull().unique(), title: text('title').notNull().default(''),
  entityId: text('entity_id').notNull(), supplierId: text('supplier_id').notNull(), currency: text('currency').notNull(),
  date: text('date').notNull(), requiredBy: text('required_by').notNull(), status: text('status').notNull(), version: integer('version').notNull(),
  lines: jsonb('lines').$type<PlanLine[]>().notNull(), history: jsonb('history').$type<ApprovalEvent[]>().notNull(),
  createdById: text('created_by_id').notNull(), poId: text('po_id'), updatedAt: ts('updated_at').notNull().default(now()),
  /** PO revision copies (made at loading): base plan, revision number; supersededById = the copy that replaced this one. */
  revisionOf: text('revision_of'), revision: integer('revision'), supersededById: text('superseded_by_id'),
}, (t) => [index('plans_entity_idx').on(t.entityId, t.status)]);
/** PL-04: every approved version is kept; amendments create the next one. */
export const planVersions = pgTable('plan_versions', {
  planId: text('plan_id').notNull(), version: integer('version').notNull(), snapshot: jsonb('snapshot').notNull(), reason: text('reason'),
  byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [primaryKey({ columns: [t.planId, t.version] })]);
/** §8.3 PL-06..12: period plans (a month, quarter, half, year or custom range) per company; lines carry an optional monthly split.
 *  Status 'Active' | 'Replaced' (suggestions, no approval); Active plans of a company never overlap. */
export const periodPlans = pgTable('period_plans', {
  id: text('id').primaryKey(), ref: text('ref').notNull().unique(), entityId: text('entity_id').notNull(), title: text('title').notNull().default(''),
  periodKind: text('period_kind').notNull(), from: text('from').notNull(), to: text('to').notNull(), status: text('status').notNull(), version: integer('version').notNull(),
  lines: jsonb('lines').$type<PeriodPlanLine[]>().notNull(), history: jsonb('history').$type<ApprovalEvent[]>().notNull(),
  createdById: text('created_by_id').notNull(), copiedFromId: text('copied_from_id'), amendReason: text('amend_reason'), updatedAt: ts('updated_at').notNull().default(now()),
  replacedById: text('replaced_by_id'),
}, (t) => [index('period_plans_entity_idx').on(t.entityId, t.status, t.from)]);
/** Every saved version of a period plan (edit history). */
export const periodPlanVersions = pgTable('period_plan_versions', {
  planId: text('plan_id').notNull(), version: integer('version').notNull(), snapshot: jsonb('snapshot').notNull(), reason: text('reason'),
  byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [primaryKey({ columns: [t.planId, t.version] })]);
export const pos = pgTable('pos', {
  id: text('id').primaryKey(), ref: text('ref').notNull(), planId: text('plan_id').notNull(), entityId: text('entity_id').notNull(), supplierId: text('supplier_id').notNull(),
  currency: text('currency').notNull(), date: text('date').notNull(), title: text('title').notNull(), instruction: text('instruction').notNull(), version: integer('version').notNull(),
  sentAt: ts('sent_at'), approvedById: text('approved_by_id').notNull(), approvedAt: ts('approved_at').notNull(), signature: text('signature'),
  /** 'director' | 'issued' (approvals off) | 'revision' (made at loading) */
  approval: text('approval').notNull().default('director'),
  /** Revisions: base PO, number (…-rev001), changes ordered → loaded, why; written by the system for the loader. */
  revisionOf: text('revision_of'), revision: integer('revision'), changes: jsonb('changes').$type<PoRevisionChange[]>(), revisionReason: text('revision_reason'),
  createdBy: text('created_by'), onBehalfOfId: text('on_behalf_of_id'), supersededById: text('superseded_by_id'),
  /** docs/09 §4: 'Issued' | 'Awaiting approval' | 'Deleted' (soft delete: who, when, why). */
  status: text('status').notNull().default('Issued'), deletedAt: ts('deleted_at'), deletedById: text('deleted_by_id'), deleteReason: text('delete_reason'),
  /** Revisions: 'updated' (office) | 'revised at loading'; per-line before → after. */
  revisionKind: text('revision_kind'), lineChanges: jsonb('line_changes').$type<PoLineChange[]>(),
  /** V3-23, on the original order (older orders: false, they load as before). */
  steps: boolean('steps').notNull().default(false), confirmed: jsonb('confirmed').$type<PoConfirmation | null>(), loadOverride: jsonb('load_override').$type<PurchaseOrder['loadOverride']>(),
}, (t) => [index('pos_entity_idx').on(t.entityId), index('pos_revision_idx').on(t.revisionOf)]);
/** docs/09 §4: immutable snapshot of every PO version — the original (revision 0) and each revision (office update or
 *  loading), with its lines and per-line changes. Insert-only. */
export const poVersions = pgTable('po_versions', {
  poId: text('po_id').primaryKey(), basePoId: text('base_po_id').notNull(), planId: text('plan_id').notNull(), entityId: text('entity_id').notNull(),
  ref: text('ref').notNull(), revision: integer('revision').notNull(), kind: text('kind').notNull(),
  title: text('title').notNull(), instruction: text('instruction').notNull(), requiredBy: text('required_by').notNull(), currency: text('currency').notNull(),
  lines: jsonb('lines').$type<PlanLine[]>().notNull(), lineChanges: jsonb('line_changes').$type<PoLineChange[]>().notNull(),
  reason: text('reason'), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [uniqueIndex('po_versions_base_rev_idx').on(t.basePoId, t.revision)]);

// ---- Loading, shipments, tracking --------------------------------------------
export const waitingEntries = pgTable('waiting_entries', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), loadingPointId: text('loading_point_id').notNull(), truckId: text('truck_id').notNull(), driverId: text('driver_id').notNull(),
  arrivedAt: ts('arrived_at').notNull(), position: integer('position').notNull(), status: text('status').notNull(),
}, (t) => [index('waiting_entity_idx').on(t.entityId, t.loadingPointId)]);
export const loadings = pgTable('loadings', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), poId: text('po_id').notNull(), truckNo: integer('truck_no').notNull(), truckId: text('truck_id').notNull().default(''), driverId: text('driver_id').notNull().default(''),
  loadingPointId: text('loading_point_id').notNull(), loadedAt: ts('loaded_at'), lines: jsonb('lines').$type<LoadingLine[]>().notNull(),
  /** docs/12 A-04: recorded after loading by the transport manager; null = not recorded yet. */
  agreedTransport: doublePrecision('agreed_transport'), transportCurrency: text('transport_currency').notNull().default('USD'),
  documents: jsonb('documents').$type<DocumentRef[]>().notNull().default(sql`'[]'`), status: text('status').notNull(),
}, (t) => [index('loadings_entity_idx').on(t.entityId, t.loadingPointId)]);
export const shipments = pgTable('shipments', {
  id: text('id').primaryKey(), ref: text('ref').notNull().unique(), poId: text('po_id').notNull(), truckNo: integer('truck_no').notNull(),
  receivingCompanyId: text('receiving_company_id').notNull(), warehouseId: text('warehouse_id').notNull(), status: text('status').notNull(),
  entityId: text('entity_id').notNull(), loadingPointId: text('loading_point_id').notNull(), createdAt: ts('created_at').notNull().default(now()),
  parentShipmentId: text('parent_shipment_id'), originShipmentId: text('origin_shipment_id'), fromWarehouseId: text('from_warehouse_id'), plannedWarehouseId: text('planned_warehouse_id'),
  /** FX-4: goods received note number. */
  grn: text('grn'),
  /** V3-75: a transfer between warehouses: the sending warehouse's landing per case per product when it was loaded (USD). */
  transferBase: jsonb('transfer_base').$type<Record<string, number>>(),
}, (t) => [index('shipments_entity_idx').on(t.entityId, t.createdAt)]);
export const legs = pgTable('legs', {
  id: text('id').primaryKey(), shipmentId: text('shipment_id').notNull(), seq: integer('seq').notNull(), routeId: text('route_id').notNull(),
  fromId: text('from_id').notNull(), toId: text('to_id').notNull(), truckId: text('truck_id').notNull(), driverId: text('driver_id').notNull(),
  status: text('status').notNull(), departedAt: ts('departed_at'), plannedArrival: ts('planned_arrival').notNull(),
  passes: jsonb('passes').$type<CheckpointPass[]>().notNull(), lastPing: jsonb('last_ping').$type<{ lat: number; lng: number; at: string } | null>(),
  lines: jsonb('lines').$type<{ productId: string; loadedQty: number }[]>().notNull(), ackId: text('ack_id'),
  issues: jsonb('issues').$type<TruckIssue[]>().notNull().default(sql`'[]'`),
  /** V3-70: marked "No extra costs" (counts as trip costs entered; a cost line undoes it). */
  noExtraCosts: boolean('no_extra_costs').notNull().default(false),
}, (t) => [index('legs_shipment_idx').on(t.shipmentId), index('legs_driver_idx').on(t.driverId), index('legs_to_idx').on(t.toId), index('legs_truck_idx').on(t.truckId)]); // PF-11: truck desk, GPS by truck
export const acks = pgTable('acks', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), legId: text('leg_id').notNull(), shipmentId: text('shipment_id').notNull(), warehouseId: text('warehouse_id').notNull(),
  receiverName: text('receiver_name').notNull(), at: ts('at').notNull(), lines: jsonb('lines').$type<AckLine[]>().notNull(), signature: text('signature'),
  photos: jsonb('photos').$type<DocumentRef[]>().notNull().default(sql`'[]'`), hasDiscrepancy: boolean('has_discrepancy').notNull(), byUserId: text('by_user_id'),
}, (t) => [index('acks_entity_idx').on(t.entityId, t.at)]);
export const positions = pgTable('positions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), legId: text('leg_id'), truckId: text('truck_id').notNull(),
  lat: doublePrecision('lat').notNull(), lng: doublePrecision('lng').notNull(), geog: geography('geog').notNull(), at: ts('at').notNull(),
  source: text('source').notNull(), accuracyM: doublePrecision('accuracy_m'), speedKmh: doublePrecision('speed_kmh'),
}, (t) => [index('positions_leg_idx').on(t.legId, t.at)]);

// ---- Inventory, sales, finance -------------------------------------------------
export const stockMoves = pgTable('stock_moves', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), entityId: text('entity_id').notNull(), warehouseId: text('warehouse_id').notNull(), productId: text('product_id').notNull(),
  kind: text('kind').notNull(), qty: integer('qty').notNull(), at: ts('at').notNull(), ref: text('ref').notNull(),
  /** docs/14 B-02: why (count difference, damaged write-off, moved out, found), a note and who recorded it. */
  reason: text('reason'), note: text('note'), byUserId: text('by_user_id'),
}, (t) => [index('stock_moves_wp_idx').on(t.warehouseId, t.productId, t.at), index('stock_moves_entity_idx').on(t.entityId, t.warehouseId, t.productId)]);
export const sales = pgTable('sales', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), ref: text('ref').notNull(), at: ts('at').notNull(), warehouseId: text('warehouse_id').notNull(), customer: text('customer').notNull(),
  salespersonId: text('salesperson_id').notNull(), kind: text('kind').notNull(), lines: jsonb('lines').$type<SaleLine[]>().notNull(),
  currency: text('currency').notNull(), paid: doublePrecision('paid').notNull(), status: text('status').notNull(),
  /** Buyer is a sibling company: eliminated from group totals. */
  counterpartyEntityId: text('counterparty_entity_id'),
  /** V3-12: the client record and its credit days when the sale was made (the overdue rule uses these). */
  clientId: text('client_id'), termsDays: integer('terms_days').notNull().default(14),
}, (t) => [index('sales_wh_at_idx').on(t.warehouseId, t.at), index('sales_entity_idx').on(t.entityId, t.at), index('sales_client_idx').on(t.clientId)]);
/** V3-12 step 4: warehouse cash: cash at start (per receiving company, warehouseId null; or a warehouse's part) and cash
 *  sent from a warehouse to the company account (with the bank slip). */
/** V3-22: bank accounts cash is sent to (Settings & alerts); turned off, never deleted. */
export const bankAccounts = pgTable('bank_accounts', {
  id: text('id').primaryKey(), companyId: text('company_id').notNull(), bank: text('bank').notNull(), branch: text('branch'), accountName: text('account_name').notNull(), number: text('number').notNull(),
  currency: text('currency').notNull(), active: boolean('active').notNull().default(true), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
});
/** V3-24: driver papers (file kept in the file store; opened through a short signed link). */
export const driverPapers = pgTable('driver_papers', {
  id: text('id').primaryKey(), driverId: text('driver_id').notNull(), kind: text('kind').notNull(), number: text('number'), fileId: text('file_id').notNull(), fileName: text('file_name').notNull(),
  expires: text('expires'), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [index('driver_papers_driver_idx').on(t.driverId)]);
export const cashEntries = pgTable('cash_entries', {
  id: text('id').primaryKey(), kind: text('kind').notNull(), receivingCompanyId: text('receiving_company_id').notNull(), warehouseId: text('warehouse_id'),
  amount: doublePrecision('amount').notNull(), currency: text('currency').notNull(), fxRate: doublePrecision('fx_rate').notNull().default(1), amountUsd: doublePrecision('amount_usd').notNull(),
  date: text('date').notNull(), reference: text('reference'), note: text('note'), slip: jsonb('slip').$type<DocumentRef | null>(), bankAccountId: text('bank_account_id'), bankAccount: text('bank_account'),
  byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [index('cash_entries_rc_idx').on(t.receivingCompanyId, t.kind), index('cash_entries_wh_idx').on(t.warehouseId, t.date)]);
/** V3-12 step 3: supplier money on the purchase order (base PO of the chain): pro-forma, advance, credit note, use of held money. */
export const supplierEntries = pgTable('supplier_entries', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), supplierId: text('supplier_id').notNull(), poId: text('po_id'), poRef: text('po_ref'),
  kind: text('kind').notNull(), amount: doublePrecision('amount').notNull(), currency: text('currency').notNull(), fxRate: doublePrecision('fx_rate').notNull().default(1), amountUsd: doublePrecision('amount_usd').notNull(),
  date: text('date').notNull(), reference: text('reference'), note: text('note'), document: jsonb('document').$type<DocumentRef | null>(),
  status: text('status').notNull(), linkedId: text('linked_id'), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
  decidedById: text('decided_by_id'), decidedAt: ts('decided_at'), /** V3-64: the bank of a bank credit or its settlement */ bank: text('bank'),
  /** V3-91: bank credit: the day the bank must be repaid (YYYY-MM-DD) */ repayBy: text('repay_by'),
}, (t) => [index('supplier_entries_pair_idx').on(t.entityId, t.supplierId), index('supplier_entries_po_idx').on(t.poId)]);
/** V3-12 step 2: money received from a client against a sale; `sales.paid` = the sum of its payments. */
export const clientPayments = pgTable('client_payments', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), saleId: text('sale_id').notNull(), clientId: text('client_id'), warehouseId: text('warehouse_id').notNull(),
  amount: doublePrecision('amount').notNull(), currency: text('currency').notNull(), fxRate: doublePrecision('fx_rate').notNull().default(1), amountUsd: doublePrecision('amount_usd').notNull(),
  at: ts('at').notNull(), method: text('method'), reference: text('reference'), byUserId: text('by_user_id'), createdAt: ts('created_at').notNull().default(now()),
}, (t) => [index('client_payments_sale_idx').on(t.saleId), index('client_payments_entity_at_idx').on(t.entityId, t.at)]);
/** V3-12: clients of a company, picked (or created) on the sale; credit days per client (default 14). */
export const clients = pgTable('clients', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), name: text('name').notNull(), nameKey: text('name_key').notNull(),
  phone: text('phone'), warehouseId: text('warehouse_id'), termsDays: integer('terms_days').notNull().default(14),
  active: boolean('active').notNull().default(true), createdAt: ts('created_at').notNull().default(now()), byUserId: text('by_user_id'),
}, (t) => [uniqueIndex('clients_entity_name_idx').on(t.entityId, t.nameKey)]);
export const tripCosts = pgTable('trip_costs', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), shipmentId: text('shipment_id').notNull(), legId: text('leg_id'), kind: text('kind').notNull(),
  amount: doublePrecision('amount').notNull(), currency: text('currency').notNull(), docRef: text('doc_ref'),
  /** Approved month-average rate at entry (units per USD) and the USD amount reports use. */
  fxRate: doublePrecision('fx_rate').notNull().default(1), amountUsd: doublePrecision('amount_usd'),
  /** FX-4: a line of the cost sheet (amount = qty × unit_price). */
  item: text('item'), qty: doublePrecision('qty'), unitPrice: doublePrecision('unit_price'),
  /** V3-67: the product this cost is for; null = common to the truck. */
  productId: text('product_id'),
}, (t) => [index('trip_costs_entity_idx').on(t.entityId, t.shipmentId)]);
export const tripPayments = pgTable('trip_payments', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), shipmentId: text('shipment_id').notNull(), costId: text('cost_id').notNull(), amount: doublePrecision('amount').notNull(),
  at: ts('at').notNull(), reference: text('reference').notNull(), approvedById: text('approved_by_id'), status: text('status').notNull(), receiptFileId: text('receipt_file_id'),
  fxRate: doublePrecision('fx_rate').notNull().default(1), amountUsd: doublePrecision('amount_usd'),
  /** V3-22 (older rows: null) */ kind: text('kind'), method: text('method'), paidOn: text('paid_on'), clearedOn: text('cleared_on'),
}, (t) => [index('trip_payments_entity_idx').on(t.entityId, t.shipmentId)]);

/** V3-70: missing (short) cases of a receipt charged to the transport provider of the trip (USD at the landing cost per
 *  case); lowers what is owed for the trip, not a trip cost. One per receipt (ack_id unique). */
export const transportDeductions = pgTable('transport_deductions', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), shipmentId: text('shipment_id').notNull(), ackId: text('ack_id').notNull(), providerId: text('provider_id'),
  cases: integer('cases').notNull(), amountUsd: doublePrecision('amount_usd').notNull(), note: text('note').notNull(), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [index('transport_deductions_shipment_idx').on(t.shipmentId), uniqueIndex('transport_deductions_ack_uq').on(t.ackId)]);

// ---- Warehouse money and data (docs/14, workstream B) ------------------------------------------------
/** B-01: expenses of a warehouse (its receiving company); USD at the approved month-average rate for landed cost v2. */
export const warehouseExpenses = pgTable('warehouse_expenses', {
  id: text('id').primaryKey(), warehouseId: text('warehouse_id').notNull(), receivingCompanyId: text('receiving_company_id').notNull(),
  date: text('date').notNull(), category: text('category').notNull(), amount: doublePrecision('amount').notNull(), currency: text('currency').notNull(),
  fxRate: doublePrecision('fx_rate').notNull().default(1), amountUsd: doublePrecision('amount_usd').notNull(),
  reference: text('reference'), note: text('note'), detail: text('detail'), receipt: jsonb('receipt').$type<DocumentRef | null>(), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
  /** V3-68: amount is before tax; amount_usd is the total with tax. ack_id: the receipt behind a Damaged goods expense (one per receipt) */
  taxRate: doublePrecision('tax_rate').notNull().default(0), taxAmount: doublePrecision('tax_amount').notNull().default(0), ackId: text('ack_id'),
}, (t) => [index('warehouse_expenses_wh_idx').on(t.warehouseId, t.date), uniqueIndex('warehouse_expenses_ack_uq').on(t.ackId)]);
// ---- V3-87: the stock card (client sheet) ----------------------------------------------------------------------------
/** A month closed for a warehouse (closing a month closes the months before it): entries dated in it are refused. */
export const stockMonthCloses = pgTable('stock_month_closes', {
  warehouseId: text('warehouse_id').notNull(), month: text('month').notNull(), byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
}, (t) => [primaryKey({ columns: [t.warehouseId, t.month] })]);
/** Ending balance of a closed month per company × warehouse × product: the next month's beginning balance. */
export const stockMonthBalances = pgTable('stock_month_balances', {
  entityId: text('entity_id').notNull(), warehouseId: text('warehouse_id').notNull(), productId: text('product_id').notNull(), month: text('month').notNull(),
  qty: integer('qty').notNull(), avg: doublePrecision('avg').notNull(), value: doublePrecision('value').notNull(),
}, (t) => [primaryKey({ columns: [t.entityId, t.warehouseId, t.productId, t.month] }), index('stock_month_balances_wh_idx').on(t.warehouseId, t.month)]);
/** A customer return against a sale: the cases come back into stock (stock move 'returned', ref = the sale). */
export const saleReturns = pgTable('sale_returns', {
  id: text('id').primaryKey(), ref: text('ref').notNull(), entityId: text('entity_id').notNull(), saleId: text('sale_id').notNull(), warehouseId: text('warehouse_id').notNull(),
  clientId: text('client_id'), at: ts('at').notNull(), lines: jsonb('lines').$type<{ productId: string; qty: number; price: number }[]>().notNull(),
  value: doublePrecision('value').notNull(), currency: text('currency').notNull(), refund: doublePrecision('refund').notNull().default(0), note: text('note'), byUserId: text('by_user_id').notNull(),
}, (t) => [index('sale_returns_sale_idx').on(t.saleId), index('sale_returns_wh_idx').on(t.warehouseId, t.at)]);
/** B-05: selling price per product, per warehouse (null = company-wide default), effective from a date (history kept). */
export const sellingPrices = pgTable('selling_prices', {
  id: text('id').primaryKey(), entityId: text('entity_id').notNull(), productId: text('product_id').notNull(), warehouseId: text('warehouse_id'),
  price: doublePrecision('price').notNull(), currency: text('currency').notNull().default('USD'), from: text('from').notNull(), note: text('note'),
  byUserId: text('by_user_id').notNull(), at: ts('at').notNull().default(now()),
  /** V3-75: set when this transfer was received (the receiving warehouse manager). */
  shipmentId: text('shipment_id'),
}, (t) => [index('selling_prices_idx').on(t.entityId, t.productId, t.from)]);
/** B-03: re-export orders (Asie, Rwanda → Juba). Loading creates a shipment with the same ref. */
export const reexportOrders = pgTable('reexport_orders', {
  id: text('id').primaryKey(), ref: text('ref').notNull().unique(), entityId: text('entity_id').notNull(), fromWarehouseId: text('from_warehouse_id').notNull(), toWarehouseId: text('to_warehouse_id').notNull(),
  routeId: text('route_id').notNull(), lines: jsonb('lines').$type<{ productId: string; qty: number; loadedQty?: number; price?: number | null; priceById?: string | null }[]>().notNull(), status: text('status').notNull(),
  truckId: text('truck_id'), driverId: text('driver_id'), shipmentId: text('shipment_id'), note: text('note'),
  createdById: text('created_by_id').notNull(), createdAt: ts('created_at').notNull().default(now()), loadedById: text('loaded_by_id'), loadedAt: ts('loaded_at'), deliveredAt: ts('delivered_at'),
  followUpById: text('follow_up_by_id'),
}, (t) => [index('reexport_orders_from_idx').on(t.fromWarehouseId, t.status)]);

// ---- Platform ---------------------------------------------------------------------
export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(), at: ts('at').notNull(), title: text('title').notNull(), body: text('body').notNull(), link: text('link'),
  forRoles: text('for_roles').array().notNull(),
  /** Set for personal notifications (e.g. "trip assigned" to one driver); forRoles is then empty. */
  forUserId: text('for_user_id'),
  /** Company the notification is about (null = everyone in scope, e.g. system notices). */
  entityId: text('entity_id'),
}, (t) => [index('notifications_entity_idx').on(t.entityId, t.at)]);
export const notificationReads = pgTable('notification_reads', { notificationId: text('notification_id').notNull(), userId: text('user_id').notNull() }, (t) => [primaryKey({ columns: [t.notificationId, t.userId] })]);
export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), at: ts('at').notNull().default(now()), userId: text('user_id'), channel: text('channel').notNull(),
  method: text('method').notNull(), path: text('path').notNull(), status: integer('status').notNull(), detail: jsonb('detail'),
  /** Active company of the request (null = Group / not company-specific). */
  entityId: text('entity_id'),
  /** docs/12 A-07: feature area (first path segment), the record changed and its values before / after. */
  feature: text('feature').notNull().default('other'), recordType: text('record_type'), recordId: text('record_id'), summary: text('summary'),
  before: jsonb('before'), after: jsonb('after'),
}, (t) => [index('audit_at_idx').on(t.at), index('audit_user_idx').on(t.userId, t.at), index('audit_feature_idx').on(t.feature, t.at)]);
export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(), userId: text('user_id').notNull(), op: text('op').notNull(), status: text('status').notNull(),
  response: jsonb('response'), at: ts('at').notNull().default(now()),
});
export const devices = pgTable('devices', {
  id: text('id').primaryKey(), userId: text('user_id').notNull(), pushToken: text('push_token'), platform: text('platform').notNull().default('web'),
  appVersion: text('app_version'), lastSeenAt: ts('last_seen_at').notNull().default(now()), revokedAt: ts('revoked_at'),
}, (t) => [index('devices_user_idx').on(t.userId)]); // PF-11
export const refreshTokens = pgTable('refresh_tokens', {
  id: text('id').primaryKey(), userId: text('user_id').notNull(), deviceId: text('device_id'), tokenHash: text('token_hash').notNull(),
  expiresAt: ts('expires_at').notNull(), revokedAt: ts('revoked_at'), createdAt: ts('created_at').notNull().default(now()),
}, (t) => [uniqueIndex('refresh_tokens_hash_idx').on(t.tokenHash), index('refresh_tokens_device_idx').on(t.deviceId), index('refresh_tokens_user_idx').on(t.userId)]); // PF-11: sign-out and reuse checks
export const files = pgTable('files', {
  id: text('id').primaryKey(), name: text('name').notNull(), contentType: text('content_type').notNull(), size: integer('size').notNull(),
  url: text('url').notNull(), byUserId: text('by_user_id'), at: ts('at').notNull().default(now()),
});
/** V3-65 (UM-1): units of measure for goods sizes, kept by the admin in Settings (seeded ml, cl, L). `factor`: base
 *  units in one (a size is stored in base units, products.size_ml); off units are not offered on new goods. */
export const sizeUnits = pgTable('size_units', { code: text('code').primaryKey(), factor: doublePrecision('factor').notNull().default(1), active: boolean('active').notNull().default(true), sort: integer('sort').notNull().default(0) });
export const settings = pgTable('settings', { key: text('key').primaryKey(), value: jsonb('value').notNull() });
