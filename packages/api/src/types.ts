// Domain contract shared by web, field app, mock and (later) the real HTTP client.
// Requirement IDs refer to docs/inspiration/Requirements_Document_Supply_Chain_System_v0_3.docx.

export type ID = string;
export type ISODate = string; // ISO 8601, stored UTC, displayed in EAT
export type Currency = 'USD' | 'KES' | 'UGX' | 'TZS' | 'RWF';

export type Role =
  | 'director' | 'planner' | 'operations' | 'loader' | 'fleet' | 'truck_planner'
  | 'receiver' | 'sales' | 'accounts' | 'driver' | 'admin'
  /** Re-export planner (docs/12): raises and loads onward orders from their own warehouse (Asie: Rwanda → Juba). */
  | 'reexport';

/** A buyer–supplier pair a user works on (docs/12 "Own" scope), e.g. BTW–KBL. */
export interface UserPair { entityId: ID; supplierId: ID }

export interface User {
  id: ID; name: string; phone: string; roles: Role[];
  entityIds: ID[]; loadingPointIds: ID[]; warehouseIds: ID[]; // UA-02 + §17.7 scope
  /** Buyer–supplier pairs (docs/12): plans, POs, loadings and shipments are limited to these. Empty/absent = no pair limit. */
  pairs?: UserPair[];
  /** Optional route scope (docs/12 A-06): shipments on these routes only. Empty/absent = every route. */
  routeIds?: ID[];
  /** Companies this user may work in (directors/admins: all; drivers: all — their trips decide). */
  allowedEntityIds: ID[];
  /** May open the consolidated "Group · all companies" view (directors and admins). */
  canGroup: boolean;
  /** Web features this user may see (role × feature matrix, docs/07 §E); the API enforces the same matrix. */
  features?: FeatureKey[];
}
export type FeatureKey =
  | 'dashboard' | 'period-plans' | 'purchase-orders' | 'purchase-orders.approve' | 'planned-vs-actual'
  /** sales.own (V3-24): sell from your own warehouses, at the directors' price; no sales reports, no cost. */
  | 'logistics' | 'inventory' | 'sales' | 'sales.own' | 'finance' | 'finance.approve' | 'reports' | 'master-data' | 'users' | 'integrations'
  /** Truck desk: every truck by state, queue management across loading points, transport costs (docs/10). */
  | 'trucks'
  /** Master data limited to transport: providers, trucks and drivers (add / edit / deactivate). */
  | 'master-data.transport'
  // ---- docs/12 (roles document §7) -------------------------------------------------------------
  /** Companies, suppliers, goods and receiving companies: add / edit / deactivate. */
  | 'master-data.static'
  /** Loading queues and loadings (view); recording a loading also needs the loading point on the user's profile. */
  | 'loading'
  /** Fleet follow-up: tracking map, truck issues, where trucks stopped and why. */
  | 'fleet'
  /** Truck expenses per trip and leg, the agreed transport price after loading and transport-fee tracking. */
  | 'truck-expenses'
  /** Audit log: search who did what and when (directors). */
  | 'audit'
  /** Hooks for workstream B (not built yet): combined performance + margins, selling prices, warehouse expenses /
   *  stock recording, re-export orders, transport-fee tracking. */
  | 'performance' | 'selling-prices' | 'warehouse-expenses' | 'warehouse-stock' | 're-export' | 'transport-fees';

/** One of the three sibling companies (tenant). Legal/contact fields come from the client's letterheads. */
export interface Entity {
  id: ID; code: string; /** legal name */ name: string; /** trading name */ shortName: string; poPrefix: string;
  address: string[]; phones: string[]; email: string; website?: string;
  tagline: string; footerLine: string;
  colors: { primary: string; accent: string; ink: string };
  /** Folder under packages/ui/src/assets/brand/entities/<logoKey>/ (agent B's brand kit). */
  logoKey: 'btw' | 'nud' | 'kvd' | string;
  /** Statutory placeholders until the client confirms (never invented numbers). */
  kraPin: string; registrationNo: string; registeredOffice: string;
  reportingCurrency: Currency;
  letterhead: { header: string; footer: string; watermark?: string };
  /** FX-7: the company's own logo (small image as a data URL); wins over the brand kit */ logo?: string | null;
  /** false = deactivated: kept for history, no new orders (docs/12 A-05) */ active?: boolean;
}
/** Approved exchange rate for one month, in units of `currency` per 1 USD: average (P&L, costs, sales) and closing (stock and balances). */
export interface FxRate { currency: Currency; month: string; avg: number; closing: number }
export interface ReceivingCompany { id: ID; name: string; countries: string[]; /** false = deactivated (kept for history) */ active?: boolean }
/** A destination warehouse (docs/07 §D): shown as "<country> – <town>", e.g. "Rwanda – Gisenyi". */
export interface Warehouse { id: ID; name: string; receivingCompanyId: ID; checkpointId: ID; country: string; town: string; /** doc 08 §3: inactive = kept for history, not offered as a destination */ active?: boolean }
/** Doc 08 §3: add / edit a warehouse (admin, director); its geofence becomes a warehouse checkpoint. */
export interface WarehouseInput { name: string; country: string; town: string; receivingCompanyId: ID; /** V3-51: optional pin */ lat?: number | null; lng?: number | null; radiusM?: number; active?: boolean }
export interface Supplier { id: ID; code: string; name: string; city: string; country: string; checkpointId: ID; /** the main address (first of `emails`) */ email: string; /** V3-51: every address POs can go to, main first */ emails?: string[]; /** false = deactivated */ active?: boolean }
// ---- Static data editing (docs/12 A-05): companies, suppliers, goods, receiving companies ---------------------
export interface EntityInput { code: string; name: string; shortName?: string; poPrefix?: string; address?: string[]; phones?: string[]; email?: string; website?: string; tagline?: string; reportingCurrency?: Currency; active?: boolean;
  /** FX-7 */ logo?: string | null; footerLine?: string; colors?: { primary: string; accent: string }; kraPin?: string; registrationNo?: string; registeredOffice?: string }
/** A supplier's loading point is a checkpoint at `lat`/`lng` (created with it). */
export interface SupplierInput { code: string; name: string; city: string; country: string; email?: string; /** V3-51: several addresses, main first (wins over `email`) */ emails?: string[]; /** V3-51: optional pin (null clears it) */ lat?: number | null; lng?: number | null; active?: boolean }
/** V3-52 (MD-5): the unit a size is shown in. `sizeMl` stays the number every calculation uses. */
/** V3-52: ml, cl, L; V3-65: any unit the admin keeps in Settings (`SizeUnitDef.code`). */
export type SizeUnit = string;
/** V3-65 (UM-1): a unit of measure for goods sizes, kept by the admin in Settings. `factor`: base units in one
 *  (ml 1, cl 10, L 1000); a size is stored as the number in base units (`sizeMl`). Off units are not offered on new goods. */
