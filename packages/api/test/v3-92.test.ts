// V3-92: Transport manager and Warehouse manager reports in Reports & analytics (the client's report files of 30 Dec).
// Every figure in manager-reports.ts, then the reports over the demo data, scoped by role, and equal to the Truck desk
// Costs tab (fee rows) and the stock card.
import * as MR from '../src/manager-reports';
import * as MX from '../src/metrics';
import * as SC from '../src/stockcard';
import type { Role } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)?.slice(0, 600)); } else console.log('ok  ', m); };
const near = (a: number | null | undefined, b: number | null | undefined, e = 0.02) => a != null && b != null && Math.abs(a - b) <= e;

// ---- trips: on time, late, spend, cost per case, routes, trucks ---------------------------------------------------------
const T = (id: string, route: string, truck: string, left: string, expected: string, arrived: string | null, cases: number, cost: number | null, prov = 'pv1'): MR.TmTrip =>
  ({ shipmentId: id, ref: id, poRef: null, routeId: route, truckId: truck, providerId: prov, left, expected, arrived, cases, cost });
const trips = [
  T('a', 'r1', 't1', '2026-10-01T08:00:00Z', '2026-10-05T12:00:00Z', '2026-10-05T20:00:00Z', 100, 1000), // on time (same day)
  T('b', 'r1', 't1', '2026-10-10T08:00:00Z', '2026-10-12T12:00:00Z', '2026-10-14T09:00:00Z', 200, 1500), // 2 days late
  T('c', 'r2', 't2', '2026-11-02T08:00:00Z', '2026-11-04T12:00:00Z', '2026-11-05T09:00:00Z', 300, null, 'pv2'), // 1 day late, no cost
  T('d', 'r1', 't2', '2026-11-20T08:00:00Z', '2026-11-25T12:00:00Z', null, 400, 500, 'pv2'), // on the road
];
const f = MR.tripFigures(trips, ['2026-10', '2026-11', '2026-12']);
ok(f.tiles.trips === 4 && near(f.tiles.onTime, 1 / 3, 0.001), 'trips 4; on time = 1 of the 3 arrived', f.tiles);
ok(f.tiles.spend === 3000 && f.tiles.costPerCase === 4.29, 'spend = every trip cost; cost per case = spend ÷ cases on costed trips (3000 ÷ 700)', f.tiles);
ok(f.months.map((m) => `${m.month}:${m.onTime}/${m.late}/${m.open}`).join() === '2026-10:1/1/0,2026-11:0/1/1,2026-12:0/0/0', 'trips by month: on time, late, on the road', f.months);
ok(f.delay[0].routeId === 'r1' && f.delay[0].avgDelay === 1 && f.delay[0].band === 'warn' && f.delay[1].avgDelay === 1 && f.delay[1].routeId === 'r2', 'average delay by route over arrived trips, band', f.delay);
ok(MR.delayBand(0.5) === 'good' && MR.delayBand(0.6) === 'warn' && MR.delayBand(1.5) === 'warn' && MR.delayBand(1.6) === 'bad', 'delay bands: ≤ 0.5 day, ≤ 1.5 days, more');
ok(f.byRoute[0].routeId === 'r1' && f.byRoute[0].trips === 3 && f.costByRoute.length === 1 && f.costByRoute[0].perCase === 4.29, 'trips by route; cost per case by route only where costed', { r: f.byRoute, c: f.costByRoute });
ok(f.trucks.find((x) => x.truckId === 't1')?.routeId === 'r1' && f.trucks.find((x) => x.truckId === 't1')?.onRoute === 2 && f.trucks.find((x) => x.truckId === 't2')?.trips === 2, 'route each truck uses most', f.trucks);
ok(f.rows[0].shipmentId === 'd' && f.rows[0].daysLate === null && f.rows.find((x) => x.shipmentId === 'b')?.daysLate === 2, 'all trips, newest first, days late');
ok(JSON.stringify(MR.spendByProvider(trips)) === JSON.stringify([{ providerId: 'pv1', usd: 2500 }, { providerId: 'pv2', usd: 500 }]), 'spend by provider');
ok(MR.billsByKind([{ kind: 'Transport', usd: 10 }, { kind: 'Storage', usd: 4 }, { kind: 'Transport', usd: 5 }])[0].usd === 15, 'bills by kind');
ok(MR.paymentsByMonth([{ at: '2026-10-03T00:00:00Z', usd: 10, status: 'Paid' }, { at: '2026-10-09T00:00:00Z', usd: 7, status: 'Pending approval' }, { at: '2026-11-01T00:00:00Z', usd: 3, status: 'Approved' }], ['2026-10', '2026-11']).map((x) => x.usd).join() === '10,3', 'payments by month: approved or paid only');

