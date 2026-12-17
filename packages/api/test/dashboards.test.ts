// docs/15 — P1 dashboards: catalogue and home screens per person (§10), scoping (each person sees only their records; no money
// for loaders and receivers), filters, empty states (null, never fake zeros), freshness, and every builder over the mock data.
import { DASHBOARDS, HOME, homeFor, adminToday, auditText, ADMIN_KEY_ROLES, canSeeDash, dashboardsFor, invalidKeys, narrow, scopeSource, buildDashboards, type DashKey, type DashSource } from '../src/dashboards';
import type { Role, Shipment, UserAdmin } from '../src/types';

// BUG-24: the demo sells up to yesterday and the Today view is month to date, so on the 1st of a month the month has no
// sales yet. The test runs on the 15th of the current month at 10:00 UTC (the demo moves with the month); the 1st is
// checked on its own below.
const RealDate = Date; let clockOffset = 0;
class TestDate extends RealDate {
  constructor(...a: unknown[]) { if (a.length) super(...(a as [string])); else super(RealDate.now() + clockOffset); }
  static now() { return RealDate.now() + clockOffset; }
}
globalThis.Date = TestDate as DateConstructor;
const setClock = (at: number) => { clockOffset = at - RealDate.now(); };
const realNow = new RealDate();
const mid = RealDate.UTC(realNow.getUTCFullYear(), realNow.getUTCMonth(), 15, 10), first = RealDate.UTC(realNow.getUTCFullYear(), realNow.getUTCMonth(), 1, 8);
setClock(mid);

let fails = 0;
const ok = (c: unknown, m: string, detail?: unknown) => { if (!c) { fails++; console.log('FAIL', m, detail === undefined ? '' : JSON.stringify(detail)?.slice(0, 500)); } else console.log('ok  ', m); };
const R = (...roles: Role[]) => ({ roles });

// ---- catalogue and home screens (C-05, dashboards document §10) -----------------------------------------------------
ok(DASHBOARDS.length >= 31 && new Set(DASHBOARDS.map((d) => d.key)).size === DASHBOARDS.length, 'catalogue: one entry per dashboard, unique keys', DASHBOARDS.length);
const p1 = DASHBOARDS.filter((d) => /^C-P1-\d\d$/.test(d.id)).map((d) => d.id);
ok(new Set(p1).size === 28, 'catalogue: all 28 P1 dashboards (C-P1-01…28)', p1.length);
ok(['C-X-01', 'C-X-02', 'C-X-03'].every((id) => DASHBOARDS.some((d) => d.id === id)), 'catalogue: the three pulled-forward visuals (C-X-01…03)');
ok(JSON.stringify(homeFor(R('director'))) === '["director-today"]', "directors: one curated home (Today); the other dashboards stay on their feature tabs", homeFor(R('director')));
ok(canSeeDash(R('director'), 'director-today') && canSeeDash(R('admin'), 'director-today') && ['planner', 'truck_planner', 'loader', 'receiver', 'reexport', 'driver'].every((r) => !canSeeDash(R(r as Role), 'director-today')), 'Today: directors (and admins) only');
ok(['exec-overview', 'profit-margin', 'stock-on-hand', 'sales-summary', 'alerts'].every((k) => canSeeDash(R('director'), k)), 'directors keep every feature dashboard (tabs)');
// V3-45: a system administrator who is not a director gets the platform Home; a director (also with admin) keeps Today
ok(JSON.stringify(homeFor(R('admin'))) === '["admin-today"]', 'admin only: the platform Home (V3-45)', homeFor(R('admin')));
ok(JSON.stringify(homeFor(R('director', 'admin'))) === '["director-today"]' && JSON.stringify(homeFor(R('admin', 'director'))) === '["director-today"]', 'director and admin: Today, unchanged (V3-45)', homeFor(R('director', 'admin')));
ok(JSON.stringify(homeFor(R('admin', 'planner'))) === '["admin-today"]', 'admin with another role: still the platform Home (V3-45)', homeFor(R('admin', 'planner')));
ok(canSeeDash(R('admin'), 'admin-today') && canSeeDash(R('director'), 'admin-today') && ['planner', 'truck_planner', 'loader', 'receiver', 'driver', 'accounts'].every((r) => !canSeeDash(R(r as Role), 'admin-today')), 'admin-today: admins and directors may open it, nobody else (V3-45)');
ok(invalidKeys(R('admin'), ['admin-today']).length === 1, 'admin-today is built in the browser, the server does not build it (V3-45)');
ok(JSON.stringify(homeFor(R('planner'))) === JSON.stringify(HOME.kab), 'Kabonge: order this week, PO pipeline (V3-19)', homeFor(R('planner')));
ok(JSON.stringify(homeFor(R('truck_planner'))) === JSON.stringify(HOME.tf), 'Testfie: live fleet board, fee payments (V3-19)');
ok(JSON.stringify(homeFor(R('loader'))) === JSON.stringify(['loading-list', 'dispatched-today']), "loaders: today's loading list and dispatched today");
ok(JSON.stringify(homeFor(R('receiver'))) === JSON.stringify(HOME.rcv) && HOME.rcv[0] === 'warehouse-today' && HOME.rcv.join() === 'warehouse-today,incoming' && HOME.kab.join() === 'order-this-week,po-pipeline' && HOME.tf.join() === 'fleet-board,fee-payments' && homeFor(R('receiver', 'reexport')).at(-1) === 'reexports', 'Asie / Yonas: warehouse today, incoming, received / damaged / short, stock on hand, stock movements, warehouse expenses (+ re-exports for Asie)');
ok(!canSeeDash(R('loader'), 'fleet-board') && !canSeeDash(R('receiver'), 'sales-summary') && !canSeeDash(R('planner'), 'fee-payments') && !canSeeDash(R('truck_planner'), 'profit-margin') && !canSeeDash(R('driver'), 'incoming'), 'nobody opens a dashboard outside their audience');
ok(dashboardsFor(R('driver')).length === 0 && dashboardsFor(R('director')).length === DASHBOARDS.length, 'drivers none (phone only); directors every dashboard');
ok(invalidKeys(R('planner'), ['po-pipeline', 'sales-summary', 'audit-log']).join() === 'sales-summary,audit-log', 'invalid keys: outside the audience, or computed in the browser');

// ---- the mock end to end ------------------------------------------------------------------------------------------------
const api = await import('../src/index');
const as = async (id: string) => { await api.auth.login(id, ''); api.entities.setActive(null); };
api.demo.reset(); await api.ready();
const rejects = async (p: Promise<unknown>, re: RegExp, m: string) => { try { await p; ok(false, `${m} (no error)`); } catch (e) { const msg = `${(e as Error).message} ${(e as { status?: number }).status ?? ''}`; ok(re.test(msg), `${m} → ${msg.trim()}`); } };
const money = /"(value|revenue|profit|agreed|paid|balance|price|landed|total|goods|truck|warehouse|amount|cogs|stockValue)":\s*\d/;

