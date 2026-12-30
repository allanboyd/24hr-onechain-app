// V3-17: every report in one list. Reports & analytics shows them as topic tabs, each person only the ones they may open:
// the live dashboards by role (dashboardsFor), the Management pages by the `reports` feature, Companies for directors in
// Group view. Addresses are the old ones, so saved links keep working. Loaded with the screens, not with the shell.
import type { User } from '@btw/api';
import { DASH_GROUPS, canSeeDash, dashDef, dashboardsFor, type DashGroup } from '@btw/api/dashboards';
import { can } from '../../lib/features';
import { HOME_TAB, reportKeys } from './room';

export type TopicKey = 'business' | 'orders' | 'trucks' | 'warehouses' | 'sales' | 'money' | 'alerts';
export const TOPICS: { key: TopicKey; label: string }[] = [
  { key: 'business', label: 'Business' },
  { key: 'orders', label: 'Plans and orders' },
  { key: 'trucks', label: 'Trucks' },
  { key: 'warehouses', label: 'Warehouses' },
  { key: 'sales', label: 'Sales' },
  { key: 'money', label: 'Money' },
  { key: 'alerts', label: 'Records' },
];
export interface Report { key: string; topic: TopicKey; label: string; href: string; /** live dashboards of this group */ group?: DashGroup; /** a Management page */ page?: string; /** V3-89: a role report (its dashboard key decides who opens it) */ role?: 'role-planner' | 'role-loader' | 'role-driver' | 'role-transport' | 'role-warehouse' }
const live = (topic: TopicKey, group: DashGroup, label: string): Report => ({ key: `live-${group}`, topic, label, href: `#/dashboards/${group}`, group });
const mgmt = (topic: TopicKey, page: string, label: string): Report => ({ key: `mgmt-${page}`, topic, label, href: `#/management/${page}`, page });
/** Reading order inside each topic. */
export const REPORTS: Report[] = [
  mgmt('business', 'overview', 'Business overview'),
  mgmt('business', 'exec', 'Executive report'),
  live('business', 'business', 'Prices and landed cost'),
  { key: 'companies', topic: 'business', label: 'Companies', href: '#/overview' },
  mgmt('orders', 'plans', 'Plans and orders'),
  // V3-58: moved here from the Period plans page
  { key: 'plan-vs-actual', topic: 'orders', label: 'Plan vs actual', href: '#/dashboards/plan-vs-actual' },
  live('orders', 'purchasing', 'Purchase orders'),
  // V3-89: the client's role report files (purchase planner, loader, driver)
  { key: 'planner', topic: 'orders', label: 'Purchase planner', href: '#/dashboards/planner', role: 'role-planner' },
  live('trucks', 'loading', 'Loading'),
  live('trucks', 'fleet', 'Shipments'),
  live('trucks', 'fees', 'Fees & expenses'),
  { key: 'loader', topic: 'trucks', label: 'Loader', href: '#/dashboards/loader', role: 'role-loader' },
  { key: 'driver', topic: 'trucks', label: 'Driver', href: '#/dashboards/driver', role: 'role-driver' },
  // V3-92: the client's transport manager and warehouse manager report files
  { key: 'transport', topic: 'trucks', label: 'Transport manager', href: '#/dashboards/transport', role: 'role-transport' },
  live('warehouses', 'warehouse', 'Warehouse'),
  live('warehouses', 'deliveries', 'Deliveries'),
  mgmt('warehouses', 'perf', 'Warehouse performance'),
  { key: 'warehouse-manager', topic: 'warehouses', label: 'Warehouse manager', href: '#/dashboards/warehouse-manager', role: 'role-warehouse' },
  mgmt('sales', 'clients', 'Sales and clients'),
  live('sales', 'sales', 'Sales'),
  mgmt('money', 'suppliers', 'Supplier balances'),
  mgmt('money', 'cash', 'Cash and closing'),
  live('alerts', 'admin', 'Missing records'),
];

/** Reports that moved (V3-19): the old address opens the page that shows the same figures now. */
export const REPLACED: Record<string, string> = { '/dashboards/sales': '#/management/clients', '/dashboards/business': '#/management/overview', '/dashboards/admin': '#/system/alerts' };
/** The group a dashboard is shown in (some home cards sit in a feature group). */
export const placed = (k: string): string => HOME_TAB[k as keyof typeof HOME_TAB] ?? dashDef(k)?.group ?? '';
const isDirector = (u: User) => u.roles.includes('director') || u.roles.includes('admin');

/** The reports this person may open, in reading order. */
export function reportsFor(u: User, groupView: boolean): Report[] {
  // a group whose every card is hidden for this role would open an empty page: no tab
  const mine = dashboardsFor(u);
  const groups = new Set(mine.map((d) => placed(d.key)).filter((g) => reportKeys(g, mine.filter((d) => placed(d.key) === g).map((d) => d.key), u.roles).length));
  const known = new Set<string>(DASH_GROUPS.map((g) => g.key));
  return REPORTS.filter((r) =>
    r.group ? known.has(r.group) && groups.has(r.group)
    : r.role ? canSeeDash(u, r.role)
    : r.page ? can(u, 'reports')
    : r.key === 'plan-vs-actual' ? can(u, 'planned-vs-actual')
    : groupView && isDirector(u));
}
/** Topic tabs with at least one report this person may open. */
export function topicsFor(u: User, groupView: boolean) {
  const mine = reportsFor(u, groupView);
  return TOPICS.map((t) => ({ ...t, reports: mine.filter((r) => r.topic === t.key) })).filter((t) => t.reports.length);
}