// ---- balances: the fee rows' rule (metrics.transportOwed) --------------------------------------------------------------
const F = (id: string, prov: string | null, age: number, agreed: number | null, paid: number, deducted = 0, loadedAt = '2026-10-01T00:00:00Z'): MR.FeeFact => ({ shipmentId: id, ref: id, providerId: prov, routeId: 'r1', truckId: 't1', ageDays: age, loadedAt, agreedUsd: agreed, deductedUsd: deducted, paidUsd: paid });
const fees = [F('f1', 'pv1', 10, 1000, 200), F('f2', 'pv1', 45, 500, 0), F('f3', 'pv2', 90, 800, 100, 100), F('f4', 'pv2', 5, null, 0), F('f5', 'pv2', 70, 300, 300)];
const b = MR.feeBalances(fees);
ok(b.owed === MX.transportOwed(fees) && b.owed === 800 + 500 + 600, 'owed = transportOwed of the fee rows (Truck desk Costs tab)', b.owed);
ok(b.over60 === 600, 'unpaid over 60 days', b.over60);
ok(near(b.paidShare, 600 / 2500, 0.0001), 'paid so far = paid ÷ charged (agreed less missing cases charged)', b.paidShare);
const p1 = b.providers.find((x) => x.providerId === 'pv1')!, p2 = b.providers.find((x) => x.providerId === 'pv2')!;
ok(p1.trips === 2 && p1.charged === 1500 && p1.paid === 200 && p1.owing === 1300 && p1.ages.young === 800 && p1.ages.mid === 500 && p1.ages.old === 0, 'per provider: charged, paid, owing, by age', p1);
ok(p2.trips === 2 && p2.charged === 1000 && p2.owing === 600 && p2.ages.old === 600, 'per provider: missing cases come off what is charged', p2);
ok(b.unpaid.map((x) => x.shipmentId).join() === 'f1,f3,f2' && b.unpaid[1].ageDays === 90, 'unpaid fees, largest first, with days old', b.unpaid);
ok(MR.feeAge(30) === 'young' && MR.feeAge(31) === 'mid' && MR.feeAge(60) === 'mid' && MR.feeAge(61) === 'old', 'fee age bands: up to 30, 31 to 60, over 60');
const roll = MR.billsRoll([F('x', 'pv1', 0, 1000, 0, 0, '2026-09-10T00:00:00Z'), F('y', 'pv1', 0, 500, 0, 50, '2026-10-10T00:00:00Z'), F('z', 'pv1', 0, null, 0, 0, '2026-10-11T00:00:00Z')],
  [{ at: '2026-09-20T00:00:00Z', usd: 400, status: 'Paid' }, { at: '2026-10-15T00:00:00Z', usd: 300, status: 'Approved' }, { at: '2026-10-16T00:00:00Z', usd: 99, status: 'Pending approval' }], Date.parse('2026-10-01T00:00:00Z'), Date.parse('2026-11-01T00:00:00Z'));
ok(roll.opening === 600 && roll.added === 450 && roll.paid === 300 && roll.closing === 750, 'transport bills: opening + charged − paid = closing (pending payments not counted)', roll);
const lost = MR.daysLost([{ reason: 'Brake failure', at: '2026-10-01T00:00:00Z', fixedAt: '2026-10-03T12:00:00Z' }, { reason: 'Customs delay', at: '2026-10-05T00:00:00Z', fixedAt: null }, { reason: 'Brake failure', at: '2026-10-07T00:00:00Z', fixedAt: '2026-10-08T00:00:00Z' }], Date.parse('2026-10-06T00:00:00Z'));
ok(lost[0].reason === 'Brake failure' && lost[0].days === 3.5 && lost[0].stops === 2 && lost[1].days === 1, 'days lost by reason (open stops up to now)', lost);