await as('u-daniel');
const all = DASHBOARDS.filter((d) => !d.client).map((d) => d.key);
const dir = await api.dashboards.get(all);
ok(Object.keys(dir.results).length === all.length, 'Daniel: every dashboard builds over the demo data', Object.keys(dir.results).length);
for (const k of all) {
  const r = dir.results[k]!;
  ok(r && typeof r.definition === 'string' && r.definition.length > 20 && 'freshness' in r && typeof r.empty === 'boolean', `${k}: definition, freshness, empty marker`, r && { f: r.freshness, e: r.empty });
}
const filled = all.filter((k) => !dir.results[k]!.empty);
ok(filled.length >= all.length - 2, 'Daniel: the seeded history fills (nearly) every dashboard', all.filter((k) => dir.results[k]!.empty));
ok(filled.every((k) => dir.results[k]!.freshness === null || Date.parse(dir.results[k]!.freshness!) <= Date.now() + 60_000), 'freshness = newest record, never in the future');
const ex = dir.results['exec-overview']!.data as { kpis: { key: string; value: number | null; prev: number | null }[]; exceptions: { severity: string }[] };
ok(ex.kpis.length >= 7 && ex.kpis.find((k) => k.key === 'sales')!.value! > 0 && ex.kpis.find((k) => k.key === 'sales')!.prev !== undefined, 'executive overview: KPIs with the previous period', ex.kpis.map((k) => [k.key, k.value, k.prev]));
ok(ex.exceptions.every((e) => ['critical', 'high'].includes(e.severity) || true) && Array.isArray(ex.exceptions), 'executive overview: exception list');
const exFull = dir.results['exec-overview']!.data as { bullets: { key: string; value: number | null; target: number; status: string }[] };
ok(exFull.bullets?.length === 3 && ['margin', 'onTime', 'cover'].every((k) => exFull.bullets.some((b) => b.key === k && b.target > 0)), 'executive overview: bullets vs target (margin, on-time, days of cover)', exFull.bullets);
const cp = dir.results['combined-performance']!.data as { revenue: number; profit: number; targetMargin: number; costs: number };
ok(cp.targetMargin > 0 && Math.abs(cp.costs - (cp.revenue - cp.profit)) < 1, 'combined performance: target margin and costs = sales − profit', cp);
// ---- directors' Today view (director-today) ----
{
  const r = await api.dashboards.get(['director-today'], { from: '2026-01-01', to: '2027-01-01' });
  const td = r.results['director-today']!.data as import('../src/dashboards').TodayData;
  const ex = (await api.warehouse.expenses({ from: '2026-01-01' })).filter((e) => e.date < '2027-01-01').reduce((a, e) => a + e.amountUsd, 0);
  ok(td.spend.warehouse !== null && Math.abs(td.spend.warehouse - ex) < 1, 'V3-40: Home warehouse expenses = the expenses of the period', [td.spend.warehouse, ex]);
  ok(td.spend.transport !== null && td.spend.transport > 0, 'V3-40: Home transport expenses of trucks loaded in the period', td.spend.transport);
}
type TD = import('../src/dashboards').TodayData;
const td = dir.results['director-today']!.data as TD;
ok(td.sales.value! > 0 && td.sales.prev !== undefined && (td.sales.spark?.length ?? 0) >= 2, 'Today: sales month to date with the same days of last month and a sparkline', [td.sales.value, td.sales.prev]);
ok(td.mtd && td.period.from.slice(8, 10) === '01' && Date.parse(td.prev.to) - Date.parse(td.prev.from) <= Date.parse(td.period.to) - Date.parse(td.period.from) + 1000, 'Today: month to date vs the same number of days last month', [td.period, td.prev]);
const pmM = (await api.dashboards.get(['combined-performance'], { from: td.period.from, to: new Date(Date.parse(td.period.to) + 1).toISOString() })).results['combined-performance']!.data as { revenue: number };
ok(Math.abs(td.sales.value! - pmM.revenue) < 1, 'Today: sales = the performance report revenue for the same days (landed cost v2 source)', [td.sales.value, pmM.revenue]);
ok(td.profit.value !== null && td.profit.margin !== null && Math.abs(td.profit.margin - (td.profit.value + 0) / td.sales.value!) < 0.02, 'Today: profit and margin (landed cost based)', [td.profit.value, td.profit.margin]);
// ---- design v3 Management · Overview (V3-10): the same numbers as the live dashboards for the same period ----
type MO = import('../src/dashboards').MgmtOverview;
const mo = (await api.dashboards.get(['mgmt-overview'], { from: td.period.from, to: new Date(Date.parse(td.period.to) + 1).toISOString() })).results['mgmt-overview']!.data as MO;
ok(Math.abs(mo.kpis.revenue.value! - td.sales.value!) < 1 && Math.abs(mo.kpis.revenue.value! - pmM.revenue) < 1, 'Management Overview: revenue = Today sales = performance revenue (same period)', [mo.kpis.revenue.value, td.sales.value, pmM.revenue]);
ok(Math.abs(mo.kpis.profit.value! - td.profit.value!) < 1 && Math.abs((mo.kpis.margin.value ?? 0) - (td.profit.margin ?? 0)) < 0.001, 'Management Overview: profit and margin = Today', [mo.kpis.profit.value, td.profit.value, mo.kpis.margin.value, td.profit.margin]);
ok(mo.kpis.revenue.prev !== null && (mo.kpis.revenue.spark?.length ?? 0) === 6 && mo.byMonth.length === 12, 'Management Overview: previous period, 6-month sparks, 12 months of sales and profit', [mo.kpis.revenue.prev, mo.byMonth.length]);
ok(mo.waterfall.length >= 3 && mo.waterfall[0].kind === 'total' && Math.abs(mo.waterfall[0].value - mo.kpis.revenue.value!) < 1, 'Management Overview: profit waterfall starts at revenue', mo.waterfall.slice(0, 2));
ok(Math.abs(mo.per100.reduce((a, x) => a + x.value, 0) - 100) < 0.5, 'Management Overview: where each $100 went adds up to 100', mo.per100);
ok(mo.decisions.length === td.decisions.length && mo.kpis.flagged.count === td.decisions.reduce((a, d) => a + (d.count ?? 0), 0), 'Management Overview: act-on-these-first = the Today decisions', [mo.kpis.flagged, td.decisions.length]);
ok(mo.byWarehouse.length > 0 && Math.abs(mo.byWarehouse.reduce((a, w) => a + w.sales, 0) - mo.kpis.revenue.value!) < 2, 'Management Overview: sales by warehouse add up to revenue', [mo.byWarehouse.reduce((a, w) => a + w.sales, 0), mo.kpis.revenue.value]);
ok(mo.brands.best.length > 0 && mo.brands.best.every((b, i, a) => i === 0 || a[i - 1].margin >= b.margin), 'Management Overview: best brands by margin, highest first');
// ---- Management · Plans and orders (V3-10 step 2) = the planned-vs-actual report for the same dates ----
{
  const y0 = `${new Date().getUTCFullYear()}-01-01T00:00:00.000Z`, y1 = new Date(Date.now() + 864e5).toISOString();
  const mp = (await api.dashboards.get(['mgmt-plans'], { from: y0, to: y1 })).results['mgmt-plans']!.data as import('../src/dashboards').MgmtPlans;
  const pv = await api.reports.plannedVsActual({ from: y0, to: y1 });
  ok(mp.measures.planned === pv.measures.planned && mp.measures.ordered === pv.measures.ordered && mp.measures.usedPct === pv.measures.usedPct, 'Management Plans: planned / ordered / used = the planned-vs-actual report (same dates)', [mp.measures, pv.measures]);
  ok(Math.abs(mp.months.reduce((a, m) => a + m.planned, 0) - pv.measures.planned) <= mp.months.length && mp.byBrand.length === pv.byBrand.length, 'Management Plans: months add up to the plan; one row per brand', [mp.months.length, mp.byBrand.length]);
  ok(mp.byBrand.every((b) => !/^p-[a-z]\d+/.test(b.label)), 'Management Plans: brand names, not codes', mp.byBrand.slice(0, 2));
}
// ---- Management · Sales and clients (V3-10 step 3) = the Today view's sales and owed figures ----
{
  const mc = (await api.dashboards.get(['mgmt-clients'], { from: td.period.from, to: new Date(Date.parse(td.period.to) + 1).toISOString() })).results['mgmt-clients']!.data as import('../src/dashboards').MgmtClients;
  ok(Math.abs(mc.kpis.sales! - td.sales.value!) < 1, 'Management Clients: sales = Today sales (same period)', [mc.kpis.sales, td.sales.value]);
  ok(mc.kpis.owed === td.cash.value && mc.kpis.overdue === td.cash.overdue, 'Management Clients: owed and overdue = Today cash to collect', [mc.kpis.owed, td.cash.value, mc.kpis.overdue, td.cash.overdue]);
  ok(Math.abs(mc.balances.within + mc.balances.overdue - mc.kpis.owed!) < 1, 'Management Clients: within credit time + overdue = owed');
  ok(Math.abs(mc.clients.reduce((a, x) => a + x.total, 0) - mc.kpis.sales!) < 2 && Math.abs(mc.pay.reduce((a, x) => a + x.total, 0) - mc.kpis.sales!) < 2, 'Management Clients: clients and payment types add up to sales');
  ok(mc.clients.every((x, i, a) => i === 0 || a[i - 1].purchases >= x.purchases) && mc.records.length === Math.min(1000, mc.kpis.purchases) && mc.terms === 14, 'Management Clients: most frequent first; a record per sale; one 14-day rule');
}
// ---- Management · Warehouse performance (V3-10 step 3b) = the performance report by warehouse ----
{
  const per = { from: td.period.from, to: new Date(Date.parse(td.period.to) + 1).toISOString() };
  const mf = (await api.dashboards.get(['mgmt-perf'], per)).results['mgmt-perf']!.data as import('../src/dashboards').MgmtPerf;
  ok(Math.abs(mf.headline.revenue! - mo.kpis.revenue.value!) < 1 && Math.abs(mf.headline.profit! - mo.kpis.profit.value!) < 1, 'Management Performance: headline revenue / profit = Overview (same period)', [mf.headline, mo.kpis.revenue.value]);
  ok(Math.abs(mf.warehouses.reduce((a, w) => a + w.revenue, 0) - mf.headline.revenue!) < 2 && mf.warehouses.every((w, i, a) => i === 0 || a[i - 1].profit >= w.profit), 'Management Performance: warehouses add up, most profitable first');
  ok(mf.floor.length > 0 && mf.floor.every((x) => x.floor === null || x.landedPerCase === null || Math.abs(x.floor - x.landedPerCase / (1 - mf.targetMargin)) < 0.05 * x.floor), 'Management Performance: price floor = landed cost ÷ (1 − target margin)', mf.floor.slice(0, 2));
  ok(mf.months.length === 12 && mf.plan.months.length >= 1, 'Management Performance: 12 months of margin / profit per case; plan vs actual by month');
}
// ---- Management · Supplier balances (V3-10 step 3c): short loads = ordered − loaded on loaded trucks, at the PO price ----
{
  const y0 = `${new Date().getUTCFullYear() - 1}-01-01T00:00:00.000Z`, y1 = new Date(Date.now() + 864e5).toISOString();
  const ms = (await api.dashboards.get(['mgmt-suppliers'], { from: y0, to: y1 })).results['mgmt-suppliers']!.data as import('../src/dashboards').MgmtSuppliers;
  const lds = await api.loading.list();
  const shortLines = lds.filter((l) => l.status === 'Loaded' && l.loadedAt).flatMap((l) => l.lines.filter((x) => !x.alternativeFor && x.orderedQty > x.loadedQty));
  ok(ms.loads.length > 0 && ms.loads.length === Math.min(1000, shortLines.length) && ms.loads.every((r) => r.short === r.ordered - r.loaded && r.short > 0 && r.value >= 0), 'Management Suppliers: one row per short line on loaded trucks (= the loadings), short = ordered − loaded', [ms.loads.length, shortLines.length]);
  ok(Math.abs(ms.bySupplier.reduce((a, x) => a + x.held, 0) - ms.kpis.held) < 1 && Math.abs(ms.byMonth.at(-1)!.total - ms.kpis.held) < 1, 'Management Suppliers: suppliers and the running total by month add up to the money held', [ms.kpis.held, ms.byMonth.at(-1)]);
  const lastBal = new Map<string, number>(); for (const r of [...ms.statement].reverse()) lastBal.set(r.supplierId, r.balance);
  ok(ms.bySupplier.every((x) => Math.abs((lastBal.get(x.supplierId) ?? 0) - x.held) < 1), 'Management Suppliers: each statement ends at that supplier\'s balance');
  ok(ms.notRecorded.length === 0 && ms.loads.every((r) => !/^p-[a-z]\d/.test(r.brand)), 'Management Suppliers: credit notes, advances and pro-formas are recorded on the PO now (none flagged); names not codes');
}
// ---- Management · Cash and closing (V3-10 step 3d): money in / out and opening → closing from what we record ----
{
  const per = { from: td.period.from, to: new Date(Date.parse(td.period.to) + 1).toISOString() };
  const r = await api.dashboards.get(['mgmt-cash', 'mgmt-clients'], per);
  const mcash = r.results['mgmt-cash']!.data as import('../src/dashboards').MgmtCash;
  const mcl = r.results['mgmt-clients']!.data as import('../src/dashboards').MgmtClients;
  const recPaid = mcl.records.reduce((a, x) => a + x.paid, 0), recBal = mcl.records.reduce((a, x) => a + x.balance, 0);
  ok(Math.abs(mcash.kpis.received - recPaid) < 1 && Math.abs(mcash.kpis.toCollect - recBal) < 1, 'Management Cash: received / still to collect = the Sales and clients records (same period)', [mcash.kpis.received, recPaid, mcash.kpis.toCollect, recBal]);
  ok(mcash.clients.closing === mcl.kpis.owed, 'Management Cash: client balances closing = owed on Sales and clients', [mcash.clients.closing, mcl.kpis.owed]);
  // V3-12 step 4: the statement ends at cash in hand (cash at start + in − out) or, with no cash at start yet, at the net movement
  const st = mcash.statement; const end = st[st.length - 1].value!; const start = st[0].kind === 'missing' ? 0 : st[0].value ?? 0;
  ok(Math.abs(start + st.filter((x) => x.kind === 'in' || x.kind === 'out').reduce((a, x) => a + (x.value ?? 0), 0) - end) < 1 && Math.abs(-st.find((x) => /Sent to the company/.test(x.label))!.value! - mcash.cash.transfers) < 0.01 && mcash.notRecorded.length === 0,
    'Management Cash: statement adds up (cash at start + in − out = the last line); cash sent to the company is recorded');
  const stockRows = await api.inventory.stock();
  const closingNow = stockRows.reduce((a, x) => a + x.closing, 0);
  ok(Math.abs(mcash.stock.closing - closingNow) <= 1 && mcash.stock.opening + mcash.stock.received - mcash.stock.sold + mcash.stock.other === mcash.stock.closing, 'Management Cash: stock closing = the stock list; opening + received − sold ± other = closing', [mcash.stock, closingNow]);
  const exps = await api.warehouse.expenses({ from: per.from.slice(0, 10), to: per.to.slice(0, 10) });
  const expIn = exps.filter((e) => Date.parse(`${e.date}T00:00:00Z`) >= Date.parse(per.from) && Date.parse(`${e.date}T00:00:00Z`) < Date.parse(per.to)).reduce((a, e) => a + e.amountUsd, 0);
  ok(Math.abs(mcash.kpis.warehouseBills - expIn) < 1, 'Management Cash: warehouse bills = the warehouse expenses of the period', [mcash.kpis.warehouseBills, expIn]);
  ok(mcash.byMonth.length === 12 && mcash.byWarehouse.length > 0, 'Management Cash: 12 months and by warehouse');
}
// ---- Management · Executive report (V3-10 step 3e): sentences by fixed rules from the same figures ----
{
  const per = { from: td.period.from, to: new Date(Date.parse(td.period.to) + 1).toISOString() };
  const r = await api.dashboards.get(['mgmt-exec', 'mgmt-overview', 'mgmt-perf', 'mgmt-clients', 'mgmt-suppliers'], per);
  const ex = r.results['mgmt-exec']!.data as import('../src/dashboards').MgmtExec;
  const o = r.results['mgmt-overview']!.data as import('../src/dashboards').MgmtOverview;
  const pfd = r.results['mgmt-perf']!.data as import('../src/dashboards').MgmtPerf;
  const cld = r.results['mgmt-clients']!.data as import('../src/dashboards').MgmtClients;
  const spd = r.results['mgmt-suppliers']!.data as import('../src/dashboards').MgmtSuppliers;
  const all = [...ex.good, ...ex.decisions];
  ok(all.length > 0 && all.every((x) => /\.$/.test(x.text) && !/undefined|NaN|null|—/.test(x.text)), 'Management Exec: every sentence is clean (no undefined / NaN / em dash, ends with a full stop)', all.map((x) => x.text));
  const has = (k: string) => ex.decisions.some((x) => x.key === k);
  ok(has('margin-low') === ((o.kpis.margin.value ?? 1) < ex.targetMargin), 'Management Exec: "margin below target" exactly when the margin is below target');
  ok(has('below-floor') === pfd.floor.some((x) => x.below), 'Management Exec: "below the safe price" exactly when a product is');
  ok(has('overdue') === ((cld.kpis.overdue ?? 0) > 0) && has('supplier-cash') === (spd.kpis.held > 0), 'Management Exec: overdue and supplier-cash decisions follow their figures');
  const comb = ex.table.find((x) => x.combined)!;
  ok(Math.abs(comb.revenue - o.kpis.revenue.value!) < 1 && Math.abs(ex.table.filter((x) => !x.combined).reduce((a, x) => a + x.revenue, 0) - comb.revenue) < 2, 'Management Exec: combined row = Overview; warehouses add up', [comb.revenue, o.kpis.revenue.value]);
}
ok(td.cash.value! > 0 && td.cash.overdue! <= td.cash.value! && td.cash.spark?.length === 8, 'Today: cash to collect with the overdue part (never more than the total)', [td.cash.value, td.cash.overdue]);
ok(td.owed.bands.length === 3 && td.owed.total === td.cash.value && td.owed.overdue === td.cash.overdue && td.owed.top.length > 0 && td.owed.bands.every((b) => b.value >= 0), 'Today: who-owes-us ageing bands and top customers', td.owed);
ok(td.trucks.value !== null && td.trucks.delayed <= td.trucks.value && td.trucks.spark?.length === 14 && td.trucks.spark.at(-1) === td.trucks.value, 'Today: trucks on the road, delayed, 14-day trend ending at now', td.trucks);
ok(td.daily.length >= 90 && td.daily.every((x, i) => i === 0 || x.day > td.daily[i - 1].day) && td.daily.at(-1)!.sales !== 0, 'Today: daily series ≥ 90 days, ordered, no zero "today" tail', td.daily.length);
const sumDaily = td.daily.filter((x) => x.day >= td.period.from.slice(0, 10)).reduce((a, x) => a + (x.sales ?? 0), 0);
ok(Math.abs(sumDaily - td.sales.value!) < 1, 'Today: daily sales add up to the month-to-date figure', [sumDaily, td.sales.value]);
ok(td.decisions.length === 6 && td.decisions.every((x) => x.href.startsWith('#/') && x.owner && x.label) && td.decisions.some((x) => x.key === 'approvals' && x.count! >= 1 && x.value! > 0), 'Today: decision list with counts, owners and links (pending payment approval found)', td.decisions.map((x) => [x.key, x.count]));
const firstZero = td.decisions.findIndex((x) => !(x.count ?? 0));
ok(firstZero === -1 || td.decisions.slice(firstZero).every((x) => !(x.count ?? 0)), 'Today: open decisions first, then the clear ones');
ok(!!td.stock && Math.abs(td.stock.bands.reduce((a, b) => a + b.cases, 0) - td.stock.cases) < 1 && td.stock.value! > 0, 'Today: stock bands add up to the cases held; value at landed cost', td.stock?.bands.map((b) => [b.key, b.cases]));
ok(td.distribution.companies.length === 3 && td.distribution.warehouses.length === 3 && Math.abs(td.distribution.warehouses.reduce((a, x) => a + (x.month ?? 0), 0) - td.sales.value!) < 1, 'Today: sales by company (3) and warehouse (3), warehouses add up to the total', td.distribution);
{
  const d0 = new Date(); const utc0 = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate());
  const from = new Date(utc0).toISOString(); const to = new Date(utc0 + 864e5).toISOString();
  const tdT = (await api.dashboards.get(['director-today'], { from, to })).results['director-today']!.data as TD;
  ok(!tdT.mtd || from.slice(8, 10) === '01', 'Today with an explicit today filter is not month-to-date (unless today is the 1st)', [tdT.mtd, tdT.period]);
  ok((tdT.sales.spark?.length ?? 0) >= 2, 'Today KPI spark still has a 7-day trend behind', tdT.sales.spark?.length);
}
ok(td.top.length > 0 && td.top.length <= 8 && td.top.every((x, i) => i === 0 || td.top[i - 1].revenue >= x.revenue) && td.top.every((x) => x.perWeek > 0 && x.warehouses.length), 'Today: top products by revenue with cases per week and warehouses', td.top.map((x) => [x.brand, x.revenue]));
api.entities.setActive('e-btw');
const tdB = (await api.dashboards.get(['director-today'])).results['director-today']!.data as TD;
ok(tdB.distribution.companies.length === 1 && tdB.distribution.companies[0].entityId === 'e-btw' && tdB.sales.value! < td.sales.value!, 'Today: BTW selected → BTW only, less than the Group view', [tdB.sales.value, td.sales.value]);
api.entities.setActive(null);
const pm = dir.results['profit-margin']!.data as { waterfall: { label: string; value: number }[]; months: { month: string; revenue: number; margin: number | null }[] };
ok(pm.waterfall[0].label === 'Revenue' && pm.waterfall.at(-1)!.label === 'Profit' && pm.months.length === 6, 'profit and margin: waterfall sales → profit, 6 months', pm.months);
const wfSum = pm.waterfall.slice(1, -1).reduce((a, s) => a + s.value, pm.waterfall[0].value);
ok(Math.abs(wfSum - pm.waterfall.at(-1)!.value) < 1, 'waterfall steps add up to the profit', [wfSum, pm.waterfall.at(-1)]);
const lp = dir.results['landed-product']!.data as { rows: { goods: number; truck: number; warehouse: number; total: number | null }[] };
ok(lp.rows.length > 0 && lp.rows.every((r) => r.total === null || Math.abs(r.goods + r.truck + r.warehouse - r.total) < 0.05), 'landed cost per product: goods + truck + warehouse = landed per case', lp.rows[0]);
const pipe = dir.results['po-pipeline']!.data as { stages: { label: string; count: number; value: number | null; items: unknown[] }[] };
ok(pipe.stages.map((s) => s.label).join() === 'Created,Sent to supplier,Loading,On the road,Delivered' && pipe.stages.every((s) => s.items.length === s.count) && pipe.stages.some((s) => (s.value ?? 0) > 0), 'PO pipeline (no drafts, approvals off): Created → Sent → Loading → On the road → Delivered; count = its orders, value in USD', pipe.stages.map((s) => [s.label, s.count, s.value]));
const fb = dir.results['fleet-board']!.data as { cards: { column: string; group: string; stale: boolean }[] };
ok(fb.cards.length > 0 && fb.cards.every((c) => c.group), 'fleet board: cards by status, grouped by route', fb.cards.length);
const al = dir.results['alerts']!.data as { items: { owner: string | null; due: string | null; severity: string; impact: string }[]; counts: number[][] };
ok(al.items.length > 0 && al.counts.flat().reduce((a, x) => a + x, 0) === al.items.length, 'alerts: triage counts = the list', al.items.length);
const loss = dir.results['delivery-losses']!.data as { items: { label: string; value: number }[] };
ok(loss.items.length >= 3 && loss.items[0].value >= loss.items.at(-1)!.value, 'delivery losses: reasons ranked (Pareto input)', loss.items);
const soh = dir.results['stock-on-hand']!.data as { items: { cover: number | null; held: number }[] };
ok(soh.items.length > 0 && soh.items.some((i) => i.cover !== null), 'stock on hand: cover in days (null without sales)');
const bs = dir.results['border-stops']!.data as { cells: { trips: number; avgDays: number }[] };
ok(bs.cells.length > 0 && bs.cells.every((c) => c.trips > 0 && c.avgDays >= 0), 'border and stop analysis: average days with the number of trips', bs.cells.slice(0, 3));
const fs = dir.results['fast-slow']!.data as { points: { x: number; y: number }[] };
ok(fs.points.length > 3, 'fast and slow products: points to plot');
const ul = dir.results['users-logins']!.data as { counts: { total: number } };
ok(ul.counts.total >= 9, 'users and logins: the roster', ul.counts);
const cb = dir.results['customer-balances']!.data as { customers: string[]; total: number };
ok(cb.customers.length > 0 && cb.total > 0, 'customer balances: ageing per customer');
const wtD = dir.results['warehouse-today']!.data as import('../src/dashboards').WarehouseToday;
ok(wtD.sign && Array.isArray(wtD.arriving.rows) && wtD.stock && wtD.losses && (wtD.reexports?.open ?? 0) >= 0, 'warehouse today: sign, arriving, stock, losses');
const otw = dir.results['order-this-week']!.data as { rows: { urgency: string; cases: number }[]; overdue: number; thisWeek: number };
ok(Array.isArray(otw.rows) && otw.overdue >= 0 && otw.thisWeek >= 0, 'order this week: suggested rows with urgency counts', [otw.overdue, otw.thisWeek, otw.rows.length]);
const sm = dir.results['stock-movements']!.data as { days: { in: number; out: number; closing: number }[]; in: number; opening: number };
ok(sm.days.length > 0 && sm.in >= 0 && sm.opening + sm.in - (dir.results['stock-movements']!.data as { out: number }).out === sm.days.at(-1)!.closing, 'stock movements: daily in/out with a running close');
const cc = dir.results['cash-vs-credit']!.data as { cash: number; credit: number; months: { share: number | null }[] };
ok(cc.cash > 0 && cc.months.length === 6, 'cash vs credit: six months of cash against credit', cc);
const dc = dir.results['data-completeness']!.data as { checks: { key: string; count: number; of: number }[]; gaps: number };
ok(dc.checks.length >= 5 && dc.gaps >= 0, 'data completeness: checklist of missing records', dc.checks.map((x) => x.key));