export interface SizeUnitDef { code: string; factor: number; active: boolean }
export interface SizeUnitInput { code: string; factor?: number }
/** V3-65 (GD-1): where a good is used (a good used anywhere is deactivated, not deleted). */
export interface ProductUses { purchaseOrders?: number; plans?: number; shipments?: number; stockMoves?: number; sales?: number; reexports?: number }
/** V3-52 (MD-4): `pack` is optional; without it the label is built from units per case and size ("24 x 330 ml"). */
export interface ProductInput { sku: string; brand: string; pack?: string; unitsPerCase: number; sizeMl: number; /** V3-52: shown in (default ml) */ sizeUnit?: SizeUnit; supplierId: ID; category?: string | null; /** purchase price (USD) for the price list */ price?: number; active?: boolean }
/** V3-52 (MD-3): one row of a bulk add; the supplier is chosen once for all rows. No `sku` → the next free one is given. */
export type ProductRowInput = Omit<ProductInput, 'supplierId' | 'sku' | 'active'> & { sku?: string; /** V3-54: this row's own supplier (an import) */ supplierId?: ID };
/** V3-52 (MD-3): `POST /masterdata/products/bulk`, saved all or none. */
export interface ProductBulkInput { /** V3-54: may be left out when every row names its supplier */ supplierId?: ID; rows: ProductRowInput[] }
/** V3-54 (IM-1): an import from Excel, `POST /masterdata/<kind>/bulk`, saved all or none (new records only). */
export interface BulkInput<T> { rows: T[] }
export interface ReceivingCompanyInput { name: string; countries: string[]; active?: boolean }
/** One audit-log row (docs/12 A-07): who did what, when, with before/after values where the change is a record edit. */
export interface AuditEntry {
  id: string; at: ISODate; userId: ID | null; userName?: string; channel: string; method: string; path: string; status: number; entityId: ID | null;
  /** Feature area derived from the path (e.g. "masterdata", "loadings", "shipments"). */ feature: string;
  /** Record kind and id when known (e.g. "product" / "p-a300"). */ recordType?: string | null; recordId?: string | null;
  summary?: string | null; before?: unknown; after?: unknown;
}
export interface AuditFilter { userId?: ID; feature?: string; from?: string; to?: string; q?: string; page?: number; pageSize?: number }
export interface AuditPage { rows: AuditEntry[]; total: number; page: number; pageSize: number; /** actions per day over the filter (sparkline) */ byDay: { day: string; n: number }[] }

export interface Product {
  id: ID; sku: string; brand: string; pack: string; unitsPerCase: number; sizeMl: number; supplierId: ID;
  /** V3-52 (MD-5): the unit the size is shown in; `sizeMl` is the number */ sizeUnit: SizeUnit;
  /** false = deactivated: kept for history, not offered on new orders */ active?: boolean;
  /** spirits | beer | wine | rtd (from the client's list, docs/08 §1) */ category?: string | null;
  /** false → the client's list gives no pack; units/size are assumptions ("to confirm") */ packConfirmed?: boolean;
  /** row number in the client's price list for that source */ sheetNo?: number | null;
}
export interface PriceListItem { productId: ID; supplierId: ID; price: number; currency: Currency; from: ISODate; /** e.g. "demo price — to confirm" */ note?: string | null }

/** Transport provider kinds (docs/10): a transport company, a sacco (truck owners' cooperative), an individual owner, or a market truck hired on the spot. */
export type ProviderKind = 'company' | 'sacco' | 'individual' | 'market';
export interface Provider {
  id: ID; name: string; regular: boolean; phone: string;
  kind?: ProviderKind; contactName?: string; email?: string; notes?: string;
  /** false = deactivated: kept for history, not offered for new queue entries */ active?: boolean;
}
export interface Truck {
  id: ID; providerId: ID; reg: string; trailer: string; capacityCases: number; defaultDriverId?: ID; /** provider's fleet number */ fleetNo?: number | null; /** e.g. "capacity to confirm" */ note?: string | null;
  /** false = deactivated (sold, off the road): kept for history, not offered for queues */ active?: boolean;
  /** optional papers: insurance, inspection, transit goods licence … (file ids or names) */ documents?: DocumentRef[];
  /** V3-46 (TF-1): this truck's own minimum / maximum cases; null or absent = the defaults in Settings */
  minCases?: number | null; maxCases?: number | null;
}
export interface Driver { id: ID; name: string; /** international (E.164) */ phone: string; licence: string; providerId: ID; hasApp: boolean; /** as supplied by the client, local format */ localPhone?: string | null; /** e.g. "country code assumed +254 — to confirm" */ phoneNote?: string | null; active?: boolean }
/** Onboarding forms (truck planner, fleet, planner, director, admin). */
export interface ProviderInput { name: string; kind: ProviderKind; regular?: boolean; phone?: string; contactName?: string; email?: string; notes?: string; active?: boolean }
export interface TruckInput { providerId: ID; reg: string; trailer?: string; capacityCases: number; defaultDriverId?: ID | null; active?: boolean; note?: string | null; documents?: DocumentRef[]; /** V3-46: directors and the administrator only; null = the default */ minCases?: number | null; maxCases?: number | null }
export interface DriverInput { providerId: ID; name: string; phone: string; licence?: string; hasApp?: boolean; active?: boolean }
/** V3-24: a driver's paper (ID, licence …), kept as an uploaded file; it opens through a short link only. */
export type DriverPaperKind = 'ID' | 'Licence' | 'Passport' | 'Other';
export interface DriverPaper { id: ID; driverId: ID; kind: DriverPaperKind; number?: string; fileName: string; /** YYYY-MM-DD */ expires?: string; byUserId: ID; at: ISODate }
export interface DriverPaperInput { kind: DriverPaperKind; number?: string; fileId: string; fileName: string; expires?: string }
/** A new driver with the app gets a field-app login; `pin` is shown once to the person who added them. */
export type SavedDriver = Driver & { login?: { userId: ID; username: string; pin?: string } };

// ---- Checkpoint-based tracking -------------------------------------------
export type CheckpointKind = 'loading' | 'weighbridge' | 'town' | 'border' | 'warehouse';
export interface Checkpoint {
  id: ID; name: string; kind: CheckpointKind; country: string;
  /** V3-51: null = no pin yet: no geofence, trucks are marked there by check-in, SMS or the office; left off maps. */
  lat: number | null; lng: number | null; radiusM: number; // geofence for auto-arrival (TR-05)
  /** SMS/USSD code, e.g. MALABA (server-assigned; derive with rules.checkpointCodes in the mock). */
  code?: string; aliases?: string[];
}
/** V3-51: add / edit a checkpoint (warehouse checkpoints come from the warehouse form). The pin is optional. */
export interface CheckpointInput { name: string; kind: 'loading' | 'weighbridge' | 'town' | 'border'; country: string; lat?: number | null; lng?: number | null; radiusM?: number }
export interface RouteInput { name: string; code?: string; distanceKm?: number; stops: RouteStop[] }
export interface RouteStop { checkpointId: ID; plannedHours: number; plannedDwellHours: number }
export interface Route { id: ID; code: string; name: string; stops: RouteStop[]; distanceKm: number }

export type EventSource = 'driver' | 'geofence' | 'gps-provider' | 'sms' | 'office';
export interface CheckpointPass {
  checkpointId: ID; plannedAt: ISODate;
  arrivedAt?: ISODate; departedAt?: ISODate; source?: EventSource; note?: string;
}

// ---- Planning / PO --------------------------------------------------------
/** Status of the order behind a PO. POs are not drafted (docs/09 §4): 'Approved' = issued, 'Submitted' = awaiting director
 *  approval (config approvals.purchase_orders = true), 'Deleted' = soft-deleted with its PO. Draft / Returned / Rejected are
 *  legacy values (orders saved before migration 0011) and are never written any more. */
