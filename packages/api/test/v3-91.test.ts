// V3-91: the user's decisions on the role reports (28 Dec 2026). "Repay by" on bank credit (the report uses it; credits
// recorded without one fall back to 90 days, marked estimated); the Purchase planner plan year runs January to December and
// agrees with Period plans and Plan vs actual; the purchase planner sees profit by brand in that report, nothing more.
// Run after v3-89.test.ts (it imports this file), or alone: tsx packages/api/test/v3-91.test.ts
import * as RR from '../src/role-reports';
import * as M from '../src/money';
import type { Role, SupplierEntry } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)?.slice(0, 600)); } else console.log('ok  ', m); };
const rejects = async (p: Promise<unknown>, re: RegExp, m: string) => { try { await p; ok(false, m, 'did not throw'); } catch (e) { ok(re.test((e as Error).message), m, (e as Error).message); } };

// ---- RB-1: Repay by is asked for with bank credit ------------------------------------------------------------------------
ok(/repaid by/.test(M.repayByError('', '2026-12-28')!) && /YYYY-MM-DD/.test(M.repayByError('2027-02-30', '2026-12-28')!) && /YYYY-MM-DD/.test(M.repayByError('31/03/2027')!)
  && /before the payment date/.test(M.repayByError('2026-12-27', '2026-12-28')!) && M.repayByError('2026-12-28', '2026-12-28') === null && M.repayByError('2027-03-31') === null, 'RB-1 repayByError: needed, a real date, not before the payment');
const usd1 = (x: number) => x, po = { proforma: 1000, open: 1000 };
ok(/repaid by/.test(M.supplierEntryError({ kind: 'advance', amount: 0, bankCredit: 100, bank: 'KCB' }, po, 0, usd1)!), 'RB-1 bank credit without Repay by is refused');
ok(/before the payment date/.test(M.supplierEntryError({ kind: 'advance', amount: 0, bankCredit: 100, bank: 'KCB', repayBy: '2026-12-01', date: '2026-12-28' }, po, 0, usd1)!), 'RB-1 Repay by before the payment date is refused');
ok(M.supplierEntryError({ kind: 'advance', amount: 0, bankCredit: 100, bank: 'KCB', repayBy: '2027-03-31', date: '2026-12-28' }, po, 0, usd1) === null && M.supplierEntryError({ kind: 'advance', amount: 100 }, po, 0, usd1) === null, 'RB-1 with Repay by it passes; a payment without bank credit needs none');

// ---- RB-4: the report's bank credit uses Repay by; old ones take 90 days and say estimated ------------------------------
const E = (id: string, kind: string, amountUsd: number, date: string, extra: Partial<RR.MoneyEntry> = {}): RR.MoneyEntry => ({ id, kind, status: 'Recorded', supplierId: 'kbl', poId: id, amountUsd, date, ...extra });
const bank = RR.bankCredit([
  E('a', 'bank-credit', 1000, '2026-12-01', { repayBy: '2027-01-05' }), // due in 8 days
  E('b', 'bank-credit', 500, '2026-12-20', { repayBy: '2026-12-27' }), // overdue by one day
  E('c', 'bank-credit', 700, '2026-10-15'), // no Repay by: 13 Jan 2027 estimated, due in 16 days
  E('d', 'bank-credit', 200, '2026-12-27', { repayBy: '2027-06-30' }),
], '2026-12-28');
const row = (id: string) => bank.rows.find((r) => r.id === id)!;
ok(row('a').due === '2027-01-05' && !row('a').estimated && row('a').state === 'soon' && row('b').state === 'overdue' && !row('b').estimated, 'RB-4 due = Repay by: soon and overdue from it', bank.rows);
ok(row('c').due === '2027-01-13' && row('c').estimated && row('c').state === 'later' && row('d').state === 'later', 'RB-4 no Repay by: credit date + 90 days, estimated', row('c'));
ok(bank.outstanding === 2400 && bank.dueSoon === 1000 && bank.overdue === 500 && bank.rows[0].id === 'b', 'RB-4 tiles from Repay by, list by repay day', bank);

