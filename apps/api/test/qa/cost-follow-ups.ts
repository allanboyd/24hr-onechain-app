// V3-70: a truck marked "No extra costs" can be received (stored on its legs, audited, undone by a cost line); missing
// (short) cases are charged to the transport provider of the trip (lower payables), damaged cases stay a warehouse expense;
// the performance report shares truck costs as the landing cost split of Settings.
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function costFollowUpsSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, tf: (await c.login('testfie')).accessToken, asie: (await c.login('asie')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown, headers?: Record<string, string>) => c.req(m, p, { token, body, headers });
  const near = (a: number, b: number, d = 0.02) => typeof a === 'number' && Math.abs(a - b) < d;

  section('V3-70 · No extra costs lets a truck be received');
  const shs = (await req('GET', '/shipments', T.dir)).body as any[];
  const sh = shs.find((s) => ['w-kgl', 'w-goma'].includes(s.warehouseId) && s.legs.length === 1 && ['In transit', 'Arrived', 'At checkpoint', 'Delayed'].includes(s.legs[0].status)
    && new Set(s.legs[0].lines.map((l: any) => l.productId)).size >= 2 && s.legs[0].lines.some((l: any) => l.loadedQty > 10));
  ok(!!sh, 'seed: a truck on its way to Gisenyi or Goma with two products', shs.length);
  if (!sh) return;
  const leg = sh.legs[0];
  await env.sql`delete from trip_costs where shipment_id = ${sh.id} and kind <> 'Transport'`;
  const full = leg.lines.map((l: any) => ({ productId: l.productId, received: l.loadedQty, damaged: 0 }));
  let r = await req('GET', `/finance/legs/${leg.id}/costs-entered`, T.asie);
  ok(r.status === 200 && r.body.entered === false && r.body.noExtraCosts === false, 'no costs entered, not marked', r.body);
  expectStatus(await req('POST', `/legs/${leg.id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines: full }), 409, 'no receipt yet');
  const mark = (on: unknown, token = T.tf) => req('PUT', `/finance/trips/${sh.id}/no-extra-costs`, token, { on });
  expectStatus(await mark(true, T.asie), 403, 'the receiver cannot mark it');
  expectStatus(await mark('yes'), 422, 'on must be true or false');
  r = await mark(true);
  ok(r.status === 200 && r.body.noExtraCosts === true, 'the truck follow-up officer marks "No extra costs"', r.body);
  ok((await env.sql`select bool_and(no_extra_costs) b from legs where shipment_id = ${sh.id}`)[0].b === true, 'stored on the legs');
  ok(await waitFor(async () => (await env.sql`select count(*)::int n from audit_log where record_id = ${sh.id} and summary = ${sh.ref + ': no extra costs'}`)[0].n === 1), 'audited');
  r = await req('GET', `/finance/legs/${leg.id}/costs-entered`, T.asie);
  ok(r.body.entered === true && r.body.noExtraCosts === true, 'counts as costs entered', r.body);
  expectStatus(await mark(false), 200, 'unmarked by hand');
  ok((await req('GET', `/finance/legs/${leg.id}/costs-entered`, T.asie)).body.entered === false, 'then not entered again');
  await mark(true);
  r = await req('PUT', `/finance/trips/${sh.id}/cost-sheet`, T.tf, { currency: 'USD', lines: [{ item: 'Parking money', qty: 1, unitPrice: 15 }] });
  ok(r.status === 200, 'a cost line is saved later', r.body);
  r = await req('GET', `/finance/legs/${leg.id}/costs-entered`, T.asie);
  ok(r.body.entered === true && r.body.noExtraCosts === false, 'the cost line undoes "No extra costs" (entered by the line)', r.body);
  ok(await waitFor(async () => (await env.sql`select count(*)::int n from audit_log where record_id = ${sh.id} and summary like '%cost sheet%no extra costs undone, a cost was added'`)[0].n === 1), 'the undo is audited with the cost sheet');
  expectStatus(await mark(true), 409, 'a truck with cost lines cannot be marked');
  // a marked truck is received (server gate)
  const other = shs.find((s) => s.id !== sh.id && s.legs.length === 1 && ['In transit', 'Arrived', 'At checkpoint', 'Delayed'].includes(s.legs[0].status) && ['w-kgl', 'w-goma'].includes(s.warehouseId));
  if (other) {
    await env.sql`delete from trip_costs where shipment_id = ${other.id} and kind <> 'Transport'`;
    const lines = other.legs[0].lines.map((l: any) => ({ productId: l.productId, received: l.loadedQty, damaged: 0 }));
    expectStatus(await req('POST', `/legs/${other.legs[0].id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines }), 409, 'another truck: 409 before');
    await req('PUT', `/finance/trips/${other.id}/no-extra-costs`, T.dir, { on: true });
    expectStatus(await req('POST', `/legs/${other.legs[0].id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines }), 201, 'marked by a director: received (201)');
  }

  section('V3-70 · missing cases on the transporter, damaged on the warehouse');
  const trip = async () => ((await req('GET', '/finance/trips', T.dir)).body as any[]).find((x) => x.shipment.id === sh.id);
  if (!(await trip()).costs.some((x: any) => x.kind === 'Transport')) await req('POST', `/shipments/${sh.id}/agreed-price`, T.tf, { amount: 1800, currency: 'USD' });
  let t = await trip();
  const first = leg.lines.find((l: any) => l.loadedQty > 10);
  const each = t.landingLines.find((x: any) => x.productId === first.productId).perCase;
  const lines = leg.lines.map((l: any) => (l === first ? { productId: l.productId, received: l.loadedQty - 3, damaged: 2, reason: 'Theft/pilferage', remarks: '3 missing, 2 broken' } : { productId: l.productId, received: l.loadedQty, damaged: 0 }));
  r = await req('POST', `/legs/${leg.id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines });
  ok(r.status === 201, 'received with 3 short and 2 damaged', r.body);
  const ack = r.body;
  const truck = ((await req('GET', '/ref', T.dir)).body.trucks as any[]).find((x) => x.id === leg.truckId);
  const ded = await env.sql`select * from transport_deductions where ack_id = ${ack.id}`;
  ok(ded.length === 1 && ded[0].cases === 3 && near(ded[0].amount_usd, 3 * each) && ded[0].shipment_id === sh.id && ded[0].provider_id === truck?.providerId, `3 short × USD ${each} charged to the transport provider`, ded);
  ok(ded.length === 1 && /^Missing cases: .+ 3$/.test(ded[0].note), 'the charge says what is missing', ded[0]?.note);
  const wx = await env.sql`select * from warehouse_expenses where ack_id = ${ack.id}`;
  ok(wx.length === 1 && near(wx[0].amount, 2 * each) && /2 damaged$/.test(wx[0].note) && !/short|missing/i.test(wx[0].note), 'the warehouse expense is the 2 damaged cases only, not the short ones', wx);
  let dup = ''; try { await env.sql`insert into transport_deductions (id, entity_id, shipment_id, ack_id, cases, amount_usd, note, by_user_id) values ('td-qa-dup', ${sh.entityId}, ${sh.id}, ${ack.id}, 1, 1, 'x', 'u-daniel')`; } catch (e) { dup = (e as Error).message; }
  ok(/unique|duplicate/i.test(dup), 'one charge per receipt (unique ack_id)', dup);
  expectStatus(await req('POST', `/legs/${leg.id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines }), 409, 'the receipt cannot be saved twice');
  ok((await env.sql`select count(*)::int n from transport_deductions where shipment_id = ${sh.id}`)[0].n === 1, 'still one charge on the trip');
  t = await trip();
  ok(near(t.landingLines.find((x: any) => x.productId === first.productId).perCase, each, 0.011), 'the landing cost per case is not lowered by the charge', t.landingLines);
  ok(t.deductions?.length === 1 && near(t.deductedUsd, 3 * each) && near(t.balance, t.transport - 3 * each - t.paid), 'the trip: deduction listed, balance lowered', { balance: t.balance, transport: t.transport, paid: t.paid });
  const fee = ((await req('GET', '/finance/fees', T.dir)).body as any[]).find((x) => x.shipmentId === sh.id);
  ok(fee && near(fee.deductedUsd, 3 * each) && near(fee.balanceUsd, fee.agreedUsd - 3 * each - fee.paidUsd) && fee.agreedUsd === t.transport, 'payables (fee row): agreed unchanged, balance lowered', fee);
  // record payments: the lowered balance is the most that can be paid, one truck or many at once
  const tr = t.costs.find((x: any) => x.kind === 'Transport');
  const paid = t.payments.filter((p: any) => p.costId === tr.id).reduce((a: number, p: any) => a + p.amount, 0);
  const left = Math.round((tr.amount - (tr.currency === 'USD' ? 3 * each : 3 * each * tr.fxRate) - paid) * 100) / 100;
  ok(left > 1, 'something is left to pay', left);
  const body = (amount: number) => ({ reference: 'QA-V370', kind: 'Payment', method: 'Cash', groups: [{ providerId: truck.providerId, lines: [{ shipmentId: sh.id, amount }] }] });
  r = await req('POST', '/finance/payments/bulk', T.dir, body(Math.round((left + 1) * 100) / 100), { 'idempotency-key': 'qa-v370-a' });
  ok(r.status === 422 && /more than the balance/.test(r.body.title ?? ''), 'pay many: more than the lowered balance is refused', r.body);
  expectStatus(await req('POST', '/finance/payments', T.dir, { shipmentId: sh.id, costId: tr.id, amount: Math.round((left + 1) * 100) / 100, reference: 'QA-V370-1', kind: 'Payment', method: 'Cash' }), 422, 'a single payment too');
  r = await req('POST', '/finance/payments/bulk', T.dir, body(left), { 'idempotency-key': 'qa-v370-b' });
  ok(r.status === 200 && r.body.payments.length === 1 && near(r.body.payments[0].amount, left, 0.001), 'pay many: the lowered balance is accepted', r.body);
  const fee2 = ((await req('GET', '/finance/fees', T.dir)).body as any[]).find((x) => x.shipmentId === sh.id);
  ok(fee2 && (fee2.status === 'Paid' || fee2.pendingUsd > 0), 'the trip is paid (or waits for approval above the threshold)', fee2?.status);

  section('V3-70 · performance report uses the landing cost split');
  const perf = async () => (await req('GET', '/reports/performance?level=product&targetMargin=0.2', T.dir)).body;
  const truckCost = (p: any) => p.byTruck.find((x: any) => x.shipmentId === sh.id)?.truck;
  t = await trip();
  const common = t.costs.filter((x: any) => !x.productId).reduce((a: number, x: any) => a + (x.amountUsd ?? x.amount), 0);
  const own = t.costs.filter((x: any) => x.productId).reduce((a: number, x: any) => a + (x.amountUsd ?? x.amount), 0);
  const n = new Set(leg.lines.map((l: any) => l.productId)).size;
  let p = await perf();
  ok(p.commonSplit === 'cases' && near(truckCost(p), common + own, 0.05), 'V3-72 no split stored: the report shares by cases, the truck costs counted once', { split: p.commonSplit, truck: truckCost(p), common, own });
  await req('PUT', '/settings/money', T.dir, { commonSplit: 'full' });
  p = await perf();
  ok(p.commonSplit === 'full' && near(truckCost(p), n * common + own, 0.05), `full on each product: each of the ${n} products carries the common USD ${common}`, { truck: truckCost(p), common, own, n });
  await req('PUT', '/settings/money', T.dir, { commonSplit: 'cases' });
  p = await perf();
  ok(p.commonSplit === 'cases' && near(truckCost(p), common + own, 0.05), 'by cases: the truck costs are counted once', { truck: truckCost(p), common, own });
  ok(p.allocation === 'quantity', 'config.toml allocation still names the warehouse share');
}