// ---- warehouse manager: the stock card, sales, clients ----------------------------------------------------------------
const mv = (kind: string, qty: number, at: string, ref: string, cost?: number) => ({ entityId: 'e1', warehouseId: 'w1', productId: 'p1', kind, qty, at, ref, cost }) as never;
const moves = [mv('received', 100, '2026-09-05T08:00:00Z', 'R1', 10), mv('sold', 40, '2026-09-20T08:00:00Z', 'S1'), mv('received', 100, '2026-10-05T08:00:00Z', 'R2', 13), mv('sold', 60, '2026-10-10T08:00:00Z', 'S2'), mv('damaged', 5, '2026-10-12T08:00:00Z', 'D1')];
const cost = SC.costing({ shipments: [], products: [], priceList: [], warehouses: [], costs: [], pos: [], plans: [], fxRates: [], acks: [], sales: [{ ref: 'S1', lines: [{ productId: 'p1', qty: 40, price: 15 }], currency: 'USD', at: '2026-09-20T08:00:00Z', kind: 'Cash', customer: 'A' }, { ref: 'S2', lines: [{ productId: 'p1', qty: 60, price: 16 }], currency: 'USD', at: '2026-10-10T08:00:00Z', kind: 'Credit', customer: 'B' }] } as never);
const oct = SC.monthRange('2026-10');
const cards = [...SC.stockCards(moves, cost, oct).values()];
const sr = MR.stockRoll(cards);
ok(sr.opening.qty === 60 && sr.opening.value === 600 && sr.received.qty === 100 && sr.received.value === 1300 && sr.sold.qty === 60 && sr.closing.qty === 95, 'stock roll: opening → received → sold → moved out → closing, from the card', sr);
ok(sr.sold.value === 712.5 && sr.out.qty === 5 && sr.out.value === 59.38 && sr.closing.value === 1128.13, 'stock roll values at the running average (1,900 ÷ 160 = 11.875 a case)', sr);
const top = MR.topProducts(cards);
ok(top.length === 1 && top[0].cases === 60 && top[0].landed === 11.88 && top[0].price === 16 && near(top[0].margin, 0.2578, 0.0001), 'top products: landed = card cost of goods sold ÷ cases, selling price, margin', top);
const cw = MR.coverWeeks(new Map([['p1', 70], ['p2', 10], ['p3', 0], ['p4', 50]]), new Map([['p1', 90], ['p2', 900], ['p3', 10]]));
ok(cw.map((x) => `${x.productId}:${x.weeks}:${x.band}`).join() === 'p2:0.1:bad,p1:10:good', 'weeks of cover (sold last 90 days ÷ 90 × 7); no sales and nothing left are not listed', cw);
const S = (id: string, at: string, customer: string, kind: string, value: number, paid: number, termsDays?: number): MR.SaleFact => ({ id, at, customer, kind, value, paid, status: paid >= value ? 'Paid' : paid > 0 ? 'Part paid' : 'Unpaid', termsDays });
const sales = [S('s1', '2026-09-10T10:00:00Z', 'Ann', 'Credit', 1000, 1000, 14), S('s2', '2026-10-02T10:00:00Z', 'Ann', 'Cash', 300, 300), S('s3', '2026-10-05T10:00:00Z', 'Bob', 'Credit', 500, 100, 30), S('s4', '2026-10-20T10:00:00Z', 'Cy', 'Credit', 200, 0, 7), S('s5', '2026-10-21T10:00:00Z', 'Bob', 'Credit', 400, 0, 30)];
const mix = MR.salesMix(sales, ['2026-10'], oct.from, oct.to);
ok(mix.total === 1400 && mix.cash === 300 && mix.credit === 1100 && near(mix.cashShare, 300 / 1400, 0.0001) && mix.paid === 400 && mix.unpaid === 1000, 'sales mix: total, cash, credit, paid, unpaid', mix);
ok(mix.modes.cash === 1 && mix.modes.credit === 2 && mix.modes.both === 0 && mix.clients[0].customer === 'Bob' && mix.clients[0].purchases === 2 && mix.clients[0].unpaid === 800, 'how clients pay; clients most to least frequent', mix.clients);
const pays = [{ saleId: 's1', at: '2026-09-25T10:00:00Z', amountUsd: 600 }, { saleId: 's1', at: '2026-10-03T10:00:00Z', amountUsd: 400 }, { saleId: 's3', at: '2026-10-06T10:00:00Z', amountUsd: 100 }];
const cr = MR.clientRoll(sales, pays, oct.from, oct.to);
ok(cr.opening === 400 && cr.added === 1100 && cr.paid === 500 && cr.closing === 1000, 'client roll: opening + put on credit − payments = closing (a cash sale paid at the sale adds nothing)', cr);
ok(cr.closing === MX.owedByCustomers(sales.map((s) => ({ ...s, status: s.status as never, lines: [{ productId: '', qty: 1, price: s.value }] })), Date.parse('2026-11-01T00:00:00Z')), 'client roll closing = what clients owe (the Sales rule)');
const ow = MR.owedNow(sales, Date.parse('2026-11-15T10:00:00Z'));
ok(ow.total === 1000 && ow.ages.find((a) => a.key === 'a30')!.usd === 600 && ow.ages.find((a) => a.key === 'a60')!.usd === 400, 'owed by age: 0 to 30, 31 to 60 …', ow.ages);
const bob = ow.clients.find((c) => c.customer === 'Bob')!, cy = ow.clients.find((c) => c.customer === 'Cy')!;
ok(bob.overdue === 400 && bob.within === 400 && bob.daysLate === 11 && bob.terms === 30 && cy.overdue === 200 && cy.daysLate === 19, 'per client: within the agreed credit days or overdue, days late', ow.clients);
ok(ow.overdue === MX.overdueByCustomers(sales.map((s) => ({ ...s, status: s.status as never, lines: [{ productId: '', qty: 1, price: s.value }] })), Date.parse('2026-11-15T10:00:00Z')), 'overdue = the Sales and Today rule');

