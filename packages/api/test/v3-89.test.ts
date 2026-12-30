// V3-89: role reports in Reports & analytics (the client's purchase planner, loader and driver report files). Every figure
// in role-reports.ts, then the reports over the demo data, scoped by role.
import * as RR from '../src/role-reports';
import type { Role } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)?.slice(0, 600)); } else console.log('ok  ', m); };

// ---- plan year: January to December (V3-91; V3-89 used May to April) ---------------------------------------------------
const py = RR.planYearOf('2026-12-28');
ok(py.key === '2026' && py.label === '2026' && py.from === '2026-01-01' && py.to === '2026-12-31' && py.months.length === 12 && py.months[0] === '2026-01' && py.months[11] === '2026-12', 'plan year: 28 Dec 2026 is in 2026, January to December', py);
ok(RR.planYearOf('2026-12-31').key === '2026' && RR.planYearOf('2027-01-01').key === '2027' && RR.planYearOf('2026-05-01', 5).key === '2026/27', 'plan year: starts on 1 January (a May start is still named 2026/27)');
ok(RR.planDueMonths(py, '2026-06-15').join() === '2026-01,2026-02,2026-03,2026-04,2026-05,2026-06', 'plan due: months up to and including this month');
ok(RR.planDueMonths(py, '2025-12-01').length === 0 && RR.planDueMonths(py, '2028-01-01').length === 12, 'plan due: none before the year, all after it');

// ---- plan year tiles: plan used against the plan due to date -----------------------------------------------------------
const P = (month: string, supplierId: string, cases: number, usd: number, category = 'spirits', orderId?: string): RR.PlanFact => ({ month, supplierId, productId: `p-${supplierId}`, category, cases, usd, orderId });
const planned = [P('2026-05', 'kbl', 1000, 10000), P('2026-06', 'kbl', 1000, 10000), P('2026-11', 'kbl', 2000, 20000), P('2026-06', 'ubl', 500, 2500, 'beer')];
const ordered = [P('2026-05', 'kbl', 800, 9000, 'spirits', 'po1'), P('2026-06', 'ubl', 500, 2500, 'beer', 'po2'), P('2026-06', 'kbl', 200, 2000, 'spirits', 'po2')];
const tiles = RR.planYearTiles(planned, ordered, RR.planDueMonths(py, '2026-06-15'));
// due by June: 1000 + 1000 + 500 = 2,500 cases, 22,500 USD; ordered 1,500 cases, 13,500 USD
ok(tiles.plannedUsd === 42500 && tiles.plannedCases === 4500 && tiles.poUsd === 13500 && tiles.poCases === 1500 && tiles.poCount === 2, 'tiles: planned and ordered for the year, POs counted once', tiles);
ok(tiles.dueUsd === 22500 && tiles.dueCases === 2500 && tiles.usedValue === 0.6 && tiles.usedCases === 0.6 && tiles.ofYear === 0.3176, 'tiles: plan used = ordered ÷ plan due (value, cases), and of the full year', tiles);
ok(RR.planYearTiles([], [], []).usedValue === null && RR.planYearTiles([], [], []).ofYear === null, 'tiles: nothing planned shows no share, not 0');
const months = RR.planVsOrder(planned, ordered, (f) => f.month, py.months);
ok(months.length === 12 && months[0].key === '2026-01' && months[0].plannedCases === 0 && months[4].key === '2026-05' && months[4].plannedCases === 1000 && months[4].orderedCases === 800 && months[5].plannedCases === 1500 && months[5].orderedCases === 700 && months[10].plannedCases === 2000, 'planned vs ordered by month: every month of the year, in order', months.slice(0, 6));
const bySup = RR.planVsOrder(planned, ordered, (f) => f.supplierId);
ok(bySup[0].key === 'kbl' && bySup[0].plannedUsd === 40000 && bySup[0].orderedUsd === 11000 && bySup[1].key === 'ubl', 'planned vs PO by supplier: value and cases, biggest first', bySup);
const byCat = RR.planVsOrder(planned, ordered, (f) => f.category);
ok(byCat.find((r) => r.key === 'beer')?.orderedCases === 500, 'planned vs PO by category');
const money = RR.ordersBySupplier(ordered, py.months);
ok(money.suppliers[0].supplierId === 'kbl' && money.suppliers[0].usd === 11000 && money.suppliers[0].orders === 2 && money.byMonth[5].bySupplier.ubl === 2500 && money.byMonth[5].bySupplier.kbl === 2000, 'money with suppliers and POs by month and supplier', money);

