// V3-80 (PB-2, 17 Dec): the truck follow-up officer (Testfie, truck_planner) records transport payments, one truck or
// several at once, in the companies she works in. Over the approval limit a payment still waits for a director, she
// cannot approve, and the other roles keep the rights they had. Supplier payments on purchase orders do not change.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function payOfficerSuite(env: Env) {
  const c = client(env.base);
  const login = async (who: string) => (await c.login(who)).accessToken;
  const T = { tf: await login('testfie'), dir: await login('daniel'), kab: await login('kabonge'), asie: await login('asie'), joel: await login('joel') };
  const req = (m: string, p: string, token: string, body?: unknown, headers?: Record<string, string>) => c.req(m, p, { token, body, headers });
  const today = new Date().toISOString().slice(0, 10);
  const threshold = 500;
  // USD trucks with a Transport line and an open balance, oldest first
  const owing = async () => ((await req('GET', '/finance/fees', T.dir)).body as any[])
    .filter((f) => f.providerId && f.balanceUsd > 1 && f.costs.some((k: any) => k.kind === 'Transport' && k.currency === 'USD'))
    .sort((a, b) => String(a.loadedAt).localeCompare(String(b.loadedAt)));
  const tcost = (f: any) => f.costs.find((k: any) => k.kind === 'Transport' && k.currency === 'USD');
  const one = (f: any, amount: number, reference: string) => ({ shipmentId: f.shipmentId, costId: tcost(f).id, amount, reference, kind: 'Payment', method: 'Bank transfer', paidOn: today, confirmUnusual: true });
  const many = (groups: any[], reference: string) => ({ reference, method: 'Bank transfer', paidOn: today, confirmUnusual: true, groups });
  const status = async (id: string) => (await env.sql`select status from trip_payments where id = ${id}`)[0]?.status;

  section('V3-80 · the truck follow-up officer pays one truck');
  let fees = await owing();
  ok(fees.length >= 4, 'seed: at least four USD trucks still owed', fees.length);
  const small = fees[0];
  let r = await req('POST', '/finance/payments', T.tf, one(small, 100, 'QA-V380-1'));
  ok(r.status === 201 && r.body.status === 'Paid' && r.body.amount === 100 && r.body.entityId === small.entityId, 'Testfie records USD 100: paid at once', r.body);
  ok(await status(r.body.id) === 'Paid', 'stored as paid');
  const big = fees.find((f) => f.shipmentId !== small.shipmentId && f.balanceUsd > threshold + 50);
  ok(!!big, 'seed: a truck owing more than the approval limit', fees.map((f) => f.balanceUsd));
  if (big) {
    r = await req('POST', '/finance/payments', T.tf, one(big, threshold + 50, 'QA-V380-2'));
    ok(r.status === 201 && r.body.status === 'Pending approval', `over USD ${threshold}: it waits for a director`, r.body);
    const pid = r.body.id;
    ok((await env.sql`select count(*)::int n from notifications where title = 'Payment needs approval' and body like '%QA-V380-2%'`)[0].n >= 1, 'the directors are told');
    expectStatus(await req('POST', `/finance/payments/${pid}/approve`, T.tf), 403, 'Testfie cannot approve it');
    ok(await status(pid) === 'Pending approval', 'still waiting');
    expectStatus(await req('POST', `/finance/payments/${pid}/approve`, T.dir), 200, 'a director approves it');
    ok(await status(pid) === 'Paid', 'then it counts as paid');
  }
  expectStatus(await req('POST', '/finance/payments', T.tf, one(small, small.balanceUsd + 1000, 'QA-V380-3')), 422, 'more than the balance is refused for her too');

  section('V3-80 · the truck follow-up officer pays several trucks at once');
  fees = await owing();
  const byProv = new Map<string, any[]>(); for (const f of fees) byProv.set(f.providerId, [...(byProv.get(f.providerId) ?? []), f]);
  const pair = [...byProv.values()].find((xs) => xs.length >= 2 && xs.some((x) => x.balanceUsd > threshold + 10));
  ok(!!pair, 'seed: a provider with two trucks owed, one over the limit');
  if (pair) {
    const hi = pair.find((x) => x.balanceUsd > threshold + 10), lo = pair.find((x) => x !== hi);
    const g = { providerId: hi.providerId, lines: [{ shipmentId: lo.shipmentId, amount: Math.min(50, lo.balanceUsd) }, { shipmentId: hi.shipmentId, amount: threshold + 10 }] };
    r = await req('POST', '/finance/payments/bulk', T.tf, many([g], 'QA-V380-BULK'), { 'idempotency-key': 'qa-v380-bulk' });
    ok(r.status === 200 && r.body.payments?.length === 2 && r.body.pending === 1, 'Testfie records two payments in one go, the one over the limit waits', r.body);
    const st = await env.sql`select shipment_id, status from trip_payments where reference = 'QA-V380-BULK'`;
    ok(st.find((x: any) => x.shipment_id === hi.shipmentId)?.status === 'Pending approval' && st.find((x: any) => x.shipment_id === lo.shipmentId)?.status === 'Paid', 'stored: small paid, big waiting', st);
  }

  section('V3-80 · other roles keep their old rights');
  fees = await owing();
  const f0 = fees[0];
  for (const [who, tk] of [['Kabonge (planner)', T.kab], ['Asie (warehouse manager)', T.asie], ['Joel (loader)', T.joel]] as const) {
    expectStatus(await req('POST', '/finance/payments', tk, one(f0, 1, 'QA-V380-X')), 403, `${who} cannot record a payment`);
    expectStatus(await req('POST', '/finance/payments/bulk', tk, many([{ providerId: f0.providerId, lines: [{ shipmentId: f0.shipmentId, amount: 1 }] }], 'QA-V380-X')), 403, `${who} cannot record payments in one go`);
  }
  r = await req('POST', '/finance/payments', T.dir, one(f0, 1, 'QA-V380-DIR'));
  ok(r.status === 201, 'a director still records a payment', r.body);
  // supplier payments on purchase orders are not part of this: Testfie still cannot record them
  const po = ((await req('GET', '/pos', T.tf)).body as any[])[0];
  ok(!!po, 'seed: a purchase order Testfie can see');
  if (po) expectStatus(await req('POST', `/pos/${po.id}/supplier-money`, T.tf, { kind: 'advance', amount: 10 }, { 'x-entity-id': po.entityId }), [403, 404], 'Testfie cannot record a supplier payment on a purchase order');

  section('V3-80 · no payment in another company');
  fees = await owing();
  const btw = fees.find((f) => f.entityId === 'e-btw'), nud = fees.find((f) => f.entityId !== 'e-btw');
  ok(!!btw && !!nud, 'seed: trucks owed in BTW and in another company');
  if (btw && nud) {
    expectStatus(await req('POST', '/finance/payments', T.tf, one(nud, 1, 'QA-V380-CO'), { 'x-entity-id': 'e-btw' }), [403, 404], 'BTW active: cannot pay a truck of another company');
    const [was] = await env.sql`select entity_ids from users where username = 'testfie'`;
    await env.sql`update users set entity_ids = '{e-btw}' where username = 'testfie'`;
    try {
      const tf = await login('testfie');
      expectStatus(await req('POST', '/finance/payments', tf, one(nud, 1, 'QA-V380-CO')), [403, 404], 'Testfie in BTW only: cannot pay a truck of another company');
      expectStatus(await req('POST', '/finance/payments/bulk', tf, many([{ providerId: nud.providerId, lines: [{ shipmentId: nud.shipmentId, amount: 1 }] }], 'QA-V380-CO')), [403, 404], 'nor in one go');
      ok((await env.sql`select count(*)::int n from trip_payments where reference = 'QA-V380-CO'`)[0].n === 0, 'nothing recorded');
      r = await req('POST', '/finance/payments', tf, one(btw, 1, 'QA-V380-BTW'));
      ok(r.status === 201 && r.body.entityId === 'e-btw', 'a BTW truck she still pays', r.body);
    } finally { await env.sql`update users set entity_ids = ${was.entity_ids} where username = 'testfie'`; }
  }
}