export type ApprovalStatus = 'Draft' | 'Submitted' | 'Approved' | 'Returned' | 'Rejected' | 'Deleted';
export interface PlanLine {
  id: ID; truckNo: number; productId: ID; qty: number; price: number; // amount = qty × price, never stored from input
  deliveredToId: ID; routeId: ID; // §17.7
  /** PO-06: the period-plan line this order line draws on (set by the server from the approved plan covering the date). */
  periodLineId?: ID;
  /** PO-07 (informational): above the plan's remaining quantity ('over') or not in any active plan ('unplanned'). An optional note may explain it. */
  exception?: 'over' | 'unplanned';
  exceptionReason?: string;
  /** Revision copies only: a substitute product loaded at the loading point, and the order line it replaces. */
  alternativeFor?: ID;
}
export interface ApprovalEvent {
  at: ISODate; byUserId: ID;
  /** issued = PO created without director approval (config approvals.purchase_orders = false); revised = PO revised at loading;
   *  created/edited/replaced = period plan edit history. */
  action: 'submitted' | 'approved' | 'returned' | 'rejected' | 'amended' | 'issued' | 'revised' | 'created' | 'edited' | 'replaced' | 'updated' | 'deleted';
  comment?: string; signature?: string;
}
export interface Plan {
  id: ID; ref: string; title: string; entityId: ID; supplierId: ID; currency: Currency;
  date: ISODate; requiredBy: ISODate; status: ApprovalStatus; version: number;
  lines: PlanLine[]; history: ApprovalEvent[]; createdById: ID; poId?: ID;
  /** Revision copy made at loading: the original (base) order this copy revises, and its revision number (1, 2 …). */
  revisionOf?: ID; revision?: number;
  /** Set once a later revision replaces this order (it then no longer counts as ordered). */
  supersededById?: ID;
  /** docs/12 A-04: prices were removed for this reader (loaders, receivers, drivers) — line `price` is absent. */
  pricesHidden?: boolean;
}
// ---- Period plans (§8.3 PL-06..PL-12) ---------------------------------------
export type PeriodKind = 'month' | 'quarter' | 'half' | 'year' | 'custom';
export interface PeriodPlanLine {
  id: ID; supplierId: ID; productId: ID; cases: number; price: number;
  /** destination warehouse (docs/07 §D) */ destinationId: ID;
  /** optional monthly split, 'YYYY-MM' → cases; must add up to `cases` */ months?: Record<string, number>;
}
/** Period plans are suggestions, not approvals: 'Active' (in force) or 'Replaced' (overwritten by a newer plan, kept for history). */
export type PeriodPlanStatus = 'Active' | 'Replaced';
export interface PeriodPlan {
  id: ID; ref: string; entityId: ID; title: string; periodKind: PeriodKind; from: string; to: string;
  status: PeriodPlanStatus; /** bumped on every save */ version: number; lines: PeriodPlanLine[]; /** edit history (created / edited / replaced) */ history: ApprovalEvent[]; createdById: ID;
  copiedFromId?: ID; /** the plan that replaced this one (status 'Replaced') */ replacedById?: ID;
}
/** 409 body when an Active plan of the company already covers part of the period (send `replace: true` to overwrite). */
export interface PeriodPlanConflict { id: ID; ref: string; from: string; to: string; title: string }
/** PO-06: one order line against the plan — planned, ordered on earlier POs, this PO, remaining. */
export interface PlanLineContext {
  lineId: ID; periodLineId?: ID; periodPlanId?: ID; periodPlanRef?: string;
  planned: number; orderedBefore: number; thisPo: number; remaining: number;
  exception?: 'over' | 'unplanned'; reason?: string;
}
/** V3-14: my own account, as the Profile page shows it. */
export interface MyProfile {
  id: ID; name: string; email: string | null; phone: string; roles: Role[];
  entityIds: ID[]; warehouseIds: ID[]; loadingPointIds: ID[]; pairs: UserPair[];
  /** how this person signs in: a web password, a field-app PIN, or both */ hasPassword: boolean; hasPin: boolean;
  lastLoginAt: ISODate | null;
}
export interface MyDevice { id: ID; platform: string; appVersion: string | null; lastSeenAt: ISODate; current: boolean }
export interface MySecretInput { current: string; password?: string; pin?: string }
/** V3-12: Management → Settings (directors and the system administrator). */
export interface MoneySettings {
  /** Advance payments to suppliers wait for a director's approval. Off by default (26 Nov): the advance counts at once. */
  advanceApproval: boolean;
  /** V3-41: the most cases one truck may carry on a purchase order or at loading. 0 = no limit; 5,000 until changed. */
  maxTruckCases: number;
  /** V3-46 (TF-1): the fewest cases a truck may carry, so the load does not move and the bottles do not break. 0 = none. */
  minTruckCases: number;
  /** V3-67: how a truck's common costs reach each product's landing cost ('full' = each product carries all of them). */
  commonSplit?: CommonSplit;
  /** V3-67: target margin behind the suggested selling price (0.2 = 20 %; 0 = sell at the landing cost). */
  targetMargin?: number;
  /** V3-71: the office phone number drivers call from My trip ('' = none). */
  officePhone?: string;
}
export type CommonSplit = 'full' | 'cases' | 'value' | 'equal';
/** V3-12: how a director hears about money records. In-app always; email and SMS when they turn them on. */
export interface NotifyPrefs { email: boolean; sms: boolean }
export interface PvThresholds { /** behind when ordered-to-date < behind × expected */ behind: number; /** over when ordered > over × planned */ over: number }

/** Lifecycle of a PO (stored): created as Issued (approved automatically) or Awaiting approval (approvals on); soft-deleted
 *  POs keep their row and ref. */
export type PoStatus = 'Awaiting approval' | 'Issued' | 'Deleted';
/** Where a PO stands (computed from its loadings and shipments) — the status chips of the Purchase orders list. */
export type PoStage = 'Awaiting approval' | 'Created' | 'Sent' | 'Loading' | 'On the road' | 'Delivered' | 'Deleted';
/** Who made a PO version: the original, an office update (reason required) or a revision at loading. */
export type PoVersionKind = 'original' | 'updated' | 'revised at loading';
/** One order line as it stood in a version (what the supplier letter shows). */
export interface PoLineSnap { truckNo: number; productId: ID; qty: number; price?: number; routeId: ID; deliveredToId: ID }
/** One line change between two versions of a PO: `before` absent = added, `after` absent = removed. */
export interface PoLineChange {
  lineId: ID; truckNo: number;
  kind: 'updated' | 'revised at loading' | 'added' | 'removed';
  before?: PoLineSnap; after?: PoLineSnap;
}
/** An immutable snapshot of one version of a PO (the original = revision 0, then rev001, rev002 … — one counter for office
 *  updates and loading revisions). Stored in `po_versions`, never changed afterwards. */