// ---- bank credit to repay (V3-64 data) ---------------------------------------------------------------------------------
const E = (id: string, kind: string, amountUsd: number, date: string, extra: Partial<RR.MoneyEntry> = {}): RR.MoneyEntry => ({ id, kind, status: 'Recorded', supplierId: 'kbl', poId: 'po1', amountUsd, date, ...extra });
const bank = RR.bankCredit([
  E('b1', 'bank-credit', 1000, '2026-09-01', { bank: 'Equity' }), // due 30 Nov: overdue on 28 Dec
  E('b2', 'bank-credit', 500, '2026-10-01', { poId: 'po2' }), // due 30 Dec: due in 2 days
  E('b3', 'bank-credit', 700, '2026-12-01', { poId: 'po3' }), // due 1 Mar: later
  E('s1', 'bank-settle', 400, '2026-11-01'), // repays part of b1
  E('b4', 'bank-credit', 300, '2026-12-01', { poId: 'po4', status: 'Pending approval' }),
  E('b5', 'bank-credit', 200, '2026-08-01', { poId: 'po5' }), E('s5', 'bank-settle', 200, '2026-09-01', { poId: 'po5' }),
], '2026-12-28');
ok(bank.outstanding === 1800 && bank.overdue === 600 && bank.dueSoon === 500, 'bank credit: outstanding, overdue, due in 14 days (credit date + 90 days)', bank);
ok(bank.rows.length === 4 && bank.rows.at(-1)!.state === 'repaid' && bank.rows[0].id === 'b1' && bank.rows[0].repaid === 400 && bank.rows[0].due === '2026-11-30' && !bank.rows.some((r) => r.id === 'b4'), 'bank credit: list by due day, repaid last, pending not counted', bank.rows);
const cn = RR.creditNotesBySupplier([E('c1', 'credit-note', 300, '2026-10-01'), E('c2', 'credit-note', 200, '2026-11-01', { supplierId: 'ubl' }), E('c3', 'credit-note', 50, '2026-11-02'), E('c4', 'credit-note', 999, '2026-11-02', { status: 'Rejected' })]);
ok(cn.length === 2 && cn[0].supplierId === 'kbl' && cn[0].usd === 350 && cn[0].count === 2, 'credit notes by supplier: recorded only, largest first', cn);

// ---- brand sourcing ------------------------------------------------------------------------------------------------------
const B = (date: string, supplierId: string, productId: string, brand: string, cases: number, price: number, destinationId: string | null = 'w-juba'): RR.BuyLine => ({ date, supplierId, productId, brand, pack: '12x750ml', cases, price, destinationId });
const buy = [B('2026-05-10', 'kbl', 'p1', 'Tusker', 100, 10), B('2026-08-10', 'kbl', 'p1', 'Tusker', 300, 12), B('2026-06-01', 'ubl', 'p1', 'Tusker', 200, 11, 'w-goma'), B('2026-06-01', 'ubl', 'p2', 'Nile', 100, 8), B('2026-09-01', 'ubl', 'p2', 'Nile', 100, 7)];
const prices = RR.priceBySupplier(buy);
const t1 = prices.find((r) => r.productId === 'p1' && r.supplierId === 'kbl')!;
ok(t1.avg === 11.5 && t1.firstPrice === 10 && t1.lastPrice === 12 && t1.change === 0.2 && t1.cases === 400, 'price per case: weighted average, first and last order, change', t1);
const dearer = RR.supplierPriceChange(prices);
ok(dearer[0].supplierId === 'kbl' && dearer[0].change === 0.2 && dearer[1].supplierId === 'ubl' && dearer[1].change === -0.125, 'supplier getting dearer: change first to last, products with one order left out', dearer);
const flows = RR.brandFlows(buy);
ok(flows[0].brand === 'Tusker' && flows[0].cases === 600 && flows[0].from[0].id === 'kbl' && flows[0].to.find((x) => x.id === 'w-goma')?.cases === 200, 'where a brand comes from and goes', flows[0]);