// ---- PY-1: plan year January to December ---------------------------------------------------------------------------------
ok(RR.PLAN_YEAR_START === 1 && RR.planYearOf('2026-01-01').key === '2026' && RR.planYearOf('2025-12-31').key === '2025' && RR.planYearOf('2027-07-01').months[6] === '2027-07', 'PY-1 calendar year, named by its year');
ok(RR.planDueMonths(RR.planYearOf('2026-03-10'), '2026-03-10').join() === '2026-01,2026-02,2026-03' && RR.planDueMonths(RR.planYearOf('2027-01-01'), '2026-12-28').length === 0, 'PY-1 plan due: months of that year up to and including this month');

// ---- the demo, scoped by role ----------------------------------------------------------------------------------------------
const api = await import('../src/index');
const D = await import('../src/dashboards');
const MDB = await import('../src/mock/db');
const as = async (id: string) => { await api.auth.login(id, ''); api.entities.setActive(null); };
api.demo.reset(); await api.ready();
const mdb = MDB.db;
await as('u-daniel');
const today = new Date().toISOString().slice(0, 10), y = +today.slice(0, 4);
const plannerOf = async (f = {}) => (await api.dashboards.get(['role-planner'], f)).results['role-planner']!.data as D.RolePlanner;

// PY-1 agrees with Period plans and Plan vs actual (the same calendar year)
const dp = await plannerOf();
ok(dp.year.key === String(y) && dp.year.from === `${y}-01-01` && dp.years.map((x) => x.key).join() === `${y + 1},${y},${y - 1}` && dp.years.find((x) => x.current)?.key === String(y), 'PY-1 demo: this year by default; the picker has next, this and last year', { year: dp.year, years: dp.years });
const yearPlans = (mdb.periodPlans ?? []).filter((p) => p.status === 'Active' && p.from >= `${y}-01-01` && p.to <= `${y}-12-31`);
const planCases = yearPlans.reduce((a, p) => a + p.lines.reduce((b, l) => b + l.cases, 0), 0);
const pva = await api.reports.plannedVsActual({ from: `${y}-01-01`, to: `${y}-12-31` });
ok(planCases > 0 && Math.abs(dp.tiles.plannedCases - planCases) <= yearPlans.length && Math.abs(dp.tiles.plannedCases - pva.measures.planned) <= 1, 'PY-1 demo: planned cases = the period plans of the year = Plan vs actual for January to December', { report: dp.tiles.plannedCases, plans: planCases, pva: pva.measures.planned });
const pvaMonths = Object.fromEntries(pva.months.map((m) => [m.month, m.planned]));
ok(dp.months.length === 12 && dp.months[0].key === `${y}-01` && dp.months.every((m) => Math.abs(m.plannedCases - (pvaMonths[m.key] ?? 0)) <= 1), 'PY-1 demo: planned by month = Plan vs actual by month', dp.months.map((m) => [m.key, m.plannedCases, pvaMonths[m.key]]));
const thisMonth = today.slice(0, 7);
ok(dp.tiles.dueCases === Math.round(dp.months.filter((m) => m.key <= thisMonth).reduce((a, m) => a + m.plannedCases, 0)), 'PY-1 demo: plan due = plan of the months up to and including this month', dp.tiles);
const next = await plannerOf({ from: `${y + 1}-01-01` });
ok(next.year.key === String(y + 1) && next.tiles.dueCases === 0, 'PY-1 demo: next year: nothing due yet', next.tiles);