export interface PoVersion {
  poId: ID; basePoId: ID; planId: ID; ref: string; revision: number; kind: PoVersionKind;
  title: string; instruction: string; requiredBy: string; currency: Currency;
  lines: PlanLine[]; lineChanges: PoLineChange[];
  byUserId: ID; at: ISODate; /** office updates: why (required); loading revisions: the system text */ reason?: string | null;
  pricesHidden?: boolean;
}
/** Create a PO (no drafts): it is issued at once — or awaits a director when approvals are on. */
export interface PoInput {
  entityId?: ID; supplierId: ID; title: string; date?: string; requiredBy?: string; currency?: Currency; instruction?: string;
  /** truck lines: id (keep it when updating an existing line), truck, product, cases, route, delivered-to; price from the list (directors may override) */
  lines: (Omit<PlanLine, 'id' | 'price'> & { id?: ID; price?: number })[];
}
/** Update a PO = the next revision (never an overwrite). `reason` is required. */
export interface PoUpdateInput extends Omit<PoInput, 'entityId' | 'supplierId'> { reason: string }
/** What a reader may still do with a PO (computed by the server / mock). */
export interface PoActions { update: boolean; delete: boolean; approve: boolean; /** why delete / update is refused (shown in the UI) */ deleteBlocked?: string; updateBlocked?: string }
/** GET /pos/:id */
export interface PoDetail {
  po: PurchaseOrder; plan: Plan;
  /** the whole chain (original first) when the PO has revisions, else [] */ revisions: PurchaseOrder[];
  /** immutable snapshots: original first, then each revision (office update or loading) */ versions: PoVersion[];
  /** the effective (latest) PO of the chain */ effectiveId: ID;
  /** cases loaded per order line id (trucks already loaded) */ loaded: Record<ID, number>;
  actions: PoActions;
}

export type POLineStatus = 'Ordered' | 'Loaded' | 'In transit' | 'Delivered' | 'Outstanding';
export interface PurchaseOrder {
  id: ID; ref: string; planId: ID; entityId: ID; supplierId: ID; currency: Currency;
  date: ISODate; title: string; instruction: string; version: number;
  /** approvedById/At = the director (approval) or the issuer (issued without approval) or the loader (revision). */
  sentAt?: ISODate; approvedById: ID; approvedAt: ISODate; signature?: string;
  /** How the PO came about: director approval, approved automatically on create (approvals off), a revision made at
   *  loading, or an office update (a revision with a reason). */
  approval?: 'director' | 'issued' | 'revision' | 'update';
  /** Stored lifecycle (absent on older rows = Issued). */
  status?: PoStatus;
  /** Computed for lists and views: Created / Sent / Loading / On the road / Delivered (+ Awaiting approval, Deleted). */
  stage?: PoStage;
  /** Revisions: office update or revised at loading; per-line before → after. */
  revisionKind?: Exclude<PoVersionKind, 'original'>; lineChanges?: PoLineChange[];
  /** Soft delete: who, when, why (the row and ref stay; hidden from default lists). */
  deletedAt?: ISODate; deletedById?: ID; deleteReason?: string;
  /** Computed for lists: the original ref (revisions), cases and trucks of the effective version. */
  baseRef?: string; cases?: number; trucks?: number; amount?: number;
  /** V3-46, computed: who created the original order (QO-2) and the cases loaded trucks took less than ordered (PL-1). */
  createdById?: ID; notLoaded?: number;
  /** Revisions: base (original) PO id, revision number (1 → "-rev001"), what changed at loading and why. */
  revisionOf?: ID; revision?: number; changes?: PoRevisionChange[]; revisionReason?: string;
  /** Revisions are written by the system on behalf of the loader who recorded the loading. */
  createdBy?: 'system'; onBehalfOfId?: ID;
  /** Set when a later revision replaces this PO (kept viewable; reports use the latest revision). */
  supersededById?: ID;
  /** docs/12 A-04: prices were removed for this reader. */
  pricesHidden?: boolean;
  /** V3-23, on the original order: it follows the steps (orders made before do not); the supplier's confirmation; a director's
   *  permission to load before payment. */
  steps?: boolean; confirmed?: PoConfirmation | null; loadOverride?: { at: ISODate; byUserId: ID; reason: string } | null;
}
export interface PoConfirmation { at: ISODate; byUserId: ID; /** day the supplier confirmed */ date: string; /** what changed (stock, prices) */ changes?: string; document?: DocumentRef | null }
export interface PoConfirmationInput { date: string; changes?: string | null; documentFileId?: ID | null; documentName?: string | null; documentUrl?: string | null }
/** The steps of an order as a person may see them (no amounts). */
export interface PoStepsView {
  applies: boolean; steps: { key: string; label: string; state: 'done' | 'now' | 'todo'; detail?: string }[];
  /** why trucks may not be loaded yet; null = they may */ block: string | null;
  /** V3-62: paid so far, the trucks it covers and what the next one needs (office words, with amounts) */ cover?: string | null;
  confirmed: PoConfirmation | null; override: { at: ISODate; byUserId: ID; reason: string } | null;
  canConfirm: boolean; canOverride: boolean; expectedLoad: string | null; expectedArrive: string | null;
}
/** V3-23: days from the order to loading, and from loading to arrival, per supplier (routeId null = every route). */
export interface ExpectedDays { rows: { supplierId: ID; routeId: ID | null; loadDays: number | null; arriveDays: number | null }[] }
/** One line of a PO revision made at loading: what was ordered vs what the truck actually took. */
export interface PoRevisionChange {
  truckNo: number; productId: ID; ordered: number; loaded: number;
  kind: 'qty' | 'missing' | 'alternative'; planLineId?: ID; /** alternatives: the order line it stands in for */ replacesPlanLineId?: ID;
}
/** Server config (apps/api/config.toml), shipped to clients in GET /ref as `config`. */
export interface AppConfig {
  approvals: { /** true = a director approves every PO before it is issued */ purchaseOrders: boolean };
  loading: { /** ± % the truck's loaded total may differ from the PO */ allowancePct: number; /** loader may load substitute products */ allowAlternatives: boolean; /** PO-001 → PO-001-rev001 */ revisionSuffix: string };
  /** docs/14 B-04: unpaid transport fees turn amber / red this many days after loading (config [fees], to confirm). */
  fees?: { amberDays: number; redDays: number };
  /** docs/14 B-06: how shared truck and warehouse costs are split over products (config [costs], to confirm Q5). */
  costs?: { allocation: CostAllocation };
}
export type CostAllocation = 'quantity' | 'value';
/** Substitute product loaded instead of (or on top of) a PO line. */
export interface LoadingAlternative { productId: ID; qty: number; replacesPlanLineId?: ID }

// ---- Loading / waiting list ----------------------------------------------
export interface WaitingEntry { id: ID; entityId: ID; loadingPointId: ID; truckId: ID; driverId: ID; arrivedAt: ISODate; position: number; status: 'Waiting' | 'Assigned' | 'Loaded' }
export interface LoadingLine { planLineId: ID; productId: ID; orderedQty: number; loadedQty: number; /** substitute loaded at the loading point (orderedQty 0) */ alternativeFor?: ID }
export interface Loading {
  /** V3-23: why it may not be loaded yet (pending trucks of an unpaid order) */ blocked?: string;
  id: ID; entityId: ID; poId: ID; truckNo: number; truckId: ID; driverId: ID; loadingPointId: ID;
  /** docs/12 A-04: agreed transport price, recorded by the transport manager AFTER loading (null = not recorded yet).
   *  Hidden (absent) for loaders, receivers and drivers. */
  loadedAt?: ISODate; lines: LoadingLine[]; agreedTransport: number | null; transportCurrency: Currency;
  documents: DocumentRef[]; status: 'Pending' | 'Loaded';
  /** Pending trucks (computed, not stored): the PO ref a deviation at loading would create, e.g. BTW-PO-2026-0002-rev001. */
  nextRevisionRef?: string;
  /** PO reference (computed) — for roles that see loadings but not purchase orders (truck planner). */
  poRef?: string;
}
export interface DocumentRef { id: ID; kind: 'delivery-note' | 'invoice' | 'gate-pass' | 'photo' | 'signature' | 'receipt' | 'po-pdf'; name: string; url?: string }

