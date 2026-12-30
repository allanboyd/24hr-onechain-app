// First-release (P1) dashboards — plan 11 §C step 2, docs/15-dashboards.md. Pure builders shared by the NestJS server
// (GET /v1/dashboards) and the in-browser mock (lazy chunk mock/dash.ts); the web screens import only the catalogue and the
// types (lazy chunks), so nothing here reaches the apps' entry chunks.
//
// Every builder returns { data, definition, unit, currency, period, freshness, empty } where
//   freshness = the timestamp of the newest underlying record (not the time of the request),
//   empty     = there is nothing to show yet — screens then say "No data yet", never a zero (values are null, not 0).
// Scope: `scopeSource` cuts the company-wide data down to what one person may see (roles document §7, access.ts / money.ts),
// then `narrow` applies the dashboard filters (company, supplier, route, warehouse, product, date range).
import { dateText } from './months';
import { DAY, H, etaOf, featuresFor, hasFeature, fxFor, toUsdSoft, monthsIn, ORDER_COUNTS } from './rules';
import { warehouseName } from './names';
import { resolvePeriod, scopeReportData, planningReport, plannedVsActual, PV_METHOD, lineByMonth, type ReportData, type PvMeasures, type PvFlag } from './reports';
import * as RR from './role-reports';
import * as MR from './manager-reports';
import * as SC from './stockcard';
import { performanceReport, PERFORMANCE_METHOD, type PerformanceReport } from './performance';
import * as M from './money';
import * as A from './access';
import { expectedDates, expectedFor } from './po-steps';
import { truckDesk, type TruckRow } from './trucks';
import * as MX from './metrics';
import { METRICS, type MetricSource } from './metric-registry';
import type {
  ExpectedDays, Acknowledgement, AppConfig, CostKind, FeatureKey, ID, Leg, Plan, PurchaseOrder, ReexportOrder, Role, SellingPrice, Shipment, TransportFeeRow,
  UserAdmin, WaitingEntry, WarehouseExpense, ClientPayment, SupplierEntry, CashEntry,
  Warehouse, Supplier, Truck, Driver, Product, PriceListItem,
} from './types';

// ======================================================================================================
// CATALOGUE — who gets which dashboard (client's dashboards document §1–§10)
// ======================================================================================================
/** 'home' = a curated home view (no feature-group tab of its own). */
export type DashGroup = 'home' | 'business' | 'purchasing' | 'loading' | 'fleet' | 'fees' | 'deliveries' | 'warehouse' | 'sales' | 'admin'
  /** design v3 Management pages (docs/23, V3-10): no Home tab of their own */ | 'management';
export const DASH_GROUPS: { key: DashGroup; label: string; blurb: string }[] = [
  { key: 'business', label: 'Directors · business', blurb: 'Where the business stands, profit, landed cost and pricing' },
  { key: 'purchasing', label: 'Purchasing', blurb: 'Orders by stage, ordered vs loaded vs delivered, open orders' },
  { key: 'loading', label: 'Loading', blurb: "Today's loading list, loading progress, dispatched today" },
  { key: 'fleet', label: 'Fleet', blurb: 'Every truck by status, delays, issues, driver updates, border waits' },
  { key: 'fees', label: 'Truck expenses & fees', blurb: 'Agreed price vs actual, fee payments, unpaid fees, expenses per truck' },
  { key: 'deliveries', label: 'Deliveries', blurb: 'Incoming trucks, received / damaged / short, delivery losses' },
  { key: 'warehouse', label: 'Warehouse', blurb: 'Stock on hand and cover, stock on the road, warehouse expenses, goods transfers' },
  { key: 'sales', label: 'Sales', blurb: 'Cash and credit sales, top products and customers, balances' },
  { key: 'admin', label: 'Admin & alerts', blurb: 'Alerts centre, users and logins, audit log' },
];
/** Audiences: dir = Daniel, Michael · kab = Kabonge (planner) · tf = Testfie (truck follow-up) · ld = loaders · rcv = Asie, Yonas · rx = Asie (re-export)
 *  · adm = a system administrator who is not a director (V3-45). */
export type Who = 'dir' | 'kab' | 'tf' | 'ld' | 'rcv' | 'rx' | 'adm';
export type DashKey =
  | 'director-today' | 'warehouse-today' | 'order-this-week' | 'admin-today'
  | 'exec-overview' | 'combined-performance' | 'profit-margin' | 'landed-product' | 'landed-truck' | 'selling-price' | 'fast-slow'
  | 'po-pipeline' | 'ordered-loaded-delivered' | 'open-orders' | 'plan-vs-actual'
  | 'loading-list' | 'loading-status' | 'dispatched-today'
  | 'fleet-board' | 'delayed-trucks' | 'truck-issues' | 'driver-updates' | 'border-stops'
  | 'agreed-vs-actual' | 'fee-payments' | 'unpaid-fees' | 'truck-expenses'
  | 'incoming' | 'received-damaged-short' | 'delivery-losses'
  | 'stock-on-hand' | 'stock-in-transit' | 'warehouse-expenses' | 'reexports' | 'stock-movements'
  | 'sales-summary' | 'customer-balances' | 'cash-vs-credit'
  | 'alerts' | 'users-logins' | 'audit-log' | 'data-completeness'
  // docs/17 Phase 2: analysis moved to Home from the retired Reports / Sales velocity pages and the page Overview tabs
  | 'orders-analysis' | 'plan-vs-actual-report' | 'purchase-planning' | 'loading-queues' | 'shipment-analysis' | 'logistics-report'
  | 'trip-costs' | 'finance-report' | 'stock-analysis' | 'inventory-report' | 'sales-velocity' | 'sales-report' | 'quarterly-review'
  // design v3 Management pages on live data (V3-10): same data, scoping and builders as the dashboards above
  | 'mgmt-overview' | 'mgmt-plans' | 'mgmt-clients' | 'mgmt-perf' | 'mgmt-suppliers' | 'mgmt-cash' | 'mgmt-exec'
  // V3-89: role reports in Reports & analytics (the client's planner, loader and driver report files)
  | 'role-planner' | 'role-loader' | 'role-driver'
  // V3-92: the client's transport manager and warehouse manager report files
  | 'role-transport' | 'role-warehouse';
export interface DashDef {
  key: DashKey; id: string; title: string; group: DashGroup; who: Who[];
  /** the business question it answers */ question: string; /** the visual */ visual: string;
  /** an existing screen it opens (drill-down) */ link?: string;
  /** computed in the browser from an existing endpoint (no builder here) */ client?: boolean;
  /** a full-width analysis section (browser-built report, docs/17 Phase 2) shown under the tab's dashboards */ analysis?: boolean;
  /** also open to anyone with one of these features (the old Reports page gates), besides the audiences in `who` */ features?: FeatureKey[];
}
const d = (key: DashKey, id: string, title: string, group: DashGroup, who: Who[], question: string, visual: string, link?: string, client?: boolean): DashDef => ({ key, id, title, group, who, question, visual, link, client });
const a = (key: DashKey, title: string, group: DashGroup, who: Who[], features: FeatureKey[], question: string, visual: string, link: string): DashDef => ({ key, id: 'F-2', title, group, who, question, visual, link, client: true, analysis: true, features });
export const DASHBOARDS: DashDef[] = [
  { key: 'mgmt-exec', id: 'M-02', title: 'Executive report', group: 'management', who: ['dir'], features: ['reports'], question: 'What went well, what must the directors decide, and how does each warehouse stand?', visual: 'Good news, decisions for the directors, warehouses and combined', link: '#/management/exec' },
  { key: 'mgmt-cash', id: 'M-06', title: 'Cash and closing', group: 'management', who: ['dir'], features: ['reports'], question: 'How did money move this period, and where do stock, client balances and transport bills stand?', visual: 'Statement, month by month, by warehouse, opening to closing', link: '#/management/cash' },
  { key: 'mgmt-suppliers', id: 'M-05', title: 'Supplier balances', group: 'management', who: ['dir'], features: ['reports'], question: 'How much of our money is with each supplier from short loads?', visual: 'KPIs, money with suppliers by month, by supplier, brands loaded short, short loads list, supplier statement', link: '#/management/suppliers' },
  { key: 'mgmt-perf', id: 'M-07', title: 'Warehouse performance', group: 'management', who: ['dir'], features: ['reports'], question: 'Which warehouse makes the most profit, and are we selling above the safe price?', visual: 'Warehouses side by side, headline numbers, profit waterfall, plan vs actual, margin and profit per case by month, price floor', link: '#/management/perf' },
  { key: 'mgmt-clients', id: 'M-04', title: 'Sales and clients', group: 'management', who: ['dir'], features: ['reports'], question: 'Who buys, how do they pay, and who owes us?', visual: 'KPIs, clients by frequency, how clients pay, balances within credit time vs overdue, sales records', link: '#/management/clients' },
  { key: 'mgmt-plans', id: 'M-03', title: 'Plans and orders', group: 'management', who: ['dir'], features: ['reports'], question: 'Are we ordering what we planned, by month and by brand?', visual: 'KPIs, planned vs PO issued by month, by brand', link: '#/management/plans' },
  { key: 'mgmt-overview', id: 'M-01', title: 'Overview', group: 'management', who: ['dir'], features: ['reports'], question: 'How does the company make profit, and what needs action first?', visual: 'KPI cards with sparklines, profit waterfall, act-on-these-first, sales and profit by month and warehouse, where each $100 went, best and weakest brands', link: '#/management/overview' },
  // V3-89: the client's role report files, as reports in Reports & analytics (never on a Home)
  { key: 'role-planner', id: 'R-01', title: 'Purchase planner', group: 'management', who: ['dir', 'kab'], question: 'Are we buying to plan, from whom, at what price, and how long will stock last?', visual: 'Plan year tiles, planned vs ordered, suppliers, bank credit, orders in transit, brand prices, profit by brand, stock cover', link: '#/dashboards/planner' },
  { key: 'role-loader', id: 'R-02', title: 'Loader', group: 'management', who: ['dir', 'kab', 'tf', 'ld'], question: 'How much did we load against the orders, where and on which trucks?', visual: 'Tiles, ordered vs loaded by month, short by loading point, loaded by point and truck, trucks loaded, loads on the road', link: '#/dashboards/loader' },
  { key: 'role-driver', id: 'R-03', title: 'Driver', group: 'management', who: ['dir', 'tf'], question: 'How many trips did a driver make, and were they on time?', visual: 'Tiles, trucks driven, days late by trip, trips, cases by month, stops', link: '#/dashboards/driver' },
  // V3-92: the client's transport manager and warehouse manager report files (Reports & analytics only)
  { key: 'role-transport', id: 'R-04', title: 'Transport manager', group: 'management', who: ['dir', 'tf'], question: 'How many trips, on time, at what cost, and what do we owe the truck suppliers?', visual: 'Tiles, trips and delays, routes and cost, bills and providers, balances, trucks', link: '#/dashboards/transport' },
  { key: 'role-warehouse', id: 'R-05', title: 'Warehouse manager', group: 'management', who: ['dir', 'rcv'], question: 'How did cash, stock, sales and client balances move at the warehouse?', visual: 'Cash and closing, opening to closing, sales and profit, stock, clients', link: '#/dashboards/warehouse-manager' },
  d('director-today', 'C-05', 'Today', 'home', ['dir'], 'What needs a director\'s decision today, and where does the business stand?', 'KPI strip with sparklines, daily sales and profit, decision list, stock health, sales by company / warehouse, top products'),
  // V3-45: the system administrator's Home, about the platform (people, activity, data quality, services); built in the browser
  // from the users, audit, alerts and data-completeness endpoints with `adminToday` below
  d('admin-today', 'C-05d', 'Platform today', 'home', ['adm', 'dir'], 'Who uses the system, who is missing, and what needs fixing?', 'Stat cards, people and access, activity, data quality, services, actions', '#/users', true),
  d('warehouse-today', 'C-05b', 'Warehouse today', 'home', ['rcv', 'dir'], 'What do I sign, what arrives this week, and what is running out?', 'Tiles: to sign, arriving, stock at risk, losses; goods transfers for Asie', '#/shipments'),
  d('order-this-week', 'C-05c', 'Order this week', 'home', ['kab', 'dir'], 'What should we order this week, and by when?', 'Suggested orders by urgency with cases, supplier and order-by date', '#/pos/new'),
  d('exec-overview', 'C-P1-01', 'Executive overview', 'business', ['dir'], 'Where does the business stand today?', 'KPI scorecard + exception list', '#/notifications'),
  d('combined-performance', 'C-P1-02', 'Combined performance', 'business', ['dir'], 'Quantity, landed cost, sales, profit and margin at product / warehouse / company / business level', 'Link card + level report', '#/performance'),
  d('profit-margin', 'C-P1-03', 'Profit and margin', 'business', ['dir'], 'How do sales become profit, month by month?', 'Waterfall + monthly stacked columns with a margin line', '#/performance'),
  d('landed-product', 'C-P1-04', 'Landed cost per product', 'business', ['dir'], 'What makes up landed cost per case?', 'Horizontal stacked bars (goods, truck, warehouse)', '#/performance'),
  d('landed-truck', 'C-P1-05', 'Landed cost per truck', 'business', ['dir'], 'What did each truck cost, and which are above average?', 'Stacked bar per truck + table', '#/trucks?tab=costs&by=trips'),
  d('selling-price', 'C-P1-06', 'Selling price & target margin', 'business', ['dir'], 'Are selling prices meeting the target margin?', 'Gauge + link to the calculator', '#/selling-prices'),
  d('fast-slow', 'C-X-01', 'Fast and slow products', 'warehouse', ['dir'], 'Which products are slow and overstocked?', 'Quadrant scatter (sales speed × days of stock)', '#/stock'),
  d('po-pipeline', 'C-P1-07', 'Purchase order pipeline', 'purchasing', ['dir', 'kab'], 'How many orders sit at each stage?', 'Stage bars (count + value); click a stage for its orders', '#/pos'),
  d('ordered-loaded-delivered', 'C-P1-08', 'Ordered vs loaded vs delivered', 'purchasing', ['dir', 'kab'], 'Where do quantities go missing?', 'Grouped bars + gap table', '#/pos'),
  d('open-orders', 'C-P2', 'Open orders', 'purchasing', ['dir', 'kab'], 'Which orders are raised but not loaded, and for how long?', 'Sorted table with age bands', '#/pos'),
  d('plan-vs-actual', 'C-P2', 'Plan vs actual', 'purchasing', ['dir', 'kab'], 'Is purchasing following the period plan?', 'Plan used vs expected', '#/period-plans', true),
  d('loading-list', 'C-P1-09', "Today's loading list", 'loading', ['ld', 'tf', 'dir'], 'What do I load today?', 'Cards with status chips, no prices', '#/trucks?tab=queues'),
  d('loading-status', 'C-P1-10', 'Loading status', 'loading', ['dir', 'kab'], 'How far is each order loaded, with documents and photos?', 'Progress bar per order + document / photo icons', '#/trucks?tab=queues'),
  d('dispatched-today', 'C-P2', 'Dispatched today', 'loading', ['ld', 'dir'], 'Which trucks left in the last 24 hours?', 'List grouped by loading point + count tiles', '#/shipments'),
  d('fleet-board', 'C-P1-11', 'Live fleet board', 'fleet', ['dir', 'tf'], 'Where is every truck?', 'Kanban by status, grouped by route; stale positions faded', '#/trucks'),
  d('delayed-trucks', 'C-P1-12', 'Delayed trucks', 'fleet', ['dir', 'tf'], 'Which trucks are late, why, and who acts?', 'Table by days late with a severity bar and owner', '#/shipments?show=delayed'),
  d('truck-issues', 'C-P1-13', 'Truck issues', 'fleet', ['dir', 'tf'], 'What is open, and which trucks / providers repeat?', 'Open-issues table + repeat issues by truck and provider', '#/trucks'),
  d('driver-updates', 'C-P1-14', 'Driver status updates', 'fleet', ['tf', 'dir'], 'Which trucks have gone quiet?', 'Timeline feed + last-update badges', '#/shipments?view=map'),
  d('border-stops', 'C-X-02', 'Border and stop analysis', 'fleet', ['dir'], 'Where do trucks wait?', 'Heatmap route × stop (average days, trips)', '#/shipments?show=border'),
  d('agreed-vs-actual', 'C-P1-15', 'Agreed transport price vs actual', 'fees', ['dir', 'tf'], 'Did trucks cost what was agreed?', 'Paired bars per truck + variance', '#/trucks?tab=costs'),
  d('fee-payments', 'C-P1-16', 'Transport fee payments', 'fees', ['dir', 'tf'], 'Which fees are paid, part paid or unpaid, and against which reference?', 'Table with status chips, progress and reference search', '#/trucks?tab=costs'),
  d('unpaid-fees', 'C-P1-17', 'Unpaid and ageing fees', 'fees', ['dir'], 'Who is owed transport fees, and how old are they?', 'Ageing stacked bars by provider', '#/trucks?tab=costs'),
  d('truck-expenses', 'C-P1-18', 'Expenses per truck', 'fees', ['dir', 'tf'], 'What does each trip cost, by category and leg?', 'Stacked bar per trip, legs expandable', '#/trucks?tab=costs&by=other'),
  d('incoming', 'C-P1-19', 'Incoming deliveries', 'deliveries', ['rcv', 'dir'], 'Which trucks are coming to my warehouse, and which wait for acknowledgement?', 'Cards by expected arrival', '#/shipments'),
  d('received-damaged-short', 'C-P1-20', 'Received, damaged, short', 'deliveries', ['rcv', 'dir'], 'What arrived, what was damaged or short?', 'Stacked bar per delivery + photos / signature', '#/shipments?show=delivered'),
  d('delivery-losses', 'C-X-03', 'Delivery losses by cause', 'deliveries', ['dir', 'rcv'], 'Which causes drive delivery losses?', 'Pareto (bars + cumulative % + 80 % line)', '#/shipments?show=delivered'),
  d('stock-on-hand', 'C-P1-21', 'Stock on hand', 'warehouse', ['rcv', 'dir'], 'Which stock needs action: running out or not moving?', 'Stock-cover bands + bars against minimum', '#/stock'),
  d('stock-in-transit', 'C-P1-22', 'Stock in transit', 'warehouse', ['dir', 'rcv'], 'What is on the road to each warehouse, and when does it arrive?', 'Timeline of expected arrivals + totals per warehouse', '#/shipments'),
  d('warehouse-expenses', 'C-P1-23', 'Warehouse expenses', 'warehouse', ['rcv', 'dir'], 'What do the warehouses spend, by category and month?', 'Stacked monthly columns + category share', '#/warehouse-expenses'),
  d('reexports', 'B-03', 'Goods transfers', 'warehouse', ['rx', 'rcv', 'dir'], 'Where are the goods transfers between our warehouses?', 'Status list', '#/re-exports'),
  d('stock-movements', 'C-P2', 'Stock movements', 'warehouse', ['rcv', 'dir'], 'What came in and went out, and where is the balance heading?', 'Daily in and out columns with a running balance; movement log', '#/stock'),
  d('sales-summary', 'C-P1-24', 'Sales summary', 'sales', ['dir'], 'How do cash and credit sales move; who and what sells most?', 'Stacked columns by month + ranked bars', '#/sales'),
  d('customer-balances', 'C-P1-25', 'Customer balances', 'sales', ['dir'], 'Who owes what, and how old is it?', 'Ageing stacked bars per customer', '#/sales?show=owed'),
  d('cash-vs-credit', 'C-P2', 'Cash vs credit', 'sales', ['dir'], 'How much cash did we take against credit given?', 'Paired columns by month with cash share', '#/sales'),
  d('alerts', 'C-P1-28', 'Alerts centre', 'admin', ['dir', 'tf', 'kab'], 'Which alert do I handle first?', 'Triage matrix + prioritised list', '#/notifications'),
  d('users-logins', 'C-P1-26', 'Users and logins', 'admin', ['dir'], 'Who uses the system; who is inactive?', 'Count tiles + table with role chips', '#/users'),
  d('audit-log', 'C-P1-27', 'Audit log', 'admin', ['dir'], 'Who did what and when?', 'Activity sparkline + latest changes', '#/audit', true),
  d('data-completeness', 'C-P2', 'Data completeness', 'admin', ['dir'], 'Which records are still missing: photos, signatures, prices, expenses?', 'Checklist of gaps with owner and link', '#/notifications'),
  // docs/17 Phase 2 — analysis sections (browser-built from the report endpoints, same server gates as before)
  a('orders-analysis', 'Orders', 'purchasing', ['dir', 'kab'], [], 'How far have the open orders got; what do we order, from whom, per month?', 'Truck progress per order, trucks by stage, value by supplier and month', '#/pos'),
  a('plan-vs-actual-report', 'Planned vs actual', 'purchasing', ['dir', 'kab'], ['planned-vs-actual'], 'Is purchasing following the period plans, by brand and company?', 'Running total, plan used by brand, by company', '#/period-plans'),
  a('purchase-planning', 'Purchase planning', 'purchasing', ['dir'], ['reports', 'period-plans'], 'What should we order next, and by when?', 'Suggested orders, days to stock-out, demand forecast', '#/pos/new'),
  a('loading-queues', 'Loading queues', 'loading', ['dir', 'kab', 'tf', 'ld'], [], 'Where do trucks wait to load, and how much is loaded each day?', 'Queue and waiting time per loading point, trucks loaded per day, ordered vs loaded', '#/trucks?tab=queues'),
  a('shipment-analysis', 'Trucks and deliveries', 'fleet', ['dir', 'tf', 'kab'], [], 'Where are the trucks; do they arrive on time; which legs lose goods?', 'Trucks by status, on-time gauge, worst legs for shortages and damage', '#/shipments'),
  a('logistics-report', 'Logistics report', 'fleet', ['dir'], ['reports'], 'How long do lanes and borders take; why are trucks delayed; how are trucks and drivers used?', 'On-time trend, transit by lane, border waiting, delays by cause, truck use, drivers', '#/shipments'),
  a('trip-costs', 'Trip costs', 'fees', ['dir'], ['finance'], 'What do trips cost each month, and which payments wait for a director?', 'Trip expenses by month and type, payments awaiting approval', '#/trucks?tab=costs&by=trips'),
  a('finance-report', 'Landing cost report', 'fees', ['dir'], ['reports'], 'What does a case cost to land, by month and lane; where does the money go?', 'Landing cost per case, transport per case, by lane, cost mix, margin by brand, transport by provider', '#/trucks?tab=costs'),
  a('stock-analysis', 'Stock positions', 'warehouse', ['dir', 'rcv'], ['inventory'], 'Where is stock held, how old is it, which products hold the most value?', 'On hand vs in transit, stock level, ageing, top value products', '#/stock'),
  a('inventory-report', 'Stock report', 'warehouse', ['dir'], ['reports'], 'What is the stock worth, how old is it, and which lines need action?', 'Stock value by warehouse, age, status, days of cover, stock by brand and warehouse', '#/stock'),
  a('sales-velocity', 'Sales velocity', 'warehouse', ['dir'], ['reports'], 'Which products sell fast or slowly in each warehouse; what should move where?', 'Velocity heatmap, ranking, suggested transfers, flags, velocity table', '#/stock'),
  a('sales-report', 'Sales report', 'sales', ['dir'], ['reports', 'sales'], 'How do revenue, brands, warehouses, sale types and customers move?', 'Revenue trend vs last year, by brand, warehouse and type, receivables ageing, top customers', '#/sales'),
  a('quarterly-review', 'Quarterly review', 'sales', ['dir'], ['reports'], 'How did the quarter go against last year?', 'Revenue by month this year vs last, warehouses', '#/sales'),
];
export const dashDef = (k: string) => DASHBOARDS.find((x) => x.key === k);

const has = (u: { roles: Role[] }, ...r: Role[]) => u.roles.some((x) => r.includes(x));
const WHO: Record<Who, (u: { roles: Role[] }) => boolean> = {
  dir: (u) => A.isDirector(u), kab: (u) => has(u, 'planner'), tf: (u) => has(u, 'truck_planner'), ld: (u) => has(u, 'loader'), rcv: (u) => has(u, 'receiver'), rx: (u) => has(u, 'reexport'),
  adm: (u) => has(u, 'admin') && !has(u, 'director'),
};
/** May this person open this dashboard? */
export const canSeeDash = (u: { roles: Role[] }, key: string) => { const x = dashDef(key); return !!x && (x.who.some((w) => WHO[w](u)) || !!x.features?.some((f) => hasFeature(u.roles, f))); };
export const dashboardsFor = (u: { roles: Role[] }) => DASHBOARDS.filter((x) => canSeeDash(u, x.key));
/** C-05 home screens (dashboards document §10): each person's own set, in this order. */
export const HOME: Record<Who, DashKey[]> = {
  // Directors' home = one curated daily view (26 Oct 2026); every other dashboard stays on its feature-group tab.
  dir: ['director-today'],
  // V3-19 (client, 28 Nov): Home is what the person acts on; the rest is on Reports & analytics, never in both places.
  kab: ['order-this-week', 'po-pipeline'],
  tf: ['fleet-board', 'fee-payments'],
  ld: ['loading-list', 'dispatched-today'],
  rcv: ['warehouse-today', 'incoming'],
  rx: ['reexports'],
  // V3-45: a system administrator who is not a director: the platform, not sales and money (a director who is also admin keeps Today)
  adm: ['admin-today'],
};
export function homeFor(u: { roles: Role[] }): DashKey[] {
  if (WHO.adm(u)) return HOME.adm.filter((k) => canSeeDash(u, k));
  const out: DashKey[] = [];
  for (const w of ['dir', 'kab', 'tf', 'ld', 'rcv', 'rx'] as Who[]) if (WHO[w](u)) for (const k of HOME[w]) if (!out.includes(k) && canSeeDash(u, k)) out.push(k);
  return out;
}

// ======================================================================================================
// INPUT, SCOPE AND FILTERS
// ======================================================================================================
export interface DashFilter { entityId?: ID; supplierId?: ID; routeId?: ID; warehouseId?: ID; productId?: ID; from?: string; to?: string; /** V3-89: the driver report's driver */ driverId?: ID }
export const FILTER_KEYS: (keyof DashFilter)[] = ['entityId', 'supplierId', 'routeId', 'warehouseId', 'productId', 'from', 'to', 'driverId'];
/** Company-wide data of the caller's companies (server: ReportsService.data for the company scope; mock: its database). */
export interface DashSource extends ReportData {
  expenses?: WarehouseExpense[]; sellingPrices?: SellingPrice[]; reexports?: ReexportOrder[];
  /** V3-23: expected days per supplier and route */ expectedDays?: ExpectedDays | null;
  /** V3-12 step 2: money received from clients, by date (absent = not loaded: Cash falls back to the sales' paid amounts) */ clientPayments?: ClientPayment[];
  /** V3-12 step 3: pro-formas, advances, credit notes and uses recorded on the POs (absent = not loaded) */ supplierEntries?: SupplierEntry[];
  /** V3-12 step 4: cash at start and cash sent to the company account (absent = not loaded) */ cashEntries?: CashEntry[];
  /** transport-fee rows the caller may see (null = not for this person) */ fees?: TransportFeeRow[] | null;
  /** user admin rows (directors) */ users?: UserAdmin[] | null;
  /** names and roles of the roster, for owners ("who acts") */ people?: { id: ID; name: string; roles: Role[]; warehouseIds?: ID[]; loadingPointIds?: ID[]; pairs?: { entityId: ID; supplierId: ID }[] }[];
  waiting?: WaitingEntry[]; config?: Pick<AppConfig, 'fees' | 'costs'> & Partial<Pick<AppConfig, 'approvals'>>;
  /** V3-70: Settings → Landing cost split (the performance report shares trip costs the same way) */ commonSplit?: import('./types').CommonSplit;
  /** V3-92: what costs the stock card (landing data, receipts, sales, closed months), loaded for the warehouse manager report */
  cardCost?: { dt: SC.CostData; closes: SC.MonthClose[]; balances: { entityId: ID; warehouseId: ID; productId: ID; month: string; qty: number; avg: number; value: number }[] };
}
export interface Viewer extends A.Subject { id: ID; name?: string }
export interface DashPeriod { from: string; to: string; label: string }
export interface DashResult<T = unknown> {
  key: DashKey; title: string; generatedAt: string;
  /** newest underlying record (null = no records) */ freshness: string | null;
  period: DashPeriod | null; unit: string; currency: 'USD' | null; definition: string;
  /** nothing to show yet (screens say "No data yet") */ empty: boolean;
  /** money left out for this person (loaders, receivers) */ pricesHidden: boolean;
  data: T;
}
export interface DashResponse {
  generatedAt: string; home: DashKey[]; available: DashKey[];
  /** filter options inside the caller's scope */ options: { suppliers: ID[]; routes: ID[]; warehouses: ID[]; products: ID[] };
  results: Partial<Record<DashKey, DashResult>>;
}

const t = (x?: string | null) => (x ? Date.parse(x) : NaN);
const iso = (ms: number) => new Date(ms).toISOString();
const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const ACTIVE = (l: Leg) => !['Acknowledged', 'Cancelled'].includes(l.status);
/** Government and agent charges — not part of the transport price. */
const NOT_TRANSPORT: CostKind[] = ['Taxes & duties', 'Clearing & forwarding'];
/** Newest of several timestamps (ISO), null when none. */
type Stamp = string | number | null | undefined;
function newest(...xs: (Stamp | Stamp[])[]): string | null {
  let m = -Infinity;
  const one = (x: Stamp) => { const v = typeof x === 'number' ? x : t(x ?? undefined); if (Number.isFinite(v) && v > m) m = v; };
  for (const x of xs) if (Array.isArray(x)) x.forEach(one); else one(x);
  return Number.isFinite(m) ? iso(m) : null;
}
/** Every recorded moment on a leg: check-ins, issues, GPS. */
function legStamps(l: Leg): string[] {
  const out: string[] = [];
  for (const p of l.passes) { if (p.arrivedAt) out.push(p.arrivedAt); if (p.departedAt) out.push(p.departedAt); }
  for (const i of l.issues) { out.push(i.at); if (i.fixedAt) out.push(i.fixedAt); }
  if (l.lastPing?.at) out.push(l.lastPing.at);
  if (l.departedAt) out.push(l.departedAt);
  return out;
}
const lastUpdate = (l: Leg) => newest(legStamps(l));
/** Driver-update gap limits (hours): amber / red — to confirm with the client. */
export const UPDATE_GAP = { amber: 6, red: 12 };
/** Stock cover targets (days): below `min` = stock-out risk; above `max` = slow / overstock — to confirm per product category. */
export const COVER = { min: 14, max: 60 };
/** Customer payment terms (days) before a credit balance is overdue — to confirm. */
export const TERMS_DAYS = MX.TERMS_DAYS;

/** Cut company-wide data down to what one person may see (roles document §7). Prices / money are dropped for loaders,
 *  receivers and drivers; sales and selling prices are directors-only; truck costs for directors and Testfie. */
