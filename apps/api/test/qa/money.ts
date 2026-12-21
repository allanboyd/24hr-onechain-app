// docs/14 (workstream B): warehouse expenses (B-01), inventory recording (B-02), re-export Asie → Yonas end to end (B-03),
// transport fees with ageing flags (B-04), selling prices (B-05), landed cost v2 + combined performance (B-06/B-07) and
// shortage / damage reasons on acknowledgements (B-08) — each with its access rules (receivers own warehouse only and no
// values; Testfie no goods value; directors only for prices and performance).
import { client, enterTripCosts, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function moneySuite(env: Env) {
  const c = client(env.base);
  const T = {
    dir: (await c.login('daniel')).accessToken, mic: (await c.login('michael')).accessToken, kab: (await c.login('kabonge')).accessToken, tf: (await c.login('testfie')).accessToken,
    joel: (await c.login('joel')).accessToken, asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken, drv1: (await c.login('+254702750019', '1234')).accessToken,
  };
  const req = (m: string, p: string, token: string, body?: unknown, headers: Record<string, string> = {}) => c.req(m, p, { token, body, headers });
  const today = new Date().toISOString().slice(0, 10);

  section('Money · seed (3 months) and config');
  const ref = (await req('GET', '/ref', T.dir)).body;
  ok(ref.config?.fees?.amberDays === 14 && ref.config.fees.redDays === 30 && ref.config.costs?.allocation === 'quantity', 'config.toml [fees] 14 / 30 days and [costs] allocation = quantity reach the apps', ref.config);
  const seeded = (await env.sql`select count(*)::int n, count(distinct warehouse_id)::int w, count(distinct substr(date, 1, 7))::int m from warehouse_expenses`)[0];
  ok(seeded.n > 40 && seeded.w === 3 && seeded.m === 4, 'seed: warehouse expenses at 3 warehouses over 3 months + this month', seeded);
  const reasons = (await env.sql`select count(*)::int n from acks, jsonb_array_elements(lines) l where l->>'reason' is not null`)[0].n;
  ok(reasons > 15, 'seed: acknowledgement lines carry shortage / damage reasons (for the Pareto)', reasons);
  const rx0 = (await env.sql`select ref, status from reexport_orders order by ref`);
  ok(rx0.length === 4 && rx0.every((r) => /^ASIE-RX-\d{4}-\d{4}$/.test(r.ref)), 'seed: four re-export orders ASIE-RX-…', rx0);

  section('Money · B-01 warehouse expenses');
  let r = await req('GET', '/warehouse/expenses', T.asie);
  ok(r.status === 200 && r.body.length > 0 && r.body.every((x: any) => ['w-kgl', 'w-goma'].includes(x.warehouseId)), 'Asie: Gisenyi and Goma expenses only', r.status);
  expectStatus(await req('GET', '/warehouse/expenses?warehouseId=w-juba', T.asie), 403, 'Asie cannot read Juba expenses');
  r = await req('GET', '/warehouse/expenses', T.yonas);
  ok(r.status === 200 && r.body.every((x: any) => x.warehouseId === 'w-juba'), 'Yonas: Juba only');
  for (const [who, t] of [['Testfie', T.tf], ['Kabonge', T.kab], ['a loader', T.joel], ['a driver', T.drv1]] as const) expectStatus(await req('GET', '/warehouse/expenses', t), 403, `${who}: no warehouse expenses`);
  const up = await req('POST', '/files', T.asie, { kind: 'photo', name: 'water-bill.jpg', contentType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' });
  r = await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Utilities', amount: 141800, currency: 'RWF', reference: 'REG-123', note: 'Water', receiptFileId: up.body?.id, receiptName: 'water-bill.jpg' });
  ok(r.status === 201 && r.body.amountUsd > 80 && r.body.amountUsd < 120 && r.body.fxRate > 1000 && r.body.receivingCompanyId === 'rc-asie' && r.body.receipt?.id === up.body?.id && r.body.byUserId === 'u-asie', 'Asie records an RWF expense with a receipt photo (USD at the month rate)', r.body);
  const ex = r.body;
  expectStatus(await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-juba', date: today, category: 'Rent', amount: 10, currency: 'USD' }), 403, 'Asie cannot record for Juba');
  expectStatus(await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: '2099-01-01', category: 'Party', amount: -5 }), 422, 'expense validated (category, amount, date)');
  expectStatus(await req('POST', '/warehouse/expenses', T.tf, { warehouseId: 'w-kgl', date: today, category: 'Rent', amount: 10 }), 403, 'Testfie cannot record warehouse expenses');
  r = await req('PATCH', `/warehouse/expenses/${ex.id}`, T.asie, { amount: 150000 });
  ok(r.status === 200 && r.body.amount === 150000 && r.body.category === 'Utilities', 'she corrects her own expense');
  expectStatus(await req('PATCH', `/warehouse/expenses/${ex.id}`, T.yonas, { amount: 1 }), [403, 404], 'Yonas cannot change a Gisenyi expense');
  r = await req('GET', `/warehouse/expenses?category=Rent&from=${today.slice(0, 8)}01`, T.dir);
  ok(r.status === 200 && r.body.length >= 1 && r.body.every((x: any) => x.category === 'Rent' && x.date >= `${today.slice(0, 8)}01`), 'directors filter by category and date', r.body.length);
  const aud = (await req('GET', '/audit?feature=warehouse&pageSize=5', T.dir)).body;
  ok(aud.rows?.some((x: any) => x.recordId === ex.id), 'expense changes are in the audit log', aud.rows?.map((x: any) => x.path));
  expectStatus(await req('DELETE', `/warehouse/expenses/${ex.id}`, T.dir), 204, 'a director removes it');

  section('Money · B-02 warehouse inventory recording (no values)');
  r = await req('GET', '/warehouse/stock', T.yonas);
  ok(r.status === 200 && r.body.length > 0 && r.body.every((x: any) => x.warehouseId === 'w-juba' && !('landedCostPerCase' in x) && !('value' in x)), 'Yonas: Juba stock, quantities only (received, damaged, short, moved out, held)', r.body[0]);
  const a300 = r.body.find((x: any) => x.productId === 'p-a300' && x.entityId === 'e-btw');
  ok(a300 && a300.held > 100, 'Juba holds Tusker cans', a300);
  expectStatus(await req('GET', '/warehouse/stock?warehouseId=w-kgl', T.yonas), 403, 'Yonas cannot read Gisenyi stock');
  for (const [who, t] of [['Kabonge', T.kab], ['a loader', T.joel]] as const) expectStatus(await req('GET', '/warehouse/stock', t), 403, `${who}: no warehouse inventory`);
  expectStatus(await req('GET', '/warehouse/stock', T.tf), 200, 'V3-85: Testfie reads the cases held (she raises transfers)');
  r = await req('POST', '/warehouse/stock-adjustments', T.yonas, { warehouseId: 'w-juba', productId: 'p-a300', entityId: 'e-btw', kind: 'count', counted: a300.held - 4, note: 'Month-end count' });
  ok(r.status === 201 && r.body.qty === -4 && r.body.reason === 'Count difference', 'a count 4 under posts −4 (count difference)', r.body);
  const a1 = (await req('GET', '/warehouse/stock?warehouseId=w-juba', T.yonas)).body.find((x: any) => x.productId === 'p-a300' && x.entityId === 'e-btw');
  ok(a1.held === a300.held - 4 && a1.lastCountAt, 'held follows the count; last count date', a1);
  expectStatus(await req('POST', '/warehouse/stock-adjustments', T.yonas, { warehouseId: 'w-juba', productId: 'p-a300', entityId: 'e-btw', kind: 'moved-out', qty: 5 }), 422, 'moved out needs a note');
  expectStatus(await req('POST', '/warehouse/stock-adjustments', T.yonas, { warehouseId: 'w-juba', productId: 'p-a300', entityId: 'e-btw', kind: 'damaged', qty: 999999, note: 'x' }), 422, 'cannot write off more than held');
  expectStatus(await req('POST', '/warehouse/stock-adjustments', T.yonas, { warehouseId: 'w-kgl', productId: 'p-a300', entityId: 'e-btw', kind: 'found', qty: 1 }), 403, 'Yonas cannot adjust Gisenyi');
  r = await req('POST', '/warehouse/stock-adjustments', T.yonas, { warehouseId: 'w-juba', productId: 'p-a300', entityId: 'e-btw', kind: 'damaged', qty: 2, note: 'Dropped from the pallet' });
  ok(r.status === 201 && r.body.qty === -2 && r.body.reason === 'Damaged write-off', 'damaged write-off');
  const dmg = (await env.sql`select kind, qty, reason, note, by_user_id from stock_moves where reason = 'Damaged write-off' and by_user_id = 'u-yonas' order by id desc limit 1`)[0];
  ok(dmg?.kind === 'damaged' && dmg.qty === 2 && dmg.note === 'Dropped from the pallet', 'stored as a stock move with reason, note and who', dmg);
  r = await req('GET', '/warehouse/stock-adjustments', T.yonas);
  ok(r.status === 200 && r.body[0]?.reason === 'Damaged write-off' && r.body.every((x: any) => x.warehouseId === 'w-juba'), 'adjustment history, newest first, own warehouse');
  r = await req('GET', '/warehouse/stock', T.dir);
  ok(r.status === 200 && new Set(r.body.map((x: any) => x.warehouseId)).size === 3, 'directors see every warehouse');

  section('Money · B-03 re-export Asie → Yonas end to end');
  const g0 = (await req('GET', '/warehouse/stock?warehouseId=w-kgl', T.asie)).body.find((x: any) => x.productId === 'p-b500' && x.entityId === 'e-btw');
  const j0 = (await req('GET', '/warehouse/stock?warehouseId=w-juba', T.yonas)).body.find((x: any) => x.productId === 'p-b500' && x.entityId === 'e-btw');
  expectStatus(await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: g0.held + 1, price: 30 }] }), 422, 'cannot re-export more than held');
  expectStatus(await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-juba', entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: 1, price: 30 }] }), 403, 'not from a warehouse that is not hers');
  for (const [who, t] of [['Yonas', T.yonas]] as const) expectStatus(await req('POST', '/reexports', t, { fromWarehouseId: 'w-kgl', entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: 1, price: 30 }] }), 403, `${who} cannot raise a re-export`);
  r = await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: 120, price: 30 }], note: 'QA re-export' });
  ok(r.status === 201 && /^ASIE-RX-\d{4}-0005$/.test(r.body.ref) && r.body.toWarehouseId === 'w-juba' && r.body.routeId === 'r-kgl-juba' && r.body.status === 'Open' && r.body.followUpById === 'u-testfie', 'Asie raises ASIE-RX-…-0005 Gisenyi → Juba (follow-up Testfie, to confirm)', r.body);
  const o = r.body;
  expectStatus(await req('POST', `/reexports/${o.id}/load`, T.yonas, { truckId: 't2', driverId: 'd3' }), 403, 'Yonas cannot load it');
  r = await req('POST', `/reexports/${o.id}/load`, T.asie, { market: { company: 'Gisenyi Movers', reg: 'RAD 777Q', driverName: 'Jean Bosco', driverPhone: '+250788000111' }, loadedQty: { 'p-b500': 118 } });
  ok(r.status === 200 && r.body.status === 'Loaded' && r.body.shipmentId && r.body.lines[0].loadedQty === 118 && r.body.lines[0].price === 30 && !('goods' in r.body), 'she loads it on a market truck (118 cases; V3-85: the new Juba price set when raised, no goods value) — a new shipment', r.body);
  const lo = r.body;
  expectStatus(await req('POST', `/reexports/${o.id}/load`, T.asie, { truckId: 't2', driverId: 'd3' }), 409, 'cannot load twice');
  const g1 = (await req('GET', '/warehouse/stock?warehouseId=w-kgl', T.asie)).body.find((x: any) => x.productId === 'p-b500' && x.entityId === 'e-btw');
  ok(g1.held === g0.held - 118 && g1.transfersOut === g0.transfersOut + 118, 'Gisenyi stock down by 118 (re-exported)', [g0.held, g1.held]);
  const sh = (await req('GET', `/shipments/${lo.shipmentId}`, T.asie)).body;
  ok(sh.ref === o.ref && sh.fromWarehouseId === 'w-kgl' && sh.warehouseId === 'w-juba' && sh.legs[0].routeId === 'r-kgl-juba' && sh.legs[0].status === 'Loaded', 'the shipment carries the order ref, Gisenyi → Juba', sh.ref);
  const give = (await req('GET', '/field/giver', T.asie)).body;
  ok(give.handover.some((v: any) => v.shipment.id === lo.shipmentId), 'it is on Asie\'s hand-over list (phone)');
  expectStatus(await req('POST', `/legs/${sh.legs[0].id}/dispatch`, T.asie, {}), [200, 201], 'Asie hands over (dispatch)');
  ok((await req('GET', `/reexports/${o.id}`, T.asie)).body.status === 'In transit', 'order: in transit');
  const inc = (await req('GET', '/field/receiver', T.yonas)).body;
  ok(inc.incoming.some((v: any) => v.shipment.id === lo.shipmentId), 'Yonas sees it coming (phone)');
  ok((await req('GET', '/reexports', T.yonas)).body.some((x: any) => x.id === o.id), 'Yonas lists the incoming re-export');
  ok((await req('GET', '/reexports', T.tf)).body.some((x: any) => x.id === o.id), 'Testfie follows it up');
  for (const [who, t] of [['Kabonge', T.kab], ['a driver', T.drv1]] as const) expectStatus(await req('GET', '/reexports', t), 403, `${who}: no re-exports`);
  { const j = await req('GET', '/reexports', T.joel); ok(j.status === 200 && Array.isArray(j.body) && j.body.length === 0, 'V3-85: a supplier loader (no warehouse) lists no goods transfers', j.status); }
  expectStatus(await req('POST', `/legs/${sh.legs[0].id}/acknowledgement`, T.yonas, { receiverName: 'Yonas', lines: [{ productId: 'p-b500', received: 116, damaged: 1, reason: 'Aliens' }] }), 422, 'B-08: a reason must come from the list');
  await enterTripCosts(env, sh.id); // V3-67: receiving waits for the trip costs
  r = await req('POST', `/legs/${sh.legs[0].id}/acknowledgement`, T.yonas, { receiverName: 'Yonas', lines: [{ productId: 'p-b500', received: 116, damaged: 1, reason: 'Theft/pilferage', remarks: '2 short, 1 broken' }] });
  ok(r.status === 201 && r.body.lines[0].reason === 'Theft/pilferage' && r.body.lines[0].expected === 118, 'Yonas acknowledges with a reason (stored)', r.body.lines);
  ok((await req('GET', `/reexports/${o.id}`, T.yonas)).body.status === 'Delivered', 'order: delivered');
  const j1 = (await req('GET', '/warehouse/stock?warehouseId=w-juba', T.yonas)).body.find((x: any) => x.productId === 'p-b500' && x.entityId === 'e-btw');
  ok(j1.transfersIn - (j0?.transfersIn ?? 0) === 116 && j1.short - (j0?.short ?? 0) === 2 && j1.held - (j0?.held ?? 0) === 115, 'Juba: +116 in, 2 short, 1 damaged → +115 held', [j0, j1]);
  const mv = await env.sql`select warehouse_id, kind, qty from stock_moves where ref = ${o.ref} order by id`;
  ok(mv.length === 3 && mv[0].kind === 'transferOut' && mv[0].warehouse_id === 'w-kgl' && mv[1].kind === 'transferIn' && mv[1].warehouse_id === 'w-juba' && mv[2].kind === 'damaged', 'stock moves: transfer out Gisenyi → transfer in + damaged Juba', mv);
  r = await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', entityId: 'e-btw', lines: [{ productId: 'p-b500', qty: 10, price: 30 }] });
  ok((await req('POST', `/reexports/${r.body.id}/cancel`, T.asie, { reason: 'Truck not available' })).body.status === 'Cancelled', 'an order not loaded can be cancelled');

  section('Money · B-04 agreed price and transport-fee tracking');
  r = await req('GET', '/finance/fees', T.tf);
  ok(r.status === 200 && r.body.length > 20 && ['Paid', 'Part paid', 'Not recorded'].every((s) => r.body.some((f: any) => f.status === s)), 'Testfie: fee status per trip (paid / part paid / not recorded)', r.body.length);
  ok(r.body.some((f: any) => f.flag === 'red') && r.body.some((f: any) => f.flag === 'amber') && r.body.every((f: any) => !('goods' in f) && !('landing' in f)), 'ageing flags amber / red; no goods value for Testfie');
  ok(r.body.some((f: any) => f.reexport && f.ref === o.ref), 're-export trucks are tracked too');
  const red = r.body.find((f: any) => f.flag === 'red');
  ok(red.ageDays >= 30 && ['Unpaid', 'Part paid'].includes(red.status), 'red = unpaid 30 days or more after loading', red);
  const nr = r.body.find((f: any) => f.status === 'Not recorded');
  expectStatus(await req('POST', `/shipments/${nr.shipmentId}/agreed-price`, T.tf, { amount: 1800, currency: 'USD', docRef: 'AGR-QA' }), 200, 'Testfie records the agreed price after loading');
  let fr = (await req('GET', '/finance/fees', T.tf)).body.find((f: any) => f.shipmentId === nr.shipmentId);
  ok(fr.status === 'Unpaid' && fr.agreedUsd === 1800, 'then the fee is unpaid', fr);
  r = await req('POST', '/finance/costs', T.tf, { shipmentId: nr.shipmentId, legId: fr.legs[0].id, kind: 'Taxes & duties', amount: 210, currency: 'USD', docRef: 'RRA-QA' });
  ok(r.status === 201 && r.body.legId === fr.legs[0].id, 'Testfie adds a truck expense on a leg', r.body);
  const tcost = fr.costs.find((x: any) => x.kind === 'Transport');
  expectStatus(await req('POST', '/finance/payments', T.kab, { shipmentId: nr.shipmentId, costId: tcost.id, amount: 100, reference: 'X' }), 403, 'Kabonge cannot record transport payments (V3-80: Testfie can, see the V3-80 group)');
  expectStatus(await req('POST', '/finance/payments', T.dir, { shipmentId: nr.shipmentId, costId: tcost.id, amount: 400, reference: 'MPESA QA1' }), 201, 'a director records a payment against a reference');
  fr = (await req('GET', '/finance/fees', T.dir)).body.find((f: any) => f.shipmentId === nr.shipmentId);
  // V3-70: the 2 short cases of this receipt are charged to the provider (taken off the balance)
  ok(fr.status === 'Part paid' && fr.paidUsd === 400 && Math.abs(fr.balanceUsd - (1400 - (fr.deductedUsd ?? 0))) < 0.005 && fr.references.includes('MPESA QA1'), 'part paid, balance 1,400 less missing cases, reference searchable', fr);
  for (const [who, t] of [['Kabonge', T.kab], ['Asie', T.asie], ['a loader', T.joel]] as const) expectStatus(await req('GET', '/finance/fees', t), 403, `${who}: no transport fees`);

  section('Money · PM-1 PM-2 several transport payments at once');
  {
    const R = (await req('GET', '/ref', T.dir)).body; const provOf = (truckId: string) => R.trucks.find((x: any) => x.id === truckId)?.providerId;
    const trips = (await req('GET', '/finance/trips', T.dir)).body as any[];
    const open = trips.flatMap((t: any) => { const k = t.costs.find((c: any) => c.kind === 'Transport'); if (!k || k.currency !== 'USD') return [];
      const bal = Math.round((k.amount - t.payments.filter((p: any) => p.costId === k.id).reduce((a: number, p: any) => a + p.amount, 0)) * 100) / 100;
      return bal > 1 ? [{ id: t.shipment.id, ref: t.shipment.ref, prov: provOf(t.shipment.legs[0].truckId), bal, at: t.shipment.legs[0].departedAt ?? '' }] : []; }).sort((a: any, b: any) => a.at.localeCompare(b.at));
    const provs = [...new Set(open.map((x: any) => x.prov))].filter((pv) => open.filter((x: any) => x.prov === pv).length >= 2);
    ok(provs.length >= 2, 'seed: two providers with at least two USD trucks to pay', provs);
    const [p1, p2] = provs; const a = open.filter((x: any) => x.prov === p1), b = open.filter((x: any) => x.prov === p2);
    const body = (groups: any[], extra: any = {}) => ({ reference: 'TT QA-BULK', method: 'Bank transfer', paidOn: today, note: 'QA', confirmUnusual: true, groups, ...extra });
    const g1 = { providerId: p1, lines: [{ shipmentId: a[0].id, amount: a[0].bal }, { shipmentId: a[1].id, amount: Math.round(a[1].bal / 2 * 100) / 100 }] }, g2 = { providerId: p2, lines: [{ shipmentId: b[0].id, amount: b[0].bal }] };
    const count = async () => (await env.sql`select count(*)::int n from trip_payments where reference = 'TT QA-BULK'`)[0].n;
    expectStatus(await req('POST', '/finance/payments/bulk', T.asie, body([g1])), 403, 'Asie cannot record payments in one go (same as a single payment)');
    expectStatus(await req('POST', '/finance/payments/bulk', T.kab, body([g1])), 403, 'Kabonge cannot either');
    let r = await req('POST', '/finance/payments/bulk', T.dir, body([g1, { providerId: p2, lines: [{ shipmentId: b[0].id, amount: b[0].bal + 50 }] }]));
    ok(r.status === 422 && r.body.shipmentId === b[0].id && /more than the balance/.test(r.body.title), 'over-payment on one truck: 422, the truck named', r.body);
    ok(await count() === 0, 'all or none: the good trucks of the same request are not paid either');
    r = await req('POST', '/finance/payments/bulk', T.dir, body([{ providerId: p2, lines: [{ shipmentId: a[0].id, amount: 1 }] }]));
    ok(r.status === 422 && r.body.shipmentId === a[0].id && /not .*'s/.test(r.body.title), 'a truck of another provider is refused', r.body);
    expectStatus(await req('POST', '/finance/payments/bulk', T.dir, body([g1, { providerId: p2, lines: [{ shipmentId: a[0].id, amount: 1 }] }])), 422, 'the same truck twice is refused');
    expectStatus(await req('POST', '/finance/payments/bulk', T.dir, body([g1], { reference: ' ' })), 422, 'the reference is needed');
    expectStatus(await req('POST', '/finance/payments/bulk', T.dir, body([g1], { paidOn: '2099-01-01' })), 422, 'the date paid cannot be after today');
    r = await req('POST', '/finance/payments/bulk', T.dir, body([g1, g2]));
    ok(r.status === 200 && r.body.payments.length === 3 && r.body.payments.every((p: any) => p.reference === 'TT QA-BULK' && p.method === 'Bank transfer' && p.paidOn === today), 'three payments in one request, one reference, date and method', r.body);
    ok(await count() === 3, 'one payment per truck in the database');
    const fr = (await req('GET', '/finance/fees', T.dir)).body; const st = (id: string) => fr.find((f: any) => f.shipmentId === id);
    ok(r.body.payments.some((p: any) => p.status === 'Pending approval') ? true : st(a[0].id).status === 'Paid', 'the oldest is paid in full (unless it waits for approval)', st(a[0].id));
    const [au] = await waitFor(async () => { const x = await env.sql`select summary, after from audit_log where path like ${'%/finance/payments/bulk'} and status < 300 order by id desc limit 1`; return x.length ? x : null; });
    ok(/^Payments to .+: 2 trucks, USD [\d,.]+; .+: 1 truck, USD [\d,.]+ · TT QA-BULK/.test(au.summary) && au.after.payments.length === 3 && au.after.note === 'QA', 'one audit row: "Payments to …: 2 trucks, USD …"', au);
    r = await req('POST', '/finance/payments/bulk', T.dir, body([{ providerId: p1, lines: [{ shipmentId: a[0].id, amount: 1 }] }], { reference: 'TT QA-BULK2' }));
    ok(r.status === 409 && /already paid/.test(r.body.title), 'a paid truck is refused', r.body);
  }

  section('Money · B-05 selling prices (directors) and new sales');
  r = await req('GET', '/selling-prices', T.dir);
  ok(r.status === 200 && r.body.length >= 12 && r.body.some((x: any) => x.warehouseId === 'w-juba'), 'seeded prices with history and a Juba price', r.body.length);
  for (const [who, t] of [['Kabonge', T.kab], ['Testfie', T.tf], ['Asie', T.asie], ['Yonas', T.yonas]] as const) {
    const pr = await req('GET', '/selling-prices', t); // V3-24: managers read the prices they sell at, their warehouses only
    const whs = who === 'Asie' ? ['w-kgl', 'w-goma'] : who === 'Yonas' ? ['w-juba'] : null;
    if (whs) ok(pr.status === 200 && pr.body.every((x: any) => !x.warehouseId || whs.includes(x.warehouseId)), `${who}: own warehouses' selling prices only`, pr.body); else expectStatus(pr, 403, `${who}: no selling prices`);
    expectStatus(await req('POST', '/selling-prices', t, { entityId: 'e-btw', productId: 'p-a300', price: 1 }), 403, `${who} cannot set a price`);
  }
  expectStatus(await req('POST', '/selling-prices', T.dir, { productId: 'p-a300', price: 16 }), 422, 'Group view: a price must name its company');
  expectStatus(await req('POST', '/selling-prices', T.dir, { entityId: 'e-btw', productId: 'p-a300', price: -1, from: 'x' }), 422, 'price and date validated');
  r = await req('POST', '/selling-prices', T.dir, { entityId: 'e-btw', productId: 'p-a300', warehouseId: 'w-kgl', price: 16.4, from: today, note: 'QA' });
  ok(r.status === 201 && r.body.price === 16.4 && r.body.warehouseId === 'w-kgl' && r.body.byUserId === 'u-daniel', 'a director sets a Gisenyi price from today', r.body);
  r = await req('POST', '/selling-prices', T.mic, { entityId: 'e-btw', productId: 'p-a300', price: 15.9, from: today }, { 'x-entity-id': 'e-btw' });
  ok(r.status === 201 && r.body.warehouseId === null, 'Michael sets the company-wide price (BTW)');

  section('Money · B-06/B-07 landed cost v2 and combined performance (directors)');
  r = await req('GET', '/reports/performance?level=product&targetMargin=0.2', T.dir);
  ok(r.status === 200 && r.body.rows.length >= 5 && r.body.allocation === 'quantity' && r.body.targetMargin === 0.2, 'performance by product', r.status);
  const pa = r.body.rows.find((x: any) => x.productId === 'p-a300');
  ok(pa.qtyReceived > 0 && pa.goodsCost > 0 && pa.truckCost > 0 && pa.warehouseCost > 0 && Math.abs(pa.landedCost - (pa.goodsCost + pa.truckCost + pa.warehouseCost)) < 0.05, 'landed = goods + truck + warehouse share', pa);
  ok(Math.abs(pa.landedPerUnit - pa.landedCost / pa.qtyReceived) < 0.001 && Math.abs(pa.profit - (pa.revenue - pa.cogs)) < 0.05 && pa.margin > 0 && pa.margin < 0.5, 'per unit = landed ÷ received; profit = revenue − cost of units sold', pa);
  ok(Math.abs(pa.priceForTarget - Math.round((pa.landedPerUnit / 0.8) * 100) / 100) < 0.011, 'target margin 20 %: price needed = landed per unit ÷ 0.8', pa.priceForTarget);
  const perf = r.body;
  ok(Math.abs(perf.waterfall[0].value - perf.totals.revenue) < 0.01 && Math.abs(perf.waterfall.at(-1).value - perf.netProfit) < 0.01 && perf.waterfall.map((s: any) => s.label).join() === 'Revenue,Goods,Truck,Warehouse,Other,Profit', 'waterfall revenue → goods → truck → warehouse → other → profit');
  const lv = await Promise.all(['warehouse', 'company', 'receiving', 'business'].map((level) => req('GET', `/reports/performance?level=${level}`, T.dir).then((x) => x.body)));
  const rev = (b: any) => Math.round(b.rows.reduce((a: number, x: any) => a + x.revenue, 0));
  ok(lv.every((b) => Math.abs(rev(b) - rev(perf)) <= 2), 'the levels add up to the same revenue', lv.map(rev));
  ok(lv[1].rows.length === 3 && lv[2].rows.map((x: any) => x.key).sort().join() === 'rc-asie,rc-yonas' && lv[3].rows.length === 1, 'levels: 3 companies, Asie / Yonas, whole business');
  ok(perf.byTruck.length > 0 && perf.byTruck.every((x: any) => Math.abs(x.total - (x.goods + x.truck + x.warehouse)) < 0.05), 'landed cost per truck');
  const one = (await req('GET', '/reports/performance?level=product', T.dir, undefined, { 'x-entity-id': 'e-kivu' })).body;
  ok(one.rows.every((x: any) => x.productId === 'p-e330' || x.revenue === 0), 'company scope (Kivu) narrows the report', one.rows.map((x: any) => x.productId));
  for (const [who, t] of [['Kabonge', T.kab], ['Testfie', T.tf], ['Asie', T.asie], ['Yonas', T.yonas], ['a loader', T.joel]] as const) expectStatus(await req('GET', '/reports/performance', t), 403, `${who}: no performance report`);

  // ---- docs/17 F4 (CHECKLIST F-0a): the USD 3,050,000 agreed price and the amount sanity rules -------------------------
  section('Money · amounts: seed fixed, sanity rules, data repair');
  const big = await env.sql`select amount, currency, amount_usd from trip_costs where kind = 'Transport' and amount = 3050000`;
  ok(big.length === 1 && big[0].currency === 'UGX' && big[0].amount_usd < 1000, 'seed: the 3,050,000 agreed price is UGX (≈ USD 800), not USD', big);
  const fz = (await req('GET', '/finance/fees', T.dir)).body as any[];
  ok(fz.every((f) => f.agreedUsd === null || f.agreedUsd <= 20000), 'transport fees: no agreed price above USD 20,000', Math.max(...fz.map((f) => f.agreedUsd ?? 0)));
  ok(fz.reduce((a, f) => a + Math.max(0, f.balanceUsd ?? 0), 0) < 200000, 'open balance in the tens of thousands, not USD 3 million');
  // the repair migration (0012) turns a cost written in USD for a loading agreed in UGX back into UGX
  await env.sql`update trip_costs set currency = 'USD', fx_rate = 1, amount_usd = amount where kind = 'Transport' and amount = 3050000`;
  const { readFileSync } = await import('node:fs'); const { join } = await import('node:path');
  await env.sql.unsafe(readFileSync(join(__dirname, '../../drizzle/0012_transport_cost_currency.sql'), 'utf8').replace(/--> statement-breakpoint/g, ''));
  const fixed = await env.sql`select currency, fx_rate, amount_usd from trip_costs where kind = 'Transport' and amount = 3050000`;
  ok(fixed[0]?.currency === 'UGX' && fixed[0].fx_rate > 3000 && fixed[0].amount_usd < 1000, 'migration 0012 repairs a cost stored in USD while its loading was agreed in UGX', fixed);
  const trip = fz.find((f) => f.status === 'Not recorded' && !f.reexport);
  ok(!!trip, 'a trip without an agreed price to try on');
  let a = await req('POST', `/shipments/${trip.shipmentId}/agreed-price`, T.tf, { amount: 3050000, currency: 'USD' });
  ok(a.status === 422 && a.body.code === 'impossible-amount' && /UGX/.test(a.body.title) && a.body.amountCheck?.looksLocal?.length > 0, 'USD 3,050,000 refused (422 impossible-amount), says it looks like UGX', a.body);
  a = await req('POST', `/shipments/${trip.shipmentId}/agreed-price`, T.tf, { amount: 1500 });
  ok(a.status === 422 && /currency/i.test(a.body.title), 'no currency → 422 (currency always explicit)', a.body);
  a = await req('POST', `/shipments/${trip.shipmentId}/agreed-price`, T.tf, { amount: 45000, currency: 'USD' });
  ok(a.status === 422 && a.body.code === 'unusual-amount' && /Are you sure/.test(a.body.title), 'USD 45,000 → 422 unusual-amount (asks to confirm)', a.body);
  a = await req('POST', `/shipments/${trip.shipmentId}/agreed-price`, T.tf, { amount: 45000, currency: 'USD', confirmUnusual: true });
  ok(a.status === 200 && a.body.amount === 45000, 'confirmed unusual price is saved', a.body);
  let au: any; for (let i = 0; i < 30 && !/unusual/.test(au?.summary ?? ''); i++) { [au] = await env.sql`select summary from audit_log where (path = ${`/v1/shipments/${trip.shipmentId}/agreed-price`} or path = ${`/shipments/${trip.shipmentId}/agreed-price`}) and status < 300 order by id desc limit 1`; if (!/unusual/.test(au?.summary ?? '')) await new Promise((r) => setTimeout(r, 150)); }
  ok(/unusual amount confirmed/.test(au?.summary ?? ''), 'the confirmation is audited', au);
  a = await req('POST', `/shipments/${trip.shipmentId}/agreed-price`, T.tf, { amount: 2_400_000, currency: 'UGX' });
  ok(a.status === 200 && a.body.currency === 'UGX' && a.body.amountUsd < 1000, 'UGX 2,400,000 is a normal agreed price', a.body);
  a = await req('POST', '/finance/costs', T.tf, { shipmentId: trip.shipmentId, kind: 'Other', amount: 40000, currency: 'USD' });
  ok(a.status === 422 && a.body.code === 'unusual-amount', 'trip expense USD 40,000 → unusual-amount', a.body);
  a = await req('POST', '/finance/costs', T.tf, { shipmentId: trip.shipmentId, kind: 'Other', amount: 40, currency: 'USD', confirmUnusual: false });
  ok(a.status === 201, 'trip expense USD 40 is fine', a.body);
  a = await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Rent', amount: 5000000, currency: 'USD' });
  ok(a.status === 422 && a.body.code === 'impossible-amount' && /RWF/.test(a.body.title), 'warehouse expense USD 5,000,000 refused, suggests RWF', a.body);
  a = await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Rent', amount: 500 });
  ok(a.status === 422 && /currency/i.test(a.body.title), 'warehouse expense without a currency → 422', a.body);
  a = await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Rent', amount: 5000000, currency: 'RWF' });
  ok(a.status === 201 && a.body.amountUsd > 2000 && a.body.amountUsd < 5000, 'the same amount in RWF is a normal rent', a.body);
  a = await req('POST', '/finance/payments', T.dir, { shipmentId: trip.shipmentId, costId: 'x', amount: -5, reference: 'neg' });
  ok(a.status === 422, 'negative payment refused', a.status);
}

