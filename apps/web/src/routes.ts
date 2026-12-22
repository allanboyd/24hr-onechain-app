import type { Role, User } from '@btw/api';
import { canAny, type Feature } from './lib/features';
import { TRUCK_DESK_FEATURES } from '@btw/api/rules';
import type { RouteDef } from '@btw/ui';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import ChartPie from '@lucide/svelte/icons/chart-pie';
import Bell from '@lucide/svelte/icons/bell';
import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
import FileText from '@lucide/svelte/icons/file-text';
import Truck from '@lucide/svelte/icons/truck';
import Boxes from '@lucide/svelte/icons/boxes';
import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
import Database from '@lucide/svelte/icons/database';
// import ChartArea from '@lucide/svelte/icons/chart-area';
import CalendarRange from '@lucide/svelte/icons/calendar-range';
import Container from '@lucide/svelte/icons/container';
import Receipt from '@lucide/svelte/icons/receipt';
// import Tag from '@lucide/svelte/icons/tag';
import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';


/** docs/14 screens share one lazy chunk (one import → a smaller entry). */
const mo = (k: keyof typeof import('./screens/money')) => () => import('./screens/money').then((m) => ({ default: m[k] }));
// Every screen loads when first opened (keeps the entry small); the home dashboards (docs/15) share one lazy chunk.
/** V3-17: one load function for every report, so the shell keeps Reports & analytics (its tabs, its report frame) between them. */
const reports = () => import('./screens/dash/Reports.svelte');
export type WebRoute = Omit<RouteDef, 'component'> & { component?: RouteDef['component']; load?: () => Promise<{ default: any }> };
export const routes: WebRoute[] = [
  { path: '/', load: () => import('./screens/dash/Home.svelte'), title: 'Home' },
  // V3-17: Home is the overview; every other report is a tab of Reports & analytics (old addresses kept)
  { path: '/dashboards', load: reports, title: 'Reports & analytics' },
  { path: '/dashboards/:group', load: reports, title: 'Reports & analytics' },
  { path: '/overview', load: reports, title: 'Reports & analytics' },
  { path: '/period-plans', load: () => import('./screens/PeriodPlans.svelte'), title: 'Period plans' },
  { path: '/period-plans/new', load: () => import('./screens/PeriodPlanNew.svelte'), title: 'New period plan' },
  // "Plan / check a period" (moved from the retired Reports page, docs/17 §4)
  { path: '/period-plans/check', load: () => import('./screens/PeriodCheck.svelte'), title: 'Plan or check a period' },
  { path: '/period-plans/:id', load: () => import('./screens/PeriodPlanDetail.svelte'), title: 'Period plan' },
  // docs/09 §4: one Purchase orders area (no drafts). Old /plans links (bookmarks, notifications) redirect to it.
  { path: '/plans', load: () => import('./screens/PlanRedirect.svelte'), title: 'Purchase orders' },
  { path: '/plans/new', load: () => import('./screens/PlanRedirect.svelte'), title: 'Create purchase order' },
  { path: '/plans/:id', load: () => import('./screens/PlanRedirect.svelte'), title: 'Purchase order' },
  { path: '/pos', load: () => import('./screens/POs.svelte'), title: 'Purchase orders' },
  { path: '/pos/new', load: () => import('./screens/PoEdit.svelte'), title: 'Create purchase order' },
  { path: '/pos/:id/edit', load: () => import('./screens/PoEdit.svelte'), title: 'Update purchase order' },
  { path: '/pos/:id', load: () => import('./screens/POView.svelte'), title: 'Purchase order' },
  { path: '/shipments', load: () => import('./screens/Shipments.svelte'), title: 'Shipments' },
  { path: '/shipments/:id', load: () => import('./screens/ShipmentDetail.svelte'), title: 'Shipment' },
  // docs/17 Phase 2: Truck desk tabs Board · Queues (was Loading & waiting list) · Costs. V3-44: Costs is the one place for
  // transport money; the Transport costs page is gone (#/transport-costs redirects to #/trucks?tab=costs, lib/redirects.ts)
  { path: '/trucks', load: () => import('./screens/TruckDesk.svelte'), title: 'Truck desk' },
  // Stock = Inventory + Warehouse stock (docs/17 §4)
  { path: '/stock', load: () => import('./screens/Stock.svelte'), title: 'Stock' },
  // V3-87: the stock card (client sheet): the warehouse managers' Stock; directors any warehouse
  { path: '/stock/card', load: () => import('./screens/StockCard.svelte'), title: 'Stock card' },
  { path: '/sales', load: () => import('./screens/Sales.svelte'), title: 'Sales' },
  { path: '/master', load: () => import('./screens/MasterData.svelte'), title: 'Master data' },
  { path: '/notifications', load: () => import('./screens/system/Workspace.svelte'), title: 'Alerts' },
  { path: '/users', load: () => import('./screens/system/Workspace.svelte'), title: 'Users & access' },
  { path: '/integrations', load: () => import('./screens/system/Workspace.svelte'), title: 'Integrations' },
  { path: '/audit', load: () => import('./screens/system/Workspace.svelte'), title: 'Audit log' },
  // V3-13: Settings & alerts workspace (left menu, one address per section); older addresses above open the same screen
  { path: '/system', load: () => import('./screens/system/Workspace.svelte'), title: 'Settings & alerts' },
  { path: '/system/:section', load: () => import('./screens/system/Workspace.svelte'), title: 'Settings & alerts' },
  // docs/14 (workstream B): warehouse money and data
  { path: '/warehouse-expenses', load: mo('WarehouseExpenses'), title: 'Warehouse expenses' },
  { path: '/re-exports', load: mo('Reexports'), title: 'Goods transfers' },
  { path: '/re-exports/:id', load: () => import('./screens/TransferDetail.svelte'), title: 'Goods transfer' }, // V3-75
  { path: '/selling-prices', load: mo('SellingPrices'), title: 'Selling prices' },
  { path: '/performance', load: mo('Performance'), title: 'Performance' },
  // Management pages (docs/23 §3), now tabs of Reports & analytics; the address still needs `reports` (HIDDEN)
  { path: '/management', load: reports, title: 'Reports & analytics' },
  { path: '/management/:page', load: reports, title: 'Reports & analytics' },
  { path: '/dev/charts', load: () => import('./screens/ChartGallery.svelte'), title: 'Chart gallery' }, // dev/demo only: the screen checks showDemoHelpers
  { path: '/dev/page-kit', load: () => import('./screens/PageKitGallery.svelte'), title: 'Page kit' }, // dev/demo only: the screen checks showDemoHelpers
];