export function scopeSource(src: DashSource, v: Viewer): DashSource & { pricesHidden: boolean } {
  const dir = A.isDirector(v);
  const feats = new Set<FeatureKey>(featuresFor(v.roles));
  const prices = A.seesPrices(v);
  const lpOfPo = new Map(src.pos.map((p) => [p.id, p.supplierId]));
  const myCps = src.warehouses.filter((w) => v.warehouseIds.includes(w.id)).map((w) => w.checkpointId);
  const myRc = [...new Set(src.warehouses.filter((w) => v.warehouseIds.includes(w.id)).map((w) => w.receivingCompanyId))];
  const shipments = src.shipments.filter((s) => (dir ? A.seesRoute(v, s.legs[0]?.routeId ?? '') || s.legs.some((l) => A.seesRoute(v, l.routeId)) : A.seesShipment(v, s, { loadingPointId: lpOfPo.get(s.poId) ?? null, myWarehouseCps: myCps })));
  const shipIds = new Set(shipments.map((s) => s.id));
  const plans = src.plans.filter((p) => A.orderAccess(v, p, myRc) !== null).map((p) => A.orderFor(v, p, myRc));
  const pos = src.pos.filter((p) => { const pl = src.plans.find((x) => x.id === p.planId); return A.orderAccess(v, { entityId: p.entityId, supplierId: p.supplierId, lines: pl?.lines ?? [] }, myRc) !== null; });
  const loadings = src.loadings.filter((l) => dir || has(v, 'truck_planner') || (has(v, 'planner') && A.seesPair(v, l.entityId, l.loadingPointId)) || (has(v, 'loader') && v.loadingPointIds.includes(l.loadingPointId)))
    .map((l) => (prices ? l : (A.loadingWithoutPrice(l) as typeof l)));
  const moneyTrips = prices && (dir || feats.has('truck-expenses'));
  const whOk = (w: ID) => dir || (has(v, 'receiver') && v.warehouseIds.includes(w));
  const acks = src.acks.filter((a) => shipIds.has(a.shipmentId) && (dir || has(v, 'planner') || (has(v, 'receiver') && v.warehouseIds.includes(a.warehouseId))));
  return {
    ...src, pricesHidden: !prices,
    shipments, plans, pos, loadings, acks,
    costs: moneyTrips ? src.costs.filter((c) => shipIds.has(c.shipmentId)) : [], payments: moneyTrips ? src.payments.filter((p) => shipIds.has(p.shipmentId)) : [],
    sales: feats.has('sales') ? src.sales : [],
    clientPayments: feats.has('sales') ? src.clientPayments : [],
    cashEntries: dir || feats.has('warehouse-expenses') ? src.cashEntries?.filter((e) => dir || !e.warehouseId || M.seesWarehouse(v, e.warehouseId)) : [],
    supplierEntries: prices && (dir || feats.has('purchase-orders')) ? src.supplierEntries : [],
    moves: src.moves.filter((m) => whOk(m.warehouseId)),
    stock: src.stock.filter((r) => whOk(r.warehouseId)).map((r) => (prices ? r : { ...r, landedCostPerCase: 0 })),
    priceList: prices ? src.priceList : [],
    periodPlans: dir || has(v, 'planner') ? (src.periodPlans ?? []).map((pp) => (dir ? pp : { ...pp, lines: pp.lines.filter((l) => A.seesPair(v, pp.entityId, l.supplierId)) })) : [],
    expenses: feats.has('warehouse-expenses') ? (src.expenses ?? []).filter((e) => M.seesWarehouse(v, e.warehouseId)) : [],
    sellingPrices: feats.has('selling-prices') ? src.sellingPrices ?? [] : [],
    reexports: feats.has('re-export') ? (src.reexports ?? []).filter((o) => M.seesReexport(v, o)) : [],
    fees: feats.has('transport-fees') ? (src.fees ?? []).filter((f) => shipIds.has(f.shipmentId)) : null,
    users: feats.has('users') ? src.users ?? [] : null,
    waiting: (src.waiting ?? []).filter((w) => A.seesLoadingPoint(v, w.loadingPointId)),
  };
}

/** Dashboard filters inside the scope: supplier (loading point), route, warehouse, product, company. Dates stay with each builder. */
export function narrow<T extends DashSource>(src: T, f: DashFilter): T {
  const { entityId: e, supplierId: s, routeId: r, warehouseId: w, productId: p } = f;
  if (!e && !s && !r && !w && !p) return src;
  const lpOfPo = new Map(src.pos.map((x) => [x.id, x.supplierId]));
  const shOk = (x: Shipment) => (!e || x.entityId === e) && (!s || lpOfPo.get(x.poId) === s) && (!r || x.legs.some((l) => l.routeId === r)) && (!w || x.warehouseId === w || x.fromWarehouseId === w) && (!p || x.legs.some((l) => l.lines.some((ln) => ln.productId === p)));
  const shipments = src.shipments.filter(shOk); const ids = new Set(shipments.map((x) => x.id));
  const planOk = (x: Plan) => (!e || x.entityId === e) && (!s || x.supplierId === s) && (!p || x.lines.some((l) => l.productId === p)) && (!r || x.lines.some((l) => l.routeId === r));
  const plans = src.plans.filter(planOk); const planIds = new Set(plans.map((x) => x.id));
  const whp = (x: { warehouseId: ID; productId?: ID; entityId?: ID }) => (!w || x.warehouseId === w) && (!p || !x.productId || x.productId === p) && (!e || !x.entityId || x.entityId === e);
  return {
    ...src, shipments, plans,
    pos: src.pos.filter((x) => planIds.has(x.planId) || (!p && !r && (!e || x.entityId === e) && (!s || x.supplierId === s))),
    loadings: src.loadings.filter((x) => (!e || x.entityId === e) && (!s || x.loadingPointId === s) && (!p || x.lines.some((l) => l.productId === p))),
    acks: src.acks.filter((a) => ids.has(a.shipmentId)).map((a) => (p ? { ...a, lines: a.lines.filter((l) => l.productId === p) } : a)),
    costs: src.costs.filter((c) => ids.has(c.shipmentId)), payments: src.payments.filter((x) => ids.has(x.shipmentId)),
    sales: src.sales.filter((x) => (!w || x.warehouseId === w) && (!e || x.entityId === e) && (!p || x.lines.some((l) => l.productId === p))).map((x) => (p ? { ...x, lines: x.lines.filter((l) => l.productId === p) } : x)),
    moves: src.moves.filter(whp), stock: src.stock.filter(whp),
    expenses: (src.expenses ?? []).filter((x) => !w || x.warehouseId === w),
    clientPayments: src.clientPayments?.filter((x) => (!w || x.warehouseId === w) && (!e || x.entityId === e)),
    reexports: (src.reexports ?? []).filter((x) => (!w || x.fromWarehouseId === w || x.toWarehouseId === w) && (!e || x.entityId === e)),
    fees: src.fees ? src.fees.filter((x) => ids.has(x.shipmentId)) : src.fees,
    waiting: (src.waiting ?? []).filter((x) => (!s || x.loadingPointId === s) && (!e || x.entityId === e)),
  };
}

/** Filter choices inside the caller's scope (suppliers / routes / warehouses / products they have records for). */
export function filterOptions(src: DashSource, v: Viewer): DashResponse['options'] {
  const dir = A.isDirector(v);
  const suppliers = new Set<ID>(); const routes = new Set<ID>(); const warehouses = new Set<ID>(); const products = new Set<ID>();
  for (const p of src.plans) { suppliers.add(p.supplierId); for (const l of p.lines) { products.add(l.productId); routes.add(l.routeId); } }
  for (const l of src.loadings) suppliers.add(l.loadingPointId);
  for (const s of src.shipments) { warehouses.add(s.warehouseId); for (const l of s.legs) { routes.add(l.routeId); for (const x of l.lines) products.add(x.productId); } }
  for (const m of src.moves) { warehouses.add(m.warehouseId); products.add(m.productId); }
  // FX-12: every product on the list, not only those with records (a loader keeps those of their own loading point)
  if (dir || !has(v, 'loader')) for (const p of src.products) if ((p as { active?: boolean }).active !== false) products.add(p.id);
  // FX-20: every active supplier for the directors and the planner (within the planner's pairs, when there are any)
  if (dir || has(v, 'planner')) for (const s of src.suppliers) if (s.active !== false && (dir || !v.pairs?.length || v.pairs.some((p) => p.supplierId === s.id))) suppliers.add(s.id);
  if (!dir && has(v, 'receiver')) for (const w of [...warehouses]) if (!v.warehouseIds.includes(w)) warehouses.delete(w);
  if (has(v, 'loader') && !dir) for (const s of [...suppliers]) if (!v.loadingPointIds.includes(s)) suppliers.delete(s);
  if (v.routeIds?.length) for (const r of [...routes]) if (!v.routeIds.includes(r)) routes.delete(r);
  return { suppliers: [...suppliers], routes: [...routes], warehouses: [...warehouses], products: [...products] };
}

// ======================================================================================================
// BUILD
// ======================================================================================================
type Src = DashSource & { pricesHidden: boolean };
interface Ctx {
  src: Src; raw: DashSource; v: Viewer; f: DashFilter; now: number;
  period: DashPeriod; prev: DashPeriod; from: number; to: number;
  /** USD, consolidated (scopeReportData) */ usd: ReportData;
  memo: Map<string, unknown>;
  /** V3-95: a warehouse manager's own warehouses in view (All my warehouses): cash at start per warehouse, never the company's */ whSet?: ID[];
}
const memo = <T>(c: Ctx, k: string, fn: () => T): T => { if (!c.memo.has(k)) c.memo.set(k, fn()); return c.memo.get(k) as T; };
/** docs/18: the shared figures (metrics.ts) over this dashboard's scoped, filtered data. */
const fig = (c: Ctx): MetricSource => memo(c, 'fig', () => ({
  now: c.now, shipments: c.src.shipments, stopsOf: names(c.src).stops, loadings: c.src.loadings, pos: c.src.pos,
  stock: c.src.pricesHidden ? undefined : c.src.stock, sales: c.usd.sales, fees: c.src.fees ?? undefined,
  feeDays: { amber: M.feesConfig(c.raw.config).amberDays, red: M.feesConfig(c.raw.config).redDays },
}));
const fleetNow = (c: Ctx) => memo(c, 'fleet', () => MX.fleetFigures({ shipments: c.src.shipments, stopsOf: names(c.src).stops, now: c.now }));
const fmtDay = (ms: number) => dateText(ms, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const periodOf = (from: number, to: number): DashPeriod => ({ from: iso(from), to: iso(to), label: `${fmtDay(from)} – ${fmtDay(to - 1)}` });

/** Names for ids (from the reference data in the source). */
function names(src: DashSource) {
  const P = new Map(src.products.map((p) => [p.id, p])); const T = new Map(src.trucks.map((x) => [x.id, x])); const R = new Map(src.routes.map((x) => [x.id, x]));
  const W = new Map(src.warehouses.map((x) => [x.id, x])); const S = new Map(src.suppliers.map((x) => [x.id, x])); const C = new Map(src.checkpoints.map((x) => [x.id, x]));
  const Pv = new Map(src.providers.map((x) => [x.id, x])); const D = new Map(src.drivers.map((x) => [x.id, x])); const E = new Map(src.entities.map((x) => [x.id, x]));
  return {
    product: (id: ID) => { const p = P.get(id); return p ? `${p.brand} ${p.pack}`.trim() : id; },
    category: (id: ID) => P.get(id)?.category ?? 'other',
    truck: (id: ID) => T.get(id)?.reg ?? id, truckProvider: (id: ID) => T.get(id)?.providerId ?? null,
    route: (id: ID) => R.get(id)?.name ?? id, stops: (id: ID) => R.get(id)?.stops ?? [],
    warehouse: (id: ID) => { const w = W.get(id); return w ? warehouseName(w) : id; }, warehouseCp: (id: ID) => W.get(id)?.checkpointId,
    supplier: (id: ID) => { const s = S.get(id); return s ? `${s.code} ${s.city}` : id; },
    checkpoint: (id?: ID) => (id ? C.get(id)?.name ?? id : ''), checkpointKind: (id: ID) => C.get(id)?.kind,
    provider: (id?: ID | null) => (id ? Pv.get(id)?.name ?? id : 'Unknown provider'), driver: (id: ID) => D.get(id)?.name ?? '',
    entity: (id: ID) => E.get(id)?.shortName ?? id,
  };
}

export function buildDashboards(raw: DashSource, v: Viewer, keys: DashKey[], f: DashFilter = {}): DashResponse {
  const now = raw.now;
  const scoped = narrow(scopeSource(raw, v), f);
  const def = resolvePeriod('last-30', now);
  const from = f.from && Number.isFinite(t(f.from)) ? t(f.from) : t(def.from);
  const to = f.to && Number.isFinite(t(f.to)) ? Math.max(t(f.to), from + DAY) : t(def.to);
  const len = to - from;
  const usd = scopeReportData(scoped, { entityId: f.entityId });
  const c: Ctx = { src: scoped, raw, v, f, now, from, to, period: periodOf(from, to), prev: periodOf(from - len, from), usd, memo: new Map() };
  const results: DashResponse['results'] = {};
  for (const k of keys) {
    const b = BUILDERS[k];
    if (!b || !canSeeDash(v, k)) continue;
    const out = b(c);
    const meta = dashDef(k)!;
    results[k] = { key: k, title: meta.title, generatedAt: iso(now), pricesHidden: scoped.pricesHidden, period: c.period, currency: null, unit: '', ...out } as DashResult;
  }
  return { generatedAt: iso(now), home: homeFor(v), available: dashboardsFor(v).map((x) => x.key), options: filterOptions(scoped, v), results };
}
type Out = Omit<DashResult, 'key' | 'title' | 'generatedAt' | 'pricesHidden' | 'period' | 'currency' | 'unit'> & Partial<Pick<DashResult, 'period' | 'currency' | 'unit'>>;
const out = (data: unknown, o: { definition: string; freshness: string | null; empty: boolean; unit?: string; currency?: 'USD' | null; period?: DashPeriod | null }): Out => ({ data, ...o });

// ---- shared facts --------------------------------------------------------------------------------------------------
/** Performance report (landed cost v2) for a period — directors only (money). */
function perf(c: Ctx, from: number, to: number, level: 'product' | 'company' | 'warehouse' = 'product'): PerformanceReport | null {
  if (c.src.pricesHidden || !c.src.sales.length && !c.src.costs.length) return null;
  return memo(c, `perf|${from}|${to}|${level}`, () => performanceReport({ ...c.src, expenses: c.src.expenses ?? [], sellingPrices: c.src.sellingPrices ?? [], allocation: c.raw.config?.costs?.allocation ?? 'quantity', split: c.raw.commonSplit ?? 'cases' },
    { from: iso(from), to: iso(to), entityId: c.f.entityId, warehouseId: c.f.warehouseId, productId: c.f.productId, level }));
}
const months = (now: number, n: number) => {
  const d0 = new Date(now); const out: { key: string; from: number; to: number }[] = [];
  for (let i = n - 1; i >= 0; i--) { const a = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - i, 1), b = Math.min(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - i + 1, 1), now + 1); out.push({ key: new Date(a).toISOString().slice(0, 7), from: a, to: b }); }
  return out;
};

/** Desk rows (truck state, where, ETA) for trucks on visible, unfinished trips. */
/** V3-49 (UI-A9): trips loaded in the period with no agreed transport price yet (goods transfers have none). One count for
 *  the Fees KPI and the footnote under the trip expenses. */
const noAgreedPrice = (c: Ctx) => (c.src.fees ?? []).filter((x) => inPeriod(c, x.loadedAt) && !x.reexport && x.agreedUsd === null).length;
function desk(c: Ctx): TruckRow[] {
  return memo(c, 'desk', () => {
    const n = names(c.src);
    const active = c.src.shipments.filter((s) => s.legs.some(ACTIVE));
    const truckIds = new Set(active.flatMap((s) => s.legs.filter(ACTIVE).map((l) => l.truckId)));
    return truckDesk({ trucks: c.src.trucks.filter((x) => truckIds.has(x.id)), providers: c.src.providers, drivers: c.src.drivers, waiting: [], shipments: active, checkpoints: c.src.checkpoints, suppliers: c.src.suppliers, stopsOf: n.stops, now: c.now })
      .filter((r) => r.state !== 'Idle' && r.state !== 'Waiting');
  });
}
const legOf = (c: Ctx, r: TruckRow) => c.src.shipments.find((s) => s.id === r.shipmentId)?.legs.find((l) => l.id === r.legId);
const followUp = (c: Ctx) => c.src.people?.find((p) => p.roles.includes('truck_planner'))?.name ?? 'Transport manager';
const receiverOf = (c: Ctx, wh: ID) => c.src.people?.find((p) => p.roles.includes('receiver') && p.warehouseIds?.includes(wh))?.name ?? null;
const plannerOf = (c: Ctx, e: ID, s: ID) => (c.src.people?.find((p) => p.roles.includes('planner') && (p.pairs ?? []).some((x) => x.entityId === e && x.supplierId === s)) ?? c.src.people?.find((p) => p.roles.includes('planner') && !p.pairs?.length))?.name ?? null; // a planner without pairs buys from everyone
const casesOn = (s: Shipment) => sum(s.legs[0]?.lines ?? [], (l) => l.loadedQty);
const finalAck = (c: Ctx, s: Shipment): Acknowledgement | undefined => { const last = s.legs.at(-1); return last?.ackId ? c.src.acks.find((a) => a.id === last.ackId) : undefined; };

/** One purchase order with what was ordered, loaded and delivered, its stage and value. */
interface PoFact {
  id: ID; ref: string; entityId: ID; supplierId: ID; date: string; stage: 'Created' | 'Sent' | 'Loading' | 'On the road' | 'Delivered';
  ordered: number; loaded: number | null; delivered: number | null; trucks: number; trucksLoaded: number; value: number | null;
  docs: number; photos: number; lastAt: string | null; daysWaiting: number | null; routeId?: ID | null;
}
function poFacts(c: Ctx): PoFact[] {
  return memo(c, 'po', () => {
    const rawPlans = new Map(c.raw.plans.map((p) => [p.id, p]));
    const rawPos = c.raw.pos;
    const visible = c.src.pos.filter((p) => !p.supersededById && p.status !== 'Deleted' && p.status !== 'Awaiting approval'); // docs/09 §4
    return visible.map((po) => {
      const rootId = po.revisionOf ?? po.id;
      const chain = new Set([rootId, ...rawPos.filter((x) => x.revisionOf === rootId).map((x) => x.id)]);
      // ordered = the latest office version (original or office update), before any revision made at loading (docs/09 §4)
      const root = rawPos.filter((x) => chain.has(x.id) && x.revisionKind !== 'revised at loading').sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0))[0] ?? po;
      const rootPlan = rawPlans.get(root.planId); const curPlan = c.src.plans.find((x) => x.id === po.planId);
      const ordered = sum(rootPlan?.lines ?? curPlan?.lines ?? [], (l) => l.qty);
      const trucks = new Set((rootPlan?.lines ?? curPlan?.lines ?? []).map((l) => l.truckNo)).size;
      const lds = c.src.loadings.filter((l) => chain.has(l.poId));
      const done = lds.filter((l) => l.status === 'Loaded');
      const shs = c.src.shipments.filter((s) => chain.has(s.poId) && !s.fromWarehouseId);
      const acks = shs.map((s) => finalAck(c, s)).filter((a): a is Acknowledgement => !!a);
      // the order's stage = its least advanced truck: still loading (or not started) → Loading / Raised; all loaded and left → Dispatched
      const allDelivered = shs.length > 0 && shs.length >= trucks && shs.every((s) => s.status === 'Acknowledged');
      const left = (s: Shipment) => s.legs.some((l) => l.departedAt || l.passes[0]?.departedAt);
      const stage: PoFact['stage'] = allDelivered ? 'Delivered' : shs.some(left) ? 'On the road' : done.length ? 'Loading' : po.sentAt ? 'Sent' : 'Created';
      const prices = curPlan && !curPlan.pricesHidden && !c.src.pricesHidden;
      const value = prices ? r2(sum(curPlan!.lines, (l) => l.qty * (l.price ?? 0))) : null;
      const docs = lds.flatMap((l) => l.documents ?? []);
      const loadedQty = done.length ? sum(done, (l) => sum(l.lines, (x) => x.loadedQty)) : null;
      const raised = t(po.approvedAt) || t(po.date);
      return {
        id: po.id, ref: po.ref, entityId: po.entityId, supplierId: po.supplierId, date: po.date, stage, ordered, loaded: loadedQty,
        delivered: acks.length ? sum(acks, (a) => sum(a.lines, (l) => l.received)) : null, trucks, trucksLoaded: done.length, value,
        docs: docs.filter((x) => x.kind !== 'photo' && x.kind !== 'signature').length, photos: docs.filter((x) => x.kind === 'photo').length,
        lastAt: newest(po.date, po.approvedAt, done.map((l) => l.loadedAt), acks.map((a) => a.at)),
        routeId: (curPlan ?? rootPlan)?.lines[0]?.routeId ?? null,
        daysWaiting: done.length < trucks && Number.isFinite(raised) ? Math.max(0, Math.floor((c.now - raised) / DAY)) : null,
      };
    });
  });
}
const inPeriod = (c: Ctx, at?: string | null) => { const x = t(at); return x >= c.from && x < c.to; };

// ---- alerts (C-P1-28) — derived from the records the person may see ----------------------------------------------------------
export type AlertKind = 'Delay' | 'No update' | 'Not acknowledged' | 'Shortage / damage' | 'Unpaid fee' | 'Agreed price missing' | 'Order waiting' | 'Low stock' | 'No expenses';
export interface DashAlert {
  id: string; kind: AlertKind; severity: 'critical' | 'high' | 'medium' | 'low'; impact: 'High' | 'Medium' | 'Low';
  title: string; detail: string; owner: string | null; due: string | null; status: string; href: string; at: string | null;
}
function alerts(c: Ctx): DashAlert[] {
  return memo(c, 'alerts', () => {
    const n = names(c.src); const out: DashAlert[] = []; const tf = followUp(c);
    for (const r of desk(c)) {
      const leg = legOf(c, r); if (!leg) continue;
      const href = `#/shipments/${r.shipmentId}`;
      const route = n.route(leg.routeId);
      if (r.state === 'Delayed') {
        const issue = r.issues[0]; const late = r.eta && r.eta.state === 'Late' ? r.eta.hours : 0;
        // a stopped truck or one half a day behind is the most urgent thing on the list
        const sev = late >= 12 || issue ? 'critical' : 'high';
        out.push({ id: `delay-${r.legId}`, kind: 'Delay', severity: sev, impact: 'High', title: `${r.truck.reg} ${issue ? `stopped: ${issue.reason}` : `${Math.round(late)} h behind plan`}`, detail: `${route} · ${r.where}`, owner: tf, due: issue?.at ?? iso(c.now - late * H), status: 'Open', href, at: issue?.at ?? lastUpdate(leg) });
      }
      const last = lastUpdate(leg);
      if (r.state !== 'Loading' && r.state !== 'Arrived' && last) {
        const gap = (c.now - t(last)) / H;
        if (gap > UPDATE_GAP.amber) out.push({ id: `quiet-${r.legId}`, kind: 'No update', severity: gap > UPDATE_GAP.red * 2 ? 'high' : gap > UPDATE_GAP.red ? 'medium' : 'low', impact: 'Medium', title: `No update from ${r.truck.reg} for ${Math.round(gap)} h`, detail: `${route} · ${r.where}`, owner: tf, due: iso(t(last) + UPDATE_GAP.red * H), status: 'Open', href, at: last });
      }
      if (r.state === 'Arrived') {
        const arr = leg.passes.at(-1)?.arrivedAt;
        if (arr && c.now - t(arr) > 24 * H) { const wh = c.src.shipments.find((s) => s.id === r.shipmentId)?.warehouseId ?? ''; out.push({ id: `ack-${r.legId}`, kind: 'Not acknowledged', severity: c.now - t(arr) > 72 * H ? 'high' : 'medium', impact: 'Medium', title: `${r.truck.reg} arrived ${Math.round((c.now - t(arr)) / DAY)} d ago, not acknowledged`, detail: `${n.warehouse(wh)} · ${r.shipmentRef}`, owner: receiverOf(c, wh), due: iso(t(arr) + 24 * H), status: 'Waiting for the receiver', href, at: arr }); }
      }
    }
    for (const a of c.src.acks) {
      if (c.now - t(a.at) > 14 * DAY) continue;
      const exp = sum(a.lines, (l) => l.expected), lost = sum(a.lines, (l) => Math.max(0, l.expected - l.received) + l.damaged);
      if (lost <= 0) continue;
      const share = exp ? lost / exp : 0; const sh = c.src.shipments.find((s) => s.id === a.shipmentId);
      const reasons = [...new Set(a.lines.filter((l) => l.reason).map((l) => l.reason))].join(', ');
      out.push({ id: `loss-${a.id}`, kind: 'Shortage / damage', severity: share >= 0.02 || lost >= 50 ? 'high' : 'medium', impact: lost >= 50 ? 'High' : 'Medium', title: `${lost} cases short or damaged · ${sh?.ref ?? a.shipmentId}`, detail: `${n.warehouse(a.warehouseId)}${reasons ? ` · ${reasons}` : ' · no reason given'}`, owner: receiverOf(c, a.warehouseId) ?? a.receiverName, due: iso(t(a.at) + 2 * DAY), status: 'Awaiting review', href: `#/shipments/${a.shipmentId}`, at: a.at });
    }
    for (const x of c.src.fees ?? []) {
      if (x.flag === 'red' || x.flag === 'amber') out.push({ id: `fee-${x.shipmentId}`, kind: 'Unpaid fee', severity: x.flag === 'red' ? 'high' : 'medium', impact: 'Medium', title: `Transport fee ${x.status.toLowerCase()} for ${x.ageDays} days · ${x.ref}`, detail: `${n.provider(x.providerId)} · balance USD ${Math.round(x.balanceUsd ?? 0).toLocaleString('en-US')}`, owner: 'Directors', due: x.loadedAt ? iso(t(x.loadedAt) + (c.raw.config?.fees?.redDays ?? 30) * DAY) : null, status: x.status, href: `#/trucks?tab=costs&q=${encodeURIComponent(x.ref)}`, at: x.loadedAt });
      else if (x.status === 'Not recorded' && x.ageDays >= 2 && !x.reexport) out.push({ id: `agreed-${x.shipmentId}`, kind: 'Agreed price missing', severity: 'low', impact: 'Medium', title: `Agreed transport price not recorded · ${x.ref}`, detail: `${n.truck(x.truckId)} · loaded ${x.ageDays} d ago`, owner: tf, due: x.loadedAt ? iso(t(x.loadedAt) + DAY) : null, status: 'Not recorded', href: '#/trucks', at: x.loadedAt });
    }
    for (const p of poFacts(c)) {
      if (p.stage === 'Delivered' || p.daysWaiting === null) continue;
      // V3-23: with expected days set, the order is late after its own date; otherwise after 3 days as before
      const due = p.routeId !== undefined ? expectedDates(p.date, expectedFor(c.src.expectedDays, p.supplierId, p.routeId)).load : null;
      if (due) {
        const late = Math.floor((c.now - Date.parse(`${due}T23:59:59Z`)) / DAY) + 1;
        if (late >= 1) out.push({ id: `po-${p.id}`, kind: 'Order waiting', severity: late > 4 ? 'high' : 'medium', impact: 'Medium', title: `${p.ref} not loaded, expected ${late} d ago`, detail: `${n.entity(p.entityId)}–${n.supplier(p.supplierId)} · expected to load ${due}`, owner: plannerOf(c, p.entityId, p.supplierId), due: `${due}T00:00:00.000Z`, status: 'Late', href: `#/pos/${p.id}`, at: p.date });
        continue;
      }
      if (p.daysWaiting < 3) continue;
      out.push({ id: `po-${p.id}`, kind: 'Order waiting', severity: p.daysWaiting > 7 ? 'medium' : 'low', impact: p.daysWaiting > 7 ? 'Medium' : 'Low', title: `${p.ref} raised ${p.daysWaiting} d ago, not loaded`, detail: `${n.entity(p.entityId)}–${n.supplier(p.supplierId)} · ${p.ordered.toLocaleString('en-US')} cases`, owner: plannerOf(c, p.entityId, p.supplierId), due: iso(t(p.date) + 7 * DAY), status: 'Waiting to load', href: `#/pos/${p.id}`, at: p.date });
    }
    if (c.src.moves.length) for (const x of stockItems(c).filter((i) => i.cover !== null && i.cover < 7 && i.held > 0).slice(0, 6))
      out.push({ id: `stock-${x.productId}`, kind: 'Low stock', severity: x.cover! < 3 ? 'high' : 'medium', impact: 'High', title: `${x.label}: ${x.cover} days of stock left`, detail: `${x.held} cases held · ${x.perDay} cases/day`, owner: plannerOf(c, '', '') ?? 'Purchasing', due: iso(c.now + Math.max(0, x.cover!) * DAY), status: 'Reorder', href: '#/stock', at: null });
    const day = new Date(c.now).getUTCDate();
    if ((c.src.expenses?.length ?? 0) > 0 && day > 7) {
      const month = iso(c.now).slice(0, 7);
      const whs = [...new Set((c.src.expenses ?? []).map((e) => e.warehouseId))];
      for (const w of whs) if (!(c.src.expenses ?? []).some((e) => e.warehouseId === w && e.date.startsWith(month)))
        out.push({ id: `exp-${w}`, kind: 'No expenses', severity: 'low', impact: 'Low', title: `${n.warehouse(w)}: no expense entries this month`, detail: 'Rent, salary, utilities … recorded monthly', owner: receiverOf(c, w), due: null, status: 'Reminder', href: '#/warehouse-expenses', at: null });
    }
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || t(a.due) - t(b.due));
  });
}
const SEV_COL = (s: DashAlert['severity']) => (s === 'critical' || s === 'high' ? 'High' : s === 'medium' ? 'Medium' : 'Low');

// ---- stock items (quantities only) ---------------------------------------------------------------------------------------------
interface StockItem { productId: ID; label: string; held: number; movedOut: number; damaged: number; short: number; sold30: number; perDay: number; cover: number | null }
function stockItems(c: Ctx): StockItem[] {
  return memo(c, 'stock', () => {
    const n = names(c.src);
    const rows = M.warehouseStock(c.src.moves, c.src.acks, { from: c.now - 30 * DAY, to: c.now + 1 });
    const by = new Map<ID, StockItem>();
    for (const r of rows) {
      const x = by.get(r.productId) ?? { productId: r.productId, label: n.product(r.productId), held: 0, movedOut: 0, damaged: 0, short: 0, sold30: 0, perDay: 0, cover: null };
      x.held += r.held; x.movedOut += r.movedOut + r.transfersOut; x.damaged += r.damaged; x.short += r.short; x.sold30 += r.sold; by.set(r.productId, x);
    }
    return [...by.values()].filter((x) => x.held > 0 || x.sold30 > 0).map((x) => { const perDay = x.sold30 / 30; return { ...x, perDay: r1(perDay), cover: perDay > 0 ? Math.round(Math.max(0, x.held) / perDay) : null }; })
      .sort((a, b) => (a.cover ?? 1e9) - (b.cover ?? 1e9));
  });
}