// filters
const fBTW = await api.dashboards.get(['po-pipeline', 'sales-summary'], { entityId: 'e-btw' });
const fp = (fBTW.results['po-pipeline']!.data as typeof pipe).stages.flatMap((s) => s.items as { pair: string }[]);
ok(fp.length > 0 && fp.every((x) => x.pair.startsWith('BTW')), 'company filter: BTW orders only', [...new Set(fp.map((x) => x.pair))]);
const fK = await api.dashboards.get(['po-pipeline'], { supplierId: 's-kbl' });
ok((fK.results['po-pipeline']!.data as typeof pipe).stages.flatMap((s) => s.items as { pair: string }[]).every((x) => x.pair.endsWith('KBL Nairobi')), 'supplier filter: KBL only');
const old = await api.dashboards.get(['sales-summary', 'received-damaged-short'], { from: '2019-01-01', to: '2019-02-01' });
ok(old.results['received-damaged-short']!.empty === true && (old.results['received-damaged-short']!.data as { rows: unknown[] }).rows.length === 0, 'a period with no records: empty marker, no rows (not zeros)');
ok(dir.options.products.length >= api.ref().products.filter((x) => x.active !== false).length, 'FX-12: the product filter lists every product', dir.options.products.length);
ok(api.ref().suppliers.filter((s) => s.active !== false).every((s) => dir.options.suppliers.includes(s.id)), 'FX-20: the supplier filter lists every active supplier', dir.options.suppliers);
ok(dir.options.suppliers.length >= 3 && dir.options.warehouses.length >= 3, 'filter options for directors', dir.options);

