// V3-23 on a real API. Run: cd apps/api && node -r @swc-node/register test/po-steps.e2e.ts   (needs `docker compose up -d db`)
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } else console.log('ok  ', m); };
(async () => {
  const e = await boot('btw_posteps', 3198); const { req } = client(e.base) as any;
  const T: Record<string, any> = {}; for (const u of ['daniel', 'michael', 'kabonge', 'joel', 'testfie', 'yonas']) T[u] = { token: (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken, headers: { 'x-entity-id': 'e-btw' } };
  const today = new Date().toISOString().slice(0, 10);
  const mk = async () => (await req('POST', '/pos', { ...T.kabonge, body: { entityId: 'e-btw', supplierId: 's-kbl', title: 'Steps', lines: [1, 2].map((truckNo) => ({ truckNo, productId: 'p-a300', qty: 1000, price: 10, deliveredToId: 'rc-asie', routeId: 'r-nbo-kgl' })) } })).body;
  const lds = async (id: string) => ((await req('GET', '/loadings?loadingPointId=s-kbl', { token: T.joel.token })).body as any[]).filter((l) => l.poId === id).sort((a, b) => a.truckNo - b.truckNo);
  // BUG-22: a truck still on a trip is refused (V3-47), so each load takes a truck that is free now
  const trucks = (await req('GET', '/ref', T.michael)).body.trucks as any[];
  const freeTruck = async () => { const busy = new Set(((await req('GET', '/trucks/busy', { token: T.joel.token })).body as any[]).map((x) => x.truckId)); return trucks.find((x) => !busy.has(x.id) && x.active !== false && !x.minCases && !x.maxCases); };
  const load = async (l: any) => req('POST', `/loadings/${l.id}/confirm`, { token: T.joel.token, body: { truckId: (await freeTruck())?.id, driverId: 'd3', loadedQty: {}, documents: [] } });
  const money = (id: string, kind: string, amount: number, o: any = {}, w = T.kabonge) => req('POST', `/pos/${id}/supplier-money`, { ...w, body: { kind, amount, ...o } });
  const steps = async (id: string, w = T.kabonge) => (await req('GET', `/pos/${id}/steps`, w)).body;
  const a = await mk(); let s = await steps(a.id); ok(s.applies && s.steps[0].state === 'now' && /not recorded/.test(s.block), 'a new order follows the steps and may not load', s);
  let l = await lds(a.id); ok(l.length === 2 && l.every((x) => /pro-forma is not recorded/.test(x.blocked)) && !/\d/.test(l[0].blocked), 'the loader reads why, without amounts', l);
  let r = await load(l[0]); ok(r.status === 409 && /cannot be loaded yet/.test(r.body.title), 'unpaid: refused', r.body);
  const gv = (await req('GET', '/field/giver', { token: T.joel.token })).body; ok(gv.toLoad.some((x: any) => x.poId === a.id && x.blocked), 'the phone list says so too');
  for (const u of ['joel', 'testfie', 'yonas']) ok((await req('POST', `/pos/${a.id}/confirm`, { ...T[u], body: { date: today } })).status >= 403, `${u} cannot confirm for the supplier`);
  ok((await req('POST', `/pos/${a.id}/confirm`, { ...T.kabonge, body: { date: '2099-01-01' } })).status === 422, 'not a day in the future');
  r = await req('POST', `/pos/${a.id}/confirm`, { ...T.kabonge, body: { date: today, changes: 'Price of A300 up' } }); ok(r.status === 200 && r.body.confirmed.changes === 'Price of A300 up' && r.body.steps.find((x: any) => x.key === 'confirmed').state === 'done', 'the planner records the confirmation', r.body);
  await money(a.id, 'proforma', 20000); await money(a.id, 'advance', 8000); l = await lds(a.id); ok(/not fully paid/.test(l[0].blocked) && (await load(l[0])).status === 409, 'part paid, less than a truck\'s share: refused'); // V3-62: a truck's share is 10,000
  await money(a.id, 'advance', 12000); l = await lds(a.id); ok(!l[0].blocked, 'fully paid: no block'); r = await load(l[0]); ok(r.status === 201, 'and it loads', r.body);
  s = await steps(a.id); ok(s.steps.at(-1).detail === '1 of 2 trucks' && s.steps.find((x: any) => x.key === 'paid').state === 'done', 'steps follow', s.steps);
  // an update makes a revision; the base order still decides
  const b = await mk(); const pl = (await req('GET', `/pos/${b.id}`, T.kabonge)).body.plan.lines; const u1 = (await req('PUT', `/pos/${b.id}`, { ...T.kabonge, body: { title: 'Steps', lines: pl.map((x: any) => ({ ...x, qty: 900 })), reason: 'Supplier has less' } })).body;
  ok((await steps(u1.id)).steps.some((x: any) => x.key === 'revised' && x.state === 'done'), 'a revised order shows Revised'); l = await lds(u1.id); ok(l.length === 2 && l[0].blocked && (await load(l[0])).status === 409, 'a revision does not get around the payment', l);
  for (const u of ['kabonge', 'joel']) ok((await req('POST', `/pos/${u1.id}/load-early`, { ...T[u], body: { reason: 'Truck is waiting' } })).status >= 403, `${u} cannot allow it early`);
  ok((await req('POST', `/pos/${u1.id}/load-early`, { ...T.michael, body: { reason: '' } })).status === 422, 'a reason is needed');
  r = await req('POST', `/pos/${u1.id}/load-early`, { ...T.michael, body: { reason: 'Supplier agreed on the phone' } }); ok(r.status === 200 && r.body.override.reason && !r.body.block, 'a director allows it', r.body);
  ok((await req('GET', '/audit?pageSize=50', T.daniel)).body.rows.some((x: any) => /before payment/.test(x.summary ?? '')), 'it is in the audit log'); r = await load((await lds(u1.id))[0]); ok(r.status === 201, 'and it loads', r.body);
  // an order from before
  const c0 = await mk(); await e.sql`update pos set steps = false where id = ${c0.id}`; r = await load((await lds(c0.id))[0]); ok(!(await steps(c0.id)).applies && r.status === 201, 'an order made before the steps loads as before', r.body);
  // waiting for a director's approval does not count as paid
  const d = await mk(); await req('PUT', '/settings/money', { ...T.daniel, body: { advanceApproval: true } }); await money(d.id, 'proforma', 100); const adv = (await money(d.id, 'advance', 100)).body[0]; l = await lds(d.id); ok(/waiting for a director/.test(l[0].blocked), 'a payment waiting for approval is not paid', l[0]);
  await req('POST', `/supplier-entries/${adv.id}/decision`, { ...T.daniel, body: { approve: true } }); ok(!(await lds(d.id))[0].blocked, 'approved: it may load');
  // expected days
  const put = (rows: any, w = T.kabonge) => req('PUT', '/settings/expected-days', { ...w, body: { rows } });
  ok((await put([{ supplierId: 's-kbl', routeId: null, loadDays: 2, arriveDays: 10 }], T.joel)).status === 403 && (await put([{ supplierId: 'x', routeId: null, loadDays: 2, arriveDays: 1 }])).status === 422, 'expected days: not by a loader, not for an unknown supplier');
  ok((await put([{ supplierId: 's-kbl', routeId: null, loadDays: 2, arriveDays: 10 }])).status === 200, 'the planner sets them'); s = await steps(d.id); ok(s.expectedLoad === new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10) && s.expectedArrive === new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10), 'the order shows the dates', s);
  r = await load((await lds(d.id))[0]); const leg = r.body.legs[0]; ok(Math.abs((Date.parse(leg.plannedArrival) - Date.now()) / 864e5 - 10) < 0.3, 'a new trip is planned over those days', leg.plannedArrival);
  const al = async () => ((await req('GET', '/dashboards?keys=alerts', { token: T.daniel.token })).body.results); const f = await mk(); await e.sql`update pos set date = ${new Date(Date.now() - 1 * 864e5).toISOString().slice(0, 10)} where id = ${f.id}`;
  const has = async () => JSON.stringify(await al()).includes(`${f.ref} not loaded`); ok(!(await has()), 'no late alert before the day'); await e.sql`update pos set date = ${new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10)} where id = ${f.id}`; ok(await has(), 'a late alert after it');
  await e.stop(); console.log(fails ? `${fails} FAILED` : 'all order step checks passed'); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