// ======================================================================================================
// DIRECTORS' TODAY VIEW (C-05, 26 Oct 2026) — one call for the directors' home: four headline figures, daily sales and
// profit, what needs a decision today, stock health, sales by company / warehouse and the top products. Everything comes
// from the same facts as the other dashboards (performance report = landed cost v2, truck desk, alerts, stock items).
// ======================================================================================================
export interface TodayKpi {
  /** null = no records yet (never a fake zero) */ value: number | null; prev: number | null;
  /** daily (or weekly) values for the sparkline, oldest first; null when there is nothing to draw */ spark: (number | null)[] | null;
}
export interface TodayDecision {
  key: 'approvals' | 'trucks' | 'fees' | 'stock' | 'acks' | 'prices';
  label: string; /** null = this person / setup has no data for it */ count: number | null; value: number | null;
  detail: string; owner: string; href: string; severity: 'critical' | 'high' | 'medium' | 'low';
}
export interface TodayData {
  period: DashPeriod; prev: DashPeriod; mtd: boolean;
  sales: TodayKpi; profit: TodayKpi & { margin: number | null; prevMargin: number | null; estimated: boolean };
  cash: TodayKpi & { overdue: number | null; customers: number; collectedShare: number | null };
  trucks: TodayKpi & { delayed: number; arrivingToday: number; onTimeWeek: number | null; arrivedWeek: number };
  daily: { day: string; sales: number | null; profit: number | null }[];
  decisions: TodayDecision[];
  stock: { bands: { key: 'risk' | 'low' | 'healthy' | 'over' | 'nosales'; label: string; cases: number; value: number | null; products: number }[]; value: number | null; cases: number } | null;
  distribution: {
    companies: { entityId: ID; label: string; week: number | null; month: number | null }[];
    warehouses: { warehouseId: ID; label: string; week: number | null; month: number | null }[];
  };
  /** V3-40: money spent in the period, USD: costs of trucks loaded in it, and warehouse expenses dated in it (null = not for this person) */
  spend: { transport: number | null; warehouse: number | null };
  top: { productId: ID; brand: string; pack: string; warehouses: string[]; perWeek: number; cases: number; revenue: number; margin: number | null; cover: number | null }[];
  targetMargin: number; cover: typeof COVER; terms: number;
  owed: {
    terms: number; total: number | null; overdue: number | null;
    bands: { name: string; value: number; tone: 'good' | 'warn' | 'bad' }[];
    top: { customer: string; value: number }[];
  };
}

// ---- design v3 Management · Overview (V3-10): the report's indicators from the same builders as the dashboards --------
export interface MgmtKpi { value: number | null; prev: number | null; spark: (number | null)[] | null }
export interface MgmtOverview {
  period: DashPeriod; prev: DashPeriod; targetMargin: number;
  kpis: { revenue: MgmtKpi; profit: MgmtKpi; margin: MgmtKpi; cases: MgmtKpi & { top: string | null }; landed: { value: number | null; warehouse: number | null }; flagged: { count: number; urgent: number } };
  waterfall: { label: string; value: number; kind: 'total' | 'step' }[];
  decisions: TodayData['decisions'];
  byMonth: { month: string; sales: number; profit: number }[];
  byWarehouse: { warehouseId: ID; label: string; sales: number; profit: number; margin: number | null }[];
  per100: { label: string; value: number }[];
  brands: { best: { label: string; margin: number; revenue: number }[]; weakest: { label: string; margin: number; revenue: number }[] };
}
function mgmtOverview(c: Ctx): Out {
  const cur = perf(c, c.from, c.to), old = perf(c, t(c.prev.from), t(c.prev.to));
  const n = names(c.src);
  // names as the report shows them: "Brand pack" and "Country – Town" (performance rows carry ids as labels)
  const whLabel = (id: ID) => { const w = c.src.warehouses.find((x) => x.id === id) as { country?: string; town?: string } | undefined; return w?.country && w?.town ? `${w.country} – ${w.town}` : n.warehouse(id); };
  const ms = months(c.now, 12);
  const byM = ms.map((m) => { const r = perf(c, m.from, m.to); return { month: m.key, sales: r2(r?.totals.revenue ?? 0), profit: r2(MX.profitOf(r) ?? 0), margin: MX.marginOf(r), cases: r?.totals.qtySold ?? 0 }; });
  const spark = (k: 'sales' | 'profit' | 'margin' | 'cases') => (byM.some((x) => x.sales) ? byM.slice(-6).map((x) => x[k]) : null);
  const T = cur?.totals, P = old?.totals;
  const topRow = (cur?.rows ?? []).filter((r) => r.qtySold > 0).sort((a, b) => b.qtySold - a.qtySold)[0];
  const today = directorToday(c).data as TodayData;
  const wh = perf(c, c.from, c.to, 'warehouse');
  const rev = T?.revenue ?? 0;
  const share = (v: number) => (rev > 0 ? r2((v / rev) * 100) : 0);
  const otherCosts = cur?.otherCosts ?? 0;
  const ranked = (cur?.rows ?? []).filter((r) => r.qtySold > 0 && r.margin !== null && r.revenue > 0).map((r) => ({ label: r.productId ? n.product(r.productId) : r.label, margin: r.margin!, revenue: r2(r.revenue) }));
  const data: MgmtOverview = {
    period: c.period, prev: c.prev, targetMargin: cur?.targetMargin ?? 0.2,
    kpis: {
      revenue: { value: T ? r2(T.revenue) : null, prev: P ? r2(P.revenue) : null, spark: spark('sales') },
      // BUG-16: the registry's profit (after other costs), as on Home and in the breakdown below
      profit: { value: MX.profitOf(cur), prev: MX.profitOf(old), spark: spark('profit') },
      margin: { value: MX.marginOf(cur), prev: MX.marginOf(old), spark: spark('margin') },
      cases: { value: T?.qtySold ?? null, prev: P?.qtySold ?? null, spark: spark('cases'), top: topRow?.productId ? n.product(topRow.productId) : topRow?.label ?? null },
      landed: { value: T ? r2(T.landedCost) : null, warehouse: T ? r2(T.warehouseCost) : null },
      flagged: { count: today.decisions.reduce((a, d) => a + (d.count ?? 0), 0), urgent: today.decisions.filter((d) => d.severity === 'critical' || d.severity === 'high').reduce((a, d) => a + (d.count ?? 0), 0) },
    },
    waterfall: cur?.waterfall ?? [],
    decisions: today.decisions,
    byMonth: byM.map(({ month, sales, profit }) => ({ month, sales, profit })),
    byWarehouse: (wh?.rows ?? []).filter((r) => r.warehouseId).map((r) => ({ warehouseId: r.warehouseId!, label: whLabel(r.warehouseId!), sales: r2(r.revenue), profit: r2(r.profit), margin: r.margin })).sort((a, b) => b.sales - a.sales),
    per100: T && rev > 0 ? [
      { label: 'Goods', value: share(T.cogsGoods) }, { label: 'Transport', value: share(T.cogsTruck) }, { label: 'Warehouse', value: share(T.cogsWarehouse) },
      ...(otherCosts ? [{ label: 'Other costs', value: share(otherCosts) }] : []), { label: 'Profit', value: share(T.profit - otherCosts) },
    ] : [],
    // V3-49 (UI-A23): a brand is in one list only; with few brands each list takes its half
    brands: (() => { const byM = [...ranked].sort((a, b) => b.margin - a.margin), k = Math.min(5, Math.ceil(byM.length / 2)); return { best: byM.slice(0, k), weakest: byM.slice(k).reverse().slice(0, 5) }; })(),
  };
  return out(data, {
    definition: `${PERFORMANCE_METHOD} Figures for ${c.period.label}, compared with ${c.prev.label}. The same figures as the other reports.`,
    currency: 'USD', unit: 'USD · cases', period: c.period,
    freshness: newest(c.usd.sales.map((s) => s.at)),
    empty: !T || (!T.revenue && !T.landedCost),
  });
}

// ---- design v3 Management · Plans and orders (V3-10 step 2): the planned-vs-actual report, as on Live dashboards --------
export interface MgmtPlans {
  range: { from: string; to: string; label: string }; measures: PvMeasures;
  months: { month: string; planned: number; ordered: number }[];
  byBrand: { productId: ID; label: string; planned: number; ordered: number; usedPct: number; flag: PvFlag }[];
}
function mgmtPlans(c: Ctx): Out {
  const n = names(c.src);
  const pv = plannedVsActual({ ...c.src, periodPlans: c.src.periodPlans ?? [], pvThresholds: c.raw.pvThresholds } as unknown as ReportData,
    { from: iso(c.from), to: iso(c.to), entityId: c.f.entityId, warehouseId: c.f.warehouseId, supplierId: c.f.supplierId } as Parameters<typeof plannedVsActual>[1]);
  const data: MgmtPlans = {
    range: pv.range, measures: pv.measures,
    months: pv.months.map((m) => ({ month: m.month, planned: Math.round(m.planned), ordered: Math.round(m.ordered) })),
    byBrand: pv.byBrand.map((b) => ({ ...b, label: n.product(b.productId) })).sort((a, b) => b.planned - a.planned),
  };
  return out(data, { definition: `${PV_METHOD} Cases; planned = period plans, PO issued = purchase orders. The same figures as Plans and orders.`, unit: 'cases', currency: null, period: c.period,
    freshness: newest((c.src.periodPlans ?? []).map((p) => (p as { updatedAt?: string }).updatedAt ?? null), c.src.pos.map((p) => (p as { date?: string }).date ?? null)),
    empty: !pv.measures.planned && !pv.measures.ordered });
}

// ---- design v3 Management · Sales and clients (V3-10 step 3): the sales and owed figures of the Today view ------------
export interface MgmtClients {
  terms: number;
  kpis: { sales: number | null; purchases: number; clients: number; owed: number | null; overdue: number | null };
  clients: { customer: string; purchases: number; total: number; paid: number; balance: number }[];
  pay: { kind: string; total: number; purchases: number }[];
  balances: { within: number; overdue: number; top: { customer: string; within: number; overdue: number }[] };
  /** V3-12: credit days in use on open sales (set per client on Sales → Clients), with what is owed under each. */
  termsMix: { days: number; clients: number; owed: number; overdue: number }[];
  /** V3-12 step 2: money received in the period by how clients paid (null = payments without a recorded method). */
  methods: { method: string | null; total: number; count: number }[] | null;
  records: { id: ID; ref: string; at: string; customer: string; warehouseId: ID; warehouse: string; kind: string; amount: number; paid: number; balance: number; status: string }[];
}
function mgmtClients(c: Ctx): Out {
  const n = names(c.src); const now = c.now;
  const sales = c.usd.sales; const val = (s: (typeof sales)[number]) => sum(s.lines, (l) => l.qty * l.price);
  const inP = sales.filter((s) => { const x = t(s.at); return x >= c.from && x < c.to; });
  const by = new Map<string, MgmtClients['clients'][number]>();
  for (const s of inP) { const v = val(s); const x = by.get(s.customer) ?? { customer: s.customer, purchases: 0, total: 0, paid: 0, balance: 0 }; x.purchases++; x.total += v; x.paid += Math.min(s.paid, v); x.balance += Math.max(0, v - s.paid); by.set(s.customer, x); }
  const kinds = new Map<string, { kind: string; total: number; purchases: number }>();
  for (const s of inP) { const x = kinds.get(s.kind) ?? { kind: s.kind, total: 0, purchases: 0 }; x.total += val(s); x.purchases++; kinds.set(s.kind, x); }
  // balances: every open sale up to now (not only this period); overdue after the sale's credit days (V3-12: the client's, default TERMS_DAYS)
  const open = MX.openSales(sales, now);
  const bc = new Map<string, { customer: string; within: number; overdue: number }>();
  for (const o of open) { const x = bc.get(o.s.customer) ?? { customer: o.s.customer, within: 0, overdue: 0 }; if (o.pastDue > 0) x.overdue += o.bal; else x.within += o.bal; bc.set(o.s.customer, x); }
  const owed = sales.length ? MX.owedByCustomers(sales, now) : null, overdue = sales.length ? MX.overdueByCustomers(sales, now) : null;
  const rd = <X extends { total: number; paid: number; balance: number }>(x: X): X => { x.total = r2(x.total); x.paid = r2(x.paid); x.balance = r2(x.balance); return x; };
  const ids = new Set(sales.map((s) => s.id));
  const cpIn = c.src.clientPayments?.filter((p) => ids.has(p.saleId) && t(p.at) >= c.from && t(p.at) < c.to);
  const mm = new Map<string, { method: string | null; total: number; count: number }>();
  for (const p of cpIn ?? []) { const k = p.method ?? ''; const x = mm.get(k) ?? { method: p.method, total: 0, count: 0 }; x.total += p.amountUsd; x.count++; mm.set(k, x); }
  const methodsIn = cpIn ? [...mm.values()].map((x) => ({ ...x, total: r2(x.total) })).sort((a, b) => b.total - a.total) : null;
  const mix = new Map<number, { days: number; who: Set<string>; owed: number; overdue: number }>();
  for (const o of open) { const d = MX.termsOf(o.s); const x = mix.get(d) ?? { days: d, who: new Set<string>(), owed: 0, overdue: 0 }; x.who.add(o.s.customer); x.owed += o.bal; if (o.pastDue > 0) x.overdue += o.bal; mix.set(d, x); }
  const data: MgmtClients = {
    methods: methodsIn,
    termsMix: [...mix.values()].sort((a, b) => a.days - b.days).map((x) => ({ days: x.days, clients: x.who.size, owed: r2(x.owed), overdue: r2(x.overdue) })),
    terms: TERMS_DAYS,
    kpis: { sales: inP.length || sales.length ? MX.salesValue(sales, { from: c.from, to: c.to }) : null, purchases: inP.length, clients: by.size, owed, overdue },
    clients: [...by.values()].map(rd).sort((a, b) => b.purchases - a.purchases || b.total - a.total),
    pay: [...kinds.values()].map((x) => ({ ...x, total: r2(x.total) })).sort((a, b) => b.total - a.total),
    balances: { within: owed !== null && overdue !== null ? r2(owed - overdue) : 0, overdue: overdue ?? 0, top: [...bc.values()].map((x) => ({ ...x, within: r2(x.within), overdue: r2(x.overdue) })).sort((a, b) => b.within + b.overdue - a.within - a.overdue).slice(0, 15) },
    records: inP.sort((a, b) => t(b.at) - t(a.at)).slice(0, 1000).map((s) => { const v = val(s); return { id: s.id, ref: s.ref, at: s.at, customer: s.customer, warehouseId: s.warehouseId, warehouse: n.warehouse(s.warehouseId), kind: s.kind, amount: r2(v), paid: r2(Math.min(s.paid, v)), balance: r2(Math.max(0, v - s.paid)), status: s.status }; }),
  };
  return out(data, { definition: `Sales = cases × price (USD at the approved month rate) in ${c.period.label}. Balances: every unpaid sale up to now; overdue after each client's credit days (${TERMS_DAYS} unless set on Sales → Clients; a sale keeps the days it was made with). The same figures as the Today view and Live dashboards → Sales.`,
    currency: 'USD', unit: 'USD', period: c.period, freshness: newest(sales.map((s) => s.at)), empty: !sales.length });
}

// ---- design v3 Management · Warehouse performance (V3-10 step 3b): performance report by warehouse + plans ------------
export interface MgmtPerf {
  targetMargin: number;
  headline: { revenue: number | null; profit: number | null; margin: number | null; cases: number | null; profitPerCase: number | null; landedPerCase: number | null };
  warehouses: { warehouseId: ID; label: string; revenue: number; profit: number; margin: number | null; cases: number; profitPerCase: number | null }[];
  waterfall: { label: string; value: number; kind: 'total' | 'step' }[];
  plan: { planned: number; ordered: number; months: { month: string; planned: number; ordered: number }[] };
  months: { month: string; profit: number; margin: number | null; profitPerCase: number | null }[];
  floor: { productId: ID; label: string; landedPerCase: number | null; floor: number | null; avgPrice: number | null; sellingPrice: number | null; below: boolean }[];
}
function mgmtPerf(c: Ctx): Out {
  const n = names(c.src);
  const whLabel = (id: ID) => { const w = c.src.warehouses.find((x) => x.id === id) as { country?: string; town?: string } | undefined; return w?.country && w?.town ? `${w.country} – ${w.town}` : n.warehouse(id); };
  const cur = perf(c, c.from, c.to), wh = perf(c, c.from, c.to, 'warehouse');
  const T = cur?.totals;
  const ppc = (profit: number, cases: number) => (cases > 0 ? r2(profit / cases) : null);
  const pv = plannedVsActual({ ...c.src, periodPlans: c.src.periodPlans ?? [], pvThresholds: c.raw.pvThresholds } as unknown as ReportData,
    { from: iso(c.from), to: iso(c.to), entityId: c.f.entityId, warehouseId: c.f.warehouseId } as Parameters<typeof plannedVsActual>[1]);
  const data: MgmtPerf = {
    targetMargin: cur?.targetMargin ?? 0.2,
    // BUG-16: after other costs (warehouse expenses of months that received no goods), as on Home and in the waterfall
    headline: { revenue: T ? r2(T.revenue) : null, profit: MX.profitOf(cur), margin: MX.marginOf(cur), cases: T?.qtySold ?? null, profitPerCase: T && cur ? ppc(cur.netProfit, T.qtySold) : null, landedPerCase: T?.landedPerUnit ?? null },
    warehouses: (wh?.rows ?? []).filter((r) => r.warehouseId).map((r) => ({ warehouseId: r.warehouseId!, label: whLabel(r.warehouseId!), revenue: r2(r.revenue), profit: r2(r.profit), margin: r.margin, cases: r.qtySold, profitPerCase: ppc(r.profit, r.qtySold) })).sort((a, b) => b.profit - a.profit),
    waterfall: cur?.waterfall ?? [],
    plan: { planned: pv.measures.planned, ordered: pv.measures.ordered, months: pv.months.map((m) => ({ month: m.month, planned: Math.round(m.planned), ordered: Math.round(m.ordered) })) },
    months: months(c.now, 12).map((m) => { const q = perf(c, m.from, m.to), r = q?.totals; return { month: m.key, profit: r2(MX.profitOf(q) ?? 0), margin: MX.marginOf(q), profitPerCase: r && q ? ppc(q.netProfit, r.qtySold) : null }; }),
    floor: (cur?.rows ?? []).filter((r) => r.productId && (r.qtySold > 0 || r.stockOnHand > 0)).map((r) => ({
      productId: r.productId!, label: n.product(r.productId!), landedPerCase: r.landedPerUnit, floor: r.priceForTarget, avgPrice: r.avgSalePrice, sellingPrice: r.sellingPrice,
      below: r.priceForTarget !== null && (r.sellingPrice ?? r.avgSalePrice) !== null && (r.sellingPrice ?? r.avgSalePrice)! < r.priceForTarget,
    })).sort((a, b) => Number(b.below) - Number(a.below) || a.label.localeCompare(b.label)),
  };
  return out(data, { definition: `${PERFORMANCE_METHOD} Price floor = the price per case that keeps the target margin of ${Math.round(data.targetMargin * 100)}% over the landed cost (the same helper as Selling prices). Plan vs actual = the planned-vs-actual report.`,
    currency: 'USD', unit: 'USD · cases', period: c.period, freshness: newest(c.usd.sales.map((s) => s.at)), empty: !T || (!T.revenue && !T.landedCost) });
}

// ---- design v3 Management · Supplier balances (V3-10 step 3c): money left with suppliers by short loads ----------------
// A short load = cases on the order line not put on the truck at loading. Their value (PO price, USD at the month's average
// rate) stays with the supplier, with credit notes; advances and pro-formas are recorded on the PO page (V3-12 step 3).
export interface MgmtSuppliers {
  kpis: { held: number; addedInPeriod: number; shortLoads: number; shortCases: number; suppliers: number;
    /** V3-12 step 3 (USD): advances paid and credit notes in the period, pro-formas still open now */ advancesPaid: number; creditNotes: number; proformaOpen: number; pending: number; /** V3-64: bank credit not paid back yet (USD) */ bankOwed?: number };
  bySupplier: { supplierId: ID; label: string; held: number; inPeriod: number; loads: number }[];
  byMonth: { month: string; added: number; total: number }[];
  byBrand: { productId: ID; label: string; cases: number; value: number }[];
  loads: { id: string; at: string; poId: ID; poRef: string; supplierId: ID; supplier: string; productId: ID; brand: string; ordered: number; loaded: number; short: number; value: number }[];
  /** what the supplier holds: + short loads, + credit notes, − money used on advances (USD); advances and pro-formas are listed with no effect on it */
  statement: { id: string; supplierId: ID; supplier: string; at: string; poRef: string; brand: string; kind: 'short-load' | 'credit-note' | 'use' | 'advance' | 'proforma' | 'bank-credit' | 'bank-settle'; added: number; balance: number }[];
  /** advances waiting for a director (Management → Settings turns approval on) */
  pendingAdvances: { id: ID; supplier: string; poRef: string; date: string; amountUsd: number; by: string }[];
  notRecorded: ('creditNotes' | 'advances' | 'proformas' | 'uses')[];
}
function mgmtSuppliers(c: Ctx): Out {
  const n = names(c.src);
  const empty: MgmtSuppliers = { kpis: { held: 0, addedInPeriod: 0, shortLoads: 0, shortCases: 0, suppliers: 0, advancesPaid: 0, creditNotes: 0, proformaOpen: 0, pending: 0 }, bySupplier: [], byMonth: [], byBrand: [], loads: [], statement: [], pendingAdvances: [], notRecorded: ['creditNotes', 'advances', 'proformas', 'uses'] };
  if (c.src.pricesHidden) return out(empty, { definition: 'Prices are not part of your work.', currency: 'USD', unit: 'USD', period: c.period, freshness: null, empty: true });
  const supOk = (id: ID) => !c.f.supplierId || id === c.f.supplierId;
  // short loads: the same rows as the PO page (money.shortLoadRows); entries: what the PO page records (V3-12 step 3)
  const rows: MgmtSuppliers['loads'] = M.shortLoadRows({ loadings: c.src.loadings, pos: c.raw.pos, plans: c.raw.plans, fxRates: c.raw.fxRates })
    .filter((r) => supOk(r.supplierId))
    .map((r) => ({ id: r.id, at: r.at, poId: r.poId, poRef: r.poRef, supplierId: r.supplierId, supplier: n.supplier(r.supplierId), productId: r.productId, brand: n.product(r.productId), ordered: r.ordered, loaded: r.loaded, short: r.short, value: r.value }));
  const scope = new Set(c.src.pos.map((p) => p.entityId).concat(c.src.loadings.map((l) => l.entityId)));
  const entries = c.src.supplierEntries?.filter((e) => supOk(e.supplierId) && (!c.f.entityId || e.entityId === c.f.entityId) && (scope.size === 0 || scope.has(e.entityId)));
  const es = entries ?? [];
  const rec = es.filter((e) => e.status === 'Recorded');
  const inP = rows.filter((r) => inPeriod(c, r.at));
  const sup = new Map<ID, MgmtSuppliers['bySupplier'][number]>();
  const bump = (supplierId: ID, v: number, at: string, load = false) => { const x = sup.get(supplierId) ?? { supplierId, label: n.supplier(supplierId), held: 0, inPeriod: 0, loads: 0 }; x.held += v; if (load) x.loads++; if (inPeriod(c, at)) x.inPeriod += v; sup.set(supplierId, x); };
  for (const r of rows) bump(r.supplierId, r.value, r.at, true);
  const heldMoves = [...rec.filter((e) => e.kind === 'credit-note' || e.kind === 'use').map((e) => ({ at: `${e.date}T12:00:00.000Z`, supplierId: e.supplierId, value: e.kind === 'use' ? -e.amountUsd : e.amountUsd })),
    // V3-41: paid above a pro-forma stays with the supplier
    ...M.overPaidMoves(rec).map((x) => ({ at: `${x.date}T12:00:00.000Z`, supplierId: x.supplierId, value: x.amountUsd }))];
  for (const m of heldMoves) bump(m.supplierId, m.value, m.at);
  const brand = new Map<ID, MgmtSuppliers['byBrand'][number]>();
  for (const r of inP) { const x = brand.get(r.productId) ?? { productId: r.productId, label: r.brand, cases: 0, value: 0 }; x.cases += r.short; x.value += r.value; brand.set(r.productId, x); }
  const allMoves = [...rows.map((r) => ({ at: r.at, value: r.value })), ...heldMoves];
  let run = 0; const byMonth = months(c.now, 12).map((m) => { const added = r2(sum(allMoves.filter((r) => { const x = t(r.at); return x >= m.from && x < m.to; }), (r) => r.value)); run += added; return { month: m.key, added, total: r2(run) }; });
  const before = r2(sum(allMoves.filter((r) => t(r.at) < months(c.now, 12)[0].from), (r) => r.value));
  for (const m of byMonth) m.total = r2(m.total + before);
  // statement per supplier, oldest first: short loads, credit notes and uses change what it holds; advances and pro-formas are shown for the story
  type Line = MgmtSuppliers['statement'][number];
  const lines: Omit<Line, 'balance'>[] = [
    ...rows.map((r) => ({ id: r.id, supplierId: r.supplierId, supplier: r.supplier, at: r.at, poRef: r.poRef, brand: r.brand, kind: 'short-load' as const, added: r.value })),
    ...rec.map((e) => ({ id: e.id, supplierId: e.supplierId, supplier: n.supplier(e.supplierId), at: `${e.date}T12:00:00.000Z`, poRef: e.poRef ?? '-', brand: '-', kind: e.kind,
      added: e.kind === 'credit-note' ? e.amountUsd : e.kind === 'use' ? -e.amountUsd : 0 })),
  ];
  const bal = new Map<ID, number>();
  const statement = lines.sort((a, b) => t(a.at) - t(b.at)).map((l) => { const b = r2((bal.get(l.supplierId) ?? 0) + l.added); bal.set(l.supplierId, b); return { ...l, added: r2(l.added), balance: b }; }).reverse();
  const inPe = (e: { date: string }) => inPeriod(c, `${e.date}T12:00:00.000Z`);
  // open pro-forma now, in USD at each PO's own entry rate
  const openNow = r2(sum([...new Set(es.filter((e) => e.poId).map((e) => e.poId!))], (poId) => { const m = M.poMoney(es, poId); const rate = es.find((e) => e.poId === poId)?.fxRate || 1; return m.open / rate; }));
  const data: MgmtSuppliers = {
    kpis: { held: r2(sum(rows, (r) => r.value) + sum(heldMoves, (m) => m.value)), addedInPeriod: r2(sum(inP, (r) => r.value) + sum(heldMoves.filter((m) => inPeriod(c, m.at)), (m) => m.value)),
      shortLoads: new Set(inP.map((r) => r.id.split(':')[0])).size, shortCases: sum(inP, (r) => r.short), suppliers: sup.size,
      advancesPaid: r2(sum(rec.filter((e) => M.paidKind(e.kind) && inPe(e)), (e) => e.amountUsd)),
      bankOwed: r2(sum(rec.filter((e) => e.kind === 'bank-credit' || e.kind === 'bank-settle'), (e) => (e.kind === 'bank-credit' ? e.amountUsd : -e.amountUsd))),
      creditNotes: r2(sum(rec.filter((e) => e.kind === 'credit-note' && inPe(e)), (e) => e.amountUsd)),
      proformaOpen: openNow, pending: r2(sum(es.filter((e) => e.status === 'Pending approval' && e.kind !== 'use'), (e) => e.amountUsd)) },
    bySupplier: [...sup.values()].map((x) => ({ ...x, held: r2(x.held), inPeriod: r2(x.inPeriod) })).sort((a, b) => b.held - a.held),
    byMonth, byBrand: [...brand.values()].map((x) => ({ ...x, value: r2(x.value) })).sort((a, b) => b.value - a.value),
    loads: rows.slice(0, 1000), statement: statement.slice(0, 1000),
    pendingAdvances: es.filter((e) => (e.kind === 'advance' || e.kind === 'bank-settle' || (e.kind === 'bank-credit' && !e.linkedId)) && e.status === 'Pending approval').map((e) => ({ id: e.id, supplier: n.supplier(e.supplierId), poRef: e.poRef ?? '-', date: e.date, amountUsd: r2(e.amountUsd + sum(es.filter((u) => u.linkedId === e.id), (u) => u.amountUsd)), by: c.src.people?.find((u) => u.id === e.byUserId)?.name ?? '-' })),
    notRecorded: entries ? [] : ['creditNotes', 'advances', 'proformas', 'uses'],
  };
  return out(data, { definition: `Short load = cases on the order line not loaded on the truck; value = short cases × the PO price (USD at the average rate of the loading month). This value stays with the supplier, with credit notes (promotions); money used on later advances comes off it. Advances are paid against the supplier's pro-forma on the purchase order. All recorded on the PO page.`,
    currency: 'USD', unit: 'USD · cases', period: c.period, freshness: newest(rows.map((r) => r.at), es.map((e) => e.at)), empty: !rows.length && !es.length });
}