// Kabonge: his pairs only, values allowed
await as('u-kabonge');
const kab = await api.dashboards.get(['order-this-week', 'po-pipeline', 'ordered-loaded-delivered', 'open-orders', 'alerts']);
const kp = (kab.results['po-pipeline']!.data as typeof pipe).stages.flatMap((s) => s.items as { pair: string }[]);
ok(kp.length > 0 && kp.every((x) => ['BTW–KBL Nairobi', 'Nihna–UBL Kampala', 'Kivu–SBL Mwanza'].includes(x.pair) || !x.pair.includes('GBI')), 'Kabonge: orders of his pairs only (never Nihna–GBI)', [...new Set(kp.map((x) => x.pair))]);
ok(!kp.some((x) => x.pair.includes('GBI')), 'Kabonge: no Nihna–GBI order counted');
ok(JSON.stringify(kab.home) === JSON.stringify(HOME.kab) && kab.home[0] === 'order-this-week', 'Kabonge: his home set leads with order this week');
ok((kab.results['order-this-week']!.data as typeof otw).overdue >= 0, 'Kabonge: order this week builds');
await rejects(api.dashboards.get(['sales-summary']), /403/, 'Kabonge: no sales dashboard');
await rejects(api.dashboards.get(['fee-payments']), /403/, 'Kabonge: no fee payments');

