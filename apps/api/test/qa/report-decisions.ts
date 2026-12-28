// V3-91: the user's decisions on the role reports (28 Dec 2026), on the server. "Repay by" on bank credit (required, kept,
// changed by whoever records payments, audited) and the Purchase planner report's bank credit from it (old credits: 90 days,
// estimated); the plan year January to December; the purchase planner sees profit by brand, a loader does not, and the
// planner still gets no trip costs. Booted with approvals on (a PO waits for a director), like server-rules.
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

export async function reportDecisionsSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, plan: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body, headers: { 'x-entity-id': 'e-btw' } });
  const newPo = async (title: string) => {
    const r = await req('POST', '/pos', T.plan, { entityId: 'e-btw', supplierId: 's-kbl', title, lines: [{ truckNo: 1, productId: 'p-a300', qty: 1500, price: 999, routeId: 'r-nbo-kgl', deliveredToId: 'rc-asie' }] });
    if (r.status !== 201) throw new Error(`PO ${title}: ${r.status} ${JSON.stringify(r.body)}`);
    if (r.body.status === 'Awaiting approval') expectStatus(await req('POST', `/pos/${r.body.id}/decision`, T.dir, { action: 'approved', signature: SIG }), 200, `${title} approved`);
    return r.body;
  };
  const rec = (poId: string, body: object, token = T.dir) => req('POST', `/pos/${poId}/supplier-money`, token, body);
  const planner = async (token: string, q = '') => (await c.req('GET', `/dashboards?keys=role-planner${q}`, { token })).body.results?.['role-planner']?.data;

  section('V3-91 · Repay by on bank credit: asked for, kept, changed by whoever records payments, audited');
  const po = await newPo('QA repay by');
  await rec(po.id, { kind: 'proforma', amount: 400000 });
  let r = await rec(po.id, { kind: 'advance', amount: 100000, bankCredit: 300000, bank: 'Equity Bank' });
  ok(r.status === 422 && /repaid by/.test(r.body.title), 'bank credit without Repay by is refused', r.body);
  r = await rec(po.id, { kind: 'advance', amount: 100000, bankCredit: 300000, bank: 'Equity Bank', repayBy: day(-5) });
  ok(r.status === 422 && /before the payment date/.test(r.body.title), 'Repay by before the payment date is refused', r.body);
  r = await rec(po.id, { kind: 'advance', amount: 100000, bankCredit: 300000, bank: 'Equity Bank', repayBy: day(10) });
  const bc = (r.body as any[]).find((e) => e.kind === 'bank-credit');
  ok(r.status === 200 && bc?.repayBy === day(10), 'saved with the bank credit', r.body);
  const m = (await req('GET', `/pos/${po.id}/supplier-money`, T.dir)).body;
  ok(m.entries.find((e: any) => e.id === bc.id)?.repayBy === day(10), 'the PO shows it', m.entries);
  ok((await env.sql`select repay_by from supplier_entries where id = ${bc.id}`)[0].repay_by === day(10), 'stored in supplier_entries.repay_by (migration 0040)');
  r = await req('PATCH', `/supplier-entries/${bc.id}/repay-by`, T.plan, { repayBy: day(40) });
  ok(r.status === 200 && r.body.repayBy === day(40), 'the planner of this supplier changes it', r.body);
  const a = await waitFor(async () => (await env.sql`select before, after, summary from audit_log where path = ${`/v1/supplier-entries/${bc.id}/repay-by`} or path = ${`/supplier-entries/${bc.id}/repay-by`} order by id desc limit 1`)[0]);
  ok(a && a.before?.repayBy === day(10) && a.after?.repayBy === day(40) && /repay by/.test(a.summary), 'audited with before and after', a);
  expectStatus(await req('PATCH', `/supplier-entries/${bc.id}/repay-by`, T.dir, { repayBy: 'soon' }), 422, 'not a date is refused');
  expectStatus(await req('PATCH', `/supplier-entries/${bc.id}/repay-by`, T.joel, { repayBy: day(50) }), [403, 404], 'a loader cannot change it');
  const adv = m.entries.find((e: any) => e.kind === 'advance');
  expectStatus(await req('PATCH', `/supplier-entries/${adv.id}/repay-by`, T.dir, { repayBy: day(50) }), 404, 'only a bank credit has Repay by');

  section('V3-91 · the planner report uses Repay by; credits without one: 90 days, estimated');
  const po2 = await newPo('QA old bank credit');
  const old = day(-30);
  await env.sql`insert into supplier_entries (id, entity_id, supplier_id, po_id, po_ref, kind, amount, currency, fx_rate, amount_usd, date, status, by_user_id, bank)
    values ('se-qa-old-91', 'e-btw', 's-kbl', ${po2.id}, ${po2.ref}, 'bank-credit', 800, 'USD', 1, 800, ${old}, 'Recorded', 'u-daniel', 'KCB')`;
  let dp = await planner(T.dir);
  const r1 = dp?.bank.rows.find((x: any) => x.id === bc.id), r2 = dp?.bank.rows.find((x: any) => x.id === 'se-qa-old-91');
  ok(r1?.due === day(40) && r1.estimated === false, 'a credit with Repay by: due that day', r1);
  ok(r2?.estimated === true && r2.due === new Date(Date.parse(`${old}T00:00:00Z`) + 90 * 864e5).toISOString().slice(0, 10), 'a credit without: credit date + 90 days, estimated', r2);

  section('V3-91 · plan year January to December');
  const y = new Date().getUTCFullYear();
  ok(dp && dp.year.key === String(y) && dp.year.months[0] === `${y}-01` && dp.year.months[11] === `${y}-12` && dp.years.map((x: any) => x.key).join() === `${y + 1},${y},${y - 1}`, 'this calendar year; the picker has next, this and last year', dp && { year: dp.year, years: dp.years });
  dp = await planner(T.dir, `&from=${y + 1}-01-01`);
  ok(dp?.year.key === String(y + 1) && dp.tiles.dueCases === 0, 'next year: nothing due yet', dp?.tiles);

  section('V3-91 · the purchase planner sees profit by brand; a loader does not; trip costs stay hidden');
  const dd = await planner(T.dir);
  const pr = await c.req('GET', '/dashboards?keys=role-planner', { token: T.plan });
  const pp = pr.body.results?.['role-planner']?.data;
  ok(dd?.profit?.brands.length > 0, 'directors: profit by brand (the seed has sales)', dd?.profit);
  ok(pr.status === 200 && pp && (dd.profit === null ? pp.profit === null : pp.profit !== null && pp.profit.brands.length === dd.profit.brands.length), 'planner: profit by brand, as the directors see it', { planner: pp?.profit?.brands.length, dir: dd?.profit?.brands.length });
  ok(!/"(costs|payments|agreedTransport|fees)"/.test(JSON.stringify(pr.body.results)), 'planner: no trip costs in the report');
  const trips = await c.req('GET', '/finance/trips', { token: T.plan });
  ok(trips.status === 403 || (Array.isArray(trips.body) && trips.body.length === 0), 'planner: trip costs stay closed', trips.status);
  expectStatus(await c.req('GET', '/dashboards?keys=sales-summary', { token: T.plan }), 403, 'planner: sales reports stay closed');
  expectStatus(await c.req('GET', '/dashboards?keys=role-planner', { token: T.joel }), 403, 'loader: no purchase planner report, so no brand profit');
}