// ---- design v3 Management · Cash and closing (V3-10 step 3d): money in and out from what we record ---------------------
// Received = paid on the period's sales (sales carry their paid total, not dated payments). Bills = transport payments
// (approved / paid, by payment date) + warehouse expenses (by date). Opening cash and transfers to the company account are
// recorded on Warehouse expenses → Cash since V3-12 step 4, so the page shows cash in hand.
export interface MgmtCash {
  kpis: { received: number; toCollect: number; transportPaid: number; warehouseBills: number; net: number };
  statement: { label: string; value: number | null; kind: 'in' | 'out' | 'total' | 'missing' }[];
  byMonth: { month: string; received: number; bills: number; net: number }[];
  byWarehouse: { warehouseId: ID; label: string; received: number; bills: number; net: number }[];
  stock: { opening: number; received: number; sold: number; other: number; closing: number };
  clients: { before: number; period: number; closing: number };
  transport: { paid: number; owed: number | null };
  notRecorded: ('openingCash' | 'transfers' | 'paymentDates')[];
  /** V3-12 step 4: cash at the start of the period and cash in hand at its end (null = no cash at start set in this view) */
  cash: { atStart: number | null; inHand: number | null; transfers: number; companies: number; withOpening: number };
  /** cash sent to the company account in the period */
  transfers: { id: ID; date: string; warehouse: string; amountUsd: number; reference: string; by: string }[];
}
function mgmtCash(c: Ctx): Out {
  const n = names(c.src); const now = c.now;
  const whLabel = (id: ID) => { const w = c.src.warehouses.find((x) => x.id === id) as { country?: string; town?: string } | undefined; return w?.country && w?.town ? `${w.country} – ${w.town}` : n.warehouse(id); };
  const sales = c.usd.sales; const val = (s: (typeof sales)[number]) => sum(s.lines, (l) => l.qty * l.price);
  const paidOf = (s: (typeof sales)[number]) => Math.min(s.paid, val(s));
  const within = (at: string | number, a: number, b: number) => { const x = typeof at === 'number' ? at : t(at); return x >= a && x < b; };
  const shipWh = new Map(c.src.shipments.map((s) => [s.id, s.warehouseId]));
  const payUsd = (p: (typeof c.src.payments)[number]) => (p as { amountUsd?: number }).amountUsd ?? p.amount;
  const paidOut = c.src.payments.filter((p) => p.status !== 'Pending approval');
  const expenses = c.src.expenses ?? [];
  // V3-12 step 2: received = client payments dated in the period (USD at the payment date's rate), for the sales in view
  // (so sales between our own companies stay out in the Group view). Without payment records: what was paid on the period's sales.
  const saleIds = new Set(sales.map((s) => s.id));
  const cps = c.src.clientPayments?.filter((p) => saleIds.has(p.saleId));
  // V3-12 step 4: cash sent from the warehouses to the company account (out of the warehouses' cash), by date
  const ces = c.src.cashEntries;
  // V3-95: only the warehouses in view (one chosen, or a warehouse manager's own)
  const only = c.f.warehouseId ? [c.f.warehouseId] : c.whSet;
  const transfersOut = (ces ?? []).filter((e) => e.kind === 'transfer' && (!only || (!!e.warehouseId && only.includes(e.warehouseId))));
  const inOut = (a: number, b: number, wh?: ID | ID[]) => {
    const okWh = (x: ID | null | undefined) => !wh || (Array.isArray(wh) ? !!x && wh.includes(x) : x === wh);
    const received = cps ? sum(cps.filter((p) => within(p.at, a, b) && okWh(p.warehouseId)), (p) => p.amountUsd)
      : sum(sales.filter((s) => within(s.at, a, b) && okWh(s.warehouseId)), paidOf);
    const sent = sum(transfersOut.filter((e) => within(Date.parse(`${e.date}T12:00:00Z`), a, b) && okWh(e.warehouseId)), (e) => e.amountUsd);
    const transport = sum(paidOut.filter((p) => within(p.at, a, b) && okWh(shipWh.get(p.shipmentId))), payUsd);
    const wexp = sum(expenses.filter((e) => within(Date.parse(`${e.date}T00:00:00Z`), a, b) && okWh(e.warehouseId)), (e) => e.amountUsd);
    return { received: r2(received), transport: r2(transport), wexp: r2(wexp), sent: r2(sent) };
  };
  const cur = inOut(c.from, c.to);
  const toCollect = r2(sum(sales.filter((s) => within(s.at, c.from, c.to)), (s) => Math.max(0, val(s) - s.paid)));
  const net = r2(cur.received - cur.transport - cur.wexp);
  // Cash at start of the period: per receiving company (its own amount, or its warehouses' parts when it has none), or the
  // chosen warehouse's own part; plus everything that moved between the cash-at-start date and the period start.
  const whRc = new Map(c.src.warehouses.map((w) => [w.id, (w as { receivingCompanyId?: ID }).receivingCompanyId ?? '']));
  const openings = (ces ?? []).filter((e) => e.kind === 'opening');
  type Pot = { amountUsd: number; date: string; whs: ID[] } | null;
  const pots: Pot[] = only
    ? only.map((w) => ((e) => (e ? { amountUsd: e.amountUsd, date: e.date, whs: [w] } : null))(openings.find((e) => e.warehouseId === w)))
    : [...new Set([...whRc.values()].filter(Boolean))].map((rc) => {
        const whs = [...whRc].filter(([, r]) => r === rc).map(([w]) => w);
        const co = openings.find((e) => e.receivingCompanyId === rc && !e.warehouseId);
        const parts = openings.filter((e) => e.receivingCompanyId === rc && e.warehouseId);
        if (co) return { amountUsd: co.amountUsd, date: co.date, whs };
        if (parts.length) return { amountUsd: sum(parts, (e) => e.amountUsd), date: parts.map((e) => e.date).sort()[0], whs };
        return null;
      });
  const netOf = (x: ReturnType<typeof inOut>) => x.received - x.transport - x.wexp - x.sent;
  const set = pots.filter((x): x is NonNullable<Pot> => !!x);
  const atStart = ces && set.length ? r2(sum(set, (x) => { const d = Date.parse(`${x.date}T00:00:00Z`); return x.amountUsd + (d < c.from ? netOf(inOut(d, c.from, x.whs)) : 0); })) : null;
  const netAll = r2(cur.received - cur.transport - cur.wexp - cur.sent);
  // stock (cases) at a moment: the same signs as rules.computeStock
  const sign = (k: string) => (k === 'received' || k === 'transferIn' || k === 'adjustment' || k === 'returned' ? 1 : -1);
  const stockAt = (x: number) => sum(c.src.moves.filter((m) => t(m.at) < x), (m) => sign(m.kind) * m.qty);
  const end = Math.min(c.to, now + 1);
  const inPMoves = c.src.moves.filter((m) => within(m.at, c.from, end));
  const owedNow = sales.length ? MX.owedByCustomers(sales, now) : 0;
  const owedBefore = r2(sum(sales.filter((s) => t(s.at) < c.from && s.status !== 'Paid'), (s) => Math.max(0, val(s) - s.paid)));
  const whIds = [...new Set([...sales.map((s) => s.warehouseId), ...expenses.map((e) => e.warehouseId)])].filter((w) => !only || only.includes(w));
  const data: MgmtCash = {
    kpis: { received: cur.received, toCollect, transportPaid: cur.transport, warehouseBills: cur.wexp, net },
    statement: ces ? [
      { label: 'Cash at the start of the period', value: atStart, kind: atStart === null ? 'missing' : 'total' },
      { label: 'Cash received from sales', value: cur.received, kind: 'in' },
      { label: 'Transport bills paid', value: -cur.transport, kind: 'out' },
      { label: 'Warehouse expenses', value: -cur.wexp, kind: 'out' },
      { label: 'Sent to the company account', value: -cur.sent, kind: 'out' },
      { label: atStart === null ? 'Net cash movement' : 'Cash in hand at the end', value: atStart === null ? netAll : r2(atStart + netAll), kind: 'total' },
    ] : [
      { label: 'Opening cash', value: null, kind: 'missing' },
      { label: 'Cash received from sales', value: cur.received, kind: 'in' },
      { label: 'Transport bills paid', value: -cur.transport, kind: 'out' },
      { label: 'Warehouse expenses', value: -cur.wexp, kind: 'out' },
      { label: 'Sent to the company account', value: null, kind: 'missing' },
      { label: 'Net cash movement', value: net, kind: 'total' },
    ],
    cash: { atStart, inHand: atStart === null ? null : r2(atStart + netAll), transfers: cur.sent, companies: pots.length, withOpening: set.length },
    transfers: transfersOut.filter((e) => within(Date.parse(`${e.date}T12:00:00Z`), c.from, c.to))
      .sort((a, b) => (a.date < b.date ? 1 : -1)).map((e) => ({ id: e.id, date: e.date, warehouse: e.warehouseId ? whLabel(e.warehouseId) : '-', amountUsd: e.amountUsd, reference: e.reference ?? '-', by: c.src.people?.find((u) => u.id === e.byUserId)?.name ?? '-' })),
    byMonth: months(now, 12).map((m) => { const x = inOut(m.from, m.to); return { month: m.key, received: x.received, bills: r2(x.transport + x.wexp), net: r2(x.received - x.transport - x.wexp) }; }),
    byWarehouse: whIds.map((w) => { const x = inOut(c.from, c.to, w); return { warehouseId: w, label: whLabel(w), received: x.received, bills: r2(x.transport + x.wexp), net: r2(x.received - x.transport - x.wexp) }; }).sort((a, b) => b.net - a.net),
    stock: {
      opening: stockAt(c.from), closing: stockAt(end),
      received: sum(inPMoves.filter((m) => m.kind === 'received'), (m) => m.qty), sold: sum(inPMoves.filter((m) => m.kind === 'sold'), (m) => m.qty),
      other: sum(inPMoves.filter((m) => m.kind !== 'received' && m.kind !== 'sold'), (m) => sign(m.kind) * m.qty),
    },
    clients: { before: owedBefore, period: toCollect, closing: owedNow },
    transport: { paid: cur.transport, owed: c.src.fees ? MX.transportOwed(c.src.fees) : null },
    notRecorded: [...(ces ? [] : ['openingCash', 'transfers'] as const), ...(cps ? [] : ['paymentDates'] as const)],
  };
  return out(data, { definition: `Received = ${cps ? `client payments dated in ${c.period.label} (sales made before payments were recorded count their paid amount on the sale date)` : `what was paid on the sales of ${c.period.label}`}. Bills = transport payments approved or paid in the period + warehouse expenses dated in the period, in USD. Stock in cases. ${ces ? 'Cash in hand = cash at start (Warehouse expenses → Cash, per receiving company or warehouse) + received − bills − cash sent to the company account, counted from the cash-at-start date.' : 'Cash at start and cash sent to the company account are not loaded in this view, so this is the net cash movement.'}`,
    currency: 'USD', unit: 'USD · cases', period: c.period, freshness: newest(sales.map((s) => s.at), paidOut.map((p) => p.at), expenses.map((e) => e.at), (cps ?? []).map((p) => p.at)),
    empty: !sales.length && !paidOut.length && !expenses.length });
}

// ---- design v3 Management · Executive report (V3-10 step 3e): plain sentences written by fixed rules -------------------
// Every sentence comes from the figures of the other Management builders (same Ctx, same memoised performance report), so
// the report never disagrees with them. No AI: a rule fires only when its figure says so.
export interface MgmtExecItem { key: string; text: string; tone: 'good' | 'warn' | 'bad'; href?: string }
export interface MgmtExec {
  period: DashPeriod; prev: DashPeriod; targetMargin: number;
  good: MgmtExecItem[]; decisions: MgmtExecItem[];
  table: { key: string; label: string; revenue: number; profit: number; margin: number | null; cases: number; profitPerCase: number | null; combined?: boolean }[];
}
function mgmtExec(c: Ctx): Out {
  const ov = mgmtOverview(c).data as MgmtOverview, pf = mgmtPerf(c).data as MgmtPerf, cl = mgmtClients(c).data as MgmtClients;
  const pl = mgmtPlans(c).data as MgmtPlans, sp = mgmtSuppliers(c).data as MgmtSuppliers;
  const usd = (x: number) => `${Math.round(x) < 0 ? '-' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`; // V3-49 (UI-A11): -$8,972
  const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
  const ch = (v: number | null, p: number | null) => (v !== null && p !== null && p !== 0 ? (v - p) / Math.abs(p) : null);
  const k = ov.kpis, tm = pf.targetMargin;
  const good: MgmtExecItem[] = [], dec: MgmtExecItem[] = [];
  const rev = ch(k.revenue.value, k.revenue.prev), prof = ch(k.profit.value, k.profit.prev);
  if (rev !== null && rev > 0) good.push({ key: 'sales-up', tone: 'good', text: `Sales are up ${pct(rev, 0)} to ${usd(k.revenue.value!)} compared with the previous period.` });
  if (prof !== null && prof > 0) good.push({ key: 'profit-up', tone: 'good', text: `Profit is up ${pct(prof, 0)} to ${usd(k.profit.value!)}.` });
  if (k.margin.value !== null && k.margin.value >= tm) good.push({ key: 'margin-ok', tone: 'good', text: `The margin of ${pct(k.margin.value)} is at or above the ${pct(tm, 0)} target.` });
  const topWh = pf.warehouses[0];
  if (topWh && topWh.profit > 0) good.push({ key: 'best-warehouse', tone: 'good', text: `${topWh.label} made the most profit: ${usd(topWh.profit)} at a ${topWh.margin === null ? '-' : pct(topWh.margin)} margin.`, href: '#/management/perf' });
  const bestB = ov.brands.best[0];
  if (bestB && bestB.margin >= tm) good.push({ key: 'best-brand', tone: 'good', text: `${bestB.label} has the best margin: ${pct(bestB.margin)}.` });
  if (pl.measures.planned > 0 && pl.measures.usedPct >= 90) good.push({ key: 'plans-ordered', tone: 'good', text: `${Math.round(pl.measures.usedPct)}% of the cases planned for this period are ordered.`, href: '#/management/plans' });
  if (cl.kpis.owed !== null && cl.kpis.owed > 0 && (cl.kpis.overdue ?? 0) === 0) good.push({ key: 'no-overdue', tone: 'good', text: `No client is past the ${cl.terms}-day credit time.` });

  if (k.margin.value !== null && k.margin.value < tm) {
    const weak = ov.brands.weakest.filter((b) => b.margin < tm).slice(0, 3).map((b) => b.label);
    dec.push({ key: 'margin-low', tone: 'bad', text: `The margin is ${pct(k.margin.value)}, below the ${pct(tm, 0)} target.${weak.length ? ` Review the prices of ${weak.join(', ')}.` : ''}`, href: '#/management/perf' });
  }
  const below = pf.floor.filter((x) => x.below);
  if (below.length) dec.push({ key: 'below-floor', tone: 'bad', text: `${below.length} ${below.length === 1 ? 'product sells' : 'products sell'} below the safe price: ${below.slice(0, 3).map((x) => x.label).join(', ')}${below.length > 3 ? ' and more' : ''}.`, href: '#/management/perf' });
  if ((cl.kpis.overdue ?? 0) > 0) {
    const top = cl.balances.top.filter((x) => x.overdue > 0).slice(0, 2).map((x) => x.customer);
    dec.push({ key: 'overdue', tone: 'warn', text: `Collect ${usd(cl.kpis.overdue!)} overdue (over ${cl.terms} days)${top.length ? `, starting with ${top.join(' and ')}` : ''}.`, href: '#/management/clients' });
  }
  if (pl.measures.planned > 0 && pl.measures.usedPct < 90) dec.push({ key: 'plans-behind', tone: 'warn', text: `${Math.round(pl.measures.usedPct)}% of the cases planned for this period are ordered: ${Math.round(Math.max(0, pl.measures.remaining)).toLocaleString('en-US')} cases still to order.`, href: '#/management/plans' });
  if (sp.kpis.held > 0) dec.push({ key: 'supplier-cash', tone: 'warn', text: `${usd(sp.kpis.held)} of our money is with suppliers from short loads${sp.bySupplier[0] ? `, most with ${sp.bySupplier[0].label} (${usd(sp.bySupplier[0].held)})` : ''}. Use it on the next orders.`, href: '#/management/suppliers' });
  for (const d of ov.decisions.filter((x) => (x.count ?? 0) > 0 && (x.severity === 'critical' || x.severity === 'high')))
    dec.push({ key: `today-${d.key}`, tone: 'bad', text: `${d.label} (${d.count}): ${d.detail}.`.replace('..', '.'), href: d.href });
  const h = pf.headline;
  const data: MgmtExec = {
    period: c.period, prev: c.prev, targetMargin: tm, good, decisions: dec,
    table: [
      ...pf.warehouses.map((w) => ({ key: w.warehouseId, label: w.label, revenue: w.revenue, profit: w.profit, margin: w.margin, cases: w.cases, profitPerCase: w.profitPerCase })),
      ...(h.revenue !== null ? [{ key: 'combined', label: 'Combined', revenue: h.revenue, profit: h.profit ?? 0, margin: h.margin, cases: h.cases ?? 0, profitPerCase: h.profitPerCase, combined: true }] : []),
    ],
  };
  return out(data, { definition: `Each sentence comes from the report figures for ${c.period.label} (compared with ${c.prev.label}): Overview, Warehouse performance, Sales and clients, Plans and orders, Supplier balances. A sentence shows only when its figure says so.`,
    currency: 'USD', unit: 'USD', period: c.period, freshness: newest(c.usd.sales.map((x) => x.at)), empty: !good.length && !dec.length && !data.table.length });
}

function directorToday(c: Ctx): Out {
  const n = names(c.src); const now = c.now; const d0 = new Date(now);
  const dayStart = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate());
  const monthStart = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1);
  // No dates (tests / old clients) or "this month" from the 1st → month to date vs the same days last month.
  const mtd = !c.f.from || Math.floor(c.from / DAY) * DAY === monthStart;
  const from = mtd ? monthStart : c.from;
  const to = mtd ? now + 1 : c.to;
  const pFrom = mtd ? Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - 1, 1) : t(c.prev.from);
  const pTo = mtd ? Math.min(pFrom + (to - from), from) : t(c.prev.to);
  const period = mtd ? { from: iso(from), to: iso(now), label: `Month to date · ${fmtDay(from)} – ${fmtDay(now)}` } : periodOf(from, to);
  const prev = periodOf(pFrom, pTo);
  const sales = c.usd.sales; const val = (s: (typeof sales)[number]) => sum(s.lines, (l) => l.qty * l.price);
  const inR = (at: string, a: number, b: number) => { const x = t(at); return x >= a && x < b; };

  // ---- daily sales and profit (from 1 Jan, at least 90 days) — profit at each product's landed cost per case ----
  // BUG-24: 90 full days before today, so the series keeps 90 days when today (no sale yet) is left out below
  const start = Math.min(Date.UTC(d0.getUTCFullYear(), 0, 1), dayStart - 90 * DAY);
  const pYear = perf(c, start, now + 1);
  const unit = new Map((pYear?.rows ?? []).filter((r) => r.qtySold > 0).map((r) => [r.productId!, r.cogs / r.qtySold]));
  const first = sales.length ? Math.min(...sales.map((s) => t(s.at))) : Infinity;
  const nDays = Math.round((dayStart - start) / DAY) + 1;
  const daily = Array.from({ length: nDays }, (_, i) => ({ day: iso(start + i * DAY).slice(0, 10), sales: null as number | null, profit: null as number | null }));
  for (let i = 0; i < nDays; i++) if (start + (i + 1) * DAY > first) { daily[i].sales = 0; daily[i].profit = 0; }
  for (const s of sales) {
    const i = Math.floor((t(s.at) - start) / DAY); if (i < 0 || i >= nDays) continue;
    for (const l of s.lines) { daily[i].sales! += l.qty * l.price; const u = unit.get(l.productId); if (u !== undefined) daily[i].profit! += l.qty * (l.price - u); }
  }
  for (const x of daily) { if (x.sales !== null) x.sales = r2(x.sales); if (x.profit !== null) x.profit = r2(x.profit); }
  // today is still running: leave it out until its first sale, so the line does not dip to zero every morning
  if (daily.length && !daily.at(-1)!.sales) daily.pop();
  // Short windows (Today) still get a 7-day spark so the KPI is not a flat line at 07:00.
  const sparkOf = (k: 'sales' | 'profit') => {
    const winFrom = Math.min(from, dayStart - 6 * DAY);
    const xs = daily.filter((x) => t(x.day) >= winFrom && t(x.day) < Math.max(to, now + 1)).map((x) => x[k]);
    return xs.filter((x) => x !== null).length >= 2 ? xs : daily.slice(-14).map((x) => x[k]);
  };

  // ---- sales and profit (landed cost v2) ----
  const cur = perf(c, from, to), old = perf(c, pFrom, pTo);
  const anySales = sales.length > 0;
  const salesK: TodayKpi = { value: anySales ? MX.salesValue(sales, { from, to }) : null, prev: anySales && pFrom >= first - 31 * DAY ? MX.salesValue(sales, { from: pFrom, to: pTo }) : null, spark: anySales ? sparkOf('sales') : null };
  const profitK = {
    value: MX.profitOf(cur), prev: MX.profitOf(old), spark: anySales ? sparkOf('profit') : null,
    margin: MX.marginOf(cur), prevMargin: MX.marginOf(old), estimated: !!cur?.totals.estimated,
  };

  // ---- cash to collect: open customer balances (overdue after the payment terms) ----
  const open = MX.openSales(sales, now);
  const weeks = Array.from({ length: 8 }, (_, i) => now - (8 - i) * 7 * DAY);
  const soldPeriod = sum(sales.filter((s) => inR(s.at, from, to)), val);
  const paidPeriod = sum(sales.filter((s) => inR(s.at, from, to)), (s) => Math.min(s.paid, val(s)));
  const cashK = {
    value: anySales ? MX.owedByCustomers(sales, now) : null, prev: null,
    // open balance left from the sales of each of the last 8 weeks
    spark: anySales ? weeks.map((w) => r2(sum(open.filter((x) => t(x.s.at) >= w && t(x.s.at) < w + 7 * DAY), (x) => x.bal))) : null,
    overdue: anySales ? MX.overdueByCustomers(sales, now) : null, customers: new Set(open.map((x) => x.s.customer)).size,
    collectedShare: soldPeriod > 0 ? r2(paidPeriod / soldPeriod * 100) / 100 : null,
  };

  // ---- trucks on the road (now, and at the end of each of the last 14 days) ----
  // docs/18: trucks on the road / delayed / arriving today now (metrics.fleetFigures); the trend counts trips on the
  // road at the end of each day (metrics.onRoadAt); on time = deliveries of the last 7 days (metrics.onTimeShare)
  const fl = fleetNow(c); const ships = c.src.shipments;
  const anyTrips = ships.some((s) => s.legs.some((l) => l.status !== 'Cancelled'));
  const week = { from: now - 7 * DAY, to: now + 1 };
  const trucksK = {
    value: anyTrips ? fl.onRoad : null, prev: anyTrips ? MX.onRoadAt(ships, now - 7 * DAY) : null,
    spark: anyTrips ? Array.from({ length: 14 }, (_, i) => MX.onRoadAt(ships, dayStart - (13 - i) * DAY + DAY - 1)).map((x, i, a) => (i === a.length - 1 ? fl.onRoad : x)) : null,
    delayed: fl.delayed, arrivingToday: fl.arrivingToday,
    onTimeWeek: MX.onTimeShare(ships, week), arrivedWeek: MX.deliveredIn(ships, week).length,
  };

  // ---- stock health (cases by days of cover; value at landed cost) ----
  const items = stockItems(c).filter((x) => x.held > 0);
  const now30 = perf(c, now - 30 * DAY, now + 1);
  const unitNow = new Map((now30?.rows ?? []).filter((r) => r.stockOnHand > 0 && r.stockValue !== null).map((r) => [r.productId!, r.stockValue! / r.stockOnHand]));
  const BANDS: { key: 'risk' | 'low' | 'healthy' | 'over' | 'nosales'; label: string; ok: (cv: number | null) => boolean }[] = [
    { key: 'risk', label: 'At risk (≤ 7 days)', ok: (x) => x !== null && x <= 7 },
    { key: 'low', label: `Low (8–${COVER.min} days)`, ok: (x) => x !== null && x > 7 && x <= COVER.min },
    { key: 'healthy', label: `Healthy (${COVER.min + 1}–${COVER.max} days)`, ok: (x) => x !== null && x > COVER.min && x <= COVER.max },
    { key: 'over', label: `Overstocked (> ${COVER.max} days)`, ok: (x) => x !== null && x > COVER.max },
    { key: 'nosales', label: 'No sales in 30 days', ok: (x) => x === null },
  ];
  const vOf = (x: StockItem) => (unitNow.has(x.productId) ? x.held * unitNow.get(x.productId)! : null);
  const stock = items.length ? {
    bands: BANDS.map((b) => { const xs = items.filter((x) => b.ok(x.cover)); const vs = xs.map(vOf); return { key: b.key, label: b.label, cases: sum(xs, (x) => x.held), products: xs.length, value: vs.some((v) => v !== null) ? r2(sum(vs, (v) => v ?? 0)) : null }; }),
    value: items.some((x) => vOf(x) !== null) ? r2(sum(items, (x) => vOf(x) ?? 0)) : null, cases: sum(items, (x) => x.held),
  } : null;

  // ---- sales by company and by warehouse (last 7 days; the period) ----
  const weekFrom = now - 7 * DAY;
  const ents = (c.raw.entityScope?.length ? c.raw.entityScope : [...new Set(sales.map((s) => s.entityId))]).filter((e) => !c.f.entityId || e === c.f.entityId);
  const by = <K extends 'entityId' | 'warehouseId'>(k: K, id: ID) => { const xs = sales.filter((s) => s[k] === id); return xs.length ? { week: r2(sum(xs.filter((s) => inR(s.at, weekFrom, now + 1)), val)), month: r2(sum(xs.filter((s) => inR(s.at, from, to)), val)) } : { week: null, month: null }; };
  const whIds = [...new Set([...c.src.warehouses.map((w) => w.id)])].filter((w) => !c.f.warehouseId || w === c.f.warehouseId);
  const distribution = {
    companies: ents.map((e) => ({ entityId: e, label: n.entity(e), ...by('entityId', e) })).sort((a, b) => (b.month ?? -1) - (a.month ?? -1)),
    warehouses: whIds.map((w) => ({ warehouseId: w, label: c.src.warehouses.find((x) => x.id === w)?.town ?? n.warehouse(w), ...by('warehouseId', w) })).sort((a, b) => (b.month ?? -1) - (a.month ?? -1)),
  };

  // ---- top products of the period ----
  const P = new Map(c.src.products.map((p) => [p.id, p]));
  const coverOf = new Map(stockItems(c).map((x) => [x.productId, x.cover]));
  const wks = Math.max(1, (Math.min(to, now) - from) / (7 * DAY));
  const top = (cur?.rows ?? []).filter((r) => r.qtySold > 0).slice(0, 8).map((r) => {
    const whs = [...new Set(sales.filter((s) => inR(s.at, from, to) && s.lines.some((l) => l.productId === r.productId)).map((s) => s.warehouseId))];
    return { productId: r.productId!, brand: P.get(r.productId!)?.brand ?? n.product(r.productId!), pack: /confirm/i.test(P.get(r.productId!)?.pack ?? '') ? '' : P.get(r.productId!)?.pack ?? '', warehouses: whs.map((w) => c.src.warehouses.find((x) => x.id === w)?.town ?? n.warehouse(w)), perWeek: r1(r.qtySold / wks), cases: r.qtySold, revenue: r.revenue, margin: r.margin, cover: coverOf.get(r.productId!) ?? null };
  });

  // ---- what needs a decision today ----
  const al = alerts(c); const tf = followUp(c); const target = cur?.targetMargin ?? pYear?.targetMargin ?? 0.2;
  const pend = c.src.payments.filter((p) => p.status === 'Pending approval');
  const late = al.filter((a) => a.kind === 'Delay'), quiet = al.filter((a) => a.kind === 'No update' && a.severity !== 'low');
  const redFees = c.src.fees ? c.src.fees.filter((x) => x.flag === 'red') : null;
  const risk = items.filter((x) => x.cover !== null && x.cover < COVER.min);
  const noAck = al.filter((a) => a.kind === 'Not acknowledged');
  const sellers = (cur?.rows ?? []).filter((r) => r.qtySold > 0).slice(0, 10);
  const badPrice = sellers.filter((r) => r.sellingPrice === null || (r.marginAtPrice !== null && r.marginAtPrice < target));
  const redDays = c.raw.config?.fees?.redDays ?? 30;
  const decisions: TodayDecision[] = [
    { key: 'approvals', label: 'Truck payments to approve', count: pend.length, value: pend.length ? r2(sum(pend, (p) => p.amountUsd ?? p.amount)) : null, detail: pend.length ? `Oldest ${day(pend.map((p) => p.at).sort()[0])}` : 'Nothing waiting', owner: 'Directors', href: '#/trucks?tab=costs', severity: pend.length ? 'high' : 'low' },
    { key: 'trucks', label: 'Delayed or silent trucks', count: late.length + quiet.length, value: null, detail: late.length + quiet.length ? [late.length && `${late.length} delayed`, quiet.length && `${quiet.length} silent > ${UPDATE_GAP.red} h`].filter(Boolean).join(' · ') : 'Every truck on plan', owner: tf, href: '#/dashboards/fleet', severity: late.some((a) => a.severity === 'critical') ? 'critical' : late.length ? 'high' : quiet.length ? 'medium' : 'low' },
    { key: 'fees', label: `Fees unpaid > ${redDays} days`, count: redFees ? redFees.length : null, value: redFees?.length ? r2(sum(redFees, (x) => Math.max(0, x.balanceUsd ?? 0))) : null, detail: redFees === null ? 'No fee data' : redFees.length ? [...new Set(redFees.map((x) => n.provider(x.providerId)))].slice(0, 2).join(', ') : 'No old balances', owner: 'Directors · accounts', href: '#/trucks?tab=costs&show=red', severity: redFees?.length ? 'high' : 'low' },
    { key: 'stock', label: `Stock under ${COVER.min} days`, count: c.src.moves.length ? risk.length : null, value: null, detail: risk.length ? risk.slice(0, 2).map((x) => `${x.label} ${x.cover} d`).join(' · ') : c.src.moves.length ? 'Cover above the minimum' : 'No stock records', owner: c.src.people?.find((p) => p.roles.includes('planner'))?.name ?? 'Purchasing', href: '#/stock?show=attention', severity: risk.some((x) => (x.cover ?? 99) <= 7) ? 'high' : risk.length ? 'medium' : 'low' },
    { key: 'acks', label: 'Not signed for > 24 h', count: noAck.length, value: null, detail: noAck.length ? noAck.slice(0, 2).map((a) => a.detail.split(' · ')[0]).join(', ') : 'Every arrival signed', owner: [...new Set(noAck.map((a) => a.owner).filter(Boolean))].join(', ') || 'Receivers', href: '#/shipments', severity: noAck.some((a) => a.severity === 'high') ? 'high' : noAck.length ? 'medium' : 'low' },
    { key: 'prices', label: 'Top sellers below target', count: cur ? badPrice.length : null, value: null, detail: badPrice.length ? `${badPrice.filter((r) => r.sellingPrice === null).length} no price · ${badPrice.filter((r) => r.sellingPrice !== null).length} under ${Math.round(target * 100)} % margin` : cur && sellers.length ? `Top ${sellers.length} priced at target` : 'No sales yet', owner: 'Directors', href: '#/selling-prices', severity: badPrice.length ? 'medium' : 'low' },
  ];
  const rank = { critical: 0, high: 1, medium: 2, low: 3 };
  decisions.sort((a, b) => Number(!(a.count ?? 0)) - Number(!(b.count ?? 0)) || rank[a.severity] - rank[b.severity]);

  // V3-12: bands by days past each sale's credit days (the client's, default TERMS_DAYS)
  const openBal = sales.filter((s) => s.status !== 'Paid').map((s) => ({ customer: s.customer, age: Math.floor((now - t(s.at)) / DAY) - MX.termsOf(s), balance: r2(sum(s.lines, (l) => l.qty * l.price) - s.paid) })).filter((x) => x.balance > 0.5);
  const bandDefs = [
    { name: 'Within terms', lo: -Infinity, hi: 1, tone: 'good' as const },
    { name: '1–30 days overdue', lo: 1, hi: 31, tone: 'warn' as const },
    { name: 'Over 30 days overdue', lo: 31, hi: Infinity, tone: 'bad' as const },
  ];
  const owed: TodayData['owed'] = {
    terms: TERMS_DAYS, total: cashK.value, overdue: cashK.overdue,
    bands: bandDefs.map((b) => ({ name: b.name, value: r2(sum(openBal.filter((x) => x.age >= b.lo && x.age < b.hi), (x) => x.balance)), tone: b.tone })),
    top: [...new Set(openBal.map((x) => x.customer))].map((cu) => ({ customer: cu, value: r2(sum(openBal.filter((x) => x.customer === cu), (x) => x.balance)) })).sort((a, b) => b.value - a.value).slice(0, 5),
  };

  const spend: TodayData['spend'] = {
    // a trip counts in the period it left the loading point, as on Transport costs (first leg: departed, else arrived)
    transport: c.src.fees ? r2(sum(c.src.costs.filter((q) => { const l = c.src.shipments.find((x) => x.id === q.shipmentId)?.legs[0]; const at = l?.passes[0]?.departedAt ?? l?.departedAt ?? l?.passes[0]?.arrivedAt; return !!at && inR(at, from, to); }), (q) => q.amountUsd ?? q.amount)) : null,
    warehouse: c.src.expenses ? r2(sum(c.src.expenses.filter((e) => inR(`${e.date}T12:00:00Z`, from, to)), (e) => e.amountUsd)) : null,
  };
  const data: TodayData = { period, prev, mtd, sales: salesK, profit: profitK, cash: cashK, trucks: trucksK, spend, daily, decisions, stock, distribution, top, targetMargin: target, cover: COVER, terms: TERMS_DAYS, owed };
  return out(data, {
    definition: `Sales = cases × price (USD at the approved month rate; sales between our own companies removed in the Group view), ${mtd ? 'month to date against the same days of last month' : 'the chosen period against the one before'}. Profit = sales − cost of units sold at landed cost v2 (goods + truck + warehouse share) − other warehouse costs; margin = profit ÷ sales. Daily profit uses each product's landed cost per case since ${fmtDay(start)}. Cash to collect = unpaid and part-paid sales; overdue after ${TERMS_DAYS} days, shown as ageing bands (within terms, 1–30 days overdue, over 30 days). ${METRICS.onRoad.label}: ${METRICS.onRoad.definition} ${METRICS.onTime.label}: ${METRICS.onTime.definition} ${METRICS.stockValue.label}: ${METRICS.stockValue.definition}`,
    currency: 'USD', unit: 'USD · trucks · cases', period,
    freshness: newest(sales.map((s) => s.at), desk(c).map((r) => r.lastMoveAt), c.src.moves.map((m) => m.at), pend.map((p) => p.at)),
    empty: !anySales && !anyTrips && !items.length,
  });
}
const day = (at?: string) => (at ? fmtDay(t(at)) : '-');

