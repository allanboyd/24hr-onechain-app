import { expectedDays } from './po-steps';
// docs/15 — P1 dashboards (GET /v1/dashboards). Loads the company-wide data of the caller's company scope once, then runs the
// shared pure builders (@btw/api/dashboards), which cut it down to the caller's own scope (roles document §7: pairs, loading
// points, warehouses, routes; no money for loaders / receivers) — the in-browser mock runs the same code.
import { Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { db, schema as t } from '../db/client';
import { hasFeature } from '@btw/api/rules';
import { buildDashboards, dashDef, dashboardsFor, homeFor, invalidKeys, type DashFilter, type DashKey, type DashResponse } from '@btw/api/dashboards';
import type { ClientPayment, ReexportOrder, Role, SellingPrice, UserAdmin, WarehouseExpense } from '@btw/api/types';
import { fail, forbidden } from '../common/errors';
import type { Principal } from '../auth/principal';
import { appConfig } from '../config/app-config';
import { MoneyService } from './money.service';
import { PlatformService } from './platform.service';
import { ReportsService } from './reports.service';
import { map } from './store';
import { moneySettingsNow } from './landing';
import { RefService } from './ref.service';
import { costInputs } from './stockcard.service';

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

@Injectable()
export class DashboardsService {
  constructor(private reports: ReportsService, private money: MoneyService, private platform: PlatformService, private ref: RefService) {}

  async get(p: Principal, keys: string[], f: DashFilter): Promise<DashResponse> {
    const unknown = keys.filter((k) => !dashDef(k));
    if (unknown.length) fail(`Unknown dashboard: ${unknown.join(', ')}`, 404, 'not-found');
    if (!dashboardsFor(p).length) forbidden('Dashboards are not part of your work');
    const want = (keys.length ? keys : homeFor(p).filter((k) => !dashDef(k)?.client)) as DashKey[];
    const bad = invalidKeys(p, want);
    if (bad.length) forbidden(`Not available for your role: ${bad.join(', ')}`);
    if (f.entityId && !p.scope.includes(f.entityId)) forbidden('That company is not in your scope');
    // V3-95: a warehouse manager opens the Warehouse manager report on their own warehouses only
    if (want.includes('role-warehouse') && f.warehouseId && !p.roles.includes('director') && !p.roles.includes('admin') && !(p.warehouseIds ?? []).includes(f.warehouseId)) forbidden('That warehouse is not yours');
    // company-wide data of the caller's companies; the shared builders apply the person's own scope
    const office: Principal = { ...p, roles: ['director'] as Role[], pairs: [], routeIds: [] };
    const data = await this.reports.data(office, { report: 'reports' });
    const scope = p.scope;
    // V3-91: the purchase planner's report shows profit by brand: the landed cost needs the warehouse expenses (and selling
    // prices). The shared builders keep them out of everything else the planner sees.
    const brandProfit = p.roles.includes('planner') && want.includes('role-planner');
    // V3-92: the warehouse manager report: the client payments of their own warehouses (the shared builder keeps them to
    // those) and what costs the stock card
    const wm = want.includes('role-warehouse');
    const [expenses, prices, orders, waiting, people, fees, users, cps, ses, ces, exp] = await Promise.all([
      hasFeature(p.roles, 'warehouse-expenses') || brandProfit ? db.select().from(t.warehouseExpenses) : Promise.resolve([]),
      hasFeature(p.roles, 'selling-prices') || brandProfit ? db.select().from(t.sellingPrices).where(inArray(t.sellingPrices.entityId, scope)) : Promise.resolve([]),
      hasFeature(p.roles, 're-export') ? db.select().from(t.reexportOrders).where(inArray(t.reexportOrders.entityId, scope)) : Promise.resolve([]),
      db.select().from(t.waitingEntries).where(inArray(t.waitingEntries.entityId, scope)),
      db.select({ id: t.users.id, name: t.users.name, roles: t.users.roles, warehouseIds: t.users.warehouseIds, loadingPointIds: t.users.loadingPointIds, pairs: t.users.pairs, active: t.users.active }).from(t.users),
      hasFeature(p.roles, 'transport-fees') ? this.money.fees(p) : Promise.resolve(null),
      hasFeature(p.roles, 'users') ? this.platform.users(p) : Promise.resolve(null),
      // V3-12 step 2: client payments by date (Cash and closing: money received in the period)
      hasFeature(p.roles, 'sales') || (wm && p.roles.includes('receiver')) ? db.select().from(t.clientPayments).where(inArray(t.clientPayments.entityId, scope)) : Promise.resolve([]),
      // V3-12 step 3: supplier money recorded on the POs (Supplier balances)
      this.money.supplierEntries(p),
      // V3-12 step 4: cash at start and cash sent to the company account (Cash and closing)
      this.money.cashEntries(p),
      expectedDays(),
    ]);
    const cardCost = wm ? await costInputs(this.ref) : undefined;
    return buildDashboards({
      ...data,
      expenses: expenses.map((r): WarehouseExpense => ({ ...r, category: r.category as WarehouseExpense['category'], currency: r.currency as WarehouseExpense['currency'], at: iso(r.at)!, receipt: r.receipt ?? null })),
      sellingPrices: prices.map((r): SellingPrice => ({ ...r, currency: r.currency as SellingPrice['currency'], at: iso(r.at)! })),
      reexports: orders.map((r): ReexportOrder => ({ ...r, status: r.status as ReexportOrder['status'], createdAt: iso(r.createdAt)!, loadedAt: iso(r.loadedAt), deliveredAt: iso(r.deliveredAt) })),
      waiting: waiting.map(map.waiting),
      supplierEntries: ses,
      cashEntries: ces,
      expectedDays: exp,
      clientPayments: cps.map((r): ClientPayment => ({ id: r.id, entityId: r.entityId, saleId: r.saleId, saleRef: '', clientId: r.clientId ?? undefined, customer: '', warehouseId: r.warehouseId, amount: r.amount, currency: r.currency as ClientPayment['currency'], amountUsd: r.amountUsd, at: iso(r.at)!, method: (r.method as ClientPayment['method']) ?? null, reference: r.reference ?? undefined })),
      people: people.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, roles: u.roles as Role[], warehouseIds: u.warehouseIds, loadingPointIds: u.loadingPointIds, pairs: u.pairs })),
      fees, users: users ? (users.map((u) => ({ ...u, lastLoginAt: iso(u.lastLoginAt) })) as unknown as UserAdmin[]) : null,
      cardCost: cardCost && { dt: cardCost.dt, closes: cardCost.closes, balances: cardCost.balances },
      config: appConfig, commonSplit: (await moneySettingsNow()).commonSplit ?? 'cases', // V3-70: performance shares trip costs as the landing cost
    }, { ...p, id: p.id, name: p.name }, want, f);
  }
}