// Testfie: trucks and fees, no goods value / sales
await as('u-testfie');
const tf = await api.dashboards.get(['fleet-board', 'delayed-trucks', 'truck-issues', 'driver-updates', 'agreed-vs-actual', 'fee-payments', 'truck-expenses', 'loading-list']);
ok(Object.values(tf.results).length === 8, 'Testfie: her eight dashboards build');
ok(!(tf.results['fee-payments']!.empty), 'Testfie: fee payments (agreed vs paid against references)');
const tl = tf.results['loading-list']!.data as { rows: { loadingPoint: string }[] };
ok(tl.rows.every((r) => r.loadingPoint.startsWith('GBI')), 'Testfie: the Mombasa (GBI) loading list only', tl.rows.map((r) => r.loadingPoint));
await rejects(api.dashboards.get(['profit-margin']), /403/, 'Testfie: no profit and margin');
await rejects(api.dashboards.get(['landed-product']), /403/, 'Testfie: no landed cost (goods value)');

// loaders: their point, never a price
await as('u-joel');
const jl = await api.dashboards.get(['loading-list', 'dispatched-today']);
ok(jl.results['loading-list']!.pricesHidden && !money.test(JSON.stringify(jl)), 'Joel: no prices or payments anywhere in his dashboards');
ok((jl.results['loading-list']!.data as typeof tl).rows.every((r) => r.loadingPoint.startsWith('KBL')), 'Joel: KBL Nairobi only');
await rejects(api.dashboards.get(['po-pipeline']), /403/, 'Joel: no PO pipeline');