export interface WarehouseToday {
  sign: { count: number; cases: number; rows: { shipmentId: ID; ref: string; truck: string; warehouse: string; cases: number }[] };
  arriving: { trucks: number; cases: number; rows: { shipmentId: ID; ref: string; truck: string; warehouse: string; eta: string; cases: number; late: boolean }[] };
  stock: { risk: number; low: number; over: number; nosales: number; items: { label: string; cover: number | null; held: number }[] };
  losses: { damaged: number; short: number; deliveries: number; topCause: string | null };
  reexports: { open: number; noOwner: number; rows: { ref: string; status: string; cases: number; owner: string | null }[] } | null;
}

function warehouseToday(c: Ctx): Out {
  const n = names(c.src);
  const mine = A.isDirector(c.v) ? null : c.v.warehouseIds;
  const facts = c.src.shipments.filter((s) => s.status !== 'Acknowledged' && s.status !== 'Cancelled' && (!mine || mine.includes(s.warehouseId))).map((s) => {
    const leg = s.legs.find(ACTIVE) ?? s.legs.at(-1)!;
    const eta = etaOf(leg, n.stops(leg.routeId), c.now);
    return { shipmentId: s.id, ref: s.ref, truck: n.truck(leg.truckId), warehouse: n.warehouse(s.warehouseId), eta: eta.eta, late: eta.state === 'Late', toAcknowledge: leg.status === 'Arrived', cases: casesOn(s) };
  });
  const signRows = facts.filter((x) => x.toAcknowledge);
  const weekEnd = c.now + 7 * DAY;
  const arrivingRows = facts.filter((x) => !x.toAcknowledge && t(x.eta) < weekEnd).sort((a, b) => t(a.eta) - t(b.eta));
  // V3-46 (RC-3): per warehouse and product, on the cover rule of the stock lists (metrics.stockLevel: "Low · 5 d")
  const several = !mine || mine.length > 1;
  const items = M.warehouseStock(c.src.moves, c.src.acks, { from: c.now - 30 * DAY, to: c.now + 1 }).filter((r) => !mine || mine.includes(r.warehouseId)).map((r) => {
    const lv = MX.stockLevel(r.held, r.sold);
    return { label: `${n.product(r.productId)}${several ? ` · ${n.warehouse(r.warehouseId).split('–').at(-1)!.trim()}` : ''}`, held: r.held, cover: lv.cover, risk: lv.risk, low: lv.low };
  }).filter((x) => x.held > 0 || x.low).sort((a, b) => (a.cover ?? 1e9) - (b.cover ?? 1e9));
  const risk = items.filter((x) => x.low && x.risk !== 'low');
  const low = items.filter((x) => x.low && x.risk === 'low');
  const over = items.filter((x) => x.risk === 'overstock');
  const nosales = items.filter((x) => x.risk === 'dead');
  const acks = c.src.acks.filter((a) => t(a.at) >= c.now - 30 * DAY);
  const damaged = sum(acks, (a) => sum(a.lines, (l) => l.damaged));
  const short = sum(acks, (a) => sum(a.lines, (l) => Math.max(0, l.expected - l.received)));
  const topCause = M.lossByReason(acks)[0]?.label ?? null;
  const people = new Map((c.src.people ?? []).map((p) => [p.id, p.name]));
  const openRx = (c.src.reexports ?? []).filter((o) => o.status !== 'Delivered' && o.status !== 'Cancelled');
  const showRx = c.v.roles.includes('reexport') || A.isDirector(c.v);
  const reexports = showRx ? {
    open: openRx.length, noOwner: openRx.filter((o) => !o.followUpById).length,
    rows: openRx.slice(0, 6).map((o) => ({ ref: o.ref, status: o.status, cases: sum(o.lines, (l) => l.loadedQty ?? l.qty), owner: o.followUpById ? people.get(o.followUpById) ?? null : null })),
  } : null;
  const data: WarehouseToday = {
    sign: { count: signRows.length, cases: sum(signRows, (x) => x.cases), rows: signRows.map(({ shipmentId, ref, truck, warehouse, cases }) => ({ shipmentId, ref, truck, warehouse, cases })) },
    arriving: { trucks: arrivingRows.length, cases: sum(arrivingRows, (x) => x.cases), rows: arrivingRows.slice(0, 8) },
    stock: { risk: risk.length, low: low.length, over: over.length, nosales: nosales.length, items: [...risk, ...low, ...nosales].slice(0, 8).map((x) => ({ label: x.label, cover: x.cover, held: x.held })) },
    losses: { damaged, short, deliveries: acks.length, topCause },
    reexports,
  };
  return out(data, {
    definition: `Arrived trucks waiting for your signature, trucks expected in the next 7 days, products at or below ${COVER.min} days of cover (at risk ≤ 7 days), and cases damaged or short on acknowledgements of the last 30 days. Quantities only. Goods transfers = open Rwanda → Juba orders (Asie).`,
    unit: 'cases · trucks', period: { from: iso(c.now), to: iso(weekEnd), label: 'Today · arrivals this week' },
    freshness: newest(c.src.shipments.flatMap((s) => s.legs.map(lastUpdate)), c.src.acks.map((a) => a.at), (c.src.reexports ?? []).map((o) => o.createdAt)),
    empty: !signRows.length && !arrivingRows.length && !items.length && !acks.length && !(reexports?.open),
  });
}

function orderThisWeek(c: Ctx): Out {
  const plan = planningReport(c.src, { horizonDays: 90 });
  const week = iso(c.now + 7 * DAY).slice(0, 10);
  const pick = plan.suggestions.filter((s) => s.urgency === 'overdue' || s.urgency === 'this week' || s.orderBy <= week);
  const rows = (pick.length ? pick : plan.suggestions).slice(0, 12).map((s) => ({
    warehouse: s.warehouse, product: `${s.brand} ${s.pack}`.trim(), supplier: s.supplier, lane: s.lane,
    cases: s.cases, trucks: s.trucks, orderBy: s.orderBy, arriveBy: s.arriveBy, urgency: s.urgency,
    estValue: c.src.pricesHidden ? null : s.estValue, text: s.text, stockOutDate: s.stockOutDate,
  }));
  return out({
    overdue: plan.suggestions.filter((s) => s.urgency === 'overdue').length,
    thisWeek: plan.suggestions.filter((s) => s.urgency === 'this week').length,
    soon: plan.suggestions.filter((s) => s.urgency === 'soon').length,
    rows, byLane: plan.byLane.slice(0, 6), method: plan.method,
  }, {
    definition: `${plan.method} Overdue = already past the order-by date; this week = order in the next 7 days so the truck arrives before stock-out. Cases = a full truck on that lane.`,
    unit: 'cases · trucks', currency: c.src.pricesHidden ? null : 'USD',
    period: { from: iso(c.now), to: iso(c.now + 7 * DAY), label: 'Order this week' },
    freshness: plan.generatedAt, empty: !plan.suggestions.length,
  });
}

const MOVE_IN = new Set(['received', 'transferIn', 'adjustment', 'returned']);
const MOVE_LABEL: Record<string, string> = { received: 'Received', damaged: 'Damaged', sold: 'Sold', transferIn: 'Transfer in', transferOut: 'Transfer out', adjustment: 'Adjustment', returned: 'Returned' };

function stockMovements(c: Ctx): Out {
  const n = names(c.src);
  const start = Date.UTC(new Date(c.from).getUTCFullYear(), new Date(c.from).getUTCMonth(), new Date(c.from).getUTCDate());
  const days: { key: string; from: number; to: number }[] = [];
  for (let x = start; x < c.to; x += DAY) days.push({ key: iso(x).slice(0, 10), from: x, to: x + DAY });
  const shown = days.slice(-14);
  const windowFrom = shown[0]?.from ?? c.from;
  const opening = sum(M.warehouseStock(c.src.moves, c.src.acks, { from: windowFrom, to: c.to }), (r) => r.opening);
  const inPeriodMoves = c.src.moves.filter((m) => t(m.at) >= windowFrom && t(m.at) < c.to);
  let running = opening;
  const series = shown.map((d) => {
    const xs = inPeriodMoves.filter((m) => t(m.at) >= d.from && t(m.at) < d.to);
    const inn = sum(xs.filter((m) => MOVE_IN.has(m.kind)), (m) => m.qty);
    const out = sum(xs.filter((m) => !MOVE_IN.has(m.kind)), (m) => m.qty);
    running += inn - out;
    return { day: d.key, in: inn, out, closing: running };
  });
  const inn = sum(series, (d) => d.in), outQty = sum(series, (d) => d.out);
  const log = [...inPeriodMoves].sort((a, b) => t(b.at) - t(a.at)).slice(0, 20).map((m) => ({
    at: m.at, kind: MOVE_LABEL[m.kind] ?? m.kind, qty: m.qty, dir: MOVE_IN.has(m.kind) ? 'in' : 'out',
    product: n.product(m.productId), warehouse: n.warehouse(m.warehouseId), ref: m.ref, reason: m.reason ?? null,
  }));
  return out({ opening, in: inn, out: outQty, closing: opening + inn - outQty, days: series, log }, {
    definition: 'Daily cases in (received, transfer in, count-up) and out (sold, damaged, transfer out, moved on) for the last 14 days of the period. Running balance starts from cases held at the first of those days. Log = the latest 20 moves.',
    unit: 'cases', period: shown.length ? periodOf(windowFrom, c.to) : c.period,
    freshness: newest(c.src.moves.map((m) => m.at)), empty: !inPeriodMoves.length && opening === 0,
  });
}

function cashVsCredit(c: Ctx): Out {
  const total = (s: ReportData['sales'][number]) => sum(s.lines, (l) => l.qty * l.price);
  const of = (xs: ReportData['sales'], kind: 'Cash' | 'Credit' | 'Batch') => r2(sum(xs.filter((s) => s.kind === kind), total));
  const ms = months(c.now, 6).map((m) => {
    const xs = c.usd.sales.filter((s) => t(s.at) >= m.from && t(s.at) < m.to);
    const cash = of(xs, 'Cash'), credit = of(xs, 'Credit'), batch = of(xs, 'Batch');
    const given = cash + credit;
    return { month: m.key, cash, credit, batch, share: given ? r2(cash / given) : null };
  });
  const inP = c.usd.sales.filter((s) => inPeriod(c, s.at));
  const cash = of(inP, 'Cash'), credit = of(inP, 'Credit'), batch = of(inP, 'Batch');
  const given = cash + credit;
  return out({ months: ms, cash, credit, batch, share: given ? r2(cash / given) : null, count: inP.length }, {
    definition: 'Cash received against credit given (sales value, USD at the approved month rate) by month. Cash share = cash ÷ (cash + credit); batch sales sit apart. Sales between our own companies are removed in a multi-company view.',
    currency: 'USD', unit: 'USD', freshness: newest(c.usd.sales.map((s) => s.at)), empty: !cash && !credit && !batch,
  });
}

function dataCompleteness(c: Ctx): Out {
  const n = names(c.src);
  const loadings = c.src.loadings.filter((l) => l.status === 'Loaded' && inPeriod(c, l.loadedAt));
  const noPhoto = loadings.filter((l) => !l.documents.some((d) => d.kind === 'photo'));
  const live = c.src.shipments.filter((s) => s.status !== 'Cancelled' && s.status !== 'Acknowledged');
  const arrived = live.filter((s) => s.legs.some((l) => l.status === 'Arrived'));
  const acks = c.src.acks.filter((a) => inPeriod(c, a.at));
  const lossAcks = acks.filter((a) => a.lines.some((l) => l.damaged > 0 || l.expected > l.received));
  const noAckPhoto = lossAcks.filter((a) => !a.photos.length);
  const unsigned = acks.filter((a) => !a.signature);
  const fees = (c.src.fees ?? []).filter((f) => inPeriod(c, f.loadedAt));
  const noAgreed = fees.filter((f) => f.agreedUsd === null);
  const month = iso(c.now).slice(0, 7);
  const recorded = new Set((c.src.expenses ?? []).filter((e) => e.date.startsWith(month)).map((e) => e.warehouseId));
  const warehouses = c.src.warehouses.filter((w) => A.isDirector(c.v) || c.v.warehouseIds.includes(w.id));
  const noExp = warehouses.filter((w) => !recorded.has(w.id));
  const check = (key: string, label: string, count: number, of: number, href: string, owner: string, detail: string) => {
    const gap = of ? count / of : 0;
    return { key, label, count, of, href, owner, detail, status: (of === 0 || count === 0 ? 'good' : gap > 0.2 ? 'bad' : 'warn') as 'good' | 'warn' | 'bad' };
  };
  const checks = [
    check('load-photos', 'Loadings without photos', noPhoto.length, loadings.length, '#/trucks?tab=queues', 'Loaders', noPhoto.length ? `${noPhoto.length} of ${loadings.length} loaded trucks have no photo` : loadings.length ? 'Every loaded truck has a photo' : 'No loading in the period'),
    check('acks', 'Arrived, not signed', arrived.length, live.length, '#/shipments', 'Warehouse', arrived.length ? arrived.slice(0, 3).map((s) => n.warehouse(s.warehouseId)).join(', ') : 'No arrived truck waiting'),
    check('ack-photos', 'Damage or shortage without photos', noAckPhoto.length, lossAcks.length, '#/shipments?show=delivered', 'Warehouse', noAckPhoto.length ? `${noAckPhoto.length} loss acknowledgement(s) with no photo` : 'Losses have photos, or none recorded'),
    check('unsigned', 'Acknowledgements without a signature', unsigned.length, acks.length, '#/shipments?show=delivered', 'Warehouse', unsigned.length ? `${unsigned.length} of ${acks.length} unsigned` : acks.length ? 'Every acknowledgement is signed' : 'No acknowledgement in the period'),
    check('agreed', 'Trips without an agreed price', noAgreed.length, fees.length, '#/trucks?tab=costs', 'Transport manager', noAgreed.length ? `${noAgreed.length} of ${fees.length} trips` : fees.length ? 'Every trip has an agreed price' : 'No trip in the period'),
    check('expenses', 'Warehouses with no expense this month', noExp.length, warehouses.length, '#/warehouse-expenses', 'Warehouse', noExp.length ? noExp.map((w) => w.name).join(', ') : 'Every warehouse has an entry'),
  ];
  const scored = checks.filter((x) => x.of > 0);
  const score = scored.length ? r2(sum(scored, (x) => 1 - x.count / x.of) / scored.length) : null;
  const gaps = sum(checks, (x) => x.count);
  return out({ checks, score, gaps }, {
    definition: 'Share of expected records that are actually there: loading photos, arrived trucks signed, photos on damaged or short deliveries, signatures, agreed transport prices, warehouse expense entries this calendar month. Score = average completeness of the checks that have something to count.',
    unit: 'records', period: null, freshness: newest(loadings.map((l) => l.loadedAt), acks.map((a) => a.at), fees.map((f) => f.loadedAt), (c.src.expenses ?? []).map((e) => e.at)),
    empty: checks.every((x) => x.of === 0),
  });
}

// ======================================================================================================
// V3-89: role reports (the client's purchase planner, loader and driver report files), figures in role-reports.ts
// ======================================================================================================
export type { PlanYear, PlanYearTiles, PlanVsOrder, BankCreditRow, CoverRow, CoverStatus } from './role-reports';
export { lateBand, PLAN_YEAR_START, BANK_CREDIT_DAYS, BANK_DUE_SOON_DAYS, planYearOf } from './role-reports';
const ymdOf = (ms: number) => iso(ms).slice(0, 10);
const supCode = (c: Ctx, id: ID) => c.src.suppliers.find((s) => s.id === id)?.code ?? names(c.src).supplier(id);
const brandOf = (c: Ctx, id: ID) => c.src.products.find((p) => p.id === id)?.brand ?? id;
const CATEGORY: Record<string, string> = { spirits: 'Spirits', beer: 'Beer', wine: 'Wine', rtd: 'Ready to drink', other: 'Other' };
const categoryLabel = (k: string) => CATEGORY[k] ?? (k ? k[0].toUpperCase() + k.slice(1) : 'Other');
const legLeft = (l: Leg) => l.departedAt ?? l.passes[0]?.departedAt ?? null;

export interface RolePlanner {
  year: RR.PlanYear; today: string; /** V3-91: next, this and last calendar year (this one is the default) */ years: { key: string; from: string; current: boolean }[]; pricesHidden: boolean;
  tiles: RR.PlanYearTiles;
  months: RR.PlanVsOrder[];
  bySupplier: (RR.PlanVsOrder & { label: string })[]; byCategory: (RR.PlanVsOrder & { label: string })[];
  money: { suppliers: { supplierId: ID; label: string; usd: number; orders: number }[]; byMonth: { month: string; bySupplier: Record<ID, number> }[] };
  bank: { outstanding: number; dueSoon: number; overdue: number; rows: (RR.BankCreditRow & { supplier: string })[] };
  creditNotes: { supplierId: ID; label: string; usd: number; count: number }[];
  transit: { shipmentId: ID; poRef: string; brands: string; cases: number; truck: string; driver: string; expected: string; value: number | null }[];
  prices: (ReturnType<typeof RR.priceBySupplier>[number] & { supplier: string })[];
  dearer: (ReturnType<typeof RR.supplierPriceChange>[number] & { label: string })[];
  flows: { brand: string; cases: number; from: { label: string; cases: number }[]; to: { label: string; cases: number }[] }[];
  /** directors and, V3-91, the purchase planner (null for everyone else, or when nothing was sold) */ profit: null | { brands: ReturnType<typeof RR.brandProfit>['brands']; most: ReturnType<typeof RR.brandProfit>['most']; least: ReturnType<typeof RR.brandProfit>['least']; where: { brands: string[]; warehouses: string[]; cases: number[][] } };
  cover: (RR.CoverRow & { label: string })[];
}
/** V3-91: who sees profit by brand in the Purchase planner report. Directors over their own scope (sales and trip costs are
 *  theirs); the purchase planner over the company data, used here only: the planner's other reports still get no sales,
 *  trip costs or payments (scopeSource). */
function profitCtx(c: Ctx): Ctx | null {
  if (c.src.pricesHidden) return null;
  if (c.src.sales.length) return c;
  if (!has(c.v, 'planner') || !c.raw.sales.length) return null;
  const full = narrow({ ...c.raw, pricesHidden: false }, c.f);
  return { ...c, src: full, usd: scopeReportData(full, { entityId: c.f.entityId }), memo: new Map() };
}
function rolePlanner(c: Ctx): Out {
  const n = names(c.src); const today = ymdOf(c.now);
  const py = RR.planYearOf(c.f.from ? c.f.from.slice(0, 10) : today);
  const rates = c.raw.fxRates ?? [];
  const cat = (pid: ID) => n.category(pid) || 'other';
  const planned: RR.PlanFact[] = [];
  for (const pp of (c.src.periodPlans ?? []).filter((p) => p.status === 'Active' && p.from <= py.to && p.to >= py.from)) {
    if (c.f.entityId && pp.entityId !== c.f.entityId) continue;
    for (const l of pp.lines) for (const [month, cases] of Object.entries(lineByMonth(pp, l))) {
      if (!py.months.includes(month)) continue;
      planned.push({ month, supplierId: l.supplierId, productId: l.productId, category: cat(l.productId), cases, usd: cases * (l.price ?? 0) });
    }
  }
  const orders = c.src.plans.filter((o) => ORDER_COUNTS(o) && o.date.slice(0, 10) >= py.from && o.date.slice(0, 10) <= py.to && (!c.f.entityId || o.entityId === c.f.entityId));
  const usdOf = (o: Plan, amount: number) => toUsdSoft(amount, o.currency, rates, o.date);
  const ordered: RR.PlanFact[] = orders.flatMap((o) => o.lines.map((l) => ({ month: o.date.slice(0, 7), supplierId: o.supplierId, productId: l.productId, category: cat(l.productId), cases: l.qty, usd: usdOf(o, l.qty * (l.price ?? 0)), orderId: o.poId ?? o.id })));
  const sup = RR.planVsOrder(planned, ordered, (f) => f.supplierId).map((r) => ({ ...r, label: supCode(c, r.key) }));
  const cats = RR.planVsOrder(planned, ordered, (f) => f.category).map((r) => ({ ...r, label: categoryLabel(r.key) }));
  const money = RR.ordersBySupplier(ordered, py.months);
  const entries: RR.MoneyEntry[] = (c.src.supplierEntries ?? []).filter((e) => !c.f.entityId || e.entityId === c.f.entityId)
    .map((e) => ({ id: e.id, kind: e.kind, status: e.status, supplierId: e.supplierId, poId: e.poId, poRef: e.poRef, bank: e.bank, amountUsd: e.amountUsd, date: e.date, repayBy: e.repayBy }));
  const bank = RR.bankCredit(entries, today);
  // orders in transit: trucks from a supplier on the road now
  const planOf = new Map(c.src.plans.map((p) => [p.poId ?? p.id, p]));
  const poRef = new Map(c.src.pos.map((p) => [p.id, p.ref]));
  const transit = c.src.shipments.filter((s) => !s.fromWarehouseId && MX.LEFT_LOADING.includes(MX.currentLeg(s)?.status ?? 'Planned')).map((s) => {
    const leg = MX.currentLeg(s)!; const first = s.legs[0]; const plan = planOf.get(s.poId);
    const lines = first?.lines ?? [];
    const value = c.src.pricesHidden || !plan || plan.pricesHidden ? null : r2(sum(lines, (x) => usdOf(plan, x.loadedQty * (plan.lines.find((pl) => pl.productId === x.productId && pl.truckNo === s.truckNo)?.price ?? plan.lines.find((pl) => pl.productId === x.productId)?.price ?? 0))));
    return { shipmentId: s.id, poRef: poRef.get(s.poId) ?? s.ref, brands: [...new Set(lines.map((x) => brandOf(c, x.productId)))].join(', '), cases: casesOn(s), truck: n.truck(leg.truckId), driver: n.driver(leg.driverId), expected: s.legs.at(-1)?.plannedArrival ?? leg.plannedArrival, value };
  }).sort((a, b) => a.expected.localeCompare(b.expected));
  // brand sourcing: every order line of the plan year with its USD price per case
  const prod = new Map(c.src.products.map((p) => [p.id, p]));
  const whOfRoute = (rid: ID) => { const cp = c.src.routes.find((r) => r.id === rid)?.stops.at(-1)?.checkpointId; return c.src.warehouses.find((w) => w.checkpointId === cp)?.id ?? null; };
  const buy: RR.BuyLine[] = c.src.pricesHidden ? [] : orders.flatMap((o) => o.lines.filter((l) => l.price != null).map((l) => ({ date: o.date, supplierId: o.supplierId, productId: l.productId, brand: prod.get(l.productId)?.brand ?? l.productId, pack: prod.get(l.productId)?.pack ?? '', cases: l.qty, price: usdOf(o, l.price), destinationId: whOfRoute(l.routeId) })));
  const prices = RR.priceBySupplier(buy);
  // profit by brand: directors and the purchase planner (V3-91), the performance report's landed cost of what was sold
  const pc = profitCtx(c);
  const pf = pc ? perf(pc, t(`${py.from}T00:00:00Z`), Math.min(c.now, t(`${py.to}T00:00:00Z`) + DAY), 'product') : null;
  let profit: RolePlanner['profit'] = null;
  if (pc && pf) {
    const pyFrom = t(`${py.from}T00:00:00Z`), pyTo = t(`${py.to}T00:00:00Z`) + DAY;
    const sold: RR.BrandSold[] = pc.usd.sales.filter((s) => { const x = t(s.at); return x >= pyFrom && x < pyTo && (!c.f.warehouseId || s.warehouseId === c.f.warehouseId); })
      .flatMap((s) => s.lines.map((l) => ({ brand: brandOf(c, l.productId), warehouseId: s.warehouseId, cases: l.qty })));
    const bp = RR.brandProfit(pf.rows.filter((r) => r.productId).map((r) => ({ brand: brandOf(c, r.productId!), cases: r.qtySold, revenue: r.revenue, cost: r.cogs })), sold);
    profit = { brands: bp.brands, most: bp.most, least: bp.least, where: { ...bp.where, warehouses: bp.where.warehouses.map((w) => n.warehouse(w)) } };
  }
  // stock cover: cases on hand and sold (no values), the same reach as the planning report
  const inWh = (w: ID) => !c.f.warehouseId || w === c.f.warehouseId;
  const inCo = (e: ID) => !c.f.entityId || e === c.f.entityId;
  const onHand = new Map<ID, number>(); const sold90 = new Map<ID, number>();
  for (const r of c.raw.stock) if (inWh(r.warehouseId) && inCo(r.entityId)) onHand.set(r.productId, (onHand.get(r.productId) ?? 0) + Math.max(0, r.closing));
  for (const s of c.raw.sales) { const x = t(s.at); if (x < c.now - 90 * DAY || x > c.now || !inWh(s.warehouseId) || !inCo(s.entityId)) continue; for (const l of s.lines) sold90.set(l.productId, (sold90.get(l.productId) ?? 0) + l.qty); }
  const now0 = RR.planYearOf(today); const shift = (k: number) => RR.planYearOf(now0.from.replace(/^(\d{4})/, (y) => String(+y + k)));
  const data: RolePlanner = {
    year: py, today, years: [shift(1), now0, shift(-1)].map((y) => ({ key: y.key, from: y.from, current: y.key === now0.key })), pricesHidden: c.src.pricesHidden,
    tiles: RR.planYearTiles(planned, ordered, RR.planDueMonths(py, today)),
    months: RR.planVsOrder(planned, ordered, (f) => f.month, py.months),
    bySupplier: sup, byCategory: cats,
    money: { suppliers: money.suppliers.map((s) => ({ ...s, label: supCode(c, s.supplierId) })), byMonth: money.byMonth },
    bank: { ...bank, rows: bank.rows.map((r) => ({ ...r, supplier: supCode(c, r.supplierId) })) },
    creditNotes: RR.creditNotesBySupplier(entries).map((r) => ({ ...r, label: supCode(c, r.supplierId) })),
    transit,
    prices: prices.map((r) => ({ ...r, supplier: supCode(c, r.supplierId) })),
    dearer: RR.supplierPriceChange(prices).map((r) => ({ ...r, label: supCode(c, r.supplierId) })),
    flows: RR.brandFlows(buy).map((f) => ({ brand: f.brand, cases: f.cases, from: f.from.map((x) => ({ label: x.id ? supCode(c, x.id) : '-', cases: x.cases })), to: f.to.map((x) => ({ label: x.id ? n.warehouse(x.id) : '-', cases: x.cases })) })),
    profit,
    cover: RR.stockCover(onHand, sold90).map((r) => ({ ...r, label: n.product(r.productId) })),
  };
  return out(data, {
    definition: 'Plan year May to April. Plan due = plan lines of the months up to this month. Plan used = ordered ÷ plan due. Ordered = submitted or issued purchase orders dated in the plan year, in USD at the month\'s rate.',
    unit: 'USD · cases', currency: 'USD', period: { from: `${py.from}T00:00:00.000Z`, to: iso(t(`${py.to}T00:00:00Z`) + DAY), label: `Plan year ${py.label}` },
    freshness: newest(c.src.pos.map((p) => p.date), (c.src.supplierEntries ?? []).map((e) => e.at)),
    empty: !planned.length && !ordered.length,
  });
}

