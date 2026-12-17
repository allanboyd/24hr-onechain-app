// V3-13: the Settings & alerts workspace. One list of sections: the left menu, the address (#/system/<key>), who may
// open each one, and the older addresses that now land here. Only sections that work today (no placeholders).
import { fullAccess } from '@btw/api/rules';
import type { User } from '@btw/api';
import { canAny, type Feature } from '../../lib/features';
import Bell from '@lucide/svelte/icons/bell';
import UserRound from '@lucide/svelte/icons/user-round';
import BellRing from '@lucide/svelte/icons/bell-ring';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import UsersIcon from '@lucide/svelte/icons/users';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import PlugZap from '@lucide/svelte/icons/plug-zap';
import Coins from '@lucide/svelte/icons/coins';
import Landmark from '@lucide/svelte/icons/landmark';
import Gauge from '@lucide/svelte/icons/gauge';
import Ruler from '@lucide/svelte/icons/ruler';
import Phone from '@lucide/svelte/icons/phone';
import Calculator from '@lucide/svelte/icons/calculator';

export type SectionKey = 'profile' | 'alerts' | 'notifications' | 'approvals' | 'landing' | 'rates' | 'banks' | 'thresholds' | 'units' | 'office' | 'users' | 'audit' | 'integrations';
export interface Section {
  key: SectionKey; label: string; group: 'My account' | 'Alerts' | 'Rules' | 'People & system'; icon: any;
  /** who opens it: a feature, or a rule on the person; none = every signed-in person */
  feature?: Feature | Feature[]; allow?: (u: User) => boolean;
  load: () => Promise<{ default: any }>;
}
const dirOrAdmin = (u: User) => u.roles.includes('director') || u.roles.includes('admin');
export const SECTIONS: Section[] = [
  { key: 'profile', label: 'Profile', group: 'My account', icon: UserRound, load: () => import('./Profile.svelte') },
  { key: 'alerts', label: 'Alerts', group: 'Alerts', icon: Bell, load: () => import('./Alerts.svelte') },
  { key: 'notifications', label: 'My notifications', group: 'My account', icon: BellRing, load: () => import('./MyNotifications.svelte') },
  { key: 'approvals', label: 'Approvals', group: 'Rules', icon: ShieldCheck, allow: dirOrAdmin, load: () => import('./Approvals.svelte') },
  // V3-82 (user, 17 Dec): its own section, out of Approvals
  { key: 'landing', label: 'Landing cost', group: 'Rules', icon: Calculator, allow: dirOrAdmin, load: () => import('./LandingCost.svelte') },
  { key: 'rates', label: 'Exchange rates', group: 'Rules', icon: Coins, allow: (u) => fullAccess(u.roles), load: () => import('./Rates.svelte') },
  { key: 'banks', label: 'Bank accounts', group: 'Rules', icon: Landmark, allow: (u) => fullAccess(u.roles), load: () => import('./BankAccounts.svelte') },
  { key: 'thresholds', label: 'Thresholds', group: 'Rules', icon: Gauge, allow: (u) => fullAccess(u.roles) || u.roles.includes('planner'), load: () => import('./Thresholds.svelte') },
  // V3-65 (UM-1): units goods sizes are entered in
  { key: 'units', label: 'Units of measure', group: 'Rules', icon: Ruler, allow: (u) => fullAccess(u.roles), load: () => import('./SizeUnits.svelte') },
  // V3-71: the number drivers call from My trip
  { key: 'office', label: 'Office phone', group: 'Rules', icon: Phone, allow: (u) => fullAccess(u.roles), load: () => import('./OfficePhone.svelte') },
  { key: 'users', label: 'Users & access', group: 'People & system', icon: UsersIcon, feature: 'users', load: () => import('../Users.svelte') },
  { key: 'audit', label: 'Audit log', group: 'People & system', icon: ScrollText, feature: 'audit', load: () => import('../Audit.svelte') },
  { key: 'integrations', label: 'Integrations', group: 'People & system', icon: PlugZap, feature: 'integrations', load: () => import('../Integrations.svelte') },
];
export const GROUPS = ['My account', 'Alerts', 'Rules', 'People & system'] as const;
export const sectionsFor = (u: User | null) => (u ? SECTIONS.filter((s) => (!s.feature || canAny(u, s.feature)) && (!s.allow || s.allow(u))) : []);
/** older addresses that open a section of the workspace (links in notifications, dashboards and emails keep working) */
export const OLD_PATHS: Record<string, SectionKey> = { notifications: 'alerts', users: 'users', audit: 'audit', integrations: 'integrations' };
/** the section a path shows: #/system/<key>, an older address, or the first one this person may open */
export function sectionOf(path: string, u: User | null): Section | undefined {
  const mine = sectionsFor(u);
  const seg = path.split('?')[0].split('/').filter(Boolean);
  const key = seg[0] === 'system' ? (seg[1] === 'settings' ? (mine.some((s) => s.key === 'approvals') ? 'approvals' : 'notifications') : seg[1]) : OLD_PATHS[seg[0]];
  return mine.find((s) => s.key === key) ?? (seg[0] === 'system' && !seg[1] ? mine[0] : undefined);
}