// ---- Shipments, legs, tracking (DS-*, TR-*) --------------------------------
export type LegStatus = 'Planned' | 'Loaded' | 'Dispatched' | 'In transit' | 'At border' | 'Arrived' | 'Acknowledged' | 'Delayed' | 'Cancelled';
export interface Leg {
  id: ID; seq: number; routeId: ID; fromId: ID; toId: ID; // checkpoint ids
  truckId: ID; driverId: ID; status: LegStatus;
  departedAt?: ISODate; plannedArrival: ISODate;
  passes: CheckpointPass[]; lastPing?: { lat: number; lng: number; at: ISODate };
  lines: { productId: ID; loadedQty: number }[];
  ackId?: ID; issues: TruckIssue[];
  /** V3-70: marked "No extra costs" by whoever records trip costs: counts as trip costs entered (undone by a cost line) */ noExtraCosts?: boolean;
}
/** One shipment in a journey (GET /shipments/:id/journey), origin first: loaded vs received per shipment. */
export interface JourneyStep { shipmentId: ID; ref: string; status: LegStatus; fromWarehouseId: ID | null; warehouseId: ID; parentShipmentId: ID | null; loaded: number; received: number; damaged: number; ackedAt: string | null }

/** Doc 08 §2: an onward move from a warehouse is a NEW shipment linked to the one that delivered the goods there. */
export interface Shipment {
  id: ID; entityId: ID; ref: string; poId: ID; truckNo: number; receivingCompanyId: ID; warehouseId: ID; legs: Leg[]; status: LegStatus;
  /** the shipment whose received goods this one carries on (null on a first shipment from the supplier) */
  parentShipmentId?: ID | null;
  /** the first shipment of the journey (from the supplier) */
  originShipmentId?: ID | null;
  /** warehouse the goods left (send-on); null when loaded at the supplier */
  fromWarehouseId?: ID | null;
  /** original destination when the goods were received at an intermediate warehouse instead */
  plannedWarehouseId?: ID | null;
  /** FX-4: goods received note number, typed on the cost sheet */ grn?: string | null;
  /** V3-46 (PL-1), computed on GET /shipments/:id: cases of this truck's order lines that were not loaded */ notLoaded?: number;
  /** V3-75: a transfer between warehouses: the sending warehouse's landing per case per product when it was loaded (USD;
   *  server and demo only, never sent to the screens) */ transferBase?: Record<ID, number> | null;
}
export interface TruckIssue { id: ID; at: ISODate; checkpointId?: ID; place: string; reason: string; fixedAt?: ISODate; newDueDate?: ISODate }
export interface EtaInfo { state: 'Early' | 'On time' | 'Late'; hours: number; eta: ISODate; nextCheckpointId?: ID }

// ---- Acknowledgement (AK-*) -----------------------------------------------
export interface AckLine { productId: ID; expected: number; received: number; damaged: number; remarks?: string;
  /** docs/14 B-08: why cases were short or damaged (money.ACK_REASONS) — feeds the delivery-loss Pareto. */
  reason?: string }
export interface Acknowledgement {
  id: ID; entityId: ID; legId: ID; shipmentId: ID; warehouseId: ID; receiverName: string; at: ISODate;
  lines: AckLine[]; signature?: string; photos: DocumentRef[]; hasDiscrepancy: boolean;
}

// ---- Inventory & sales (IN-*, SL-*) ---------------------------------------
export interface StockRow {
  entityId: ID; warehouseId: ID; productId: ID; opening: number; received: number; transfersIn: number; transfersOut: number;
  damaged: number; adjustments: number; sold: number; closing: number; inTransit: number; landedCostPerCase: number;
  /** V3-67: landing cost ÷ (1 − target margin), shown next to the price on a sale */ suggestedPrice?: number | null;
  /** V3-86: no truck delivered this product to this warehouse yet, so the landing is the product average or list price */ landingEstimated?: boolean;
  /** V3-87: customer returns (cases back in) */ returned?: number;
}
export type PaymentStatus = 'Paid' | 'Part-paid' | 'Unpaid';
export interface SaleLine { productId: ID; qty: number; price: number; /** V3-87: cases returned (taken off qty, which is what is still sold) */ returned?: number }
export interface Sale {
  id: ID; entityId: ID; ref: string; at: ISODate; warehouseId: ID; customer: string; salespersonId: ID;
  kind: 'Cash' | 'Credit' | 'Batch'; lines: SaleLine[]; currency: Currency; paid: number; status: PaymentStatus;
  /** Set when the buyer is a sibling company (intercompany): eliminated from group totals. */
  counterpartyEntityId?: ID;
  /** V3-12: the client record (picked or created with the sale) and its credit days when the sale was made. */
  clientId?: ID; termsDays?: number;
  /** V3-12 step 2: how the amount paid when the sale was made came in (its first payment). */
  payMethod?: ClientPaymentMethod;
}
/** V3-12: a client of one company. Picked on the sale (web and phone); a new name on a sale creates it with the default
 *  credit days. Changing the days applies to the client's next sales; each sale keeps the days it was made with. */
export interface Client {
  id: ID; entityId: ID; name: string; phone?: string; warehouseId?: ID; termsDays: number; active: boolean; createdAt: ISODate;
}
/** V3-12 step 4: warehouse cash. `opening` = cash at start: one per receiving company (warehouseId null, sets the date and
 *  currency for its warehouses) and optionally one per warehouse (its part of it). `transfer` = cash sent from a warehouse
 *  to the company account (bank slip). */
export interface CashEntry {
  id: ID; kind: 'opening' | 'transfer'; receivingCompanyId: ID; warehouseId: ID | null;
  amount: number; currency: Currency; fxRate: number; amountUsd: number; date: string;
  reference?: string; note?: string; slip?: DocumentRef | null; byUserId: ID; at: ISODate;
  /** V3-22: the account the cash went to, and its name at that time (bank, account name, last four digits) */ bankAccountId?: ID | null; bankAccount?: string;
}
/** V3-22: a bank account of one of the companies. `number` only reaches the people who manage accounts; everyone else gets `last4`. */
export interface BankAccount { id: ID; /** an entity or a receiving company */ companyId: ID; bank: string; branch?: string; accountName: string; number?: string; last4: string; currency: Currency; active: boolean }
export interface BankAccountInput { companyId: ID; bank: string; branch?: string; accountName: string; number: string; currency: Currency; active?: boolean }
export interface CashOpeningInput { receivingCompanyId: ID; warehouseId?: ID | null; amount: number; currency?: Currency; date?: string; note?: string }
export interface CashTransferInput { warehouseId: ID; bankAccountId?: ID | null; amount: number; currency: Currency; date?: string; reference?: string; note?: string; slipFileId?: ID | null; slipName?: string | null; slipUrl?: string | null }
export interface CashOverview {
  companies: { receivingCompanyId: ID; name: string; opening: CashEntry | null; warehouses: { warehouseId: ID; name: string; opening: CashEntry | null }[]; notSplit: number | null }[];
  transfers: CashEntry[];
  /** set or change cash at start: directors, accounts, the system administrator */ canSetOpening: boolean;
  /** warehouses this person sends cash from */ canSend: ID[];
  /** accounts cash can be sent to (active ones; the number is not included) */ accounts: BankAccount[];
}
/** V3-12 step 3: supplier money, recorded on the purchase order. A pro-forma is the supplier's bill for the PO; an advance is
 *  paid against it (part of it may come from money the supplier already holds: a `use`); a credit note (promotion) adds to
 *  what the supplier holds. Short loads are not stored: they come from the loadings (`money.shortLoadRows`). */
