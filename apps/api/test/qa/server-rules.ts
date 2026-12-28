// V3-47: business rules the server enforces itself (audit 8 Dec: QA-2..QA-15, UI-A1, FA-2), with double submits sent
// at the same time. Booted with approvals on (config-approvals.toml: ±5 %, no alternatives).
import { payPo } from './pay';
import { client, enterTripCosts, expectStatus, ok, section, type Env } from './harness';

const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

export async function serverRulesSuite(env: Env) {
  const c = client(env.base);
  const T = {
    dir: (await c.login('daniel')).accessToken, plan: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken,
    asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken, tf: (await c.login('testfie')).accessToken,
  };
  const req = (m: string, p: string, token: string, body?: unknown, headers: Record<string, string> = {}) => c.req(m, p, { token, body, headers });
  const ref = (await req('GET', '/ref', T.dir)).body;
  const line = (truckNo: number, productId: string, qty: number, routeId = 'r-nbo-goma', deliveredToId = 'rc-asie') => ({ truckNo, productId, qty, price: 999, routeId, deliveredToId });
  const newPo = async (title: string, lines: any[]) => {
    const r = await req('POST', '/pos', T.plan, { entityId: 'e-btw', supplierId: 's-kbl', title, lines });
    if (r.status !== 201) throw new Error(`PO ${title}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const approve = (id: string) => req('POST', `/pos/${id}/decision`, T.dir, { action: 'approved', signature: SIG });
  const pendingOf = async (poId: string) => ((await req('GET', '/loadings?loadingPointId=s-kbl', T.joel)).body as any[]).filter((l) => l.status === 'Pending' && l.poId === poId);
  const busyNow = async () => (await req('GET', '/trucks/busy', T.joel)).body as { truckId: string; why: string; place: string }[];
  const freeTrucks = async () => { const b = new Set((await busyNow()).map((x) => x.truckId)); return (ref.trucks as any[]).filter((t) => !b.has(t.id) && t.active !== false && !t.minCases && !t.maxCases); };
  const notes = async (title: string, userId: string) => (await env.sql`select body from notifications where title = ${title} and (for_user_id = ${userId} or ${'planner'} = any(for_roles)) order by at desc`).map((x) => x.body as string);

  section('V3-47 · QA-15 a PO decided twice at the same time');
  { const a = await newPo('QA double approve', [line(1, 'p-a300', 3000)]);
    const rs = await Promise.all([approve(a.id), approve(a.id), approve(a.id)]);
    ok(rs.filter((r) => r.status === 200).length === 1 && rs.filter((r) => r.status === 409).length === 2, 'three approvals at once: one 200, two 409', rs.map((r) => r.status));
    const lds = (await env.sql`select count(*)::int n from loadings where po_id = ${a.id}`)[0].n;
    ok(lds === 1, 'the truck has one loading (not one per click)', lds);
    const b = await newPo('QA approve and reject', [line(1, 'p-a300', 3000)]);
    const [x, y] = await Promise.all([approve(b.id), req('POST', `/pos/${b.id}/decision`, T.dir, { action: 'rejected', comment: 'QA' })]);
    const st = (await env.sql`select status from pos where id = ${b.id}`)[0].status;
    ok([x.status, y.status].sort().join() === '200,409' && (st === 'Issued') === (x.status === 200), 'approve and reject at once: one wins, the other is told', { approve: x.status, reject: y.status, st }); }

  section('V3-47 · UI-A1 / FA-2 busy trucks across companies');
  const busy = await busyNow();
  const mine = ((await req('GET', '/shipments', T.joel)).body as any[]).flatMap((s) => s.legs).filter((l: any) => !['Acknowledged', 'Cancelled'].includes(l.status)).map((l: any) => l.truckId);
  ok(busy.some((b) => b.why === 'trip' && !mine.includes(b.truckId)), 'a loader is told about trucks on a trip for another company', { busy: busy.length, mine: mine.length });
  ok(busy.every((b) => !/SHP-|PO-/.test(b.place)) && busy.some((b) => b.why === 'queued'), 'only where the truck is, no refs of another company', busy.slice(0, 3));
  expectStatus(await req('GET', '/trucks/busy', T.yonas), 200, 'any signed-in user may ask (empty when queues are not their work)');

  section('V3-47 · QA-8 one truck queued three times at once');
  { const [t] = await freeTrucks();
    const rs = await Promise.all([1, 2, 3].map(() => req('POST', '/loading-points/s-kbl/waiting', T.joel, { truckId: t.id, driverId: 'd3', entityId: 'e-btw' })));
    ok(rs.filter((r) => r.status === 201).length === 1 && rs.filter((r) => r.status === 409).length === 2, 'three adds at once: one 201, two 409', rs.map((r) => r.status));
    const n = (await env.sql`select count(*)::int n from waiting_entries where truck_id = ${t.id} and status in ('Waiting', 'Assigned')`)[0].n;
    ok(n === 1, 'one waiting row for the truck', n);
    const tripTruck = busy.find((b) => b.why === 'trip')!;
    const r = await req('POST', '/loading-points/s-kbl/waiting', T.joel, { truckId: tripTruck.truckId, driverId: 'd3', entityId: 'e-btw' });
    ok(r.status === 409 && /on a trip/.test(r.body.title), 'FA-2 a truck on a trip cannot join: a clear message for the phone', r.body); }

  section('V3-60 · a pro-forma paid in full records its payment');
  { const p0 = await newPo('QA paid in full', [line(1, 'p-a300', 1500, 'r-nbo-kgl')]);
    expectStatus(await approve(p0.id), 200, 'approved');
    const h = { token: T.dir, headers: { 'x-entity-id': 'e-btw' } };
    let r = await c.req('POST', `/pos/${p0.id}/supplier-money`, { ...h, body: { kind: 'proforma', amount: 430000 } });
    ok(r.status === 200 && r.body.length === 1, 'a pro-forma alone records no payment', r.body);
    r = await c.req('POST', `/pos/${p0.id}/supplier-money`, { ...h, body: { kind: 'proforma', amount: 300000, paidInFull: true } });
    ok(r.status === 200 && r.body.length === 2 && r.body[1].kind === 'advance' && r.body[1].amount === 300000, 'paid in full: the payment of the same amount is recorded with it', r.body);
    const m = (await c.req('GET', `/pos/${p0.id}/supplier-money`, h)).body;
    ok(m.po.proforma === 730000 && m.po.open === 430000, 'the first pro-forma is still open, the second is paid', m.po);
    const [ld0] = await pendingOf(p0.id);
    ok(!!ld0 && /not fully paid/.test(JSON.stringify(ld0)), 'the order still cannot load while 430,000 is open', ld0);
    r = await c.req('POST', `/pos/${p0.id}/supplier-money`, { ...h, body: { kind: 'advance', amount: 430000 } });
    const [ld1] = await pendingOf(p0.id);
    ok(r.status === 200 && !/not fully paid|cannot be loaded/.test(JSON.stringify(ld1)), 'once the rest is paid the order may load', ld1); }

  section('V3-62 · a truck loads once its share of the pro-forma is paid');
  { const p0 = await newPo('QA truck share', [1, 2, 3, 4].map((n) => line(n, 'p-a300', 2000, 'r-nbo-kgl'))); // four trucks of equal value
    expectStatus(await approve(p0.id), 200, 'approved');
    const h = { token: T.dir, headers: { 'x-entity-id': 'e-btw' } };
    const pay = (kind: string, amount: number) => c.req('POST', `/pos/${p0.id}/supplier-money`, { ...h, body: { kind, amount } });
    const drivers = (ref.drivers as any[]).filter((d) => d.active !== false).map((d) => d.id);
    const [t1, t2, t3, t4] = await freeTrucks();
    const load = (ld: any, t: any, i: number) => req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: t.id, driverId: drivers[i % drivers.length], loadedQty: {} });
    const byNo = async () => (await pendingOf(p0.id)).sort((a, b) => a.truckNo - b.truckNo);
    await pay('proforma', 400000); await pay('advance', 100000);
    let l = await byNo();
    ok(l.length === 4 && l.every((x) => !x.blocked), 'paid 100,000 of 400,000: each truck alone is covered (share 100,000)', l.map((x) => x.blocked));
    let r = await load(l[0], t1, 0);
    ok(r.status === 201, 'truck 1 loads', r.body);
    l = await byNo();
    ok(l.every((x) => /This truck cannot be loaded yet: the pro-forma is not fully paid/.test(x.blocked ?? '')) && !/\d/.test(l[0].blocked), 'the other trucks now wait, in words without amounts', l.map((x) => x.blocked));
    r = await load(l[0], t2, 1);
    ok(r.status === 409 && r.body.title === l[0].blocked, 'truck 2 is refused with the same words the phone shows', r.body);
    const st = (await c.req('GET', `/pos/${p0.id}/steps`, h)).body;
    ok(st.cover === 'Paid USD 100,000.00 of USD 400,000.00 · truck 2 needs USD 100,000.00 more' && /^Truck 2 cannot be loaded yet/.test(st.block), 'the steps show what is paid and what the next truck needs', st);
    await pay('advance', 100000);
    r = await load((await byNo())[0], t2, 1);
    ok(r.status === 201, 'once its share is paid truck 2 loads', r.body);
    await pay('advance', 100000); // money for one more truck, two loaders at once
    l = await byNo();
    const rs = await Promise.all([load(l[0], t3, 2), load(l[1], t4, 3)]);
    ok(rs.map((x) => x.status).sort().join() === '201,409' && /not fully paid/.test(rs.find((x) => x.status === 409)?.body.title ?? ''), 'two trucks at once with money for one: one loads, one is refused', rs.map((x) => [x.status, x.body.title]));
    await pay('advance', 100000);
    const last = (await byNo())[0];
    r = await load(last, rs[0].status === 201 ? t4 : t3, 3);
    ok(r.status === 201, 'paid in full: the last truck loads', r.body); }

  section('V3-64 · bank credit counts as paid; Pay bank credit settles it');
  { const p0 = await newPo('QA bank credit', [line(1, 'p-a300', 1500, 'r-nbo-kgl')]);
    expectStatus(await approve(p0.id), 200, 'approved');
    const h = { token: T.dir, headers: { 'x-entity-id': 'e-btw' } };
    const rec = (poId: string, body: object) => c.req('POST', `/pos/${poId}/supplier-money`, { ...h, body });
    const get = async (poId: string) => (await c.req('GET', `/pos/${poId}/supplier-money`, h)).body;
    await rec(p0.id, { kind: 'proforma', amount: 400000 });
    let r = await rec(p0.id, { kind: 'advance', amount: 100000, bankCredit: 300000 });
    ok(r.status === 422 && /bank that gave the credit/.test(r.body.title), 'bank credit without the bank is refused', r.body);
    r = await rec(p0.id, { kind: 'advance', amount: 100000, bankCredit: 300000, bank: ' Equity Bank ', repayBy: '2099-03-31', reference: 'LC-7' });
    const bc = (r.body as any[]).find((e) => e.kind === 'bank-credit');
    ok(r.status === 200 && r.body.length === 2 && bc?.bank === 'Equity Bank' && bc.amount === 300000 && bc.status === 'Recorded', 'paid now and bank credit: two rows, the bank kept', r.body);
    let m = await get(p0.id);
    ok(m.po.advances === 400000 && m.po.open === 0 && m.po.bankOwed === 300000 && m.po.bankOpen === 300000, 'bank credit counts as paid; 300,000 owed to the bank', m.po);
    const [ld] = await pendingOf(p0.id);
    ok(!!ld && !ld.blocked, 'the truck may load', ld);
    const [t1] = await freeTrucks();
    const drv = (ref.drivers as any[]).find((d) => d.active !== false).id;
    r = await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: t1.id, driverId: drv, loadedQty: {} });
    ok(r.status === 201, 'confirmLoading accepts an order paid with bank credit', r.body);
    r = await rec(p0.id, { kind: 'bank-settle', amount: 300001 });
    ok(r.status === 422 && /Bank credit owed on this order is 300000.00/.test(r.body.title), 'cannot pay the bank more than owed', r.body);
    r = await rec(p0.id, { kind: 'bank-settle', amount: 300000, reference: 'TT-77' });
    ok(r.status === 200 && r.body[0].kind === 'bank-settle' && r.body[0].bank === 'Equity Bank', 'the bank is paid back, with its name', r.body);
    m = await get(p0.id);
    ok(m.po.bankOwed === 0 && m.po.advances === 400000, 'nothing owed to the bank; paid to the supplier unchanged', m.po);
    ok((await env.sql`select count(*)::int n from notifications where title = 'Bank credit payment recorded'`)[0].n >= 1, 'the directors are told the bank was paid');
    // approval on: bank credit and the payment it came with wait; deciding one decides both
    const money0 = (await env.sql`select value from settings where key = 'money'`)[0]?.value ?? {};
    await env.sql`insert into settings (key, value) values ('money', ${env.sql.json({ ...money0, advanceApproval: true })}) on conflict (key) do update set value = excluded.value`;
    const p1 = await newPo('QA bank credit approval', [line(1, 'p-a300', 1500, 'r-nbo-kgl')]);
    expectStatus(await approve(p1.id), 200, 'approved');
    await rec(p1.id, { kind: 'proforma', amount: 1000 });
    r = await rec(p1.id, { kind: 'advance', amount: 200, bankCredit: 800, bank: 'KCB', repayBy: '2099-03-31' });
    ok(r.status === 200 && (r.body as any[]).every((e) => e.status === 'Pending approval'), 'approval on: the payment and the bank credit wait', r.body);
    m = await get(p1.id);
    ok(m.po.advances === 0 && m.po.pending === 1000 && m.po.bankOwed === 0, 'waiting rows do not count', m.po);
    const [ld1] = await pendingOf(p1.id);
    ok(/waiting for a director/.test(ld1?.blocked ?? ''), 'the truck waits for a director', ld1);
    const bcId = (r.body as any[]).find((e) => e.kind === 'bank-credit').id;
    r = await req('POST', `/supplier-entries/${bcId}/decision`, T.dir, { approve: true });
    ok(r.status === 200 && r.body.length === 2 && r.body.every((e: any) => e.status === 'Recorded'), 'approving the bank credit approves the payment recorded with it', r.body);
    m = await get(p1.id);
    ok(m.po.advances === 1000 && m.po.bankOwed === 800, 'approved: paid, 800 owed to the bank', m.po);
    r = await rec(p1.id, { kind: 'bank-settle', amount: 800 });
    ok(r.status === 200 && r.body[0].status === 'Pending approval', 'paying the bank back waits for a director too', r.body);
    m = await get(p1.id);
    ok(m.po.bankOwed === 800 && m.po.bankOpen === 0, 'still owed until approved; nothing more can be settled', m.po);
    expectStatus(await rec(p1.id, { kind: 'bank-settle', amount: 1 }), 422, 'a second settlement while one waits is refused');
    await req('POST', `/supplier-entries/${r.body[0].id}/decision`, T.dir, { approve: true });
    ok((await get(p1.id)).po.bankOwed === 0, 'approved: the bank is paid');
    await env.sql`update settings set value = ${env.sql.json(money0)} where key = 'money'`; }

  section('V3-47 · QA-9 / QA-6 / QA-14 loading');
  const po = await newPo('QA server rules load', [line(1, 'p-a300', 1500, 'r-nbo-kgl'), line(1, 'p-b500', 1500, 'r-nbo-kgl')]); // to Gisenyi, so it can be sent on
  expectStatus(await approve(po.id), 200, 'approved');
  await payPo(c, T.dir, 'e-btw', po.id);
  const [ld] = await pendingOf(po.id);
  const [free1, free2] = await freeTrucks();
  const tripTruck = (await busyNow()).find((b) => b.why === 'trip')!;
  let r = await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: tripTruck.truckId, driverId: 'd3', loadedQty: {} });
  ok(r.status === 409 && /is on a trip/.test(r.body.title), 'QA-9 a truck still on a trip cannot be loaded', r.body);
  expectStatus(await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: free1.id, driverId: 'no-such-driver', loadedQty: {} }), 422, 'QA-9 an unknown driver is refused');
  r = await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: free1.id, driverId: 'd3', loadedQty: {}, loadedAt: 'not-a-date' });
  ok(r.status === 422 && /not a valid date/.test(r.body.title), 'QA-6 a bad loading time is refused (no 500)', r.body);
  r = await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: free1.id, driverId: 'd3', loadedQty: {}, loadedAt: '2030-01-01T00:00:00Z' });
  ok(r.status === 422 && /future/.test(r.body.title), 'QA-6 a loading time in the future is refused', r.body);
  // QA-14: an order made before a higher minimum (here: the minimum goes up after the order)
  const money0 = (await env.sql`select value from settings where key = 'money'`)[0]?.value ?? {};
  await env.sql`insert into settings (key, value) values ('money', ${env.sql.json({ ...money0, minTruckCases: 3500, maxTruckCases: 4000 })}) on conflict (key) do update set value = excluded.value`;
  r = await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: free1.id, driverId: 'd3', loadedQty: {} });
  ok(r.status === 422 && r.body.code === 'part-load-reason' && /Pick why it loads less/.test(r.body.title), 'QA-14 below the truck minimum: the loader is asked why', r.body);
  expectStatus(await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: free1.id, driverId: 'd3', loadedQty: {}, partLoadReason: 'Because' }), 422, 'QA-14 a reason not on the list is refused');
  r = await req('POST', `/loadings/${ld.id}/confirm`, T.joel, { truckId: free1.id, driverId: 'd3', loadedQty: {}, partLoadReason: 'Order is less than a full truck' });
  ok(r.status === 201, 'QA-14 with a reason the truck loads below its minimum', r.body);
  const sh = r.body;
  ok((await notes('Part load', 'u-kabonge')).some((b) => b.includes('below its 3,500-case minimum: Order is less than a full truck')), 'QA-14 the planner of the pair is told', await notes('Part load', 'u-kabonge'));
  expectStatus(await req('POST', '/pos', T.plan, { entityId: 'e-btw', supplierId: 's-kbl', title: 'QA small', lines: [line(1, 'p-a300', 3000)] }), 422, 'QA-14 the minimum still applies when the order is planned');
  await env.sql`update settings set value = ${env.sql.json(money0)} where key = 'money'`;

  section('V3-47 · QA-2..QA-6 receiving on the server');
  const leg = sh.legs[0];
  const ack = (lines: any[], extra: Record<string, unknown> = {}) => req('POST', `/legs/${leg.id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines, ...extra });
  const full = leg.lines.map((l: any) => ({ productId: l.productId, received: l.loadedQty, damaged: 0 }));
  await req('POST', `/legs/${leg.id}/dispatch`, T.joel, {});
  r = await ack([{ ...full[0], received: full[0].received - 5, damaged: 2 }, full[1]]);
  ok(r.status === 422 && /reason/.test(r.body.title), 'QA-2 a short line without a reason → 422', r.body);
  r = await ack([full[0], full[0], full[1]]);
  ok(r.status === 422 && /once/.test(r.body.title), 'QA-4 the same product twice → 422', r.body);
  r = await ack([{ ...full[0], received: 5000, reason: 'Other', remarks: 'x' }, full[1]]);
  ok(r.status === 422 && /More received than loaded/.test(r.body.title), 'QA-5 more received than loaded → 422', r.body);
  r = await ack(full, { at: 'not-a-date' });
  ok(r.status === 422, 'QA-6 a bad receipt date → 422 (was 500)', r.body);
  r = await ack(full, { at: '2030-01-01T00:00:00Z' });
  ok(r.status === 422 && /future/.test(r.body.title), 'QA-6 a receipt date in the future → 422', r.body);
  const kgl0 = (await env.sql`select coalesce(sum(qty), 0)::int n from stock_moves where ref = ${sh.ref} and kind = 'received'`)[0].n;
  r = await ack([full[0]]);
  ok(r.status === 409 && r.body.code === 'costs-missing' && /Trip costs are not entered yet/.test(r.body.title), 'V3-67 no receipt before the trip costs are entered → 409', r.body);
  await enterTripCosts(env, sh.id);
  r = await ack([full[0]]);
  ok(r.status === 201 && r.body.hasDiscrepancy === true && r.body.lines.length === 2 && r.body.lines.some((l: any) => l.productId === full[1].productId && l.received === 0 && l.remarks === 'Not on the receipt'), 'QA-3 a product left off is short (0 received) and flagged', r.body);
  const kgl1 = (await env.sql`select coalesce(sum(qty), 0)::int n from stock_moves where ref = ${sh.ref} and kind = 'received'`)[0].n;
  ok(kgl1 - kgl0 === full[0].received, 'only the counted cases go into stock', [kgl0, kgl1]);
  const disc = await notes('Delivery discrepancy', 'u-kabonge');
  ok(disc.some((b) => b.includes(sh.ref) && /not counted \(1,500 cases\)/.test(b)), 'QA-3 the planner is told which product was not counted', disc.slice(0, 2));

  section('V3-47 · QA-9 send-on and re-export with a busy truck; QA-10 re-export raises Low stock');
  const tripNow = (await busyNow()).find((b) => b.why === 'trip')!;
  r = await req('POST', `/shipments/${sh.id}/send-on`, T.tf, { routeId: 'r-kgl-juba', truckId: tripNow.truckId, driverId: 'd5', lines: [{ productId: full[0].productId, loadedQty: 10 }] });
  ok(r.status === 409 && /on a trip/.test(r.body.title), 'QA-9 send-on with a truck still on a trip → 409', r.body);
  { // BUG-23: the seeded stock follows the calendar, and on some days B500 at Gisenyi is already Low (under 14 days of
    // cover), so moving it out crosses nothing. Count it up to 30 days of cover first: Low is then reached by the move only.
    const [s30] = await env.sql`select coalesce(sum(qty) filter (where kind = 'sold' and at >= ${new Date(Date.now() - 30 * 864e5).toISOString()}), 0)::int n from stock_moves where entity_id = 'e-btw' and warehouse_id = 'w-kgl' and product_id = 'p-b500'`;
    const st0 = (await req('GET', '/warehouse/stock?warehouseId=w-kgl', T.asie)).body.find((x: any) => x.productId === 'p-b500' && x.entityId === 'e-btw');
    const want = Math.max(st0.held, Math.ceil(s30.n), 1); // 30 days of cover = the cases sold in the last 30 days
    if (want > st0.held) expectStatus(await req('POST', '/warehouse/stock-adjustments', T.asie, { warehouseId: 'w-kgl', productId: 'p-b500', entityId: 'e-btw', kind: 'found', qty: want - st0.held, note: 'QA count before moving all out' }), 201, 'QA-10 stock counted up to 30 days of cover');
    const st = (await req('GET', '/warehouse/stock?warehouseId=w-kgl', T.asie)).body.find((x: any) => x.productId === 'p-b500' && x.entityId === 'e-btw');
    const o = (await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: st.held, price: 30 }], note: 'QA all out' })).body;
    r = await req('POST', `/reexports/${o.id}/load`, T.asie, { truckId: tripNow.truckId, driverId: 'd3' });
    ok(r.status === 409 && /on a trip/.test(r.body.title), 'QA-9 a re-export on a truck still on a trip → 409', r.body);
    const low0 = (await env.sql`select count(*)::int n from notifications where title = 'Low stock'`)[0].n;
    r = await req('POST', `/reexports/${o.id}/load`, T.asie, { truckId: free2.id, driverId: 'd3' });
    ok(r.status === 200, 'the re-export loads on a free truck', r.body);
    const low1 = (await env.sql`select count(*)::int n from notifications where title = 'Low stock'`)[0].n;
    ok(low1 > low0, 'QA-10 moving all the stock out raises Low stock, like a sale', [low0, low1]); }

  section('V3-47 · QA-7 a trip cost paid three times at once');
  { const trips = (await req('GET', '/finance/trips', T.dir)).body as any[];
    const pick = trips.flatMap((x) => x.costs.map((k: any) => ({ sh: x.shipment, k, bal: k.amount - x.payments.filter((p: any) => p.costId === k.id).reduce((a: number, p: any) => a + p.amount, 0) }))).find((x) => x.bal > 10);
    const rs = await Promise.all([1, 2, 3].map((i) => req('POST', '/finance/payments', T.dir, { shipmentId: pick.sh.id, costId: pick.k.id, amount: Math.round(pick.bal * 100) / 100, reference: `QA race ${i}`, confirmUnusual: true })));
    ok(rs.filter((x) => x.status === 201).length === 1 && rs.filter((x) => x.status === 422).length === 2, 'three full payments at once: one 201, two refused', rs.map((x) => x.status));
    const paid = (await env.sql`select coalesce(sum(amount), 0)::float n from trip_payments where cost_id = ${pick.k.id}`)[0].n;
    ok(paid <= pick.k.amount + 0.01, 'never more than the cost', { paid, cost: pick.k.amount }); }

  section('V3-47 · QA-11 / QA-12 / QA-13 sales');
  const stockAt = async (token: string, wh: string) => ((await req('GET', `/warehouse/stock?warehouseId=${wh}`, token)).body as any[]).find((x) => x.entityId === 'e-btw' && x.held > 20);
  const kgl = await stockAt(T.asie, 'w-kgl'), juba = await stockAt(T.yonas, 'w-juba');
  const sale = (token: string, s: any, x: Record<string, unknown> = {}) => req('POST', '/sales', token, { warehouseId: s.warehouseId, entityId: 'e-btw', kind: 'Cash', customer: 'QA walk-in', lines: [{ productId: s.productId, qty: 1, price: 10 }], paid: 0, currency: 'USD', ...x });
  r = await sale(T.dir, kgl, { currency: 'XYZ' });
  ok(r.status === 422 && /No approved exchange rate for XYZ/.test(r.body.title), 'QA-11 a sale in an unknown currency → 422 with a clear message', r.body);
  r = await sale(T.dir, kgl, { paid: 500 });
  ok(r.status === 422 && /more than the sale total/.test(r.body.title), 'QA-12 paid above the total → 422', r.body);
  expectStatus(await sale(T.dir, kgl, { at: 'not-a-date' }), 422, 'QA-6 a bad sale date → 422');
  const name = `QA new client ${Date.now()}`;
  const rs = await Promise.all([sale(T.dir, kgl, { customer: name }), sale(T.dir, kgl, { customer: name }), sale(T.dir, juba, { customer: name }), sale(T.dir, juba, { customer: name })]);
  ok(rs.every((x) => x.status === 201), 'QA-13 four sales at once at two warehouses, one new client: all go', rs.map((x) => [x.status, x.body?.title]));
  const refs = rs.map((x) => x.body?.ref);
  ok(new Set(refs).size === 4, 'QA-13 four different sale numbers', refs);
  ok(new Set(rs.map((x) => x.body?.clientId)).size === 1, 'QA-13 one client, not two', rs.map((x) => x.body?.clientId));
  // QA-11: a row in a currency with no rate (written before this check) does not take the money screens down
  await env.sql`update sales set currency = 'XYZ' where ref = ${refs[0]}`;
  for (const p of ['/analytics/summary', '/clients', '/reports/dashboard', '/reports/sales']) expectStatus(await req('GET', p, T.dir), 200, `QA-11 ${p} still opens with one bad row`);
  await env.sql`update sales set currency = 'USD' where ref = ${refs[0]}`;
  void ref;
}
