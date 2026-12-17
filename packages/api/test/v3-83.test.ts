// V3-83 (human's answers, 17 Dec): a sale price under the suggested price is flagged; the loader's Home reads the
// loading point as the Truck desk does (one helper); the planner's Home counts what is really left to order on the plan.
import * as api from '../src/index';
import { belowSuggested } from '../src/rules';
import { loadingBoard, planLeftToOrder } from '../src/metrics';
import type { Loading, PurchaseOrder } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };

// ---- 1. below the suggested price ------------------------------------------------------------------------------------
ok(belowSuggested(16.12, 17.2), 'the director price 16.12 is under the suggested 17.20 (the Juba demo case)');
ok(!belowSuggested(17.2, 17.2) && !belowSuggested(17.199, 17.2) && !belowSuggested(18, 17.2), 'at or over the suggested price (to the cent): no warning');
ok(belowSuggested(17.19, 17.2), 'one cent under: warning');
ok(!belowSuggested(5, null) && !belowSuggested(5, undefined) && !belowSuggested(5, 0), 'no suggested price: never under');

// ---- 2. one reading of the loading point -----------------------------------------------------------------------------
{
  const now = Date.parse('2026-12-17T12:00:00Z');
  const L = (id: string, poId: string, status: 'Pending' | 'Loaded', extra: Partial<Loading> = {}) => ({ id, poId, status, truckId: '', ...extra }) as Loading;
  const pos = [{ id: 'p1', status: 'Issued' }, { id: 'p2', status: 'Issued', supersededById: 'p3' }, { id: 'p4', status: 'Issued' }] as PurchaseOrder[];
  const b = loadingBoard([L('a', 'p1', 'Pending'), L('b', 'p1', 'Pending'), L('c', 'p2', 'Pending'), L('d', 'p4', 'Pending', { blocked: 'pro-forma is not recorded' }),
    L('e', 'p1', 'Loaded', { loadedAt: '2026-12-17T08:00:00Z' }), L('f', 'p1', 'Loaded', { loadedAt: '2026-12-16T08:00:00Z' })], pos, now);
  ok(b.toLoad.map((x) => x.id).join() === 'a,b,d', 'to load: pending lines of live orders (a replaced revision drops out)', b.toLoad.map((x) => x.id));
  ok(b.ready.map((x) => x.id).join() === 'a,b' && b.notReady.map((x) => x.id).join() === 'd', 'ready needs no truck on the line; a line waiting for the pro-forma is not ready');
  ok(b.loadedToday.map((x) => x.id).join() === 'e', 'loaded today: since midnight only');
}
for (const [u, lp] of [['u-eric', 's-kbl'], ['u-joel', 's-kbl'], ['u-moses', 's-ubl'], ['u-sbl-loader', 's-sbl']] as const) {
  await api.auth.login(u, '');
  const [loads, orders] = await Promise.all([api.loading.list(), api.pos.list().catch(() => null)]);
  const board = loadingBoard(loads, orders);
  // the Truck desk tile for the loader's point (Queues.svelte: loadingBoard of that point's loadings)
  const desk = loadingBoard(loads.filter((l) => l.loadingPointId === lp), orders);
  ok(board.toLoad.length === desk.toLoad.length && board.ready.length === desk.ready.length, `${u}: Home "Ready to load" ${board.ready.length} of ${board.toLoad.length} = Truck desk "Trucks to load" ${desk.toLoad.length}, ${desk.ready.length} ready`);
  // before V3-83 Home counted a line ready only with a truck on it; pending lines have no truck until Record loading
  const before = loads.filter((l) => l.status === 'Pending' && l.truckId).length;
  if (u === 'u-eric') ok(board.ready.length > 0 && before === 0, `Eric: Home now shows ${board.ready.length} ready to load (the old rule said 0, "No truck ready")`, { before });
  const d = await api.dashboards.get(['loading-list']);
  const rows = ((d.results['loading-list'] as any)?.data?.rows ?? []) as { status: string }[];
  ok(rows.filter((r) => r.status === 'To load').length === board.toLoad.length, `${u}: the Loading report lists the same ${board.toLoad.length} truck lines to load`, rows.map((r) => r.status));
}

// ---- 3. left to order on the plan ------------------------------------------------------------------------------------
{
  const l = (planned: number, ordered: number, planId: string | null = 'pp') => ({ planId, planned, ordered });
  const x = planLeftToOrder([l(1000, 0), l(1000, 400), l(500, 700), l(0, 0), l(0, 300, null)]);
  ok(x.lines === 2 && x.cases === 1600 && x.none === 1, 'lines short of plan (none or part ordered) and their cases; an over-ordered line does not make up for others', x);
}
await api.auth.login('u-kabonge', '');
{
  const pv = await api.reports.plannedVsActual({});
  const x = planLeftToOrder(pv.lines);
  const old = pv.lines.filter((r) => r.planned > 0 && r.ordered === 0).length;
  const short = pv.lines.filter((r) => r.planId && r.planned > r.ordered);
  ok(x.cases === Math.round(short.reduce((a, r) => a + r.planned - r.ordered, 0)) && x.lines === short.length, `planner Home: ${x.cases} cases not ordered on ${x.lines} lines (the old count said ${old} lines)`, { x, old });
}

console.log(fails ? `\n${fails} FAILED` : '\nall V3-83 checks passed');
process.exitCode = fails ? 1 : 0;