// receivers: own warehouses, quantities only
await as('u-yonas');
const yo = await api.dashboards.get(['warehouse-today', 'incoming', 'received-damaged-short', 'stock-on-hand', 'stock-movements', 'warehouse-expenses', 'stock-in-transit', 'delivery-losses']);
const yIn = yo.results['incoming']!.data as { rows: { warehouse: string }[] };
ok(yIn.rows.every((r) => /Juba/.test(r.warehouse)), 'Yonas: incoming to Juba only', yIn.rows.map((r) => r.warehouse));
const yR = yo.results['received-damaged-short']!.data as { rows: { warehouse: string }[] };
ok(yR.rows.every((r) => /Juba/.test(r.warehouse)), 'Yonas: Juba deliveries only');
const yX = yo.results['warehouse-expenses']!.data as { byWarehouse: { warehouseId: string }[] };
ok(yX.byWarehouse.every((w) => w.warehouseId === 'w-juba'), 'Yonas: Juba expenses only', yX.byWarehouse);
const noMoney = { ...yo.results }; delete noMoney['warehouse-expenses']; delete noMoney['delivery-losses']; // Pareto 'value' = cases
ok(!money.test(JSON.stringify(noMoney)) && yo.results['incoming']!.pricesHidden, 'Yonas: no purchase prices or values (his own expenses only)');
const ywt = yo.results['warehouse-today']!.data as import('../src/dashboards').WarehouseToday;
ok(yo.home[0] === 'warehouse-today' && yo.home.includes('incoming') && ywt.reexports === null && ywt.arriving.rows.every((r) => /Juba/.test(r.warehouse)) && ywt.sign.rows.every((r) => /Juba/.test(r.warehouse)), 'Yonas: warehouse today is home, Juba only, no re-exports');
ok((yo.results['stock-movements']!.data as { log: { warehouse: string }[] }).log.every((r) => /Juba/.test(r.warehouse)), 'Yonas: stock movements are Juba only');
await as('u-asie');
const as1 = await api.dashboards.get(['warehouse-today', 'incoming', 'stock-on-hand', 'reexports']);
ok((as1.results['incoming']!.data as typeof yIn).rows.every((r) => !/Juba/.test(r.warehouse)), 'Asie: never Yonas\'s incoming deliveries');
ok((as1.results['reexports']!.data as { rows: unknown[] }).rows.length > 0 && as1.home.includes('reexports') && as1.home[0] === 'warehouse-today', 'Asie: warehouse today first, re-export orders on her home');
ok((as1.results['warehouse-today']!.data as import('../src/dashboards').WarehouseToday).reexports != null, 'Asie: warehouse today includes re-exports');
await rejects(api.dashboards.get(['sales-summary']), /403/, 'Asie: no sales');
await rejects(api.dashboards.get(['fleet-board']), /403/, 'Asie: no fleet board');