/** navOnly: the feature decides who sees this menu entry, not who may open the page (the page keeps its own rule). */
/** match: when the entry shows as the current page (default: the address starts with href). */
type NavItem = { href: string; label: string; icon: any; feature?: Feature | Feature[]; navOnly?: boolean; match?: (path: string) => boolean; /** a count shown on the entry */ badge?: 'unread' };
type NavGroup = { label: string; items: NavItem[] };
/** Addresses of Reports & analytics. */
export const REPORT_PATH = /^\/(dashboards|management|overview)(\/|\?|$)/;
/** One sidebar (V3-17, replaces the Operations | Management switch), in process order: plan and order → load and move →
 *  receive, store and sell → reports → admin. */
export const nav: NavGroup[] = [
  { label: 'Overview', items: [{ href: '#/', label: 'Home', icon: LayoutDashboard }] },
  { label: 'Procurement', items: [
    { href: '#/period-plans', label: 'Period plans', icon: CalendarRange, feature: 'period-plans' },
    { href: '#/pos', label: 'Purchase orders', icon: FileText, feature: 'purchase-orders' },
  ] },
  { label: 'Logistics', items: [
    { href: '#/trucks', label: 'Truck desk', icon: Container, feature: TRUCK_DESK_FEATURES }, // V3-44: also transport money (Costs tab)
    { href: '#/shipments', label: 'Shipments', icon: Truck, feature: 'logistics' },
    // V3-15: the map lives on the Shipments page (Split / Map views); the separate entry is gone
    { href: '#/re-exports', label: 'Goods transfers', icon: ArrowRightLeft, feature: 're-export' },
  ] },
  { label: 'Stock & sales', items: [
    { href: '#/stock', label: 'Stock', icon: Boxes, feature: ['inventory', 'warehouse-stock'] },
    { href: '#/warehouse-expenses', label: 'Warehouse expenses', icon: Receipt, feature: 'warehouse-expenses' },
    { href: '#/sales', label: 'Sales', icon: ShoppingCart, feature: ['sales', 'sales.own'] },
  ] },
  // Taken out of the menu in design v3 (docs/23 §2, decisions 26 Nov). Pages and routes are kept; their access rule is in
  // HIDDEN so a link or typed address still checks it.
  // { label: 'Finance', items: [
  //   { href: '#/performance', label: 'Performance', icon: ChartArea, feature: 'performance' },
  //   { href: '#/selling-prices', label: 'Selling prices', icon: Tag, feature: 'selling-prices' },
  // ] },
  // every report this person may open, as tabs on one page (screens/dash/reports.ts)
  { label: 'Analysis', items: [{ href: '#/dashboards', label: 'Reports & analytics', icon: ChartPie, match: (p) => REPORT_PATH.test(p) }] },
  { label: 'Admin', items: [
    { href: '#/master', label: 'Master data', icon: Database, feature: ['master-data', 'master-data.static', 'master-data.transport'] },
    // V3-13: one entry for Settings & alerts (Alerts, My notifications, Approvals, Users & access, Audit log, Integrations)
    { href: '#/system/alerts', label: 'Settings & alerts', icon: SlidersHorizontal, navOnly: true, badge: 'unread', match: (p) => /^\/(users|audit|system|notifications|integrations)(\/|\?|$)/.test(p) },
  ] },
];
/** Pages not in the sidebar, with the feature that opens them (Integrations lives under Admin settings → Master data, docs/17 §4;
 *  Performance and Selling prices left the menu in design v3 but keep their rule). */