// ---- profit by brand -----------------------------------------------------------------------------------------------------
const bp = RR.brandProfit([{ brand: 'A', cases: 10, revenue: 1000, cost: 600 }, { brand: 'B', cases: 50, revenue: 500, cost: 550 }, { brand: 'A', cases: 5, revenue: 500, cost: 300 }],
  [{ brand: 'A', warehouseId: 'w1', cases: 10 }, { brand: 'A', warehouseId: 'w2', cases: 5 }, { brand: 'B', warehouseId: 'w1', cases: 50 }], 1);
ok(bp.brands[0].brand === 'A' && bp.brands[0].profit === 600 && bp.brands[0].margin === 0.4 && bp.brands[1].profit === -50, 'profit by brand: revenue less landed cost of what was sold, margin', bp.brands);
ok(bp.most[0].brand === 'A' && bp.least[0].brand === 'B' && bp.where.brands.join() === 'B' && bp.where.warehouses.join() === 'w1' && bp.where.cases[0][0] === 50, 'most and least profit; where the top brands by cases sell', bp);

// ---- stock cover ---------------------------------------------------------------------------------------------------------
const cover = RR.stockCover(new Map([['a', 100], ['b', 3000], ['c', 50], ['d', 0], ['e', 400]]), new Map([['a', 900], ['b', 300], ['e', 600]]));
// a: 100 ÷ 300/month = 0.3 months (~10 days) → running out; e: 400 ÷ 200 = 2 months (~61 days) → overstock; b: 30 months; c: no sales
ok(cover[0].productId === 'a' && cover[0].months === 0.3 && cover[0].status === 'Running out' && cover.find((r) => r.productId === 'b')!.status === 'Overstock' && cover.find((r) => r.productId === 'c')!.status === 'No sales' && !cover.some((r) => r.productId === 'd'), 'stock cover in months with status, running out first', cover);
ok(cover.find((r) => r.productId === 'e')!.months === 2 && cover.find((r) => r.productId === 'e')!.perMonth === 200, 'stock cover: sold per month = last 90 days ÷ 3');

// ---- loader ---------------------------------------------------------------------------------------------------------------
const L = (id: string, at: string, lp: string, truck: string, ord: number, ld: number): RR.LoadFact => ({ id, at, poId: 'po', poRef: 'PO-1', loadingPointId: lp, truckId: truck, driverId: 'd', ordered: ord, loaded: ld });
const lf = RR.loaderFigures([L('1', '2026-11-03T08:00:00Z', 'kbl', 't1', 1000, 990), L('2', '2026-11-20T08:00:00Z', 'ubl', 't2', 500, 500), L('3', '2026-12-02T08:00:00Z', 'kbl', 't1', 800, 820)], ['2026-10', '2026-11', '2026-12']);
ok(lf.tiles.loaded === 2310 && lf.tiles.ordered === 2300 && lf.tiles.loadedVsOrdered === 1.0043 && lf.tiles.loadings === 3, 'loader tiles: loaded, ordered, loaded vs ordered = loaded ÷ ordered of those loadings, loadings', lf.tiles);
ok(lf.months[0].ordered === 0 && lf.months[1].ordered === 1500 && lf.months[1].loaded === 1490 && lf.months[2].loaded === 820, 'ordered vs loaded by month (empty months kept)', lf.months);
ok(lf.shortByPoint.length === 1 && lf.shortByPoint[0].key === 'kbl' && lf.shortByPoint[0].short === 10, 'cases short by loading point: an over-load does not cancel a short one', lf.shortByPoint);
ok(lf.byPoint[0].key === 'kbl' && lf.byPoint[0].loadings === 2 && lf.byTruck[0].key === 't1' && lf.byTruck[0].loaded === 1810, 'loaded and loadings by point and by truck', [lf.byPoint, lf.byTruck]);