// RB-1 / RB-3 in the demo: record with Repay by, change it, audited
const base = mdb.pos.find((x) => x.entityId === 'e-btw' && x.currency === 'USD' && x.status === 'Issued' && !x.revisionOf && !x.supersededById && !(mdb.supplierEntries ?? []).some((e) => e.poId === x.id))!;
await api.supplierMoney.record(base.id, { kind: 'proforma', amount: 2000, reference: 'PF-91' });
await rejects(api.supplierMoney.record(base.id, { kind: 'advance', amount: 500, bankCredit: 1500, bank: 'Equity Bank' }), /repaid by/, 'RB-1 demo: Repay by is asked for');
const repay = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
await api.supplierMoney.record(base.id, { kind: 'advance', amount: 500, bankCredit: 1500, bank: 'Equity Bank', repayBy: repay, reference: 'LC-91' });
let bc = (await api.supplierMoney.forPo(base.id)).entries.find((e) => e.kind === 'bank-credit')!;
ok(bc.repayBy === repay, 'RB-1 demo: the bank credit keeps Repay by', bc);
await rejects(api.supplierMoney.setRepayBy(bc.id, '2000-01-01'), /before the payment date/, 'RB-3 demo: not before the payment date');
const later = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
await api.supplierMoney.setRepayBy(bc.id, later);
bc = (await api.supplierMoney.forPo(base.id)).entries.find((e) => e.kind === 'bank-credit')!;
const audit = (mdb.audit ?? []).filter((a) => a.path === `/supplier-entries/${bc.id}/repay-by`);
ok(bc.repayBy === later && audit.length === 1 && audit[0].before?.repayBy === repay && audit[0].after?.repayBy === later, 'RB-3 demo: changed and audited with before and after', audit);
const adv = (await api.supplierMoney.forPo(base.id)).entries.find((e) => e.kind === 'advance')!;
await rejects(api.supplierMoney.setRepayBy(adv.id, later), /not found/i, 'RB-3 demo: only a bank credit has Repay by');
// an old credit (recorded before Repay by) on another order
const old = mdb.pos.find((x) => x.id !== base.id && x.entityId === 'e-btw' && x.currency === 'USD' && x.status === 'Issued' && !x.revisionOf && !(mdb.supplierEntries ?? []).some((e) => e.poId === x.id))!;
const oldDate = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
mdb.supplierEntries!.push({ id: 'se-old-91', entityId: old.entityId, supplierId: old.supplierId, poId: old.id, poRef: old.ref, kind: 'bank-credit', amount: 800, currency: 'USD', fxRate: 1, amountUsd: 800, date: oldDate, bank: 'KCB', status: 'Recorded', byUserId: 'u-daniel', at: `${oldDate}T09:00:00Z` } as SupplierEntry);
const dp2 = await plannerOf();
const r1 = dp2.bank.rows.find((r) => r.id === bc.id), r2 = dp2.bank.rows.find((r) => r.id === 'se-old-91');
ok(r1?.due === later && r1.estimated === false && r2?.estimated === true && r2.due === new Date(Date.parse(`${oldDate}T00:00:00Z`) + 90 * 864e5).toISOString().slice(0, 10), 'RB-4 demo: the report uses Repay by; the old credit is estimated at 90 days', { r1, r2 });

// BP-1: the purchase planner sees profit by brand; a loader has no planner report; trip costs stay hidden
await as('u-kabonge');
const pr = await api.dashboards.get(['role-planner']);
const pp = pr.results['role-planner']!.data as D.RolePlanner;
ok(pp.profit !== null && pp.profit.brands.length > 0 && pp.profit.most.length > 0 && pp.profit.where.brands.length > 0, 'BP-1 demo · planner: most and least profit, where the top brands sell, all brands', { n: pp.profit?.brands.length });
ok(pp.profit!.brands.every((b) => b.margin === null || (b.margin > -10 && b.margin < 1)) && pp.profit!.brands.some((b) => b.cost > 0), 'BP-1 demo · planner: margins from the landed cost', pp.profit!.brands.slice(0, 3));
ok(JSON.stringify(pp.profit!.brands) === JSON.stringify(dp2.profit?.brands), 'BP-1 demo · planner: the same brand profit as the directors', { planner: pp.profit!.brands.slice(0, 2), dir: dp2.profit?.brands.slice(0, 2) });
ok(!/"(costs|payments|agreedTransport|fees)"/.test(JSON.stringify(pr.results)), 'BP-1 demo · planner: no trip costs in the report');
const other = await api.dashboards.get(['mgmt-today', 'role-loader'].filter((k) => D.canSeeDash({ roles: ['planner'] as Role[] }, k as never)) as never);
ok(!/"(costs|payments|agreedTransport)":\s*\[\s*\{/.test(JSON.stringify(other.results)), 'BP-1 demo · planner: other reports still carry no trip costs');
const sales = D.canSeeDash({ roles: ['planner'] as Role[] }, 'sales-summary' as never);
ok(!sales, 'BP-1 demo · planner: sales reports stay closed');
await as('u-joel');
let refused = false; try { await api.dashboards.get(['role-planner']); } catch { refused = true; }
ok(refused, 'BP-1 demo · loader: no purchase planner report, so no brand profit');
await rejects(api.supplierMoney.setRepayBy(bc.id, later), /not found|recorded by|changed by/i, 'RB-3 demo · loader: cannot change Repay by');

if (fails) { console.log(`\n${fails} failed`); process.exit(1); } else console.log('\nall ok');
