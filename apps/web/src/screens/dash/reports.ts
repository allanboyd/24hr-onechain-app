// V3-17: every report in one list. Reports & analytics shows them as topic tabs, each person only the ones they may open:
// the live dashboards by role (dashboardsFor), the Management pages by the `reports` feature, Companies for directors in
// Group view. Addresses are the old ones, so saved links keep working. Loaded with the screens, not with the shell.
import type { User } from '@btw/api';
import { DASH_GROUPS, dashDef, dashboardsFor, type DashGroup } from '@btw/api/dashboards';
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
export interface Report { key: string; topic: TopicKey; label: string; href: string; /** live dashboards of this group */ group?: DashGroup; /** a Management page */ page?: string; blurb?: string }
const live = (topic: TopicKey, group: DashGroup, label: string, blurb: string): Report => ({ key: `live-${group}`, topic, label, href: `#/dashboards/${group}`, group, blurb });
const mgmt = (topic: TopicKey, page: string, label: string): Report => ({ key: `mgmt-${page}`, topic, label, href: `#/management/${page}`, page });
/** Reading order inside each topic. */
export const REPORTS: Report[] = [
  mgmt('business', 'overview', 'Business overview'),
  mgmt('business', 'exec', 'Executive report'),
  live('business', 'business', 'Prices and landed cost', 'Selling prices against the target margin, and what makes up the landed cost of a case.'),
  { key: 'companies', topic: 'business', label: 'Companies', href: '#/overview', blurb: 'BTW, Nihna and Kivu compared on the same measures.' },
  mgmt('orders', 'plans', 'Plans and orders'),
  live('orders', 'purchasing', 'Purchase orders', 'Orders by stage, open orders, and what was ordered, loaded and delivered.'),
  live('trucks', 'loading', 'Loading', 'Today’s loading list, how far each order is loaded, and where trucks wait.'),
  live('trucks', 'fleet', 'Shipments', 'Where the trucks are, then delays, issues, and border waiting.'),
  live('trucks', 'fees', 'Fees & expenses', 'Agreed vs actual, trip costs, payments, and unpaid ageing.'),
  live('warehouses', 'warehouse', 'Warehouse', 'Stock on hand and cover, stock on the road, movements, and warehouse spend.'),
  live('warehouses', 'deliveries', 'Deliveries', 'Incoming trucks, damage and shortage, and loss causes.'),
  mgmt('warehouses', 'perf', 'Warehouse performance'),
  mgmt('sales', 'clients', 'Sales and clients'),
  live('sales', 'sales', 'Sales', 'Sales mix, cash vs credit, and who still owes.'),
  mgmt('money', 'suppliers', 'Supplier balances'),
  mgmt('money', 'cash', 'Cash and closing'),
  live('alerts', 'admin', 'Missing records', 'Photos, signatures, prices and expenses that are not recorded yet.'),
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
    : r.page ? can(u, 'reports')
    : groupView && isDirector(u));
}
/** Topic tabs with at least one report this person may open. */
export function topicsFor(u: User, groupView: boolean) {
  const mine = reportsFor(u, groupView);
  return TOPICS.map((t) => ({ ...t, reports: mine.filter((r) => r.topic === t.key) })).filter((t) => t.reports.length);
}