// ---- driver ---------------------------------------------------------------------------------------------------------------
ok(RR.daysLate('2026-09-23T18:00:00Z', '2026-09-25T06:00:00Z') === 2 && RR.daysLate('2026-09-23T06:00:00Z', '2026-09-23T23:00:00Z') === 0 && RR.daysLate('2026-09-23', '2026-09-20') === 0 && RR.daysLate('2026-09-23', null) === 0, 'days late: whole calendar days after the expected day');
ok(RR.onTime('2026-09-23T06:00:00Z', '2026-09-23T23:59:00Z') && !RR.onTime('2026-09-23T23:00:00Z', '2026-09-24T00:30:00Z'), 'on time: arrived on or before the expected day');
ok(RR.lateBand(0) === 'on-time' && RR.lateBand(1) === 'one' && RR.lateBand(2) === 'two-plus' && RR.lateBand(5) === 'two-plus' && RR.lateBand(null) === null, 'days late bands: on time, 1 day, 2 or more');
const T = (legId: string, left: string, expected: string, arrived: string | null, cases: number, truckId = 't1'): RR.TripFact => ({ legId, driverId: 'd1', left, poRef: 'PO', routeId: 'r', truckId, providerId: 'pv', expected, arrived, cases });
const df = RR.driverFigures([T('l1', '2026-09-01T08:00:00Z', '2026-09-05', '2026-09-05T10:00:00Z', 600), T('l2', '2026-09-18T08:00:00Z', '2026-09-23', '2026-09-25T08:00:00Z', 900), T('l3', '2026-10-01T08:00:00Z', '2026-10-06', '2026-10-07T08:00:00Z', 700, 't2'), T('l4', '2026-12-20T08:00:00Z', '2026-12-30', null, 500, 't2')],
  [{ legId: 'l2', at: '2026-09-20T08:00:00Z', place: 'Malaba', reason: 'Border queue', fixedAt: '2026-09-22T09:00:00Z' }, { legId: 'l4', at: '2026-12-26T08:00:00Z', place: 'Nimule', reason: 'Papers', fixedAt: null }], Date.parse('2026-12-28T08:00:00Z'));
ok(df.tiles.trips === 4 && df.tiles.cases === 2700 && df.tiles.onTime === 0.3333 && df.tiles.avgDaysLate === 1, 'driver tiles: trips, cases, on time % and average days late of arrived trips', df.tiles);
ok(df.trucks.length === 2 && df.trucks.every((x) => x.trips === 2) && df.trucks.find((x) => x.truckId === 't1')!.cases === 1500, 'trucks driven: trips and cases per truck', df.trucks);
ok(df.trips[0].legId === 'l4' && df.trips[0].daysLate === null && df.trips.find((x) => x.legId === 'l2')!.daysLate === 2, 'trips: newest first, days late (none while on the road)', df.trips);
ok(df.months.map((m) => `${m.month}:${m.cases}`).join() === '2026-09:1500,2026-10:700,2026-12:500', 'cases moved by month');
ok(df.stops[0].place === 'Nimule' && df.stops[0].days === 2 && df.stops[1].days === 2, 'stops: date, place, reason, days stopped (open ones up to now)', df.stops);