// ---- pure scoping on a small hand-made source ----------------------------------------------------------------------------
const leg = (id: string, wh: string, truck: string) => ({ id: `g-${id}`, seq: 1, routeId: 'r1', fromId: 'cpL', toId: `cp-${wh}`, truckId: truck, driverId: 'd', status: 'In transit' as const, plannedArrival: new Date().toISOString(), passes: [], issues: [], lines: [{ productId: 'p1', loadedQty: 100 }] });
const shp = (id: string, wh: string, e = 'e1', po = 'po1'): Shipment => ({ id, entityId: e, ref: id, poId: po, truckNo: 1, receivingCompanyId: 'rc', warehouseId: wh, status: 'In transit', legs: [leg(id, wh, 't1')] });
const src = {
  now: Date.now(), sales: [], shipments: [shp('s1', 'w1'), shp('s2', 'w2'), shp('s3', 'w1', 'e1', 'po2')], acks: [], costs: [{ id: 'c', entityId: 'e1', shipmentId: 's1', kind: 'Transport', amount: 10, currency: 'USD' }], payments: [],
  plans: [], pos: [{ id: 'po1', planId: 'x', entityId: 'e1', supplierId: 'sA' }, { id: 'po2', planId: 'y', entityId: 'e1', supplierId: 'sB' }], loadings: [], moves: [], stock: [], products: [], priceList: [{ productId: 'p1', supplierId: 'sA', price: 5, currency: 'USD', from: '' }],
  warehouses: [{ id: 'w1', checkpointId: 'cp-w1', receivingCompanyId: 'rc' }, { id: 'w2', checkpointId: 'cp-w2', receivingCompanyId: 'rc2' }], routes: [], checkpoints: [], suppliers: [], trucks: [], drivers: [], providers: [], entities: [],
} as unknown as DashSource;
const rcv = scopeSource(src, { id: 'u', roles: ['receiver'], loadingPointIds: [], warehouseIds: ['w1'] });
ok(rcv.shipments.map((s) => s.id).join() === 's1,s3' && rcv.costs.length === 0 && rcv.priceList.length === 0 && rcv.pricesHidden, 'scopeSource: a receiver keeps their warehouse, no costs, no price list');
const plan = scopeSource(src, { id: 'u', roles: ['planner'], loadingPointIds: [], warehouseIds: [], pairs: [{ entityId: 'e1', supplierId: 'sA' }] });
ok(plan.shipments.map((s) => s.id).join() === 's1,s2' && plan.costs.length === 0, 'scopeSource: a planner keeps his pairs\' trucks, no truck costs (§7 truck expenses —)', plan.shipments.map((s) => s.id));
const d0 = scopeSource(src, { id: 'u', roles: ['director'], loadingPointIds: [], warehouseIds: [] });
ok(d0.shipments.length === 3 && d0.costs.length === 1 && !d0.pricesHidden, 'scopeSource: directors everything');
ok(narrow(d0, { supplierId: 'sB' }).shipments.map((s) => s.id).join() === 's3' && narrow(d0, { warehouseId: 'w2' }).shipments.map((s) => s.id).join() === 's2', 'narrow: supplier and warehouse filters');
const empty = buildDashboards({ ...src, shipments: [], costs: [] }, { id: 'u', roles: ['director'], loadingPointIds: [], warehouseIds: [] }, ['sales-summary', 'fleet-board', 'stock-on-hand', 'profit-margin']);
ok(Object.values(empty.results).every((r) => r!.empty), 'no records → every panel is marked empty (screens say "No data yet")');
const pmE = empty.results['profit-margin']!.data as { waterfall: unknown[] };
ok(pmE.waterfall.length === 0, 'no sales → no waterfall (not a row of zeros)');
ok(empty.results['sales-summary']!.freshness === null, 'no records → freshness null');
const emptyT = buildDashboards({ ...src, shipments: [], costs: [] }, { id: 'u', roles: ['director'], loadingPointIds: [], warehouseIds: [] }, ['director-today']).results['director-today']!;
const eT = emptyT.data as import('../src/dashboards').TodayData;
ok(emptyT.empty && eT.sales.value === null && eT.profit.value === null && eT.cash.value === null && eT.trucks.value === null && eT.stock === null && eT.daily.every((x) => x.sales === null), 'Today with no records: null everywhere ("No data yet"), never zeros', { s: eT.sales, t: eT.trucks.value });
ok(buildDashboards(src, { id: 'u', roles: ['planner'], loadingPointIds: [], warehouseIds: [] }, ['director-today']).results['director-today'] === undefined, 'Today is not built for a planner');