export type SupplierEntryKind = 'proforma' | 'advance' | 'credit-note' | 'use' | 'bank-credit' | 'bank-settle';
export type SupplierEntryStatus = 'Recorded' | 'Pending approval' | 'Rejected';
export interface SupplierEntry {
  id: ID; entityId: ID; supplierId: ID; poId?: ID; poRef?: string; kind: SupplierEntryKind;
  amount: number; currency: Currency; fxRate: number; amountUsd: number; date: string;
  reference?: string; note?: string; document?: DocumentRef | null; status: SupplierEntryStatus;
  /** the advance a `use` belongs to (they are approved or rejected together) */ linkedId?: ID;
  /** V3-64: bank-credit / bank-settle: the bank that gave the credit */ bank?: string;
  /** V3-91: bank-credit only: the day the bank must be repaid (YYYY-MM-DD); absent on credits recorded before 28 Dec 2026 */ repayBy?: string;
  byUserId: ID; at: ISODate; decidedById?: ID; decidedAt?: ISODate;
}
export interface SupplierEntryInput {
  kind: 'proforma' | 'advance' | 'credit-note' | 'bank-settle'; amount: number; date?: string; reference?: string; note?: string;
  /** advance only: the part paid from money the supplier already holds (PO currency) */ useHeld?: number;
  /** V3-64: advance only: the part a bank paid on credit (PO currency), and that bank */ bankCredit?: number; bank?: string;
  /** V3-91: with bank credit: the day the bank must be repaid (YYYY-MM-DD) */ repayBy?: string;
  documentFileId?: ID | null; documentName?: string | null; documentUrl?: string | null;
  /** V3-60: pro-forma only: it is already paid in full; a payment of the same amount and date is recorded with it */ paidInFull?: boolean;
}
/** Supplier money for one PO: its pro-formas and advances, and what the supplier holds for the company (USD). */
export interface SupplierMoney {
  entityId: ID; supplierId: ID; currency: Currency;
  po: { proforma: number; advances: number; pending: number; open: number; /** V3-64: bank credit still owed (approved), and what can still be settled */ bankOwed: number; bankOpen: number };
  held: { shortLoads: number; creditNotes: number; used: number; pendingUse: number; balance: number; available: number };
  entries: SupplierEntry[]; canRecord: boolean; canDecide: boolean; approvalOn: boolean;
}
/** V3-12 step 2: money received from a client against a sale. The sale writes the first one (what was paid when it was
 *  made); later ones come from "Record payment". `sale.paid` is always the sum of its payments. */
export type ClientPaymentMethod = 'Cash' | 'Mobile money' | 'Bank';
export interface ClientPayment {
  id: ID; entityId: ID; saleId: ID; saleRef: string; clientId?: ID; customer: string; warehouseId: ID;
  amount: number; currency: Currency; /** USD at the approved month-average rate of the payment date */ amountUsd: number;
  at: ISODate; /** null = not recorded (payments copied from sales made before V3-12) */ method: ClientPaymentMethod | null;
  reference?: string; byUserId?: ID;
}
export interface ClientPaymentInput { amount: number; method: ClientPaymentMethod; reference?: string; at?: ISODate }
/** A client with its figures over all its sales (USD): how many, the last one, what it owes and how much is overdue. */
export type ClientRow = Client & { sales: number; lastSaleAt: ISODate | null; owed: number; overdue: number };
export type ClientInput = { entityId?: ID; name: string; phone?: string; warehouseId?: ID | null; termsDays?: number; active?: boolean };

// ---- Trip financials & landing cost (FN-*, §17.6) -------------------------
export type CostKind = 'Transport' | 'Taxes & duties' | 'Clearing & forwarding' | 'Loading & offloading' | 'Storage' | 'Other';
export interface TripCost { id: ID; entityId: ID; shipmentId: ID; legId?: ID; kind: CostKind; amount: number; currency: Currency; docRef?: string; /** FX-4: a line of the cost sheet: what it was, quantity and price (amount = qty × unitPrice) */ item?: string | null; qty?: number | null; unitPrice?: number | null; /** V3-67: the product this cost is for; empty = common to the truck */ productId?: ID | null; /** units of `currency` per 1 USD (approved month average); amountUsd = amount ÷ fxRate */ fxRate?: number; amountUsd?: number }
/** FX-4: the cost sheet of one truck. `lines` without an id are new; `removed` are taken off (never one with a payment). */
export interface CostSheetLine { id?: ID; item: string; qty: number; unitPrice: number; /** V3-67: empty = common to the truck */ productId?: ID | null }
export interface CostSheetInput { currency: Currency; lines: CostSheetLine[]; removed?: ID[]; grn?: string | null; confirmUnusual?: boolean }
/** V3-22: how a trip payment was made. Older payments have none of it. */
export type TripPayKind = 'Deposit' | 'Payment';
export type TripPayMethod = 'Cheque' | 'Bank transfer' | 'Cash' | 'Mobile money';
export interface TripPayInfo { kind?: TripPayKind; method?: TripPayMethod; /** day it was paid, YYYY-MM-DD */ paidOn?: string; /** day the bank cleared it */ clearedOn?: string }
/** PM-1 PM-2: several transport payments in one go, one per truck, all or none. The shared fields once; per provider the
 *  trucks and what each gets (in its Transport line's currency). */
export interface TripPayManyInput extends TripPayInfo { reference: string; note?: string; confirmUnusual?: boolean; groups: { providerId: ID; lines: { shipmentId: ID; amount: number }[] }[] }
export interface TripPayManyResult { payments: TripPayment[]; /** how many wait for a director's approval */ pending: number }
/** V3-70: cases missing on a receipt (expected − received) charged to the transport provider of the trip: lowers what is
 *  owed for the trip (not a trip cost, the landing cost is unchanged). One per receipt; USD at the landing cost per case. */
export interface TransportDeduction { id: ID; entityId: ID; shipmentId: ID; ackId: ID; providerId: ID | null; cases: number; amountUsd: number; note: string; byUserId: ID; at: ISODate }
export interface TripPayment extends TripPayInfo { id: ID; entityId: ID; shipmentId: ID; costId: ID; amount: number; at: ISODate; reference: string; approvedById?: ID; status: 'Pending approval' | 'Approved' | 'Paid'; fxRate?: number; amountUsd?: number }

