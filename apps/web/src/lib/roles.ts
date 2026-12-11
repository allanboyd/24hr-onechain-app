// Role names as the people know them (roles document §4, docs/12-roles-access.md).
import type { Role } from '@btw/api';

export const ROLE_LABEL: Record<Role, string> = {
  director: 'Director', planner: 'Purchase planner', truck_planner: 'Truck follow-up officer', loader: 'Loader',
  receiver: 'Warehouse', reexport: 'Goods transfer planner', driver: 'Driver',
  fleet: 'Fleet', operations: 'Operations', accounts: 'Accounts', sales: 'Sales', admin: 'System administrator',
};
/** Roles offered when creating a user: the ones in the roles document first, then operations, fleet, accounts and sales. */
export const ROLE_ORDER: Role[] = ['director', 'planner', 'truck_planner', 'loader', 'receiver', 'reexport', 'driver', 'fleet', 'operations', 'accounts', 'sales', 'admin'];
/** Asie (receiver + re-export) is the warehouse-manager demo; Yonas is warehouse only. */
export const roleText = (roles: Role[]) => {
  if (roles.includes('receiver') && roles.includes('reexport')) return 'Warehouse manager · goods transfer';
  if (roles.includes('receiver')) return 'Warehouse';
  return roles.map((r) => ROLE_LABEL[r] ?? r).join(' · ');
};