await as('u-kabonge');
await rejects(api.dashboards.get(['mgmt-overview']), /not available|403|forbidden/i, 'Management Overview: not for a planner (no reports access)');
// ---- V3-45: the platform figures for the system administrator's Home -------------------------------------------------
{
  const now = Date.parse('2026-12-07T12:00:00Z'); const ago = (d: number) => new Date(now - d * 86400000).toISOString();
  const U = (id: string, roles: Role[], o: Partial<UserAdmin> = {}): UserAdmin => ({ id, name: id, phone: '+254700000000', username: id, roles, entityIds: [], loadingPointIds: [], warehouseIds: [], allowedEntityIds: [], canGroup: false, active: true, hasPassword: true, hasPin: false, lastLoginAt: ago(1), ...o });
  const a = adminToday({
    now,
    users: [
      U('dan', ['director']), U('kab', ['planner'], { pairs: [{ entityId: 'e1', supplierId: 's1' }], lastLoginAt: ago(10) }),
      U('asie', ['receiver'], { warehouseIds: ['w1'], lastLoginAt: ago(40) }), U('joel', ['loader'], { loadingPointIds: ['s1'], lastLoginAt: null }),
      U('drv', ['driver'], { hasPassword: false, hasPin: false, lastLoginAt: null }), U('old', ['receiver'], { warehouseIds: ['w2'], active: false }),
    ],
    warehouses: [{ id: 'w1', name: 'Kampala' }, { id: 'w2', name: 'Juba' }, { id: 'w3', name: 'Closed', active: false }] as never,
    suppliers: [{ id: 's1', name: 'Kenya Wine' }, { id: 's2', name: 'Brewery' }] as never,
    trucks: [{ id: 't1', reg: 'KBA 1', defaultDriverId: 'd1' }, { id: 't2', reg: 'KBA 2' }, { id: 't3', reg: 'KBA 3', active: false }] as never,
    drivers: [{ id: 'd1', name: 'Eric', hasApp: true }, { id: 'd2', name: 'Moses', hasApp: false }] as never,
    products: [{ id: 'p1', brand: 'Gilbeys', pack: '12x750' }, { id: 'p2', brand: 'Tusker', pack: '24x500' }] as never,
    priceList: [{ productId: 'p1' }] as never,
  });
  const g = (xs: { key: string; count: number; of: number; names: string[] }[], k: string) => xs.find((x) => x.key === k)!;
  ok(a.users.total === 6 && a.users.active === 5 && a.users.deactivated === 1, 'admin home: users, active, deactivated', a.users);
  ok(a.users.recent === 1 && a.users.never === 2 && a.users.quiet === 1 && a.users.noSecret === 1, 'admin home: signed in within 7 days, never signed in, quiet over 30 days, no password or PIN', a.users);
  ok(a.users.chase.map((p) => p.id).join() === 'drv,joel,asie', 'admin home: people to chase, never signed in first, then the longest quiet', a.users.chase);
  ok(a.users.byRole.length === 5 && a.users.byRole.every((r) => r.n === 1) && !a.users.byRole.some((r) => r.role === ('receiver' as Role) && r.n !== 1), 'admin home: users by role count active people only', a.users.byRole);
  ok(g(a.coverage, 'warehouses').count === 1 && g(a.coverage, 'warehouses').of === 2 && g(a.coverage, 'warehouses').names.join() === 'Juba', 'admin home: a warehouse whose only manager is deactivated has nobody; closed warehouses are left out', g(a.coverage, 'warehouses'));
  ok(g(a.coverage, 'loading-points').names.join() === 'Brewery', 'admin home: loading points with no loader', g(a.coverage, 'loading-points'));
  ok(g(a.coverage, 'suppliers').names.join() === 'Brewery', 'admin home: suppliers outside every planner pair', g(a.coverage, 'suppliers'));
  ok(g(a.coverage, 'roles').names.join() === 'truck_planner' && g(a.coverage, 'roles').of === ADMIN_KEY_ROLES.length, 'admin home: key roles with nobody', g(a.coverage, 'roles'));
  ok(g(a.master, 'trucks').names.join() === 'KBA 2' && g(a.master, 'trucks').of === 2 && g(a.master, 'products').count === 1 && g(a.master, 'drivers').names.join() === 'Moses', 'admin home: trucks without a driver, products without a price, drivers without the app', a.master);
  const open = adminToday({ now, users: [U('kab', ['planner'])], warehouses: [], suppliers: [{ id: 's9', name: 'Any' }] as never, trucks: [], drivers: [], products: [], priceList: [] });
  ok(g(open.coverage, 'suppliers').count === 0, 'admin home: a planner with no pair limit covers every supplier', open.coverage);
}
{
  const cases: [string, string, string, string][] = [
    ['POST', '/v1/pos/po-mxao1arg9db92af3/send', 'pos', 'Order sent to the supplier'],
    ['PATCH', '/v1/masterdata/trucks/t-123', 'masterdata', 'Truck updated'],
    ['POST', '/v1/masterdata/products', 'masterdata', 'Product added'],
    ['POST', '/v1/users/u-9/secret', 'users', 'Password or PIN changed'],
    ['POST', '/v1/legs/l-1/acknowledgement', 'shipments', 'Delivery acknowledged'],
    ['POST', '/v1/finance/payments/p-1/approve', 'finance', 'Payment approved'],
    ['POST', '/v1/something-new/x-1/do', 'quality-checks', 'Quality checks changed'],
  ];
  for (const [method, path, feature, want] of cases) ok(auditText({ method, path, feature }) === want, `audit in plain words: ${method} ${path} -> ${want}`, auditText({ method, path, feature }));
  ok(cases.every(([method, path, feature]) => !/\/|\d/.test(auditText({ method, path, feature }))), 'audit in plain words: never a path or an id');
}
// ---- BUG-24: the 1st of a month, 08:00 UTC, before the first sale ----
{
  setClock(first); api.demo.reset(); await api.ready(); await as('u-daniel');
  const t1 = (await api.dashboards.get(['director-today'])).results['director-today']!.data as TD;
  const day = (ms: number) => new RealDate(ms).toISOString().slice(0, 10);
  ok(t1.mtd && t1.period.from.slice(0, 10) === day(first) && t1.sales.value === 0 && (t1.sales.prev ?? -1) >= 0, 'the 1st: month to date is 0 (a real zero, the month has just begun), with the same day of last month beside it', [t1.sales.value, t1.sales.prev]);
  ok(t1.profit.value === null && t1.profit.margin === null, 'the 1st: no sales yet, so profit and margin show "-" (no margin of nothing)', t1.profit);
  ok(t1.daily.length >= 90 && t1.daily.at(-1)!.day === day(first - 864e5), 'the 1st: the daily series keeps 90 days and ends yesterday', [t1.daily.length, t1.daily.at(-1)?.day]);
  setClock(mid); api.demo.reset(); await api.ready();
}
console.log(fails ? `\n${fails} dashboard check(s) FAILED` : '\nall dashboard checks passed');
if (fails) process.exitCode = 1;