// ---- Warehouse money and data (docs/14, workstream B) ------------------------------------------------------
export type WarehouseExpenseCategory = 'Offloading' | 'Storage' | 'Salary' | 'Rent' | 'Utilities' | 'Damaged goods' | 'Distribution cost' | 'Miscellaneous' | 'Other';
// ---- V3-87: the stock card (client sheet) ------------------------------------------------------------------------------
export type StockCardReason = 'Opening' | 'Purchase' | 'Sales' | 'Damaged' | 'Transfer (out)' | 'Transfer (in)' | 'Return' | 'Adjusting entries';
/** Cases, average cost per case and value (USD); average and value null when the person does not see them. */
export interface StockCardBalance { qty: number; avg: number | null; value: number | null }
/** One row of a product's card, as the sheet: in at its cost, out at the average, the balance after it; a sale's price. */
export interface StockCardEntry {
  at: ISODate; reason: StockCardReason; ref: string; note?: string | null;
  inQty: number | null; inCost: number | null; inAmount: number | null; outQty: number | null; outCost: number | null; outAmount: number | null;
  qty: number; avg: number | null; value: number | null;
  sale?: { kind: 'Cash' | 'Credit' | 'Batch'; price: number; value: number; customer?: string };
}
/** A product's month on the card: beginning, in, out, ending. Values null when hidden. */
export interface StockCardLine {
  entityId: ID; productId: ID; begin: StockCardBalance; inQty: number; outQty: number; end: StockCardBalance;
  inValue: number | null; outValue: number | null; soldQty: number; damagedQty: number; returnedQty: number;
}
/** The Profit sheet for one warehouse and month (USD): gross sales net of returns − cost of goods sold = gross profit;
 *  − expenses (damaged on the card first) = net profit. */
export interface MonthProfit {
  warehouseId: ID; month: string; grossSales: number; cogs: number; grossProfit: number; damaged: number;
  expenses: { category: string; total: number }[]; totalExpenses: number; netProfit: number;
}
export interface StockCard {
  warehouseId: ID; month: string; /** the month is closed (entries refused) */ closed: boolean; closedAt?: ISODate | null; closedById?: ID | null;
  /** closed months of this warehouse, newest first */ closedMonths: string[];
  /** average, values and profit shown */ figures: boolean; canClose: boolean; canRecord: boolean;
  lines: StockCardLine[];
  /** the product asked for: its rows */ entries?: StockCardEntry[];
  profit: MonthProfit | null;
}
export interface StockProfit { month: string; rows: MonthProfit[]; total: MonthProfit | null }
/** A customer return against a sale (V3-87). */
export interface SaleReturnInput { lines: { productId: ID; qty: number }[]; at?: ISODate; note?: string }
export interface SaleReturn {
  id: ID; ref: string; entityId: ID; saleId: ID; saleRef: string; warehouseId: ID; clientId?: ID | null; customer: string; at: ISODate;
  lines: { productId: ID; qty: number; price: number }[]; value: number; currency: Currency; /** cash paid back */ refund: number; note?: string | null; byUserId: ID;
}
/** B-01: an expense of a warehouse, recorded by its receiver (Asie, Yonas) or a director. It belongs to the warehouse and its
 *  receiving company; landed cost v2 spreads a warehouse's monthly expenses over the goods received there that month. */
export interface WarehouseExpense {
  id: ID; warehouseId: ID; receivingCompanyId: ID; /** YYYY-MM-DD */ date: string; category: WarehouseExpenseCategory;
  amount: number; currency: Currency; /** units of currency per USD (approved month average) */ fxRate: number; amountUsd: number;
  reference?: string | null; note?: string | null; /** what it was, when the category is Other */ detail?: string | null; receipt?: DocumentRef | null; byUserId: ID; at: ISODate;
  /** V3-68: `amount` is before tax; tax rate (0 to 100) and tax in the same currency; `amountUsd` is the total with tax */ taxRate?: number; taxAmount?: number;
  /** V3-68: set on the "Damaged goods" expense the platform records from a receipt (one per receipt) */ ackId?: ID | null;
}
export interface WarehouseExpenseInput {
  warehouseId: ID; date: string; category: WarehouseExpenseCategory; amount: number; currency?: Currency;
  reference?: string | null; note?: string | null; /** uploaded file id (files.upload) or a name */ receiptFileId?: string | null; receiptName?: string | null; /** what it was, when the category is Other (V3-22) */ detail?: string | null; /** the link files.upload returned */ receiptUrl?: string | null;
  /** docs/17 F4: the person confirmed an amount outside the usual range */ confirmUnusual?: boolean;
  /** V3-68: tax in percent (0 to 100, default 0); `amount` is before tax */ taxRate?: number | null;
}
export interface ExpenseFilter { warehouseId?: ID; from?: string; to?: string; category?: string }
/** B-02: count = physical count (difference posted), damaged = write-off, moved-out = left other than a sale or re-export, found. */
export type StockAdjustKind = 'count' | 'damaged' | 'moved-out' | 'found';
export interface StockAdjustInput { warehouseId: ID; productId: ID; entityId?: ID; kind: StockAdjustKind; /** cases (damaged / moved-out / found) */ qty?: number; /** physical count (kind count) */ counted?: number; note?: string; at?: string }
/** One recorded adjustment (a stock move with its reason). `qty` is the effect on stock held (negative = less). */
export interface StockAdjustment { entityId: ID; warehouseId: ID; productId: ID; kind: StockAdjustKind; qty: number; counted?: number | null; reason: string; note?: string | null; at: ISODate; byUserId?: ID | null; ref: string }
/** B-02: quantities only (never values) per company × warehouse × product over a period. */
export interface WarehouseStockRow {
  entityId: ID; warehouseId: ID; productId: ID; opening: number; received: number; transfersIn: number; damaged: number;
  /** short on acknowledgement (expected − received) */ short: number; /** moved out other than sales / re-exports */ movedOut: number;
  /** sent on / re-exported */ transfersOut: number; sold: number; /** count differences and found stock (signed) */ adjusted: number;
  held: number; lastCountAt?: ISODate | null; /** V3-87: customer returns */ returned?: number;
}
export type ReexportStatus = 'Open' | 'Loaded' | 'In transit' | 'Delivered' | 'Cancelled';
/** B-03: a re-export order (Asie, Rwanda → Juba): raised from her warehouse stock, loaded by her, shipped as a new shipment
 *  (ref = the order ref) and acknowledged by Yonas into Juba stock. */
export interface ReexportOrder {
  id: ID; ref: string; entityId: ID; fromWarehouseId: ID; toWarehouseId: ID; routeId: ID;
  /** V3-85: `price` = the new price at the receiving warehouse (USD), set when raised, applied at receipt; `priceById` who set it */
  lines: { productId: ID; qty: number; loadedQty?: number; price?: number | null; priceById?: ID | null }[]; status: ReexportStatus;
  truckId?: ID | null; driverId?: ID | null; shipmentId?: ID | null; note?: string | null;
  createdById: ID; createdAt: ISODate; loadedById?: ID | null; loadedAt?: ISODate | null; deliveredAt?: ISODate | null;
  /** follow-up owner — "to confirm" (Q3); Testfie for now */ followUpById?: ID | null;
  /** V3-75 (list): products received and not priced at the receiving warehouse for this transfer */ toPrice?: number;
}
export interface ReexportInput { entityId?: ID; fromWarehouseId: ID; toWarehouseId?: ID; routeId?: ID; lines: { productId: ID; qty: number; /** V3-85: new price at the receiving warehouse, USD (required) */ price?: number }[]; note?: string; truckId?: ID; driverId?: ID }
/** V3-85: per product, for information while pricing a transfer: landing at the sending warehouse, estimated transfer cost and
 *  landing at the receiving warehouse (null when there are no past trips on that route), the price there now, recommended. */