export interface RoleLoader {
  tiles: { loaded: number; ordered: number; loadedVsOrdered: number | null; loadings: number };
  months: { month: string; ordered: number; loaded: number }[];
  byPoint: { id: ID; label: string; ordered: number; loaded: number; short: number; loadings: number }[];
  shortByPoint: { id: ID; label: string; short: number }[];
  byTruck: { id: ID; label: string; loaded: number; loadings: number }[];
  trucks: { id: ID; at: string; poRef: string; point: string; truck: string; driver: string; ordered: number; loaded: number; short: number }[];
  onRoad: { shipmentId: ID; poRef: string; point: string; truck: string; driver: string; left: string | null; expected: string; cases: number; status: string }[];
}
function roleLoader(c: Ctx): Out {
  const n = names(c.src);
  const poRef = new Map(c.src.pos.map((p) => [p.id, p.ref]));
  const done = c.src.loadings.filter((l) => l.status === 'Loaded' && inPeriod(c, l.loadedAt));
  const facts: RR.LoadFact[] = done.map((l) => ({ id: l.id, at: l.loadedAt!, poId: l.poId, poRef: l.poRef ?? poRef.get(l.poId) ?? null, loadingPointId: l.loadingPointId, truckId: l.truckId, driverId: l.driverId, ordered: sum(l.lines, (x) => x.orderedQty), loaded: sum(l.lines, (x) => x.loadedQty) }));
  const fig = RR.loaderFigures(facts, monthsIn(ymdOf(c.from), ymdOf(c.to - 1)));
  const point = (id: ID) => supCode(c, id);
  const mine = new Map(c.src.loadings.filter((l) => l.status === 'Loaded').map((l) => [`${l.poId}|${l.truckNo}`, l]));
  const onRoad = c.src.shipments.filter((s) => !s.fromWarehouseId && mine.has(`${s.poId}|${s.truckNo}`) && MX.LEFT_LOADING.includes(MX.currentLeg(s)?.status ?? 'Planned')).map((s) => {
    const l = mine.get(`${s.poId}|${s.truckNo}`)!; const leg = MX.currentLeg(s)!;
    return { shipmentId: s.id, poRef: l.poRef ?? poRef.get(s.poId) ?? s.ref, point: point(l.loadingPointId), truck: n.truck(leg.truckId), driver: n.driver(leg.driverId), left: legLeft(s.legs[0]), expected: s.legs.at(-1)?.plannedArrival ?? leg.plannedArrival, cases: casesOn(s), status: leg.status };
  }).sort((a, b) => a.expected.localeCompare(b.expected));
  const data: RoleLoader = {
    tiles: fig.tiles, months: fig.months,
    byPoint: fig.byPoint.map((x) => ({ id: x.key, label: point(x.key), ordered: x.ordered, loaded: x.loaded, short: x.short, loadings: x.loadings })),
    shortByPoint: fig.shortByPoint.map((x) => ({ id: x.key, label: point(x.key), short: x.short })),
    byTruck: fig.byTruck.map((x) => ({ id: x.key, label: n.truck(x.key), loaded: x.loaded, loadings: x.loadings })),
    trucks: facts.sort((a, b) => b.at.localeCompare(a.at)).map((f) => ({ id: f.id, at: f.at, poRef: f.poRef ?? '-', point: point(f.loadingPointId), truck: n.truck(f.truckId), driver: n.driver(f.driverId), ordered: f.ordered, loaded: f.loaded, short: Math.max(0, f.ordered - f.loaded) })),
    onRoad,
  };
  return out(data, { definition: 'Loaded vs ordered = cases loaded ÷ cases ordered on the same loadings. Short = ordered less loaded, per loading.', unit: 'cases', currency: null, period: c.period,
    freshness: newest(done.map((l) => l.loadedAt)), empty: !done.length && !onRoad.length });
}

export interface RoleDriver {
  drivers: { id: ID; name: string; trips: number }[]; driverId: ID | null; driver: string | null;
  tiles: { trips: number; cases: number; onTime: number | null; avgDaysLate: number | null };
  trucks: { truckId: ID; truck: string; company: string; trips: number; cases: number }[];
  trips: { legId: ID; left: string; poRef: string; route: string; truck: string; company: string; expected: string; arrived: string | null; daysLate: number | null; cases: number }[];
  months: { month: string; cases: number }[];
  stops: { legId: ID; at: string; place: string; reason: string; days: number }[];
}
function roleDriver(c: Ctx): Out {
  const n = names(c.src);
  const office = A.isDirector(c.v) || has(c.v, 'truck_planner', 'fleet', 'operations');
  const poRef = new Map(c.src.pos.map((p) => [p.id, p.ref]));
  const legs = c.src.shipments.flatMap((s) => s.legs.filter((l) => l.status !== 'Cancelled' && legLeft(l) && inPeriod(c, legLeft(l))).map((l) => ({ s, l })));
  const count = new Map<ID, number>();
  for (const { l } of legs) count.set(l.driverId, (count.get(l.driverId) ?? 0) + 1);
  const drivers = office ? [...count].map(([id, trips]) => ({ id, name: n.driver(id) || id, trips })).sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name)) : [];
  // a driver (if ever given this report) sees only their own trips
  const pick = office ? (c.f.driverId && count.has(c.f.driverId) ? c.f.driverId : drivers[0]?.id ?? null) : c.v.driverId ?? null;
  const mine = legs.filter(({ l }) => !!pick && l.driverId === pick);
  const trips: RR.TripFact[] = mine.map(({ s, l }) => ({ legId: l.id, driverId: l.driverId, left: legLeft(l)!, poRef: poRef.get(s.poId) ?? s.ref, routeId: l.routeId, truckId: l.truckId, providerId: n.truckProvider(l.truckId), expected: l.plannedArrival, arrived: MX.arrivalOf(l) ?? null, cases: sum(l.lines, (x) => x.loadedQty) }));
  const stops: RR.StopFact[] = mine.flatMap(({ l }) => l.issues.map((i) => ({ legId: l.id, at: i.at, place: i.place || n.checkpoint(i.checkpointId), reason: i.reason, fixedAt: i.fixedAt ?? null })));
  const fig = RR.driverFigures(trips, stops, c.now);
  const data: RoleDriver = {
    drivers, driverId: pick, driver: pick ? n.driver(pick) || null : null, tiles: fig.tiles,
    trucks: fig.trucks.map((x) => ({ truckId: x.truckId, truck: n.truck(x.truckId), company: n.provider(x.providerId), trips: x.trips, cases: x.cases })),
    trips: fig.trips.map((x) => ({ legId: x.legId, left: x.left, poRef: x.poRef ?? '-', route: n.route(x.routeId), truck: n.truck(x.truckId), company: n.provider(x.providerId), expected: x.expected, arrived: x.arrived, daysLate: x.daysLate, cases: x.cases })),
    months: fig.months, stops: fig.stops.map((x) => ({ legId: x.legId, at: x.at, place: x.place, reason: x.reason, days: x.days })),
  };
  return out(data, { definition: 'On time = arrived on or before the expected day. Days late = whole days after the expected day.', unit: 'trips · cases', currency: null, period: c.period,
    freshness: newest(mine.flatMap(({ l }) => legStamps(l))), empty: !mine.length });
}

// ======================================================================================================
// V3-92: Transport manager and Warehouse manager reports (the client's report files of 30 Dec), figures in manager-reports.ts
// ======================================================================================================
export type { Band as ManagerBand, FeeAge } from './manager-reports';
export { delayBand, DELAY_BANDS, FEE_AGE, OWED_AGE } from './manager-reports';
const usdOf = (x: { amountUsd?: number; amount: number }) => x.amountUsd ?? x.amount;
const monthsOfPeriod = (c: Ctx) => monthsIn(ymdOf(c.from), ymdOf(Math.min(c.to, c.now + 1) - 1));

export interface RoleTransport {
  tiles: { trips: number; onTime: number | null; spend: number; costPerCase: number | null };
  months: { month: string; onTime: number; late: number; open: number }[];
  delay: { routeId: ID; route: string; avgDelay: number; trips: number; band: MR.Band }[];
  byRoute: { routeId: ID; route: string; trips: number }[];
  costByRoute: { routeId: ID; route: string; perCase: number }[];
  trucks: { truckId: ID; truck: string; company: string; route: string; onRoute: number; trips: number }[];
  trips: { shipmentId: ID; ref: string; poRef: string; left: string; route: string; truck: string; company: string; expected: string; arrived: string | null; daysLate: number | null; cases: number; cost: number | null }[];
  providers: { label: string; usd: number }[];
  kinds: { kind: string; usd: number }[];
  payments: { month: string; usd: number }[];
  /** the fee rows of the Truck desk Costs tab (null = not for this person) */
  balances: null | {
    owed: number; over60: number; paidShare: number | null;
    providers: { label: string; trips: number; charged: number; paid: number; owing: number; ages: Record<MR.FeeAge, number> }[];
    unpaid: { shipmentId: ID; ref: string; provider: string; route: string; truck: string; charged: number; paid: number; owing: number; ageDays: number; age: MR.FeeAge }[];
  };
  onRoad: { shipmentId: ID; truck: string; route: string; from: string; cases: number; left: string | null; expected: string }[];
  lost: { reason: string; days: number; stops: number }[];
}
function roleTransport(c: Ctx): Out {
  const n = names(c.src);
  const poRef = new Map(c.src.pos.map((p) => [p.id, p.ref]));
  const lpOfPo = new Map(c.src.pos.map((p) => [p.id, p.supplierId]));
  const costsOf = new Map<ID, number>();
  for (const x of c.src.costs) costsOf.set(x.shipmentId, (costsOf.get(x.shipmentId) ?? 0) + usdOf(x));
  const moneyShown = !c.src.pricesHidden && (c.src.costs.length > 0 || c.src.fees !== null);
  const ships = c.src.shipments.filter((s) => s.status !== 'Cancelled' && s.legs[0] && legLeft(s.legs[0]) && inPeriod(c, legLeft(s.legs[0])));
  const trips: MR.TmTrip[] = ships.map((s) => {
    const first = s.legs[0], last = s.legs.at(-1)!;
    return { shipmentId: s.id, ref: s.ref, poRef: poRef.get(s.poId) ?? null, routeId: first.routeId, truckId: first.truckId, providerId: n.truckProvider(first.truckId),
      left: legLeft(first)!, expected: last.plannedArrival, arrived: MX.arrivalOf(last) ?? null, cases: casesOn(s), cost: moneyShown && costsOf.has(s.id) ? r2(costsOf.get(s.id)!) : null };
  });
  const fig = MR.tripFigures(trips, monthsOfPeriod(c));
  const ids = new Set(ships.map((s) => s.id));
  const fees = c.src.fees;
  const bal = fees ? MR.feeBalances(fees.map((f) => ({ shipmentId: f.shipmentId, ref: f.ref, providerId: f.providerId, routeId: f.routeId, truckId: f.truckId, ageDays: f.ageDays, loadedAt: f.loadedAt, agreedUsd: f.agreedUsd, deductedUsd: f.deductedUsd, paidUsd: f.paidUsd }))) : null;
  const onRoad = c.src.shipments.filter((s) => MX.LEFT_LOADING.includes(MX.currentLeg(s)?.status ?? 'Planned')).map((s) => {
    const leg = MX.currentLeg(s)!; const lp = lpOfPo.get(s.poId);
    return { shipmentId: s.id, truck: n.truck(leg.truckId), route: n.route(leg.routeId), from: s.fromWarehouseId ? n.warehouse(s.fromWarehouseId) : lp ? supCode(c, lp) : '-', cases: casesOn(s), left: legLeft(s.legs[0]), expected: s.legs.at(-1)?.plannedArrival ?? leg.plannedArrival };
  }).sort((a, b) => a.expected.localeCompare(b.expected));
  const stops = ships.flatMap((s) => s.legs.flatMap((l) => l.issues.map((i) => ({ reason: i.reason, at: i.at, fixedAt: i.fixedAt ?? null }))));
  const data: RoleTransport = {
    tiles: { trips: fig.tiles.trips, onTime: fig.tiles.onTime, spend: fig.tiles.spend, costPerCase: fig.tiles.costPerCase },
    months: fig.months,
    delay: fig.delay.map((x) => ({ routeId: x.routeId, route: n.route(x.routeId), avgDelay: x.avgDelay!, trips: x.arrived, band: x.band! })),
    byRoute: fig.byRoute.map((x) => ({ routeId: x.routeId, route: n.route(x.routeId), trips: x.trips })),
    costByRoute: fig.costByRoute.map((x) => ({ routeId: x.routeId, route: n.route(x.routeId), perCase: x.perCase! })),
    trucks: fig.trucks.map((x) => ({ truckId: x.truckId, truck: n.truck(x.truckId), company: n.provider(x.providerId), route: n.route(x.routeId), onRoute: x.onRoute, trips: x.trips })),
    trips: fig.rows.map((x) => ({ shipmentId: x.shipmentId, ref: x.ref, poRef: x.poRef ?? '-', left: x.left, route: n.route(x.routeId), truck: n.truck(x.truckId), company: n.provider(x.providerId), expected: x.expected, arrived: x.arrived, daysLate: x.daysLate, cases: x.cases, cost: x.cost })),
    providers: moneyShown ? MR.spendByProvider(trips).map((x) => ({ label: n.provider(x.providerId), usd: x.usd })) : [],
    kinds: moneyShown ? MR.billsByKind(c.src.costs.filter((x) => ids.has(x.shipmentId)).map((x) => ({ kind: x.kind, usd: usdOf(x) }))) : [],
    payments: moneyShown ? MR.paymentsByMonth(c.src.payments.map((p) => ({ at: p.at, usd: usdOf(p), status: p.status })), monthsOfPeriod(c)) : [],
    balances: bal && {
      owed: bal.owed, over60: bal.over60, paidShare: bal.paidShare,
      providers: bal.providers.map((x) => ({ label: n.provider(x.providerId), trips: x.trips, charged: x.charged, paid: x.paid, owing: x.owing, ages: x.ages })),
      unpaid: bal.unpaid.map((x) => ({ shipmentId: x.shipmentId, ref: x.ref, provider: n.provider(x.providerId), route: n.route(x.routeId), truck: n.truck(x.truckId), charged: x.charged, paid: x.paid, owing: x.owing, ageDays: x.ageDays, age: x.age })),
    },
    onRoad,
    lost: MR.daysLost(stops, c.now),
  };
  return out(data, {
    definition: 'Trip = a truck that left in the period. On time = arrived on or before the expected day. Spend = every trip cost, USD. Cost per case = spend ÷ cases on the trips with a cost. Owed = agreed price less missing cases charged and approved payments, the same as the Truck desk Costs tab.',
    unit: 'trips · USD', currency: 'USD', period: c.period,
    freshness: newest(ships.flatMap((s) => legStamps(s.legs[0])), (fees ?? []).map((f) => f.loadedAt), c.src.payments.map((p) => p.at)),
    empty: !trips.length && !onRoad.length && !(bal && bal.unpaid.length),
  });
}

export interface RoleWarehouse {
  /** the warehouse shown (null = all, directors); the warehouses this person may pick */ warehouseId: ID | null; warehouses: { id: ID; label: string }[];
  /** transport bills and trip costs are shown (directors) */ trips: boolean;
  cash: {
    kpis: { received: number; toCollect: number; warehouseBills: number; transportPaid: number | null; net: number };
    statement: MgmtCash['statement']; atStart: number | null; inHand: number | null; sent: number;
    months: { month: string; inHand: number | null; received: number; sent: number }[];
  };
  stock: null | { opening: MR.QtyValue; received: MR.QtyValue; sold: MR.QtyValue; out: MR.QtyValue; closing: MR.QtyValue };
  clients: { opening: number; added: number; paid: number; closing: number };
  collected: { total: number; collected: number; toCollect: number; cases: number };
  bills: null | { opening: number; added: number; paid: number; closing: number };
  sales: { total: number; cash: number; credit: number; cashShare: number | null; cases: number; byMonth: { month: string; cash: number; credit: number }[] };
  profit: { month: string; netProfit: number; grossProfit: number }[];
  top: { productId: ID; label: string; cases: number; landed: number; price: number; margin: number | null }[];
  stockMonths: { month: string; cases: number }[];
  categories: { label: string; cases: number }[];
  cover: { productId: ID; label: string; onHand: number; weeks: number; band: MR.Band }[];
  /** products sold in the last 90 days with no cases left */ soldOut: number;
  received: { month: string; good: number; damaged: number; short: number }[];
  onTheWay: { shipmentId: ID; ref: string; brands: string; cases: number; expected: string }[];
  pay: { paid: number; unpaid: number; modes: { cash: number; credit: number; both: number }; byMonth: { month: string; cash: number; credit: number }[] };
  terms: { customer: string; terms: number; within: number; overdue: number; daysLate: number }[];
  frequent: { customer: string; purchases: number; total: number; paid: number; unpaid: number; mode: 'cash' | 'credit' | 'both' }[];
  owed: { total: number; overdue: number; ages: { key: string; label: string; usd: number }[] };
}
/** V3-92: the warehouse manager report's data. Directors: their scope, one warehouse or all. A warehouse manager (V3-95):
 *  all their own warehouses combined, or one of them, with those warehouses' sales, client payments, cash, stock card and
 *  expenses (what they record and sell there); never another warehouse, trip costs or transport bills. */
function wmCtx(c: Ctx): { c2: Ctx; wh: ID | null; mine: ID[] } {
  const dir = A.isDirector(c.v);
  const mine = dir ? c.src.warehouses.map((w) => w.id) : c.v.warehouseIds.filter((w) => c.src.warehouses.some((x) => x.id === w));
  // a warehouse that is not theirs shows all of theirs (the server refuses it before this)
  const wh = dir ? c.f.warehouseId ?? null : c.f.warehouseId && mine.includes(c.f.warehouseId) ? c.f.warehouseId : null;
  const f2: DashFilter = { ...c.f, warehouseId: wh ?? undefined };
  if (dir) { if (wh === (c.f.warehouseId ?? null)) return { c2: c, wh, mine }; const src = narrow(c.src, f2); return { c2: { ...c, f: f2, src, usd: scopeReportData(src, { entityId: c.f.entityId }), memo: new Map() }, wh, mine }; }
  const set = new Set(wh ? [wh] : mine);
  const ok = (w: ID | null | undefined) => !!w && set.has(w);
  const own = narrow({ ...c.raw, pricesHidden: c.src.pricesHidden }, f2);
  const base = narrow(c.src, f2);
  const src: Src = {
    ...base, shipments: base.shipments.filter((s) => ok(s.warehouseId) || ok(s.fromWarehouseId)),
    sales: own.sales.filter((s) => ok(s.warehouseId)), clientPayments: (own.clientPayments ?? []).filter((p) => ok(p.warehouseId)),
    moves: base.moves.filter((m) => ok(m.warehouseId)), stock: base.stock.filter((r) => ok(r.warehouseId)), acks: base.acks.filter((a) => ok(a.warehouseId)),
    expenses: (base.expenses ?? []).filter((e) => ok(e.warehouseId)), cashEntries: base.cashEntries?.filter((e) => ok(e.warehouseId)),
    reexports: (base.reexports ?? []).filter((o) => ok(o.fromWarehouseId) || ok(o.toWarehouseId)),
    costs: [], payments: [], fees: null,
  };
  return { c2: { ...c, f: f2, src, usd: scopeReportData(src, { entityId: c.f.entityId }), memo: new Map(), whSet: [...set] }, wh, mine };
}
function roleWarehouse(c: Ctx): Out {
  const { c2, wh, mine } = wmCtx(c);
  const n = names(c2.src);
  const seesTrips = A.isDirector(c.v) || has(c.v, 'truck_planner');
  const end = Math.min(c2.to, c2.now + 1);
  // months run on East Africa Time, as the stock card's
  const whs = new Set(wh ? [wh] : mine);
  // V3-95: months from the first record of these warehouses (a period from 2000 would build hundreds of empty months)
  const firstAt = Math.min(...[...c2.src.sales, ...c2.src.moves, ...(c2.src.expenses ?? []), ...c2.src.acks].filter((x) => whs.has(x.warehouseId)).map((x) => t('at' in x && x.at ? x.at : (x as { date: string }).date)).filter(Number.isFinite), ...(c2.src.cashEntries ?? []).map((e) => Date.parse(`${e.date}T00:00:00Z`)));
  const months = SC.monthsBetween(SC.monthOf(Math.min(Math.max(c2.from, Number.isFinite(firstAt) ? firstAt : c2.from), Math.max(c2.from, end - 1))), SC.monthOf(Math.max(c2.from, end - 1)));
  // ---- cash: Cash and closing (mgmt-cash) over this view, and the same per month
  const cashOf = (x: Ctx) => mgmtCash(x).data as MgmtCash;
  const cash = cashOf(c2);
  const monthCtx = (m: string) => { const r = SC.monthRange(m), a = r.from, b = Math.min(r.to, c2.now + 1); return { ...c2, from: a, to: b, period: periodOf(a, b), memo: new Map() } as Ctx; };
  const cashMonths = months.map((m) => { const x = cashOf(monthCtx(m)); return { month: m, inHand: x.cash.inHand, received: x.kpis.received, sent: x.cash.transfers }; });
  // ---- stock card over the period and per month (running average, the same as Warehouse → Stock card)
  const cc = c2.raw.cardCost;
  const key = (m: { warehouseId: ID; productId: ID; entityId: ID }) => whs.has(m.warehouseId) && (!c2.f.productId || m.productId === c2.f.productId) && (!c2.f.entityId || m.entityId === c2.f.entityId);
  const moves = c2.src.moves.filter(key);
  const costing = cc ? SC.costing(cc.dt) : null;
  const cardsIn = (from: number, to: number) => (costing && cc ? [...SC.stockCards(moves, costing, { from, to, keys: key, starts: SC.startsFrom(cc.closes, cc.balances.filter(key), SC.monthOf(from)) }).values()] : []);
  const period = cardsIn(c2.from, end);
  const stock = cc ? MR.stockRoll(period) : null;
  const monthCards = months.map((m) => { const r = SC.monthRange(m); return { month: m, cards: r.from < c2.now ? cardsIn(r.from, Math.min(r.to, c2.now + 1)) : [] }; });
  const expenses = (c2.src.expenses ?? []).filter((e) => whs.has(e.warehouseId));
  // ---- sales (USD at the approved month rate, as Sales and Cash and closing)
  const facts: MR.SaleFact[] = c2.usd.sales.filter((s) => whs.has(s.warehouseId)).map((s) => ({ id: s.id, at: s.at, customer: s.customer, kind: s.kind, value: sum(s.lines, (l) => l.qty * l.price), paid: s.paid, status: s.status, termsDays: s.termsDays }));
  const mix = MR.salesMix(facts, months, c2.from, c2.to, SC.monthOf);
  const owed = MR.owedNow(facts, c2.now);
  // ---- transport bills: directors (the fee rows and the transport payments)
  let bills: RoleWarehouse['bills'] = null;
  if (seesTrips && c2.src.fees) {
    const tr = new Set(c2.src.costs.filter((x) => x.kind === 'Transport').map((x) => x.id));
    bills = MR.billsRoll(c2.src.fees, c2.src.payments.filter((p) => tr.has(p.costId)).map((p) => ({ at: p.at, usd: usdOf(p), status: p.status })), c2.from, end);
  }
  // ---- stock: cover (weeks), category, goods received and on the way
  const onHand = new Map<ID, number>(); for (const r of period) onHand.set(r.productId, (onHand.get(r.productId) ?? 0) + r.end.qty);
  const sold90 = new Map<ID, number>();
  for (const s of c2.usd.sales) { const x = t(s.at); if (!whs.has(s.warehouseId) || x < c2.now - 90 * DAY || x > c2.now) continue; for (const l of s.lines) sold90.set(l.productId, (sold90.get(l.productId) ?? 0) + l.qty); }
  const cat = new Map<string, number>(); for (const [pid, q] of onHand) if (q > 0) { const k = categoryLabel(n.category(pid)); cat.set(k, (cat.get(k) ?? 0) + q); }
  const acks = c2.src.acks.filter((a) => whs.has(a.warehouseId));
  const received = months.map((m) => { const xs = acks.filter((a) => SC.monthOf(a.at) === m).flatMap((a) => a.lines); return { month: m, good: sum(xs, (l) => Math.max(0, l.received - l.damaged)), damaged: sum(xs, (l) => l.damaged), short: sum(xs, (l) => Math.max(0, l.expected - l.received)) }; });
  const poRef = new Map(c2.src.pos.map((p) => [p.id, p.ref]));
  const onTheWay = c2.src.shipments.filter((s) => whs.has(s.warehouseId) && MX.LEFT_LOADING.includes(MX.currentLeg(s)?.status ?? 'Planned')).map((s) => {
    const lines = s.legs[0]?.lines ?? [];
    return { shipmentId: s.id, ref: poRef.get(s.poId) ?? s.ref, brands: [...new Set(lines.map((x) => brandOf(c2, x.productId)))].join(', '), cases: casesOn(s), expected: s.legs.at(-1)?.plannedArrival ?? '' };
  }).sort((a, b) => a.expected.localeCompare(b.expected));
  const statement = seesTrips ? cash.statement : cash.statement.filter((x) => x.label !== 'Transport bills paid');
  const data: RoleWarehouse = {
    warehouseId: wh, warehouses: mine.map((id) => ({ id, label: n.warehouse(id) })), trips: seesTrips,
    cash: { kpis: { received: cash.kpis.received, toCollect: cash.kpis.toCollect, warehouseBills: cash.kpis.warehouseBills, transportPaid: seesTrips ? cash.kpis.transportPaid : null, net: cash.kpis.net },
      statement, atStart: cash.cash.atStart, inHand: cash.cash.inHand, sent: cash.cash.transfers, months: cashMonths },
    stock,
    clients: MR.clientRoll(facts, c2.src.clientPayments, c2.from, end),
    collected: { total: mix.total, collected: mix.paid, toCollect: mix.unpaid, cases: MX.casesSold(c2.usd.sales.filter((s) => whs.has(s.warehouseId)), { from: c2.from, to: c2.to }) },
    bills,
    sales: { total: mix.total, cash: mix.cash, credit: mix.credit, cashShare: mix.cashShare, cases: MX.casesSold(c2.usd.sales.filter((s) => whs.has(s.warehouseId)), { from: c2.from, to: c2.to }), byMonth: mix.byMonth },
    profit: monthCards.map(({ month, cards }) => { const p = SC.profitTotal([...whs].map((w) => SC.monthProfit(w, month, cards, expenses)), month); return { month, netProfit: p.netProfit, grossProfit: p.grossProfit }; }),
    top: MR.topProducts(period).map((x) => ({ ...x, label: n.product(x.productId) })),
    stockMonths: monthCards.map(({ month, cards }) => ({ month, cards: sum(cards, (r) => r.end.qty) })).map((x) => ({ month: x.month, cases: x.cards })),
    categories: [...cat].map(([label, cases]) => ({ label, cases })).sort((a, b) => b.cases - a.cases),
    cover: MR.coverWeeks(onHand, sold90).slice(0, 12).map((x) => ({ productId: x.productId, label: n.product(x.productId), onHand: x.onHand, weeks: x.weeks!, band: x.band! })),
    soldOut: [...sold90.keys()].filter((pid) => (onHand.get(pid) ?? 0) <= 0).length,
    received, onTheWay,
    pay: { paid: mix.paid, unpaid: mix.unpaid, modes: mix.modes, byMonth: mix.byMonth },
    terms: owed.clients, frequent: mix.clients, owed: { total: owed.total, overdue: owed.overdue, ages: owed.ages },
  };
  return out(data, {
    definition: 'Cash = Cash and closing for this warehouse. Stock and profit = the stock card (running average cost). Client balances: opening + put on credit − payments = closing. USD at the approved month rate.',
    unit: 'USD · cases', currency: 'USD', period: c2.period,
    freshness: newest(c2.usd.sales.map((s) => s.at), moves.map((m) => m.at), expenses.map((e) => e.at)),
    empty: !mine.length || (!facts.length && !moves.length && !expenses.length),
  });
}