// ---- the reports over the demo data, scoped by role -----------------------------------------------------------------------
const api = await import('../src/index');
const D = await import('../src/dashboards');
const R = (...roles: Role[]) => ({ roles });
ok(D.canSeeDash(R('planner'), 'role-planner') && D.canSeeDash(R('director'), 'role-planner') && !D.canSeeDash(R('loader'), 'role-planner') && !D.canSeeDash(R('truck_planner'), 'role-planner'), 'purchase planner report: planner and directors');
ok(D.canSeeDash(R('loader'), 'role-loader') && D.canSeeDash(R('planner'), 'role-loader') && !D.canSeeDash(R('receiver'), 'role-loader'), 'loader report: loaders, planners, the transport manager and directors');
ok(D.canSeeDash(R('truck_planner'), 'role-driver') && D.canSeeDash(R('director'), 'role-driver') && !D.canSeeDash(R('driver'), 'role-driver') && !D.canSeeDash(R('loader'), 'role-driver'), 'driver report: the office (directors, transport manager); drivers have no Reports & analytics');
ok(!D.homeFor(R('planner')).some((k) => k.startsWith('role-')) && !D.homeFor(R('loader')).some((k) => k.startsWith('role-')) && !D.homeFor(R('director')).some((k) => k.startsWith('role-')), 'no Home page changes: the role reports are never on a Home');
const as = async (id: string) => { await api.auth.login(id, ''); api.entities.setActive(null); };
api.demo.reset(); await api.ready();
const year = { from: '2000-01-01', to: new Date(Date.now() + 86400000).toISOString().slice(0, 10) };
await as('u-daniel');
const dir = await api.dashboards.get(['role-loader', 'role-driver'], year);
const dp = (await api.dashboards.get(['role-planner'])).results['role-planner']!.data as D.RolePlanner;
const dl = dir.results['role-loader']!.data as D.RoleLoader, dd = dir.results['role-driver']!.data as D.RoleDriver;
ok(dp.tiles.plannedCases > 0 && dp.tiles.poCount > 0 && dp.months.length === 12 && dp.bySupplier.length > 0 && dp.byCategory.length > 0, 'demo · director: planner tiles and charts fill', dp.tiles);
ok(dp.profit !== null && dp.profit.brands.length > 0 && dp.cover.length > 0 && dp.prices.length > 0, 'demo · director: profit by brand, stock cover, brand prices', { profit: dp.profit?.brands.length, cover: dp.cover.length });
ok(dl.tiles.loadings > 0 && dl.tiles.loaded > 0 && dl.byPoint.length > 1, 'demo · director: loader figures over every loading point', dl.tiles);
ok(dd.drivers.length > 1 && dd.driverId === dd.drivers[0].id && dd.tiles.trips === dd.drivers[0].trips, 'demo · director: driver picker, first driver by trips', { n: dd.drivers.length, t: dd.tiles });
const other = dd.drivers[1].id;
const dd2 = (await api.dashboards.get(['role-driver'], { ...year, driverId: other })).results['role-driver']!.data as D.RoleDriver;
ok(dd2.driverId === other && dd2.tiles.trips === dd.drivers[1].trips, 'demo · picking a driver shows that driver only', dd2.tiles);

await as('u-kabonge');
const pl = await api.dashboards.get(['role-planner']);
const pp = pl.results['role-planner']!.data as D.RolePlanner;
ok(pp.tiles.plannedCases > 0 && pp.profit !== null && pp.profit.brands.length > 0, 'demo · planner: plan figures and, V3-91, profit by brand', { t: pp.tiles, profit: pp.profit?.brands.length });
ok(!/"(costs|payments|agreedTransport|fees)"/.test(JSON.stringify(pl.results['role-planner'])), 'demo · planner: no trip costs in the report');

const loader = api.ref().users?.find?.((u: { roles: Role[] }) => u.roles.includes('loader'));
const loaderId = loader?.id ?? 'u-joel';
await as(loaderId);
const me = await api.auth.me();
const lr = await api.dashboards.get(['role-loader'], year);
const ll = lr.results['role-loader']!.data as D.RoleLoader;
const lps = me.loadingPointIds;
ok(ll.byPoint.length > 0 && ll.byPoint.every((p) => lps.includes(p.id)), 'demo · loader: only their own loading points', { lps, got: ll.byPoint.map((p) => p.id) });
ok(ll.tiles.loadings < dl.tiles.loadings, 'demo · loader: fewer loadings than the director sees', [ll.tiles.loadings, dl.tiles.loadings]);
ok(!/"(value|price|agreedTransport|usd|amount)":\s*\d/.test(JSON.stringify(lr)), 'demo · loader: no prices in the report');
let refused = false; try { await api.dashboards.get(['role-planner'], year); } catch { refused = true; }
ok(refused, 'demo · loader: the purchase planner report is refused');
refused = false; try { await api.dashboards.get(['role-driver'], year); } catch { refused = true; }
ok(refused, 'demo · loader: the driver report is refused');

if (fails) { console.log(`\n${fails} failed`); process.exit(1); } else console.log('\nall ok');
// V3-91 (report decisions) runs with the role reports, so `pnpm test` covers it without a new entry in package.json
await import('./v3-91.test');
// V3-92 (transport manager and warehouse manager reports) runs here too, so `pnpm test` covers it without a new entry in package.json
await import('./v3-92.test');