const HIDDEN: Record<string, Feature | Feature[]> = {
  integrations: 'integrations',
  management: 'reports',
  performance: 'performance',
  'selling-prices': 'selling-prices',
  // V3-1g: reached through System settings & logs
  // the workspace checks each section's own rule; the screen itself is open to every web user
  users: 'users', audit: 'audit',
};

const visible = (groups: NavGroup[], u: User | null) => groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.feature || canAny(u, i.feature)) })).filter((g) => g.items.length);
/** Nav groups this user may see (role × feature matrix, docs/07 §E). */
export const navFor = (u: User | null) => visible(nav, u);
/** V3-6: the phone bottom bar. Five places by the kind of work (decided 26 Nov), the last one is More (the full menu).
 *  Office: Home, Shipments, Trucks, Alerts · Warehouse (receivers): Home, Stock, Sales, Alerts · Accounts: Home, Sales,
 *  Costs, Alerts · Loaders: Home, Trucks, Shipments, Alerts. Places the person may not open are dropped. */
export type BottomPlace = { href: string; label: string; icon: any; badge?: 'unread'; match: (path: string) => boolean };
export function bottomFor(u: User | null): BottomPlace[] {
  if (!u) return [];
  const r = u.roles;
  const office = r.some((x) => ['director', 'admin', 'planner', 'operations', 'fleet', 'truck_planner'].includes(x));
  const at = (re: RegExp) => (p: string) => re.test(p);
  const home: BottomPlace = { href: '#/', label: 'Home', icon: LayoutDashboard, match: (p) => /^\/($|\?)/.test(p) };
  const alerts: BottomPlace = { href: '#/system/alerts', label: 'Alerts', icon: Bell, badge: 'unread', match: at(/^\/(system\/alerts|notifications)/) };
  const places: BottomPlace[] = office ? [home, { href: '#/shipments', label: 'Shipments', icon: Truck, match: at(/^\/shipments/) }, { href: '#/trucks', label: 'Trucks', icon: Container, match: at(/^\/trucks/) }, alerts]
    : r.includes('loader') && !r.includes('receiver') ? [home, { href: '#/trucks', label: 'Trucks', icon: Container, match: at(/^\/trucks/) }, { href: '#/shipments', label: 'Shipments', icon: Truck, match: at(/^\/shipments/) }, alerts] // V3-78: loaders work on the truck desk
    : r.includes('accounts') ? [home, { href: '#/sales', label: 'Sales', icon: ShoppingCart, match: at(/^\/sales/) }, { href: '#/trucks?tab=costs', label: 'Costs', icon: Container, match: at(/^\/trucks/) }, alerts]
    : [home, { href: '#/stock', label: 'Stock', icon: Boxes, match: at(/^\/stock/) }, { href: '#/sales', label: 'Sales', icon: ShoppingCart, match: at(/^\/sales/) }, alerts];
  return places.filter((x) => canOpen(x.href.slice(1).split('?')[0], u));
}
/** Home page: every web user starts on their own dashboards (docs/15, C-05). */
export function homeOf(_u: User | null): string { return '/'; }

/** Driver-only accounts: the web app shows them My trip only (V3-69, driver/DriverShell.svelte). Every other role gets the
 *  office shell, on a phone too (the separate phone app was removed in V3-71). */
export const DRIVER_ONLY: Role[] = ['driver'];
export const isDriverOnly = (roles: Role[]) => roles.length > 0 && roles.every((r) => DRIVER_ONLY.includes(r));

/** Who may open a path: the feature of its nav entry (detail pages inherit from their list, e.g. /pos/:id → Purchase orders).
 *  The dashboard and notifications are open to every web user; the dashboard adapts to the features. */
export function canOpen(path: string, u: User | null): boolean {
  const seg = path.split('?')[0].split('/')[1] ?? '';
  if (seg === '') return true;
  const item = nav.flatMap((g) => g.items).find((i) => i.href === `#/${seg}` && !i.navOnly);
  const f = item?.feature ?? HIDDEN[seg];
  return !f || canAny(u, f);
}