// ======================================================================================================
// BUILDERS (one per dashboard)
// ======================================================================================================
const BUILDERS: Partial<Record<DashKey, (c: Ctx) => Out>> = {
  'director-today': directorToday,
  'mgmt-overview': mgmtOverview,
  'mgmt-plans': mgmtPlans,
  'mgmt-clients': mgmtClients,
  'mgmt-perf': mgmtPerf,
  'mgmt-suppliers': mgmtSuppliers,
  'mgmt-cash': mgmtCash,
  'mgmt-exec': mgmtExec,
  'role-planner': rolePlanner,
  'role-loader': roleLoader,
  'role-driver': roleDriver,
  'role-transport': roleTransport,
  'role-warehouse': roleWarehouse,
  'warehouse-today': warehouseToday,
  'order-this-week': orderThisWeek,
  'stock-movements': stockMovements,
  'cash-vs-credit': cashVsCredit,
  'data-completeness': dataCompleteness,
  // C-P1-01 ----------------------------------------------------------------------------------------------------
  'exec-overview': (c) => {
    const cur = perf(c, c.from, c.to), prev = perf(c, t(c.prev.from), t(c.prev.to));
    const rows = desk(c); const fl = fleetNow(c);
    // docs/18: orders awaiting loading = live orders with a truck still to load (metrics.ordersToLoad)
    const toLoad = new Set(MX.trucksToLoad(c.src.loadings, c.src.pos).map((l) => l.poId));
    const waiting = poFacts(c).filter((p) => toLoad.has(p.id));
    const al = alerts(c); const high = al.filter((a) => a.severity === 'critical' || a.severity === 'high');
    // weekly sales for the trend line (8 weeks to now)
    const weeks = Array.from({ length: 8 }, (_, i) => c.to - (8 - i) * 7 * DAY);
    const salesTrend = c.usd.sales.length ? weeks.map((w) => r2(sum(c.usd.sales.filter((s) => t(s.at) >= w && t(s.at) < w + 7 * DAY), (s) => sum(s.lines, (l) => l.qty * l.price)))) : null;
    const stockValue = c.src.pricesHidden ? null : MX.stockValue(c.src.stock);
    const targetMargin = cur?.targetMargin ?? 0.2;
    const ON_TIME = 0.9;
    const covers = stockItems(c).map((x) => x.cover).filter((x): x is number => x !== null);
    const avgCover = covers.length ? r1(sum(covers, (x) => x) / covers.length) : null;
    const lowCover = stockItems(c).filter((x) => x.cover !== null && x.cover <= COVER.min).length;
    const riskCover = stockItems(c).filter((x) => x.cover !== null && x.cover <= 7).length;
    const ragVs = (value: number | null, target: number, warnAt = 0.8): 'good' | 'warn' | 'bad' | 'none' => {
      if (value == null) return 'none';
      const r = value / target;
      return r >= 1 ? 'good' : r >= warnAt ? 'warn' : 'bad';
    };
    const marginNow = MX.marginOf(cur);
    const onTime = MX.onTimeShare(c.src.shipments, { from: c.from, to: c.to });
    const coverStatus = avgCover == null ? 'none' : avgCover > COVER.max ? 'warn' : ragVs(avgCover, COVER.min);
    const kpis = [
      { key: 'onRoad', label: METRICS.onRoad.label, value: fl.onRoad, prev: null, unit: 'count', note: `${fl.delayed} delayed`, status: fl.delayed ? 'bad' : 'good', href: '#/trucks' },
      { key: 'delayed', label: 'Delayed trucks', value: fl.delayed, prev: null, unit: 'count', upIsGood: false, status: fl.delayed ? 'bad' : 'good', href: '#/shipments?show=delayed' },
      { key: 'waiting', label: METRICS.ordersToLoad.label, value: MX.ordersToLoad(c.src.loadings, c.src.pos), prev: null, unit: 'count', upIsGood: false, note: `${waiting.filter((p) => (p.daysWaiting ?? 0) > 7).length} over 7 days`, status: waiting.some((p) => (p.daysWaiting ?? 0) > 7) ? 'warn' : 'good', href: '#/pos' },
      { key: 'sales', label: 'Sales', value: cur ? cur.totals.revenue : null, prev: prev ? prev.totals.revenue : null, unit: 'usd', changeKind: 'pct', trend: salesTrend, status: cur && prev && prev.totals.revenue && cur.totals.revenue < prev.totals.revenue ? 'warn' : cur ? 'good' : 'none', href: '#/sales' },
      { key: 'profit', label: 'Profit', value: MX.profitOf(cur), prev: MX.profitOf(prev), unit: 'usd', changeKind: 'pct', note: cur?.totals.estimated ? 'part estimated' : undefined, status: cur && prev && (MX.profitOf(cur) ?? 0) < (MX.profitOf(prev) ?? 0) ? 'warn' : cur ? 'good' : 'none', href: '#/performance' },
      { key: 'margin', label: 'Margin', value: marginNow, prev: MX.marginOf(prev), unit: 'pct', changeKind: 'pp', note: `target ${Math.round(targetMargin * 100)}%`, status: ragVs(marginNow, targetMargin), href: '#/performance' },
      { key: 'stock', label: 'Stock value', value: stockValue, prev: null, unit: 'usd', note: riskCover ? `${riskCover} at ≤ 7 days` : lowCover ? `${lowCover} under ${COVER.min} days` : 'at landed cost', status: stockValue == null ? 'none' : riskCover ? 'bad' : lowCover ? 'warn' : 'good', href: '#/stock' },
      { key: 'alerts', label: 'Open alerts', value: al.length, prev: null, unit: 'count', upIsGood: false, note: `${high.length} high priority`, status: high.length ? 'warn' : 'good', href: '#/dashboards/admin' },
    ];
    const bullets = [
      { key: 'margin', label: 'Margin vs target', value: marginNow, target: targetMargin, max: Math.max(0.4, targetMargin * 1.5), unit: 'pct' as const, status: ragVs(marginNow, targetMargin), note: cur?.totals.estimated ? 'part estimated' : undefined },
      { key: 'onTime', label: 'On-time deliveries', value: onTime, target: ON_TIME, max: 1, unit: 'pct' as const, status: ragVs(onTime, ON_TIME), note: `${METRICS.onTime.label}: last ${Math.round((c.to - c.from) / DAY)} days` },
      { key: 'cover', label: 'Average days of cover', value: avgCover, target: COVER.min, max: Math.max(COVER.max, avgCover ?? 0), unit: 'days' as const, status: coverStatus, note: avgCover != null && avgCover > COVER.max ? `overstocked above ${COVER.max} days` : `minimum ${COVER.min} days` },
    ];
    const exceptions = al.filter((a) => a.kind === 'Delay' || a.severity === 'critical' || a.severity === 'high').slice(0, 12);
    return out({ kpis, bullets, exceptions, previous: c.prev }, {
      definition: `Each figure separate. Sales, profit (after truck, warehouse and other costs) and margin compare with the previous period of the same length; the other figures are as of now. Margin, on-time share and days of cover are also shown against their targets (${Math.round(targetMargin * 100)} % margin, ${Math.round(ON_TIME * 100)} % on time, ${COVER.min} days of cover). ${METRICS.onRoad.label}: ${METRICS.onRoad.definition} ${METRICS.ordersToLoad.label}: ${METRICS.ordersToLoad.definition} ${METRICS.stockValue.label}: ${METRICS.stockValue.definition} ${METRICS.onTime.label}: ${METRICS.onTime.definition} Exceptions = delayed trucks and high-priority alerts.`,
      currency: 'USD', unit: 'USD · trucks · orders', freshness: newest(c.usd.sales.map((s) => s.at), rows.map((r) => r.lastMoveAt), al.map((a) => a.at)), empty: false,
    });
  },
  // C-P1-02 (link) -----------------------------------------------------------------------------------------------
  'combined-performance': (c) => {
    const p = perf(c, c.from, c.to);
    const tt = p?.totals;
    return out(tt ? { revenue: tt.revenue, profit: p!.netProfit, margin: tt.margin, qtyReceived: tt.qtyReceived, landedCost: tt.landedCost, landedPerUnit: tt.landedPerUnit, qtySold: tt.qtySold, targetMargin: p!.targetMargin, costs: r2(tt.revenue - p!.netProfit) } : null, {
      definition: 'Totals of the combined performance report (product / warehouse / company / receiving company / business). Open it to switch level. Margin is shown against the target.', currency: 'USD', unit: 'USD · cases',
      freshness: p ? newest(c.usd.sales.map((s) => s.at), c.usd.acks.map((a) => a.at)) : null, empty: !tt || (!tt.revenue && !tt.qtyReceived),
    });
  },
  // C-P1-03 ----------------------------------------------------------------------------------------------------
  'profit-margin': (c) => {
    const p = perf(c, c.from, c.to);
    const ms = months(c.now, 6).map((m) => { const q = perf(c, m.from, m.to); const tt = q?.totals; return { month: m.key, revenue: tt?.revenue ?? 0, goods: tt ? tt.cogsGoods : 0, expenses: q ? r2(tt!.cogsTruck + tt!.cogsWarehouse + q.otherCosts) : 0, profit: q?.netProfit ?? 0, margin: tt && tt.revenue ? r2(q!.netProfit / tt.revenue) : null }; });
    const byCompany = perf(c, c.from, c.to, 'company')?.rows.map((r) => ({ entityId: r.entityId, revenue: r.revenue, profit: r.profit, margin: r.margin })) ?? [];
    return out({ waterfall: p?.waterfall ?? [], months: ms, byCompany, estimated: !!p?.totals.estimated }, {
      definition: 'Sales less cost of units sold (goods, truck and a share of the warehouse costs) and other warehouse costs not in any landed cost = profit. Margin = profit ÷ sales. Monthly columns: goods cost, truck + warehouse + other, profit; line = margin %.',
      currency: 'USD', unit: 'USD', freshness: newest(c.usd.sales.map((s) => s.at)), empty: !p || !p.totals.revenue,
    });
  },
  // C-P1-04 ----------------------------------------------------------------------------------------------------
  'landed-product': (c) => {
    const n = names(c.src); const p = perf(c, c.from, c.to);
    const rows = (p?.rows ?? []).filter((r) => r.qtyReceived > 0).sort((a, b) => b.qtyReceived - a.qtyReceived).slice(0, 12)
      .map((r) => ({ productId: r.productId!, label: n.product(r.productId!), qty: r.qtyReceived, goods: r2(r.goodsCost / r.qtyReceived), truck: r2(r.truckCost / r.qtyReceived), warehouse: r2(r.warehouseCost / r.qtyReceived), total: r.landedPerUnit }));
    return out({ rows, allocation: p?.allocation ?? 'quantity' }, {
      definition: 'Landed cost per case received good = (goods at PO price + truck costs of the shipment split by cases + the warehouse\'s monthly expenses spread over what it received) ÷ cases received less damaged. The 12 products received most in the period.',
      currency: 'USD', unit: 'USD per case', freshness: newest(c.usd.acks.map((a) => a.at)), empty: !rows.length,
    });
  },
  // C-P1-05 ----------------------------------------------------------------------------------------------------
  'landed-truck': (c) => {
    const n = names(c.src); const kinds: CostKind[] = ['Transport', 'Taxes & duties', 'Clearing & forwarding', 'Loading & offloading', 'Storage', 'Other'];
    const trips = c.usd.shipments.filter((s) => s.legs[0] && inPeriod(c, s.legs[0].departedAt ?? s.legs[0].passes[0]?.departedAt ?? s.legs[0].plannedArrival));
    const by = new Map<ID, { truckId: ID; trips: number; cases: number; byKind: Record<string, number>; notRecorded: number }>();
    for (const s of trips) {
      const costs = c.usd.costs.filter((x) => x.shipmentId === s.id); const k = s.legs[0].truckId;
      const r = by.get(k) ?? { truckId: k, trips: 0, cases: 0, byKind: Object.fromEntries(kinds.map((x) => [x, 0])), notRecorded: 0 };
      r.trips++; r.cases += casesOn(s); if (!costs.some((x) => x.kind === 'Transport')) r.notRecorded++;
      for (const x of costs) r.byKind[x.kind] = r2((r.byKind[x.kind] ?? 0) + (x.amountUsd ?? x.amount));
      by.set(k, r);
    }
    const rows = [...by.values()].map((r) => { const total = r2(sum(kinds, (k) => r.byKind[k] ?? 0)); return { ...r, truck: n.truck(r.truckId), provider: n.provider(n.truckProvider(r.truckId)), total, perCase: r.cases && total ? r2(total / r.cases) : null }; })
      .filter((r) => r.total > 0 || r.notRecorded).sort((a, b) => b.total - a.total);
    const priced = rows.filter((r) => r.perCase !== null); const avg = priced.length ? r2(sum(priced, (r) => r.total) / sum(priced, (r) => r.cases)) : null;
    return out({ kinds, rows: rows.map((r) => ({ ...r, aboveAverage: avg !== null && r.perCase !== null && r.perCase > avg * 1.1 })), avgPerCase: avg }, {
      definition: 'All trip costs of trucks that left in the period (agreed transport, taxes and duties, clearing and forwarding, loading and offloading, storage, other, every leg), in USD at the approved month rate. Above average = cost per case more than 10 % over the average.',
      currency: 'USD', unit: 'USD per truck', freshness: newest(trips.map((s) => s.legs[0].departedAt)), empty: !rows.length,
    });
  },
  // C-P1-06 (link + gauge) -------------------------------------------------------------------------------------------
  'selling-price': (c) => {
    const p = perf(c, c.from, c.to);
    const priced = (p?.rows ?? []).filter((r) => r.sellingPrice !== null && r.marginAtPrice !== null);
    const target = p?.targetMargin ?? 0.2;
    const below = priced.filter((r) => r.marginAtPrice! < target);
    const n = names(c.src);
    return out({ target, products: priced.length, below: below.length, avgMargin: priced.length ? r2(sum(priced, (r) => r.marginAtPrice!) / priced.length * 100) / 100 : null,
      worst: below.sort((a, b) => a.marginAtPrice! - b.marginAtPrice!).slice(0, 5).map((r) => ({ productId: r.productId, label: n.product(r.productId!), price: r.sellingPrice, landed: r.landedPerUnit, margin: r.marginAtPrice, needed: r.priceForTarget })) }, {
      definition: 'Margin at today\'s selling price = (selling price − landed cost per case) ÷ selling price, per product with a selling price. Price for the target margin = landed cost ÷ (1 − target). Set prices in the calculator.',
      currency: 'USD', unit: 'USD per case · %', freshness: newest((c.src.sellingPrices ?? []).map((s) => s.at)), empty: !priced.length,
    });
  },
  // C-X-01 -----------------------------------------------------------------------------------------------------
  'fast-slow': (c) => {
    const n = names(c.src); const p = perf(c, c.from, c.to); const days = Math.max(1, (c.to - c.from) / DAY);
    const all = (p?.rows ?? []).filter((r) => r.stockOnHand > 0 || r.qtySold > 0);
    const pts = all.filter((r) => r.qtySold > 0).map((r) => { const perDay = r.qtySold / days; return { id: r.productId!, label: n.product(r.productId!), x: r2(perDay), y: Math.round(Math.max(0, r.stockOnHand) / perDay), size: r.stockValue ?? 0, group: n.category(r.productId!) }; });
    const xs = pts.map((x) => x.x).sort((a, b) => a - b);
    return out({ points: pts, xThreshold: xs.length ? xs[Math.floor(xs.length / 2)] : null, yThreshold: COVER.max, noSales: all.filter((r) => r.qtySold === 0 && r.stockOnHand > 0).map((r) => ({ productId: r.productId, label: n.product(r.productId!), held: r.stockOnHand })) }, {
      definition: `Sales speed = cases sold per day in the period. Days of stock = cases held now ÷ sales speed. Slow = below the median speed; overstocked = more than ${COVER.max} days. Products with stock and no sales are listed apart (no speed to plot).`,
      currency: 'USD', unit: 'cases/day · days', freshness: newest(c.usd.sales.map((s) => s.at)), empty: !pts.length,
    });
  },
  // C-P1-07 ----------------------------------------------------------------------------------------------------
  'po-pipeline': (c) => {
    const n = names(c.src);
    // docs/09 §4: no drafts — POs awaiting a director (approvals on) come first, then Created → Sent → Loading → On the road → Delivered
    const awaiting = c.src.pos.filter((p) => p.status === 'Awaiting approval' && !p.supersededById).map((po) => ({ po, lines: c.src.plans.find((x) => x.id === po.planId)?.lines ?? [] }));
    const facts = poFacts(c).filter((p) => p.stage !== 'Delivered' || inPeriod(c, p.lastAt) || inPeriod(c, p.date));
    const price = !c.src.pricesHidden;
    const stage = (label: string, items: { id: ID; ref: string; href: string; cases: number; loaded?: number | null; value: number | null; pair: string; date: string }[]) => ({ label, count: items.length, value: price ? r2(sum(items, (x) => x.value ?? 0)) : null, items });
    // V3-46 (PL-2): `loaded` = cases the loaded trucks took, shown on the Home lanes instead of the ordered amount
    const of = (s: PoFact['stage']) => facts.filter((p) => p.stage === s).map((p) => ({ id: p.id, ref: p.ref, href: `#/pos/${p.id}`, cases: p.ordered, loaded: p.loaded, value: p.value, pair: `${n.entity(p.entityId)}–${n.supplier(p.supplierId)}`, date: p.date }));
    const stages = [
      ...(c.raw.config?.approvals?.purchaseOrders || awaiting.length ? [stage('Awaiting approval', awaiting.map(({ po: p, lines }) => ({ id: p.id, ref: p.ref, href: `#/pos/${p.id}`, cases: sum(lines, (l) => l.qty), value: price ? r2(sum(lines, (l) => l.qty * (l.price ?? 0))) : null, pair: `${n.entity(p.entityId)}–${n.supplier(p.supplierId)}`, date: p.date })))] : []),
      stage('Created', of('Created')), stage('Sent to supplier', of('Sent')), stage('Loading', of('Loading')), stage('On the road', of('On the road')), stage('Delivered', of('Delivered')),
    ];
    return out({ stages }, {
      definition: 'Each purchase order (latest revision) at its current stage: Awaiting approval = a director still has to approve it (only when approval is switched on); Created = issued, not yet emailed to the supplier; Sent to supplier = emailed, nothing loaded; Loading = a truck is loaded; On the road = a truck has left; Delivered = every truck acknowledged (in the period). Deleted POs are left out. Value = cases × PO price.',
      currency: price ? 'USD' : null, unit: price ? 'orders · USD' : 'orders', freshness: newest(facts.map((p) => p.lastAt), awaiting.map((x) => x.po.date)), empty: !awaiting.length && !facts.length,
    });
  },
  // C-P1-08 ----------------------------------------------------------------------------------------------------
  'ordered-loaded-delivered': (c) => {
    const facts = poFacts(c).filter((p) => p.loaded !== null && (inPeriod(c, p.date) || inPeriod(c, p.lastAt))).sort((a, b) => t(b.date) - t(a.date)).slice(0, 12).reverse();
    return out({ rows: facts.map((p) => ({ id: p.id, ref: p.ref, ordered: p.ordered, loaded: p.loaded, delivered: p.delivered, href: `#/pos/${p.id}` })) }, {
      definition: 'Cases on the original order, cases loaded at the supplier (after any loading revision) and cases received at the warehouse (good + damaged). Gaps within 0.5 % count as matching. Delivered stays empty until the receiver acknowledges.',
      unit: 'cases', freshness: newest(facts.map((p) => p.lastAt)), empty: !facts.length,
    });
  },
  'open-orders': (c) => {
    const n = names(c.src);
    const rows = poFacts(c).filter((p) => p.daysWaiting !== null && p.stage !== 'Delivered').sort((a, b) => (b.daysWaiting ?? 0) - (a.daysWaiting ?? 0))
      .map((p) => ({ id: p.id, ref: p.ref, pair: `${n.entity(p.entityId)}–${n.supplier(p.supplierId)}`, days: p.daysWaiting!, trucks: p.trucks, trucksLoaded: p.trucksLoaded, cases: p.ordered, status: p.daysWaiting! > 7 ? 'bad' : p.daysWaiting! >= 3 ? 'warn' : 'good' }));
    return out({ rows }, { definition: 'Orders issued and not fully loaded, by days since issue. Bands: under 3 days, 3–7 days, over 7 days.', unit: 'days', period: null, freshness: newest(rows.map((r) => poFacts(c).find((p) => p.id === r.id)?.lastAt)), empty: !rows.length });
  },
  // C-P1-09 ----------------------------------------------------------------------------------------------------
  'loading-list': (c) => {
    const n = names(c.src); const mine = A.isDirector(c.v) ? null : c.v.loadingPointIds;
    const dayStart = Math.floor(c.now / DAY) * DAY;
    const poRef = (id: ID) => c.raw.pos.find((p) => p.id === id)?.ref ?? '-';
    // V3-83: truck lines to load as on the Truck desk (MX.loadingBoard: pending lines of live orders; the truck is picked
    // from the queue at loading, so a line without a truck is not "waiting for a truck")
    const mineL = c.src.loadings.filter((l) => !mine || mine.includes(l.loadingPointId));
    const b = MX.loadingBoard(mineL, c.raw.pos, c.now);
    const rows = [...b.toLoad, ...b.loadedToday]
      .map((l) => { const ordered = sum(l.lines, (x) => x.orderedQty), loaded = sum(l.lines, (x) => x.loadedQty); return { id: l.id, poId: l.poId, poRef: l.poRef ?? poRef(l.poId), loadingPoint: n.supplier(l.loadingPointId), truck: l.status === 'Loaded' && l.truckId ? n.truck(l.truckId) : null, driver: l.status === 'Loaded' && l.driverId ? n.driver(l.driverId) : '', ordered, loaded: l.status === 'Loaded' ? loaded : null, status: l.status === 'Loaded' ? 'Loaded' : 'To load', at: l.loadedAt ?? null, docs: (l.documents ?? []).length }; });
    const queue = (c.src.waiting ?? []).filter((w) => w.status === 'Waiting' && (!mine || mine.includes(w.loadingPointId))).map((w) => ({ id: w.id, truck: n.truck(w.truckId), driver: n.driver(w.driverId), loadingPoint: n.supplier(w.loadingPointId), position: w.position, since: w.arrivedAt }));
    return out({ rows, queue }, { definition: 'Truck lines to load at your loading point (live orders) and trucks loaded today; the queue of trucks waiting. Quantities only, no prices or payments.', unit: 'cases', period: { from: iso(dayStart), to: iso(dayStart + DAY), label: 'Today' }, freshness: newest(c.src.loadings.map((l) => l.loadedAt), queue.map((q) => q.since)), empty: !rows.length && !queue.length });
  },
  // C-P1-10 ----------------------------------------------------------------------------------------------------
  'loading-status': (c) => {
    const n = names(c.src);
    const rows = poFacts(c).filter((p) => p.stage === 'Loading' || p.stage === 'Created' || p.stage === 'Sent' || (p.stage === 'On the road' && p.trucksLoaded < p.trucks) || inPeriod(c, p.lastAt)).filter((p) => p.stage !== 'Delivered').sort((a, b) => t(b.lastAt) - t(a.lastAt)).slice(0, 15)
      .map((p) => ({ id: p.id, ref: p.ref, pair: `${n.entity(p.entityId)}–${n.supplier(p.supplierId)}`, ordered: p.ordered, loaded: p.loaded, pct: p.loaded !== null && p.ordered ? r2(p.loaded / p.ordered) : null, trucks: p.trucks, trucksLoaded: p.trucksLoaded, docs: p.docs, photos: p.photos, stage: p.stage, at: p.lastAt }));
    return out({ rows }, { definition: 'Cases loaded of cases ordered per order (all its trucks), trucks loaded, and the documents and photos the loader attached. Open orders and orders loaded in the period.', unit: 'cases', freshness: newest(rows.map((r) => r.at)), empty: !rows.length });
  },
  'dispatched-today': (c) => {
    const n = names(c.src); const since = c.now - 24 * H;
    const lpOf = new Map(c.raw.pos.map((p) => [p.id, p.supplierId]));
    const rows = c.src.shipments.filter((s) => { const d0 = s.legs[0]?.passes[0]?.departedAt ?? s.legs[0]?.departedAt; return d0 && t(d0) >= since; })
      .map((s) => ({ id: s.id, ref: s.ref, truck: n.truck(s.legs[0].truckId), from: s.fromWarehouseId ? n.warehouse(s.fromWarehouseId) : n.supplier(lpOf.get(s.poId) ?? ''), to: n.warehouse(s.warehouseId), at: s.legs[0].passes[0]?.departedAt ?? s.legs[0].departedAt!, cases: casesOn(s) }))
      .sort((a, b) => t(b.at) - t(a.at));
    return out({ rows }, { definition: 'Trucks that left their loading point (or warehouse) in the last 24 hours, grouped by where they left from.', unit: 'trucks · cases', period: { from: iso(since), to: iso(c.now), label: 'Last 24 hours' }, freshness: newest(rows.map((r) => r.at)), empty: !rows.length });
  },
  // C-P1-11 ----------------------------------------------------------------------------------------------------
  'fleet-board': (c) => {
    const n = names(c.src);
    const col = (r: TruckRow) => (r.state === 'Loading' ? 'loaded' : r.state === 'In transit' ? 'transit' : r.state === 'At border' ? 'border' : r.state === 'Delayed' ? 'delayed' : 'arrived');
    const cards = desk(c).map((r) => {
      const leg = legOf(c, r); const last = leg ? lastUpdate(leg) : null; const gap = last ? (c.now - t(last)) / H : null;
      const onRoad = ['In transit', 'At border', 'Delayed'].includes(r.state);
      const sh = c.src.shipments.find((s) => s.id === r.shipmentId);
      return {
        id: r.legId ?? r.truck.id, shipmentId: r.shipmentId, column: col(r), title: r.truck.reg, group: leg ? n.route(leg.routeId) : '',
        subtitle: [r.driver?.name, r.provider?.name].filter(Boolean).join(' · '), where: r.where, eta: r.eta?.eta ?? null, lastUpdate: last,
        status: r.state === 'Delayed' ? 'bad' : r.state === 'Loading' ? 'none' : r.state === 'Arrived' ? 'warn' : r.eta?.state === 'Late' && (r.eta.hours ?? 0) >= 2 ? 'warn' : 'good',
        statusLabel: r.state === 'Delayed' ? 'Delayed' : r.state === 'Loading' ? 'Not started' : r.state === 'Arrived' ? 'To acknowledge' : r.eta?.state === 'Late' && (r.eta.hours ?? 0) >= 2 ? `${r.eta.hours} h late` : 'On time',
        stale: onRoad && gap !== null && gap > UPDATE_GAP.red, reexport: !!sh?.fromWarehouseId,
      };
    });
    return out({ columns: [{ key: 'loaded', label: 'Loaded', status: 'none' }, { key: 'transit', label: 'In transit', status: 'good' }, { key: 'border', label: 'At border', status: 'warn' }, { key: 'delayed', label: 'Stopped / delayed', status: 'bad' }, { key: 'arrived', label: 'Arrived', status: 'good' }], cards }, {
      definition: `Every truck on an unfinished trip, by status from the latest driver / Testfie check-in, grouped by route. ETA carries the delay forward. Faded cards have not updated for over ${UPDATE_GAP.red} hours.`,
      unit: 'trucks', period: null, freshness: newest(cards.map((x) => x.lastUpdate)), empty: !cards.length,
    });
  },
  // C-P1-12 ----------------------------------------------------------------------------------------------------
  'delayed-trucks': (c) => {
    const n = names(c.src); const owner = followUp(c);
    const rows = desk(c).filter((r) => r.state === 'Delayed' || (r.eta?.state === 'Late' && r.eta.hours >= 6 && r.state !== 'Arrived')).map((r) => {
      const leg = legOf(c, r)!; const issue = r.issues[0]; const late = r.eta?.state === 'Late' ? r.eta.hours : 0;
      const days = r1(Math.max(late / 24, issue ? (c.now - t(issue.at)) / DAY : 0));
      const sh = c.src.shipments.find((s) => s.id === r.shipmentId);
      return { shipmentId: r.shipmentId, ref: r.shipmentRef, truck: r.truck.reg, route: n.route(leg.routeId), where: r.where, daysLate: days, reason: issue ? `${issue.reason} (${issue.place})` : `Behind plan by ${late} h`, owner: sh?.fromWarehouseId && !owner ? null : owner, severity: days >= 3 ? 'critical' : days >= 1 ? 'high' : 'medium', eta: r.eta?.eta ?? null };
    }).sort((a, b) => b.daysLate - a.daysLate);
    return out({ rows }, { definition: 'Trucks past their plan by 6 hours or more, or stopped by an open issue. Days late = the larger of the ETA delay and the time stopped. Owner = who follows up the truck.', unit: 'days late', period: null, freshness: newest(desk(c).map((r) => r.lastMoveAt)), empty: !rows.length });
  },
  // C-P1-13 ----------------------------------------------------------------------------------------------------
  'truck-issues': (c) => {
    const n = names(c.src);
    const all = c.src.shipments.flatMap((s) => s.legs.flatMap((l) => l.issues.map((i) => ({ i, l, s }))));
    const open = all.filter((x) => !x.i.fixedAt).map((x) => ({ id: x.i.id, shipmentId: x.s.id, truck: n.truck(x.l.truckId), provider: n.provider(n.truckProvider(x.l.truckId)), place: x.i.place || n.checkpoint(x.i.checkpointId), reason: x.i.reason, at: x.i.at, daysStopped: r1((c.now - t(x.i.at)) / DAY), newDue: x.i.newDueDate ?? null }))
      .sort((a, b) => b.daysStopped - a.daysStopped);
    const recent = all.filter((x) => inPeriod(c, x.i.at));
    const count = (k: (x: typeof all[number]) => string) => { const m = new Map<string, number>(); for (const x of recent) m.set(k(x), (m.get(k(x)) ?? 0) + 1); return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value); };
    const fixed = recent.filter((x) => x.i.fixedAt);
    return out({ open, byTruck: count((x) => n.truck(x.l.truckId)).slice(0, 10), byProvider: count((x) => n.provider(n.truckProvider(x.l.truckId))), reported: recent.length, avgDaysToFix: fixed.length ? r1(sum(fixed, (x) => (t(x.i.fixedAt) - t(x.i.at)) / DAY) / fixed.length) : null }, {
      definition: 'Open issues reported by drivers or Testfie (what, where, days stopped), and issues reported in the period by truck and by transport provider, so repeats stand out.', unit: 'issues · days', freshness: newest(all.map((x) => x.i.fixedAt ?? x.i.at)), empty: !open.length && !recent.length,
    });
  },
  // C-P1-14 ----------------------------------------------------------------------------------------------------
  'driver-updates': (c) => {
    const n = names(c.src); const since = c.now - 48 * H;
    const feed: { at: string; truck: string; shipmentId: ID; text: string; source: string; kind: 'arrived' | 'departed' | 'issue' | 'fixed' | 'gps' }[] = [];
    for (const s of c.src.shipments) for (const l of s.legs) {
      if (!l.passes.some((p) => t(p.arrivedAt) >= since || t(p.departedAt) >= since) && !l.issues.some((i) => t(i.at) >= since) && !(t(l.lastPing?.at) >= since)) continue;
      const truck = n.truck(l.truckId);
      for (const p of l.passes) {
        if (t(p.arrivedAt) >= since) feed.push({ at: p.arrivedAt!, truck, shipmentId: s.id, text: `Arrived at ${n.checkpoint(p.checkpointId)}`, source: p.source ?? 'driver', kind: 'arrived' });
        if (t(p.departedAt) >= since) feed.push({ at: p.departedAt!, truck, shipmentId: s.id, text: `Left ${n.checkpoint(p.checkpointId)}`, source: p.source ?? 'driver', kind: 'departed' });
      }
      for (const i of l.issues) { if (t(i.at) >= since) feed.push({ at: i.at, truck, shipmentId: s.id, text: `Issue: ${i.reason}${i.place ? ` at ${i.place}` : ''}`, source: 'driver', kind: 'issue' }); if (t(i.fixedAt) >= since) feed.push({ at: i.fixedAt!, truck, shipmentId: s.id, text: `Fixed: ${i.reason}`, source: 'driver', kind: 'fixed' }); }
      if (l.lastPing && t(l.lastPing.at) >= since) feed.push({ at: l.lastPing.at, truck, shipmentId: s.id, text: 'GPS position', source: 'gps', kind: 'gps' });
    }
    feed.sort((a, b) => t(b.at) - t(a.at));
    const trucks = desk(c).filter((r) => ['In transit', 'At border', 'Delayed'].includes(r.state)).map((r) => {
      const leg = legOf(c, r); const last = leg ? lastUpdate(leg) : null; const gap = last ? r1((c.now - t(last)) / H) : null;
      return { truck: r.truck.reg, shipmentId: r.shipmentId, driver: r.driver?.name ?? '', hasApp: !!r.driver?.hasApp, last, hours: gap, status: gap === null ? 'none' : gap > UPDATE_GAP.red ? 'bad' : gap > UPDATE_GAP.amber ? 'warn' : 'good' };
    }).sort((a, b) => (b.hours ?? 1e9) - (a.hours ?? 1e9));
    return out({ feed: feed.slice(0, 60), trucks, gap: UPDATE_GAP }, {
      definition: `Updates received from the driver app (check-ins, issues, GPS) and the office in the last 48 hours, newest first. Offline updates appear when the phone syncs, at the time they were made. Badges: last update per truck on the road; amber after ${UPDATE_GAP.amber} h, red after ${UPDATE_GAP.red} h.`,
      unit: 'hours since update', period: { from: iso(since), to: iso(c.now), label: 'Last 48 hours' }, freshness: feed[0]?.at ?? null, empty: !feed.length && !trucks.length,
    });
  },
  // C-X-02 -----------------------------------------------------------------------------------------------------
  'border-stops': (c) => {
    const n = names(c.src); const cells = new Map<string, { route: string; stop: string; days: number[] }>();
    const from = Math.min(c.from, c.now - 90 * DAY);
    for (const s of c.src.shipments) for (const l of s.legs) for (const p of l.passes) {
      if (!p.arrivedAt || !p.departedAt || t(p.arrivedAt) < from || t(p.arrivedAt) >= c.to) continue;
      const kind = n.checkpointKind(p.checkpointId); if (kind !== 'border' && kind !== 'weighbridge') continue;
      const k = `${l.routeId}|${p.checkpointId}`; const x = cells.get(k) ?? { route: n.route(l.routeId), stop: n.checkpoint(p.checkpointId), days: [] };
      x.days.push((t(p.departedAt) - t(p.arrivedAt)) / DAY); cells.set(k, x);
    }
    const xs = [...cells.values()].map((x) => ({ route: x.route, stop: x.stop, avgDays: r2(sum(x.days, (d0) => d0) / x.days.length), trips: x.days.length }));
    const routes = [...new Set(xs.map((x) => x.route))].sort(); const stops = [...new Set(xs.map((x) => x.stop))];
    return out({ routes, stops, cells: xs, slowest: [...xs].filter((x) => x.trips >= 3).sort((a, b) => b.avgDays - a.avgDays).slice(0, 5), minTrips: 5 }, {
      definition: 'Average days between arriving at and leaving each border or weighbridge, per route, over at least the last 90 days. Each cell shows the number of trips. Fewer than 5 is not a stable pattern.',
      unit: 'days', period: periodOf(from, c.to), freshness: newest(xs.length ? c.src.shipments.flatMap((s) => s.legs.flatMap((l) => l.passes.map((p) => p.departedAt))) : []), empty: !xs.length,
    });
  },
  // C-P1-15 ----------------------------------------------------------------------------------------------------
  'agreed-vs-actual': (c) => {
    const n = names(c.src);
    const rows = (c.src.fees ?? []).filter((x) => inPeriod(c, x.loadedAt) && !x.reexport).sort((a, b) => t(b.loadedAt) - t(a.loadedAt)).slice(0, 15).reverse().map((x) => {
      const actual = r2(sum(x.costs.filter((k) => !NOT_TRANSPORT.includes(k.kind)), (k) => k.amountUsd));
      return { shipmentId: x.shipmentId, ref: x.ref, truck: n.truck(x.truckId), provider: n.provider(x.providerId), agreed: x.agreedUsd, actual: x.costs.length ? actual : null, variance: x.agreedUsd !== null && x.costs.length ? r2(actual - x.agreedUsd) : null, legs: x.legs.length };
    });
    return out({ rows, noAgreed: noAgreedPrice(c) }, { definition: 'Agreed = the transport price Testfie recorded after loading. Actual = what moving the truck cost: transport on every leg + loading / offloading, storage and other charges (taxes, duties and clearing are not transport and are left out). Variance red when actual is over agreed. "Not recorded" = no agreed price yet (never zero).', currency: 'USD', unit: 'USD per trip', freshness: newest((c.src.fees ?? []).map((x) => x.loadedAt)), empty: !rows.length });
  },
  // C-P1-16 ----------------------------------------------------------------------------------------------------
  'fee-payments': (c) => {
    const n = names(c.src);
    const rows = (c.src.fees ?? []).filter((x) => inPeriod(c, x.loadedAt) || x.status === 'Unpaid' || x.status === 'Part paid').map((x) => ({
      shipmentId: x.shipmentId, ref: x.ref, truck: n.truck(x.truckId), provider: n.provider(x.providerId), loadedAt: x.loadedAt, ageDays: x.ageDays, agreed: x.agreedUsd, paid: x.paidUsd, pending: x.pendingUsd, balance: x.balanceUsd, status: x.status, flag: x.flag, references: x.references,
    })).sort((a, b) => ['Unpaid', 'Part paid', 'Not recorded', 'Paid'].indexOf(a.status) - ['Unpaid', 'Part paid', 'Not recorded', 'Paid'].indexOf(b.status) || b.ageDays - a.ageDays);
    const cnt = (s: string) => rows.filter((r) => r.status === s).length;
    return out({ rows, counts: { Paid: cnt('Paid'), 'Part paid': cnt('Part paid'), Unpaid: cnt('Unpaid'), 'Not recorded': cnt('Not recorded') }, balance: r2(sum(rows, (r) => Math.max(0, r.balance ?? 0))) }, {
      definition: `Each trip's agreed transport price against payments made with their document references: paid, part paid, unpaid, or agreed price not recorded. Age = days since loading; amber from ${c.raw.config?.fees?.amberDays ?? 14} days, red from ${c.raw.config?.fees?.redDays ?? 30} days while unpaid. Trips loaded in the period + every open balance.`,
      currency: 'USD', unit: 'USD', freshness: newest((c.src.fees ?? []).map((x) => x.loadedAt), c.src.payments.map((p) => p.at)), empty: !rows.length,
    });
  },
  // C-P1-17 ----------------------------------------------------------------------------------------------------
  'unpaid-fees': (c) => {
    const n = names(c.src); const a = M.feeAgeing(c.src.fees ?? [], c.raw.config);
    return out({ providers: a.providers.map((p) => (p === '-' ? 'Unknown provider' : n.provider(p))), providerIds: a.providers, bands: a.bands, total: r2(sum(a.bands, (b) => sum(b.values, (x) => x))) }, {
      definition: 'Open balances of agreed transport prices (agreed − paid, USD) per provider by days since loading. Bands follow config [fees] (amber / red).', currency: 'USD', unit: 'USD', period: null,
      freshness: newest((c.src.fees ?? []).map((x) => x.loadedAt), c.src.payments.map((p) => p.at)), empty: !a.providers.length,
    });
  },
  // C-P1-18 ----------------------------------------------------------------------------------------------------
  'truck-expenses': (c) => {
    const n = names(c.src); const kinds: CostKind[] = ['Transport', 'Taxes & duties', 'Clearing & forwarding', 'Loading & offloading', 'Storage', 'Other'];
    const rows = (c.src.fees ?? []).filter((x) => inPeriod(c, x.loadedAt) && x.costs.length).sort((a, b) => t(b.loadedAt) - t(a.loadedAt)).slice(0, 15).map((x) => {
      const byKind = Object.fromEntries(kinds.map((k) => [k, r2(sum(x.costs.filter((q) => q.kind === k), (q) => q.amountUsd))]));
      const legs = x.legs.map((l) => ({ seq: l.seq, route: n.route(l.routeId), byKind: Object.fromEntries(kinds.map((k) => [k, r2(sum(x.costs.filter((q) => q.kind === k && (q.legId === l.id || (!q.legId && l.seq === 1))), (q) => q.amountUsd))])) }));
      return { shipmentId: x.shipmentId, ref: x.ref, truck: n.truck(x.truckId), byKind, total: r2(sum(kinds, (k) => byKind[k])), legs, agreedRecorded: x.agreedUsd !== null };
    });
    const totals = Object.fromEntries(kinds.map((k) => [k, r2(sum(rows, (r) => r.byKind[k]))]));
    return out({ kinds, rows, totals, noAgreed: noAgreedPrice(c) }, { definition: 'Every cost recorded on trips loaded in the period, per category, in USD at the approved month rate. Legs: costs recorded against each leg (costs without a leg count on leg 1).', currency: 'USD', unit: 'USD per trip', freshness: newest((c.src.fees ?? []).map((x) => x.loadedAt)), empty: !rows.length });
  },
  // C-P1-19 ----------------------------------------------------------------------------------------------------
  'incoming': (c) => {
    const n = names(c.src); const mine = A.isDirector(c.v) ? null : c.v.warehouseIds;
    const rows = c.src.shipments.filter((s) => s.status !== 'Acknowledged' && s.status !== 'Cancelled' && (!mine || mine.includes(s.warehouseId))).map((s) => {
      const leg = s.legs.find(ACTIVE) ?? s.legs.at(-1)!; const eta = etaOf(leg, n.stops(leg.routeId), c.now);
      return { shipmentId: s.id, ref: s.ref, truck: n.truck(leg.truckId), warehouse: n.warehouse(s.warehouseId), from: s.fromWarehouseId ? n.warehouse(s.fromWarehouseId) : n.supplier(c.raw.pos.find((p) => p.id === s.poId)?.supplierId ?? ''), eta: eta.eta, late: eta.state === 'Late' ? eta.hours : 0, status: s.status, toAcknowledge: leg.status === 'Arrived', cases: casesOn(s), products: leg.lines.length };
    }).sort((a, b) => Number(b.toAcknowledge) - Number(a.toAcknowledge) || t(a.eta) - t(b.eta));
    return out({ rows }, { definition: 'Trucks heading to your warehouse by expected arrival; arrived trucks wait for your acknowledgement first. Quantities only.', unit: 'cases', period: null, freshness: newest(c.src.shipments.flatMap((s) => s.legs.map(lastUpdate))), empty: !rows.length });
  },
  // C-P1-20 ----------------------------------------------------------------------------------------------------
  'received-damaged-short': (c) => {
    const n = names(c.src);
    const rows = c.src.acks.filter((a) => inPeriod(c, a.at)).sort((a, b) => t(b.at) - t(a.at)).slice(0, 15).map((a) => {
      const sh = c.src.shipments.find((s) => s.id === a.shipmentId);
      const exp = sum(a.lines, (l) => l.expected), rec = sum(a.lines, (l) => l.received), dmg = sum(a.lines, (l) => l.damaged);
      return { ackId: a.id, shipmentId: a.shipmentId, ref: sh?.ref ?? a.shipmentId, warehouse: n.warehouse(a.warehouseId), at: a.at, expected: exp, good: rec - dmg, damaged: dmg, short: Math.max(0, exp - rec), photos: a.photos.length, signed: !!a.signature, receiver: a.receiverName, reasons: [...new Set(a.lines.map((l) => l.reason).filter(Boolean))] };
    }).reverse();
    const all = c.src.acks.filter((a) => inPeriod(c, a.at));
    const tot = { expected: sum(all, (a) => sum(a.lines, (l) => l.expected)), damaged: sum(all, (a) => sum(a.lines, (l) => l.damaged)), short: sum(all, (a) => sum(a.lines, (l) => Math.max(0, l.expected - l.received))), deliveries: all.length };
    return out({ rows, totals: tot }, { definition: 'Per acknowledged delivery: cases received good, damaged and short (expected − received), with the number of photos and whether it was signed. The latest 15 in the period.', unit: 'cases', freshness: newest(c.src.acks.map((a) => a.at)), empty: !rows.length });
  },
  // C-X-03 -----------------------------------------------------------------------------------------------------
  'delivery-losses': (c) => {
    const acks = c.src.acks.filter((a) => t(a.at) >= Math.min(c.from, c.now - 90 * DAY) && t(a.at) < c.to);
    const items = M.lossByReason(acks);
    return out({ items }, { definition: 'Cases short or damaged at acknowledgement, by the reason the receiver chose ("Not given" = no reason recorded), over at least the last 90 days. Line = cumulative share; dashed = 80 %.', unit: 'cases', period: periodOf(Math.min(c.from, c.now - 90 * DAY), c.to), freshness: newest(acks.map((a) => a.at)), empty: !items.length });
  },
  // C-P1-21 ----------------------------------------------------------------------------------------------------
  'stock-on-hand': (c) => {
    const items = stockItems(c);
    return out({ items: items.map((x) => ({ ...x, min: COVER.min, max: COVER.max })), totalHeld: sum(items, (x) => Math.max(0, x.held)), noSales: items.filter((x) => x.cover === null).length }, {
      definition: `Cases held now per product (all your warehouses unless filtered): received + transfers in − damaged − sent on / transferred − sold − moved out ± counts. Days of cover = held ÷ average daily sales of the last 30 days; minimum ${COVER.min} days, slow above ${COVER.max} days (to confirm per category). No sales = no cover figure.`,
      unit: 'cases · days', period: { from: iso(c.now - 30 * DAY), to: iso(c.now), label: 'Now · sales speed over 30 days' }, freshness: newest(c.src.moves.map((m) => m.at)), empty: !items.length,
    });
  },
  // C-P1-22 ----------------------------------------------------------------------------------------------------
  'stock-in-transit': (c) => {
    const n = names(c.src);
    const rows = c.src.shipments.filter((s) => s.status !== 'Acknowledged' && s.status !== 'Cancelled').map((s) => {
      const leg = s.legs.find(ACTIVE) ?? s.legs.at(-1)!; const last = s.legs.at(-1)!; const eta = etaOf(last.id === leg.id ? leg : last, n.stops(last.routeId), c.now);
      return { shipmentId: s.id, ref: s.ref, truck: n.truck(leg.truckId), warehouseId: s.warehouseId, warehouse: n.warehouse(s.warehouseId), eta: eta.eta, late: eta.state === 'Late', status: s.status, cases: casesOn(s) };
    }).sort((a, b) => t(a.eta) - t(b.eta));
    const byWarehouse = [...new Set(rows.map((r) => r.warehouseId))].map((w) => ({ warehouse: n.warehouse(w), trucks: rows.filter((r) => r.warehouseId === w).length, cases: sum(rows.filter((r) => r.warehouseId === w), (r) => r.cases) }));
    return out({ rows, byWarehouse }, { definition: 'Goods on the road (loaded, not yet acknowledged) per truck with the expected arrival at the destination warehouse; totals per warehouse.', unit: 'cases', period: null, freshness: newest(c.src.shipments.filter((s) => s.status !== 'Acknowledged').flatMap((s) => s.legs.map(lastUpdate))), empty: !rows.length });
  },
  // C-P1-23 ----------------------------------------------------------------------------------------------------
  'warehouse-expenses': (c) => {
    const from = Math.min(c.from, Date.UTC(new Date(c.now).getUTCFullYear(), new Date(c.now).getUTCMonth() - 5, 1));
    const rows = (c.src.expenses ?? []).filter((e) => t(e.date) >= from && t(e.date) < c.to);
    const s = M.expenseSummary(rows);
    return out({ ...s, categories: M.WAREHOUSE_EXPENSE_CATEGORIES }, { definition: 'Warehouse expenses recorded by Asie, Yonas and the directors (offloading, storage, salary, rent, utilities, damaged goods, other), in USD at the approved month rate, by month and category, at least the last 6 months.', currency: 'USD', unit: 'USD', period: periodOf(from, c.to), freshness: newest(rows.map((e) => e.at)), empty: !rows.length });
  },
  'reexports': (c) => {
    const n = names(c.src);
    const people = new Map((c.src.people ?? []).map((p) => [p.id, p.name]));
    const rows = (c.src.reexports ?? []).sort((a, b) => t(b.createdAt) - t(a.createdAt)).slice(0, 12).map((o) => ({
      id: o.id, ref: o.ref, status: o.status, from: n.warehouse(o.fromWarehouseId), to: n.warehouse(o.toWarehouseId), cases: sum(o.lines, (l) => l.loadedQty ?? l.qty), truck: o.truckId ? n.truck(o.truckId) : null,
      createdAt: o.createdAt, loadedAt: o.loadedAt ?? null, deliveredAt: o.deliveredAt ?? null, owner: o.followUpById ? people.get(o.followUpById) ?? null : null, shipmentId: o.shipmentId ?? null,
    }));
    return out({ rows }, { definition: 'Goods transfers between our warehouses, raised by the one that sends them and acknowledged by the one that receives them. Follow-up owner to confirm (Q3).', unit: 'cases', period: null, freshness: newest((c.src.reexports ?? []).flatMap((o) => [o.createdAt, o.loadedAt, o.deliveredAt])), empty: !rows.length });
  },
  // C-P1-24 ----------------------------------------------------------------------------------------------------
  'sales-summary': (c) => {
    const n = names(c.src); const total = (s: ReportData['sales'][number]) => sum(s.lines, (l) => l.qty * l.price);
    const ms = months(c.now, 6).map((m) => { const xs = c.usd.sales.filter((s) => t(s.at) >= m.from && t(s.at) < m.to); return { month: m.key, Cash: r2(sum(xs.filter((s) => s.kind === 'Cash'), total)), Credit: r2(sum(xs.filter((s) => s.kind === 'Credit'), total)), Batch: r2(sum(xs.filter((s) => s.kind === 'Batch'), total)) }; });
    const inP = c.usd.sales.filter((s) => inPeriod(c, s.at));
    const rank = (k: (s: typeof inP[number], l: typeof inP[number]['lines'][number]) => string) => { const m = new Map<string, number>(); for (const s of inP) for (const l of s.lines) m.set(k(s, l), (m.get(k(s, l)) ?? 0) + l.qty * l.price); return [...m].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value).slice(0, 8); };
    return out({ months: ms, topProducts: rank((_, l) => n.product(l.productId)), topCustomers: rank((s) => s.customer), total: r2(sum(inP, total)), count: inP.length }, {
      definition: 'Sales value (cases × price, USD at the approved month rate) by month and kind (cash, credit, batch), and the top products and customers in the period. Sales between our own companies are removed in a multi-company view.',
      currency: 'USD', unit: 'USD', freshness: newest(c.usd.sales.map((s) => s.at)), empty: !c.usd.sales.length,
    });
  },
  // C-P1-25 ----------------------------------------------------------------------------------------------------
  'customer-balances': (c) => {
    const open = c.usd.sales.filter((s) => s.status !== 'Paid').map((s) => ({ customer: s.customer, age: Math.floor((c.now - t(s.at)) / DAY) - MX.termsOf(s), balance: r2(sum(s.lines, (l) => l.qty * l.price) - s.paid), at: s.at })).filter((x) => x.balance > 0.5);
    const bands = [{ name: 'Within terms', lo: -Infinity, hi: 1 }, { name: '1–30 days overdue', lo: 1, hi: 31 }, { name: 'Over 30 days overdue', lo: 31, hi: Infinity }]; // days past each sale's credit days (V3-12)
    const cust = [...new Set(open.map((x) => x.customer))].map((cu) => ({ cu, total: sum(open.filter((x) => x.customer === cu), (x) => x.balance) })).sort((a, b) => b.total - a.total).slice(0, 10).map((x) => x.cu);
    const values = bands.map((b) => ({ name: b.name, values: cust.map((cu) => r2(sum(open.filter((x) => x.customer === cu && x.age >= b.lo && x.age < b.hi), (x) => x.balance))) }));
    return out({ customers: cust, bands: values, total: MX.owedByCustomers(c.usd.sales, c.now), overdue: MX.overdueByCustomers(c.usd.sales, c.now), terms: TERMS_DAYS }, {
      definition: `Unpaid and part-paid sales (value − paid, USD) per customer by days since the sale. Overdue = past the client's credit days (${TERMS_DAYS} unless set on the client). Top 10 customers by balance.`, currency: 'USD', unit: 'USD', period: null,
      freshness: newest(c.usd.sales.map((s) => s.at)), empty: !open.length,
    });
  },
  // C-P1-28 ----------------------------------------------------------------------------------------------------
  'alerts': (c) => {
    const al = alerts(c);
    const impacts = ['High', 'Medium', 'Low'], sevs = ['Low', 'Medium', 'High'];
    const counts = impacts.map((i) => sevs.map((s) => al.filter((a) => a.impact === i && SEV_COL(a.severity) === s).length));
    const kinds = [...new Set(al.map((a) => a.kind))].map((k) => ({ kind: k, n: al.filter((a) => a.kind === k).length })).sort((a, b) => b.n - a.n);
    return out({ items: al.map((a) => ({ ...a, sevCol: SEV_COL(a.severity) })), impacts, sevs, counts, kinds }, {
      definition: 'Alerts worked out from the records you may see: delayed and quiet trucks, deliveries not acknowledged, shortages and damages, unpaid fees and missing agreed prices, orders waiting to load, low stock, warehouses without expense entries. Severity = how bad; impact = money or customers affected. Each keeps an owner, a due time and a status.',
      unit: 'alerts', period: null, freshness: newest(al.map((a) => a.at)), empty: !al.length,
    });
  },
  // C-P1-26 ----------------------------------------------------------------------------------------------------
  'users-logins': (c) => {
    const us = c.src.users ?? []; const cut = c.now - 30 * DAY;
    const rows = us.map((u) => ({ id: u.id, name: u.name, roles: u.roles, active: u.active, lastLoginAt: u.lastLoginAt ?? null, inactive: u.active && (!u.lastLoginAt || t(u.lastLoginAt) < cut) })).sort((a, b) => t(b.lastLoginAt) - t(a.lastLoginAt) || a.name.localeCompare(b.name));
    return out({ rows, counts: { total: rows.length, active: rows.filter((r) => r.active && !r.inactive).length, inactive: rows.filter((r) => r.inactive).length, deactivated: rows.filter((r) => !r.active).length } }, {
      definition: 'Every login with its roles and last sign-in. Inactive = active account with no sign-in in 30 days; deactivated = switched off by a director.', unit: 'users', period: null, freshness: newest(rows.map((r) => r.lastLoginAt)), empty: !rows.length,
    });
  },
};