// ---- the reports over the demo data, scoped by role ------------------------------------------------------------------
const api = await import('../src/index');
const D = await import('../src/dashboards');
const R = (...roles: Role[]) => ({ roles });
ok(D.canSeeDash(R('truck_planner'), 'role-transport') && D.canSeeDash(R('director'), 'role-transport') && !D.canSeeDash(R('receiver'), 'role-transport') && !D.canSeeDash(R('loader'), 'role-transport') && !D.canSeeDash(R('planner'), 'role-transport'), 'transport manager report: the transport manager and directors');
ok(D.canSeeDash(R('receiver'), 'role-warehouse') && D.canSeeDash(R('director'), 'role-warehouse') && !D.canSeeDash(R('truck_planner'), 'role-warehouse') && !D.canSeeDash(R('loader'), 'role-warehouse'), 'warehouse manager report: warehouse managers and directors');
ok(!(['director', 'truck_planner', 'receiver', 'loader', 'planner'] as Role[]).some((r) => D.homeFor(R(r)).some((k) => k === 'role-transport' || k === 'role-warehouse')), 'no Home page changes: the reports are never on a Home');
const as = async (id: string) => { await api.auth.login(id, ''); api.entities.setActive(null); };
api.demo.reset(); await api.ready();
const year = { from: '2026-01-01', to: new Date(Date.now() + 864e5).toISOString().slice(0, 10) };

await as('u-testfie');
const tm = (await api.dashboards.get(['role-transport'], year)).results['role-transport']!.data as D.RoleTransport;
const feeRows = await api.finance.fees();
ok(tm.tiles.trips > 0 && tm.months.length === 12 && tm.byRoute.length > 0 && tm.trucks.length > 0 && tm.trips.length === tm.tiles.trips, 'demo · transport manager: trips, months, routes, trucks', tm.tiles);
ok(tm.balances !== null && tm.balances.owed === MX.transportOwed(feeRows) && tm.balances.owed > 0, 'demo · transport manager: owed = the Truck desk Costs tab (fee rows)', [tm.balances?.owed, MX.transportOwed(feeRows)]);
ok(near(tm.balances!.providers.reduce((a, x) => a + x.owing, 0), tm.balances!.owed, 0.05) && near(tm.balances!.unpaid.reduce((a, x) => a + x.owing, 0), tm.balances!.owed, 0.05), 'demo · per provider and unpaid list add up to owed');
ok(tm.providers.length > 0 && tm.kinds.length > 0 && near(tm.providers.reduce((a, x) => a + x.usd, 0), tm.tiles.spend, 0.1), 'demo · spend by provider adds up to the spend tile');

await as('u-daniel');
const dirTm = (await api.dashboards.get(['role-transport'], year)).results['role-transport']!.data as D.RoleTransport;
ok(dirTm.balances !== null && dirTm.tiles.trips >= tm.tiles.trips, 'demo · director: the transport report too');
const month = new Date().toISOString().slice(0, 7);
const mr = SC.monthRange(month);
const monthF = { from: new Date(mr.from).toISOString(), to: new Date(Math.min(mr.to, Date.now() + 1)).toISOString() };
const dw = (await api.dashboards.get(['role-warehouse'], { ...monthF, warehouseId: 'w-goma' })).results['role-warehouse']!.data as D.RoleWarehouse;
const card = await api.warehouse.card({ warehouseId: 'w-goma', month });
const prof = await api.warehouse.profit(month);
const endQ = card.lines.reduce((a, l) => a + l.end.qty, 0), endV = card.lines.reduce((a, l) => a + (l.end.value ?? 0), 0), begQ = card.lines.reduce((a, l) => a + l.begin.qty, 0);
ok(dw.warehouseId === 'w-goma' && dw.trips && dw.bills !== null, 'demo · director: one warehouse, with transport bills', { wh: dw.warehouseId, bills: dw.bills });
ok(dw.stock !== null && dw.stock.closing.qty === endQ && dw.stock.opening.qty === begQ && near(dw.stock.closing.value, endV, 0.05), 'demo · stock opening and closing = the stock card of the month', { roll: dw.stock, card: { begQ, endQ, endV } });
const pRow = prof.rows.find((r) => r.warehouseId === 'w-goma');
ok(pRow && near(dw.profit.find((p) => p.month === month)?.netProfit, pRow.netProfit, 0.05), 'demo · net profit of the month = the stock card profit', { mine: dw.profit.at(-1), card: pRow?.netProfit });