export interface TransferEstimateLine { productId: ID; base: number | null; estTransfer: number | null; estLanding: number | null; priceHere: number | null; recommended: number | null }
export interface TransferEstimate { fromWarehouseId: ID; toWarehouseId: ID; entityId: ID; lines: TransferEstimateLine[]; /** trips behind the estimate */ trips: number }
/** Hand-over of a re-export (like the loader's, no prices): a truck from the list or a market truck. */
export interface ReexportLoadInput { truckId?: ID; driverId?: ID; market?: { company?: string; reg: string; trailer?: string; driverName: string; driverPhone?: string; capacityCases?: number }; loadedQty?: Record<ID, number>; documents?: string[];
  /** V3-88: the agreed transport price at loading, taken only from people with truck expenses (like Record loading) */ agreedTransport?: number | null; transportCurrency?: Currency; confirmUnusual?: boolean }
/** B-05: selling price per product, per warehouse (warehouseId) or company-wide (warehouseId null), from an effective date. */
export interface SellingPrice { id: ID; entityId: ID; productId: ID; warehouseId: ID | null; price: number; currency: Currency; /** YYYY-MM-DD */ from: string; note?: string | null; byUserId: ID; at: ISODate; /** V3-75: set on receiving this transfer */ shipmentId?: ID | null }
export interface SellingPriceInput { entityId?: ID; productId: ID; warehouseId?: ID | null; price: number; from?: string; note?: string; /** V3-75: the transfer received (the receiving warehouse manager) */ shipmentId?: ID | null; /** V3-75: the recommended price shown, for the audit */ recommended?: number | null }
/** V3-75: a goods transfer step, with when and by whom. */
export interface TransferStage { key: 'raised' | 'loaded' | 'road' | 'received'; label: string; at: ISODate | null; byName?: string | null }
/** V3-75: one product of a transfer at the receiving warehouse. `base`, `transferCosts`, `landing` only for people who see prices. */
export interface TransferPriceLine {
  productId: ID; cases: number; recommended: number | null; price: number | null; priceById?: ID | null; priceAt?: ISODate | null; /** the price in force was set for this transfer */ setHere: boolean;
  base?: number; transferCosts?: number; landing?: number;
  /** V3-85: the new price set on the transfer (applied at receipt) */ newPrice?: number | null; newPriceById?: ID | null;
}
/** V3-75: GET /reexports/transfer/:shipmentId: stages and prices of a transfer (goods transfer or send on). */
export interface TransferView {
  shipmentId: ID; ref: string; entityId: ID; fromWarehouseId: ID; toWarehouseId: ID; received: boolean; stages: TransferStage[]; lines: TransferPriceLine[];
  /** the person may set prices at the receiving warehouse now (V3-85: from loading) */ canSetPrice: boolean; showsLanding: boolean; targetMargin?: number; orderId?: ID | null;
  /** V3-85: base and transfer costs per case shown (directors, transport manager); `showsLanding` alone = landing per case only */ showsBuildUp?: boolean;
  /** V3-85: the trip costs of the truck are entered (or it is marked "No extra costs") */ costsEntered?: boolean;
}
export type FeeStatus = 'Not recorded' | 'Unpaid' | 'Part paid' | 'Paid';
export type FeeFlag = 'ok' | 'amber' | 'red' | 'none';
/** B-04: one trip's transport fee — agreed price vs payments against document references, with its age since loading. */
export interface TransportFeeRow {
  shipmentId: ID; ref: string; entityId: ID; truckId: ID; providerId: ID | null; routeId: ID; warehouseId: ID; loadedAt: ISODate | null; ageDays: number;
  agreed: { amount: number; currency: Currency } | null; agreedUsd: number | null; paidUsd: number; pendingUsd: number; balanceUsd: number | null;
  /** V3-70: missing cases charged to the provider (USD), taken off the balance */ deductedUsd?: number;
  status: FeeStatus; flag: FeeFlag; references: string[]; reexport?: boolean;
  costs: { id: ID; legId?: ID; kind: CostKind; amount: number; currency: Currency; amountUsd: number; docRef?: string }[];
  legs: { id: ID; seq: number; routeId: ID; status: LegStatus }[];
}

// ---- Analytics (§9) -------------------------------------------------------
export type VelocityClass = 'Fast' | 'Normal' | 'Slow' | 'Stagnant';
export interface VelocityRow {
  entityId: ID; productId: ID; warehouseId: ID; sold30: number; perDay: number; index: number;
  cover: number; daysSinceSale: number; cls: VelocityClass; flags: FlagKind[];
}
export type FlagKind = 'slow-moving' | 'overstock' | 'stock-out-risk' | 'dead-stock' | 'cross-compare';
export interface Flag { id: ID; entityId: ID; kind: FlagKind; productId: ID; warehouseId: ID; text: string; at: ISODate }

// ---- Notifications & offline outbox ---------------------------------------
export interface Notification { id: ID; at: ISODate; title: string; body: string; link?: string; read: boolean; forRoles: Role[]; /** company the event belongs to; null = everyone allowed */ entityId?: ID | null; /** V3-46: a notice for one person (forRoles empty) */ forUserId?: ID | null }
export interface OutboxItem { idempotencyKey: string; op: string; payload: unknown; createdAt: ISODate; tries: number; error?: string }

// ---- Field app working sets (driver / giver / receiver) — same shape from mock and API ----------
export interface LegView {
  shipment: Shipment & { poRef?: string }; leg: Leg; route?: Route; checkpoints: Checkpoint[]; truck?: Truck; driver?: Driver;
  eta: EtaInfo; dwell: { checkpointId: ID; hours: number; plannedDwellHours: number; over: boolean } | null;
  overdue: { checkpointId: ID; expectedAt: ISODate; hours: number } | null;
}
export interface DriverWork { driver: Driver | null; trips: LegView[]; /** V3-71: Settings → Office phone ('' = none) */ officePhone?: string }
/** V3-74: what the receiver signed for, in cases (no prices, no photos): shown on a finished trip in My trips. */
export interface DriverReceipt { at: ISODate; receiverName: string; expected: number; received: number; damaged: number }
/** V3-74: every trip the signed-in driver drove (any company), newest first, finished ones with their receipt. */
export interface DriverTrips { driver: Driver | null; trips: (LegView & { receipt?: DriverReceipt | null })[] }
export interface GiverWork { loadingPoints: Supplier[]; waiting: WaitingEntry[]; toLoad: (Loading & { poRef: string; poTitle: string })[]; handover: LegView[] }
export interface ReceiverWork { warehouses: Warehouse[]; incoming: LegView[] }

// ---- Admin ---------------------------------------------------------------------------------------
export interface UserAdmin extends User { username: string; email?: string | null; active: boolean; driverId?: string | null; hasPassword: boolean; hasPin: boolean; /** last successful sign-in */ lastLoginAt?: ISODate | null }
export interface Device { id: string; userId: ID; platform: string; appVersion?: string | null; lastSeenAt: ISODate; revokedAt?: ISODate | null; hasPush: boolean }
export interface StoredFile { id: string; url: string; size: number }
export interface SyncResult { idempotencyKey: string; status: 'applied' | 'duplicate' | 'rejected'; result?: unknown; error?: { title: string; status: number } }

/** V3-27 test mode: the server's answer, and the accounts it lets a tester pick (no phones, no secrets). */
export interface TestLoginStatus { on: boolean; needsKey: boolean; until: string | null }
export interface TestAccount { id: ID; name: string; username: string | null; roles: Role[]; entityIds: ID[] }