/** Throw-free check used by the server and the mock before building: unknown keys and keys this person may not open. */
export function invalidKeys(u: { roles: Role[] }, keys: string[]): string[] { return keys.filter((k) => !canSeeDash(u, k) || !!dashDef(k)?.client); }
/** Does a feature key give access to this group (for nav)? */
export const hasAnyDashboard = (u: { roles: Role[] }) => dashboardsFor(u).length > 0;
export { hasFeature };

// ======================================================================================================
// V3-45: SYSTEM ADMINISTRATOR HOME — the platform figures, from the user admin rows and the reference data
// ======================================================================================================
/** Signed in within this many days = using the system; no sign-in for INACTIVE days (or never) = to chase. */
export const ADMIN_RECENT_DAYS = 7;
export const ADMIN_INACTIVE_DAYS = 30;
/** Roles the daily work needs at least one active person for. */
export const ADMIN_KEY_ROLES: Role[] = ['director', 'planner', 'truck_planner', 'loader', 'receiver', 'driver'];
export interface AdminInput {
  now: number; users: UserAdmin[]; warehouses: Warehouse[]; suppliers: Supplier[]; trucks: Truck[]; drivers: Driver[]; products: Product[]; priceList: PriceListItem[];
  /** V3-51: places without a pin */ checkpoints?: { name: string; lat: number | null; lng: number | null }[];
}
/** One gap: how many of how many, the first names, and the page that fixes it. */
export interface AdminGap { key: string; label: string; count: number; of: number; names: string[]; href: string }
export interface AdminPerson { id: ID; name: string; roles: Role[]; lastLoginAt: string | null }
export interface AdminToday {
  users: {
    total: number; active: number; deactivated: number;
    /** active, signed in within ADMIN_RECENT_DAYS */ recent: number;
    /** active, never signed in */ never: number;
    /** active, last sign-in older than ADMIN_INACTIVE_DAYS */ quiet: number;
    /** active, with neither a password nor a PIN: they cannot sign in */ noSecret: number;
    byRole: { role: Role; n: number }[];
    /** never or quiet, oldest first (never first) */ chase: AdminPerson[];
    noSecretPeople: AdminPerson[];
    lastSignIn: string | null;
  };
  /** places and roles with nobody assigned */ coverage: AdminGap[];
  /** master data that is incomplete */ master: AdminGap[];
}
const live = <T extends { active?: boolean }>(xs: T[]) => xs.filter((x) => x.active !== false);
export function adminToday(x: AdminInput): AdminToday {
  const people = x.users.filter((u) => u.active);
  const at = (u: UserAdmin) => (u.lastLoginAt ? Date.parse(u.lastLoginAt) : NaN);
  const recent = people.filter((u) => at(u) >= x.now - ADMIN_RECENT_DAYS * DAY);
  const never = people.filter((u) => !u.lastLoginAt);
  const quiet = people.filter((u) => !!u.lastLoginAt && at(u) < x.now - ADMIN_INACTIVE_DAYS * DAY);
  const noSecret = people.filter((u) => !u.hasPassword && !u.hasPin);
  const person = (u: UserAdmin): AdminPerson => ({ id: u.id, name: u.name, roles: u.roles, lastLoginAt: u.lastLoginAt ?? null });
  const roles = [...new Set(people.flatMap((u) => u.roles))];
  const byRole = roles.map((role) => ({ role, n: people.filter((u) => u.roles.includes(role)).length })).sort((a, b) => b.n - a.n || a.role.localeCompare(b.role));
  const withRole = (...r: Role[]) => people.filter((u) => u.roles.some((y) => r.includes(y)));
  const gap = (key: string, label: string, all: { name: string }[], missing: { name: string }[], href: string): AdminGap => ({ key, label, count: missing.length, of: all.length, names: missing.map((m) => m.name), href });
  // a warehouse is covered by an active warehouse manager (receiver) on it; a loading point (supplier) by a loader or a
  // transport manager on it; a supplier by a purchase planner with no pair limit or a pair with that supplier
  const whs = live(x.warehouses), sups = live(x.suppliers);
  const receivers = withRole('receiver'), loaders = withRole('loader', 'truck_planner'), planners = withRole('planner');
  const coverage = [
    gap('warehouses', 'Warehouses with no warehouse manager', whs, whs.filter((w) => !receivers.some((u) => u.warehouseIds.includes(w.id))), '#/users'),
    gap('loading-points', 'Loading points with no loader', sups, sups.filter((s) => !loaders.some((u) => u.loadingPointIds.includes(s.id))), '#/users'),
    gap('suppliers', 'Suppliers with no purchase planner', sups, sups.filter((s) => !planners.some((u) => !u.pairs?.length || u.pairs.some((p) => p.supplierId === s.id))), '#/users'),
    gap('roles', 'Roles with nobody', ADMIN_KEY_ROLES.map((r) => ({ name: r })), ADMIN_KEY_ROLES.filter((r) => !withRole(r).length).map((r) => ({ name: r })), '#/users'),
  ];
  const trucks = live(x.trucks), drivers = live(x.drivers), products = live(x.products);
  const priced = new Set(x.priceList.map((p) => p.productId));
  const master = [
    gap('trucks', 'Trucks with no driver', trucks.map((t) => ({ name: t.reg })), trucks.filter((t) => !t.defaultDriverId).map((t) => ({ name: t.reg })), '#/master?tab=trucks'),
    gap('products', 'Products with no price', products.map((p) => ({ name: p.brand })), products.filter((p) => !priced.has(p.id)).map((p) => ({ name: `${p.brand} ${p.pack}`.trim() })), '#/master?tab=products'),
    gap('drivers', 'Drivers without the app', drivers, drivers.filter((d) => !d.hasApp), '#/master?tab=drivers'),
    // V3-51: no pin = no automatic check-in there (driver check-in, SMS or the office only)
    ...(x.checkpoints ? [gap('places', 'Places without a location', x.checkpoints, x.checkpoints.filter((c) => typeof c.lat !== 'number' || typeof c.lng !== 'number'), '#/master?tab=checkpoints&loc=none')] : []),
  ];
  const lastSignIn = people.map((u) => u.lastLoginAt).filter((v): v is string => !!v).sort().at(-1) ?? null;
  return {
    users: {
      total: x.users.length, active: people.length, deactivated: x.users.length - people.length,
      recent: recent.length, never: never.length, quiet: quiet.length, noSecret: noSecret.length, byRole,
      chase: [...never.sort((a, b) => a.name.localeCompare(b.name)), ...quiet.sort((a, b) => at(a) - at(b))].map(person),
      noSecretPeople: noSecret.map(person), lastSignIn,
    },
    coverage, master,
  };
}

/** V3-45: a change in the audit log in plain words, for rows the server saved without a summary: from the method and the
 *  path, never the raw path or a record id; the feature name when the path is not known. */
const AUDIT_ACTIONS: [RegExp, string][] = [
  [/^POST pos\/[^/]+\/(send|sent)$/, 'Order sent to the supplier'], [/^POST pos\/[^/]+\/confirm$/, 'Order confirmed'],
  [/^POST pos\/[^/]+\/decision$/, 'Order approved or declined'], [/^POST pos\/[^/]+\/delete$/, 'Order deleted'],
  [/^POST pos\/[^/]+\/load-early$/, 'Order allowed to load early'], [/^POST pos\/[^/]+\/supplier-money$/, 'Supplier money recorded on an order'],
  [/^POST pos$/, 'Order created'], [/^(PATCH|PUT) pos\/[^/]+$/, 'Order updated'],
  [/^POST loadings\/[^/]+\/confirm$/, 'Loading confirmed'], [/^POST [^/]+\/[^/]+\/load$/, 'Truck loaded'],
  [/^POST loading-points\/[^/]+\/waiting$/, 'Truck added to a loading queue'], [/^DELETE waiting\/[^/]+$/, 'Truck taken off a loading queue'],
  [/^POST loading-points\/[^/]+\/market-trucks$/, 'Market truck added'],
  [/^POST legs\/[^/]+\/acknowledgement$/, 'Delivery acknowledged'], [/^POST legs\/[^/]+\/dispatch$/, 'Truck dispatched'],
  [/^POST legs\/[^/]+\/issues\/[^/]+\/fix$/, 'Truck issue fixed'], [/^POST legs\/[^/]+\/issues$/, 'Truck issue reported'],
  [/^POST legs\/[^/]+\/passes\/[^/]+\/undo$/, 'Checkpoint pass undone'], [/^POST legs\/[^/]+\/passes$/, 'Checkpoint passed'],
  [/^POST legs\/[^/]+\/split$/, 'Trip split'], [/^POST shipments\/[^/]+\/agreed-price$/, 'Agreed transport price recorded'],
  [/^POST shipments\/[^/]+\/send-on$/, 'Goods sent on'], [/^POST shipments\/[^/]+\/legs$/, 'Trip leg added'],
  [/^POST payments\/[^/]+\/approve$/, 'Payment approved'], [/^POST payments\/[^/]+\/cleared$/, 'Payment cleared'], [/^POST payments$/, 'Payment recorded'],
  [/^POST costs$/, 'Truck cost recorded'], [/^POST sales\/[^/]+\/payments$/, 'Client payment recorded'], [/^POST sales$/, 'Sale recorded'],
  [/^POST selling-prices$/, 'Selling price set'], [/^POST stock-adjustments$/, 'Stock adjusted'], [/^POST cash\/transfers$/, 'Cash transfer recorded'],
  [/^POST supplier-entries\/[^/]+\/decision$/, 'Supplier entry approved or declined'],
  [/^POST (users\/)?[^/]+\/secret$/, 'Password or PIN changed'], [/^POST me\/secret$/, 'Own password or PIN changed'], [/^PATCH me$/, 'Own profile updated'],
  [/^POST devices\/[^/]+\/revoke$/, 'Device signed out'], [/^POST [^/]+\/[^/]+\/cancel$/, 'Cancelled'], [/^POST [^/]+\/[^/]+\/copy$/, 'Copied'],
  [/^POST masterdata\/drivers\/[^/]+\/papers$/, 'Driver papers added'], [/^DELETE masterdata\/driver-papers\/[^/]+$/, 'Driver papers removed'],
];
const AUDIT_THING: Record<string, string> = {
  users: 'User', 'period-plans': 'Period plan', reexports: 'Goods transfer', expenses: 'Warehouse expense', clients: 'Client', 'bank-accounts': 'Bank account',
  drivers: 'Driver', entities: 'Company', products: 'Product', providers: 'Transport provider', 'receiving-companies': 'Receiving company',
  routes: 'Route', suppliers: 'Supplier', trucks: 'Truck', warehouses: 'Warehouse', settings: 'Settings', shipments: 'Shipment', loadings: 'Loading', pos: 'Order',
};
export function auditText(x: { method: string; path: string; feature?: string | null }): string {
  const path = x.path.split('?')[0].replace(/^\/?(v1\/)?/, '').replace(/^(finance|warehouse|reports)\//, '').replace(/\/$/, '');
  const key = `${x.method.toUpperCase()} ${path}`;
  const hit = AUDIT_ACTIONS.find(([re]) => re.test(key));
  if (hit) return hit[1];
  const segs = path.split('/').filter((s) => s !== 'masterdata');
  const thing = AUDIT_THING[segs[0] ?? ''];
  const verb = ({ POST: segs.length > 1 ? 'updated' : 'added', PATCH: 'updated', PUT: 'updated', DELETE: 'deleted' } as Record<string, string>)[x.method.toUpperCase()] ?? 'changed';
  if (thing) return `${thing} ${verb}`;
  const f = (x.feature ?? '').replace(/[-_]/g, ' ').trim();
  return f ? `${f[0].toUpperCase()}${f.slice(1)} changed` : 'Change saved';
}
