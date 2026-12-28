// V3-89: the role reports in Reports & analytics (purchase planner, loader, driver) on the server, scoped by role:
// a loader sees only their loading points and no prices; the planner sees profit by brand (V3-91) and no trip costs; drivers have no
// Reports & analytics (refused); the office picks a driver. Read only.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function roleReportsSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, plan: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken, tf: (await c.login('testfie')).accessToken, mawazi: (await c.login('+254702750019', '1234')).accessToken };
  const get = (q: string, token: string) => c.req('GET', `/dashboards?${q}`, { token });
  const year = `from=2000-01-01&to=${new Date(Date.now() + 864e5).toISOString().slice(0, 10)}`;

  section('V3-89 · purchase planner: directors and the planner; profit by brand for both (V3-91); no trip costs');
  let r = await get('keys=role-planner', T.dir);
  const dp = r.body.results?.['role-planner']?.data;
  ok(r.status === 200 && dp && dp.year.months.length === 12 && dp.year.months[0].endsWith('-01') && typeof dp.tiles.plannedCases === 'number' && Array.isArray(dp.bank.rows) && Array.isArray(dp.cover), 'director: the plan year (January to December, V3-91), tiles, bank credit, stock cover', dp && { year: dp.year, tiles: dp.tiles });
  r = await get('keys=role-planner', T.plan);
  const pp = r.body.results?.['role-planner']?.data;
  ok(r.status === 200 && pp && (dp.profit === null) === (pp.profit === null), 'planner: the report, with profit by brand when the directors have it (V3-91)', pp && { profit: pp.profit?.brands?.length, dir: dp?.profit?.brands?.length });
  ok(!/"(costs|payments|agreedTransport|fees)"/.test(JSON.stringify(r.body.results)), 'planner: no trip costs in the report');
  expectStatus(await get('keys=role-planner', T.joel), 403, 'loader: no purchase planner report');
  expectStatus(await get('keys=role-planner', T.tf), 403, 'transport manager: no purchase planner report');

  section('V3-89 · loader: own loading points, no prices; directors and the planner see every point');
  r = await get(`keys=role-loader&${year}`, T.dir);
  const dl = r.body.results?.['role-loader']?.data;
  ok(r.status === 200 && dl && typeof dl.tiles.loadings === 'number', 'director: the loader report', dl?.tiles);
  r = await get(`keys=role-loader&${year}`, T.joel);
  const jl = r.body.results?.['role-loader']?.data;
  const me = (await c.req('GET', '/me', { token: T.joel })).body;
  ok(r.status === 200 && jl && jl.byPoint.every((p: any) => (me.loadingPointIds ?? []).includes(p.id)), 'Joel: only his own loading points', { lps: me.loadingPointIds, got: jl?.byPoint.map((p: any) => p.id) });
  ok(jl && dl && jl.tiles.loadings <= dl.tiles.loadings, 'Joel: no more loadings than the directors see', [jl?.tiles.loadings, dl?.tiles.loadings]);
  ok(!/"(value|price|agreedTransport|usd|amount)":\s*\d/.test(JSON.stringify(r.body.results)), 'Joel: no prices in the report');
  r = await get(`keys=role-loader&${year}`, T.plan);
  ok(r.status === 200, 'planner: the loader report');

  section('V3-89 · driver: the office picks a driver; drivers have no Reports & analytics');
  r = await get(`keys=role-driver&${year}`, T.tf);
  const td = r.body.results?.['role-driver']?.data;
  ok(r.status === 200 && td && Array.isArray(td.drivers) && (td.drivers.length === 0 || td.driverId === td.drivers[0].id), 'transport manager: the driver report with the picker', td && { n: td.drivers.length, pick: td.driverId });
  if (td?.drivers.length > 1) {
    const other = td.drivers[1].id;
    const r2 = await get(`keys=role-driver&${year}&driverId=${other}`, T.tf);
    const d2 = r2.body.results['role-driver'].data;
    ok(d2.driverId === other && d2.tiles.trips === td.drivers[1].trips, 'transport manager: picking a driver shows that driver only', d2.tiles);
  }
  ok(!/"(value|price|usd|amount)":\s*\d/.test(JSON.stringify(r.body.results)), 'driver report: no prices');
  expectStatus(await get(`keys=role-driver&${year}`, T.mawazi), 403, 'a driver: no Reports & analytics (refused)');
  expectStatus(await get(`keys=role-driver&${year}`, T.joel), 403, 'loader: no driver report');
  expectStatus(await get(`keys=role-driver&${year}`, T.plan), 403, 'planner: no driver report');
}
