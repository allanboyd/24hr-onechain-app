// V3-92: the Transport manager and Warehouse manager reports on the server, scoped by role: the transport manager sees the
// transport report and the balances (equal to the Truck desk Costs tab's fee rows); a warehouse manager sees only their
// own warehouses, with no transport bills or trip costs; the stock figures equal the stock card; a loader is refused. Read only.
import { client, expectStatus, ok, section, type Env } from './harness';

const EAT = 3 * 3600_000;
const monthOf = (ms: number) => new Date(ms + EAT).toISOString().slice(0, 7);
const monthRange = (m: string) => { const [y, mo] = m.split('-').map(Number); return { from: Date.UTC(y, mo - 1, 1) - EAT, to: Date.UTC(y, mo, 1) - EAT }; };
const near = (a: number | null | undefined, b: number | null | undefined, e = 0.05) => a != null && b != null && Math.abs(a - b) <= e;

export async function managerReportsSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, tf: (await c.login('testfie')).accessToken, asie: (await c.login('asie')).accessToken, joel: (await c.login('joel')).accessToken, plan: (await c.login('kabonge')).accessToken };
  const get = (q: string, token: string) => c.req('GET', `/dashboards?${q}`, { token });
  const year = `from=2000-01-01&to=${new Date(Date.now() + 864e5).toISOString().slice(0, 10)}`;
  const owedOf = (rows: any[]) => Math.round(rows.reduce((a, f) => { const b = f.agreedUsd === null ? 0 : Math.max(0, Math.round((f.agreedUsd - (f.deductedUsd ?? 0) - f.paidUsd) * 100) / 100); return a + (b > 0.005 ? b : 0); }, 0) * 100) / 100;

  section('V3-92 · transport manager: the transport report and the balances (the Truck desk Costs tab)');
  let r = await get(`keys=role-transport&${year}`, T.tf);
  const tm = r.body.results?.['role-transport']?.data;
  ok(r.status === 200 && tm && typeof tm.tiles.trips === 'number' && Array.isArray(tm.months) && Array.isArray(tm.trips) && tm.trips.length === tm.tiles.trips, 'Testfie: tiles, trips by month, all trips', tm?.tiles);
  const fees = (await c.req('GET', '/finance/fees', { token: T.tf })).body as any[];
  ok(tm?.balances && near(tm.balances.owed, owedOf(fees), 0.011), 'Testfie: owed to truck suppliers = the fee rows of the Truck desk Costs tab', [tm?.balances?.owed, owedOf(fees)]);
  ok(tm?.balances && near(tm.balances.unpaid.reduce((a: number, x: any) => a + x.owing, 0), tm.balances.owed, 0.1), 'Testfie: unpaid fees add up to what is owed');
  r = await get(`keys=role-transport&${year}`, T.dir);
  ok(r.status === 200 && r.body.results?.['role-transport']?.data?.balances, 'director: the transport report with balances');
  expectStatus(await get(`keys=role-transport&${year}`, T.asie), 403, 'warehouse manager: no transport report');
  expectStatus(await get(`keys=role-transport&${year}`, T.plan), 403, 'planner: no transport report');

  section('V3-92 · warehouse manager: own warehouses only, no transport bills or trip costs');
  const me = (await c.req('GET', '/me', { token: T.asie })).body;
  r = await get(`keys=role-warehouse&${year}`, T.asie);
  const aw = r.body.results?.['role-warehouse']?.data;
  ok(r.status === 200 && aw && aw.warehouseId === null && aw.warehouses.length === me.warehouseIds.length && aw.warehouses.every((w: any) => me.warehouseIds.includes(w.id)), 'Asie: all her warehouses by default, picker of her own', { mine: me.warehouseIds, got: aw?.warehouseId, list: aw?.warehouses });
  ok(aw && aw.trips === false && aw.bills === null && aw.cash.kpis.transportPaid === null && !aw.cash.statement.some((x: any) => /transport/i.test(x.label)), 'Asie: no transport bills and no trip costs', aw?.cash?.statement);
  ok(!/"(fees|costs|payments|agreedTransport)"/.test(JSON.stringify(r.body.results)), 'Asie: no trip cost records in the report');
  const dirAll = (await get(`keys=role-warehouse&${year}`, T.dir)).body.results?.['role-warehouse']?.data;
  const notHers = (dirAll?.warehouses ?? []).map((w: any) => w.id).find((id: string) => !me.warehouseIds.includes(id));
  if (notHers) expectStatus(await get(`keys=role-warehouse&${year}&warehouseId=${notHers}`, T.asie), 403, 'Asie: another manager\'s warehouse is refused');
  // V3-95: All my warehouses = the sum of her warehouses, one by one (and never more than her warehouses)
  const each = [] as any[];
  for (const w of me.warehouseIds) { const x = await get(`keys=role-warehouse&${year}&warehouseId=${w}`, T.asie); ok(x.status === 200 && x.body.results?.['role-warehouse']?.data?.warehouseId === w, `Asie: her warehouse ${w} on its own`); each.push(x.body.results?.['role-warehouse']?.data); }
  const tot = (f: (d: any) => number | null | undefined) => Math.round(each.reduce((a, d) => a + (f(d) ?? 0), 0) * 100) / 100;
  const figs: [string, (d: any) => number | null | undefined][] = [
    ['cash received', (d) => d?.cash?.kpis?.received], ['still to collect', (d) => d?.cash?.kpis?.toCollect], ['warehouse expenses', (d) => d?.cash?.kpis?.warehouseBills], ['sent to the company', (d) => d?.cash?.sent],
    ['total sales', (d) => d?.sales?.total], ['cases sold', (d) => d?.sales?.cases], ['clients opening', (d) => d?.clients?.opening], ['clients closing', (d) => d?.clients?.closing],
    ['stock opening', (d) => d?.stock?.opening?.qty], ['stock closing', (d) => d?.stock?.closing?.qty], ['stock closing value', (d) => d?.stock?.closing?.value], ['owed by clients', (d) => d?.owed?.total],
  ];
  for (const [label, f] of figs) ok(aw && each.length && near(f(aw) ?? 0, tot(f), 0.05 * each.length), `Asie: All my warehouses ${label} = the sum of her warehouses`, { all: f(aw), sum: tot(f) });
  ok(aw && each.every((d) => d) && (aw.cash.inHand === null) === each.every((d) => d.cash.inHand === null) && (aw.cash.inHand === null || near(aw.cash.inHand, tot((d) => d.cash.inHand), 0.05 * each.length)), 'Asie: cash in hand = the sum of her warehouses', { all: aw?.cash?.inHand, each: each.map((d) => d?.cash?.inHand) });
  if (notHers && dirAll) { const one = (await get(`keys=role-warehouse&${year}&warehouseId=${notHers}`, T.dir)).body.results?.['role-warehouse']?.data; ok(one && aw && aw.sales.total <= dirAll.sales.total - one.sales.total + 0.05, 'Asie: All my warehouses leaves out the other warehouses', { all: aw?.sales?.total, company: dirAll?.sales?.total, other: one?.sales?.total }); }
  ok(dirAll && dirAll.trips === true && dirAll.warehouseId === null && dirAll.bills !== null, 'director: every warehouse, with transport bills', dirAll && { wh: dirAll.warehouseId, bills: dirAll.bills });
  expectStatus(await get(`keys=role-warehouse&${year}`, T.tf), 403, 'transport manager: no warehouse manager report');
  expectStatus(await get(`keys=role-warehouse&${year}`, T.joel), 403, 'loader: no warehouse manager report');
  expectStatus(await get(`keys=role-transport&${year}`, T.joel), 403, 'loader: no transport manager report');

  section('V3-92 · the stock figures equal the stock card');
  const month = monthOf(Date.now()); const mr = monthRange(month);
  const q = `from=${encodeURIComponent(new Date(mr.from).toISOString())}&to=${encodeURIComponent(new Date(Math.min(mr.to, Date.now() + 1)).toISOString())}`;
  for (const [who, token] of [['director', T.dir], ['Asie', T.asie]] as const) {
    const wh = who === 'Asie' ? me.warehouseIds[0] : dirAll?.warehouses?.[0]?.id;
    if (!wh) continue;
    const d = (await get(`keys=role-warehouse&${q}&warehouseId=${wh}`, token)).body.results?.['role-warehouse']?.data;
    const card = (await c.req('GET', `/warehouse/stock-card?warehouseId=${wh}&month=${month}`, { token })).body;
    const prof = (await c.req('GET', `/warehouse/profit?month=${month}`, { token })).body;
    const endQ = (card.lines ?? []).reduce((a: number, l: any) => a + l.end.qty, 0), begQ = (card.lines ?? []).reduce((a: number, l: any) => a + l.begin.qty, 0);
    const endV = (card.lines ?? []).reduce((a: number, l: any) => a + (l.end.value ?? 0), 0);
    ok(d?.stock && d.stock.opening.qty === begQ && d.stock.closing.qty === endQ && near(d.stock.closing.value, endV), `${who}: stock opening and closing = the stock card of ${month}`, { roll: d?.stock, card: { begQ, endQ, endV } });
    const pr = (prof.rows ?? []).find((x: any) => x.warehouseId === wh);
    ok(!pr || near(d?.profit?.find((p: any) => p.month === month)?.netProfit, pr.netProfit), `${who}: net profit of the month = the stock card profit`, { mine: d?.profit?.at(-1), card: pr?.netProfit });
  }
}