await as('u-asie');
const aw = await api.dashboards.get(['role-warehouse'], year);
const ad = aw.results['role-warehouse']!.data as D.RoleWarehouse;
ok(ad.warehouseId === null && ad.warehouses.map((w) => w.id).sort().join() === 'w-goma,w-kgl', 'demo · warehouse manager (V3-95): all their own warehouses by default, picker of their own', { wh: ad.warehouseId, list: ad.warehouses });
ok(!ad.trips && ad.bills === null && ad.cash.kpis.transportPaid === null && !ad.cash.statement.some((x) => /transport/i.test(x.label)), 'demo · warehouse manager: no transport bills and no trip costs', ad.cash.statement);
ok(ad.sales.total > 0 && ad.frequent.length > 0 && ad.stock !== null && ad.top.length > 0, 'demo · warehouse manager: their own sales, clients, stock and landed cost', ad.sales);
let refusedWh = false; try { await api.dashboards.get(['role-warehouse'], { ...year, warehouseId: 'w-juba' }); } catch (e) { refusedWh = (e as { status?: number }).status === 403; }
ok(refusedWh, 'demo · warehouse manager (V3-95): another manager\'s warehouse is refused');
const goma = (await api.dashboards.get(['role-warehouse'], { ...year, warehouseId: 'w-goma' })).results['role-warehouse']!.data as D.RoleWarehouse;
const kgl = (await api.dashboards.get(['role-warehouse'], { ...year, warehouseId: 'w-kgl' })).results['role-warehouse']!.data as D.RoleWarehouse;
ok(goma.warehouseId === 'w-goma' && kgl.warehouseId === 'w-kgl' && goma.sales.total !== ad.sales.total, 'demo · warehouse manager: picking one of their warehouses');
// V3-95: All my warehouses = the sum of their warehouses
const sumOf = (f: (d: D.RoleWarehouse) => number | null | undefined) => (f(goma) ?? 0) + (f(kgl) ?? 0);
for (const [label, f] of [['cash received', (d: D.RoleWarehouse) => d.cash.kpis.received], ['warehouse expenses', (d: D.RoleWarehouse) => d.cash.kpis.warehouseBills], ['sent to the company', (d: D.RoleWarehouse) => d.cash.sent], ['total sales', (d: D.RoleWarehouse) => d.sales.total], ['cases sold', (d: D.RoleWarehouse) => d.sales.cases], ['client balance closing', (d: D.RoleWarehouse) => d.clients.closing], ['stock closing', (d: D.RoleWarehouse) => d.stock?.closing.qty], ['stock closing value', (d: D.RoleWarehouse) => d.stock?.closing.value], ['owed by clients', (d: D.RoleWarehouse) => d.owed.total]] as const)
  ok(near(f(ad) ?? 0, sumOf(f), 0.1), `demo · warehouse manager: All my warehouses ${label} = the sum of their warehouses`, { all: f(ad), sum: sumOf(f) });
ok((ad.cash.inHand === null && goma.cash.inHand === null && kgl.cash.inHand === null) || near(ad.cash.inHand, sumOf((d) => d.cash.inHand), 0.1), 'demo · warehouse manager: cash in hand = the sum of their warehouses', [ad.cash.inHand, goma.cash.inHand, kgl.cash.inHand]);
let refused = false; try { await api.dashboards.get(['role-transport'], year); } catch { refused = true; }
ok(refused, 'demo · warehouse manager: the transport report is refused');

await as('u-joel');
refused = false; try { await api.dashboards.get(['role-transport'], year); } catch { refused = true; }
let refused2 = false; try { await api.dashboards.get(['role-warehouse'], year); } catch { refused2 = true; }
ok(refused && refused2, 'demo · loader: both reports are refused');

if (fails) { console.log(`\n${fails} failed`); process.exit(1); } else console.log('\nall ok');
