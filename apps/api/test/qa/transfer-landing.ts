// V3-75: a goods transfer starts from the sending warehouse's landing cost (recorded when loaded) and adds its own trip
// costs; the receiving warehouse manager sets the selling price there (own warehouse only) with a recommended price;
// directors see base → transfer costs → landing → recommended; every price is audited with who set it.
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function transferLandingSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken, tf: (await c.login('testfie')).accessToken, kab: (await c.login('kabonge')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown, headers?: Record<string, string>) => c.req(m, p, { token, body, headers });
  const near = (a: unknown, b: number, d = 0.011) => typeof a === 'number' && Math.abs(a - b) < d;
  const P = 'p-b500', E = 'e-btw';

  section('V3-75 · TL-1 the transfer starts from the sending warehouse\'s landing cost');
  const stock = (await req('GET', '/stock', T.dir)).body as any[];
  const atGis = stock.find((x) => x.warehouseId === 'w-kgl' && x.productId === P && x.entityId === E);
  ok(!!atGis && atGis.landedCostPerCase > 0, 'seed: Gisenyi holds the product with a landing cost', atGis);
  let r = await req('POST', '/reexports', T.asie, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', entityId: E, lines: [{ productId: P, qty: 100, price: 30 }], note: 'QA V3-75' });
  ok(r.status === 201, 'Asie raises a transfer Gisenyi → Juba (100 cases)', r.body);
  const o = r.body;
  r = await req('POST', `/reexports/${o.id}/load`, T.asie, { market: { company: 'QA Movers', reg: 'RAD 375V', driverName: 'QA Driver', driverPhone: '' }, loadedQty: { [P]: 100 } });
  ok(r.status === 200 && r.body.shipmentId, 'loaded: a new shipment', r.body);
  const shId = r.body.shipmentId as string;
  const [row] = await env.sql`select transfer_base from shipments where id = ${shId}`;
  const base = row?.transfer_base?.[P];
  ok(near(base, atGis.landedCostPerCase), `the base recorded at loading = Gisenyi's landing per case (${base} vs ${atGis.landedCostPerCase})`, row);
  const sh = (await req('GET', `/shipments/${shId}`, T.dir)).body;
  ok(sh.id === shId && !('transferBase' in sh), 'the recorded base is not sent with the shipment');
  // the transfer's own costs: transport 240 (common) + 60 for this product → (240 + 60) ÷ 100 = 3.00 a case
  await env.sql`insert into trip_costs (id, entity_id, shipment_id, kind, amount, currency, fx_rate, amount_usd, item, qty, unit_price, product_id) values
    (${'qa375-t-' + shId}, ${E}, ${shId}, 'Transport', 240, 'USD', 1, 240, null, null, null, null),
    (${'qa375-p-' + shId}, ${E}, ${shId}, 'Taxes & duties', 60, 'USD', 1, 60, 'Entry tax', 1, 60, ${P})`;
  // a later cost at Gisenyi must not move the transfer's base
  const later = stock.length ? (await env.sql`select s.id from shipments s where s.warehouse_id = 'w-kgl' and s.status = 'Acknowledged' and s.from_warehouse_id is null limit 1`)[0]?.id : null;
  if (later) await env.sql`insert into trip_costs (id, entity_id, shipment_id, kind, amount, currency, fx_rate, amount_usd, item, qty, unit_price) values (${'qa375-late'}, ${E}, ${later}, 'Other', 5000, 'USD', 1, 5000, 'Late invoice', 1, 5000)`;

  section('V3-75 · TM-1 the transfer view: stages, figures for directors only');
  let v = (await req('GET', `/reexports/transfer/${shId}`, T.dir)).body;
  ok(v.shipmentId === shId && v.fromWarehouseId === 'w-kgl' && v.toWarehouseId === 'w-juba' && v.orderId === o.id && !v.received && v.canSetPrice === false && v.lines?.[0]?.newPrice === 30, 'director: the transfer, not received yet (V3-85: the new price was set when raised; no pricing here)', v);
  ok(v.stages?.map((s: any) => s.key).join() === 'raised,loaded,road,received' && v.stages[0].at && v.stages[0].byName === 'Asie' && !v.stages[3].at, 'stages: raised by Asie, loaded, on the road, received (not yet)', v.stages);
  const d0 = v.lines?.find((l: any) => l.productId === P);
  ok(near(d0?.base, base) && near(d0?.transferCosts, 3) && near(d0?.landing, base + 3) && near(d0?.recommended, (base + 3) / 0.8, 0.02), `director: base ${base} → transfer costs 3.00 → landing at Juba ${d0?.landing} → recommended ${d0?.recommended} (20 %)`, d0);
  let m = (await req('GET', `/reexports/transfer/${shId}`, T.yonas)).body;
  const m0 = m.lines?.find((l: any) => l.productId === P);
  ok(m.showsLanding === true && near(m0?.recommended, d0?.recommended) && near(m0?.base, base) && near(m0?.landing, d0?.landing), 'Yonas (receiver at Juba): the recommended price and the landing per case, not the trip costs (V3-85)', m);
  expectStatus(await req('GET', `/reexports/transfer/${shId}`, T.kab), 403, 'a planner without goods transfers: no view');
  expectStatus(await req('GET', '/reexports/transfer/nope', T.dir), 404, 'unknown transfer: 404');

  section('V3-75 · receive; Juba\'s stock and losses use the landing at Juba');
  expectStatus(await req('POST', `/legs/${sh.legs[0].id}/dispatch`, T.asie, {}), [200, 201], 'Asie hands it over');
  r = await req('POST', `/legs/${sh.legs[0].id}/acknowledgement`, T.yonas, { receiverName: 'Yonas', lines: [{ productId: P, received: 98, damaged: 1, reason: 'Poor stacking', remarks: '2 short, 1 broken' }] });
  ok(r.status === 201, 'Yonas receives (2 short, 1 damaged)', r.body);
  const land = d0?.landing as number;
  const exp = await waitFor(async () => (await env.sql`select amount from warehouse_expenses where ack_id = ${r.body.id}`)[0]);
  ok(near(exp?.amount, land, 0.02), `damaged goods expense at Juba: 1 × ${land}`, exp);
  const ded = (await env.sql`select amount_usd from transport_deductions where ack_id = ${r.body.id}`)[0];
  ok(near(ded?.amount_usd, 2 * land, 0.03), `missing cases on the transporter: 2 × ${land}`, ded);
  v = (await req('GET', `/reexports/transfer/${shId}`, T.dir)).body;
  ok(v.received && near(v.lines.find((l: any) => l.productId === P).base, base), 'received; the base did not move after a later cost at Gisenyi', v.lines);
  ok(v.stages[3].at && v.stages[3].byName === 'Yonas', 'received stage: when and by Yonas', v.stages[3]);
  const list = (await req('GET', '/reexports', T.yonas)).body as any[];
  ok(list.find((x) => x.id === o.id)?.toPrice === 0, 'V3-85: nothing to price after receipt (the price set when raised applies)', list.find((x) => x.id === o.id));
  const applied = v.lines.find((l: any) => l.productId === P);
  ok(applied.price === 30 && applied.setHere && applied.priceById === 'u-asie', 'V3-85: the price Asie set when raising is in force at Juba', applied);

  section('V3-75 · TP-1 the receiving warehouse manager sets the price for their own warehouse only');
  m = (await req('GET', `/reexports/transfer/${shId}`, T.yonas)).body;
  ok(m.canSetPrice === false, 'V3-85: no pricing on the transfer page; Selling prices keeps its rules');
  ok((await req('GET', `/reexports/transfer/${shId}`, T.asie)).body.canSetPrice === false, 'Asie (the sending warehouse) may not');
  const rec = m.lines[0].recommended;
  expectStatus(await req('POST', '/selling-prices', T.yonas, { productId: P, warehouseId: 'w-kgl', price: 20, entityId: E }), 403, 'Yonas: Gisenyi\'s price, 403');
  expectStatus(await req('POST', '/selling-prices', T.yonas, { productId: P, price: 20, entityId: E }), 403, 'Yonas: a company-wide price, 403');
  expectStatus(await req('POST', '/selling-prices', T.asie, { productId: P, warehouseId: 'w-juba', price: 20, entityId: E }), 403, 'Asie: Juba\'s price, 403');
  expectStatus(await req('POST', '/selling-prices', T.tf, { productId: P, warehouseId: 'w-juba', price: 20, entityId: E }), 403, 'the truck follow-up officer: 403');
  expectStatus(await req('POST', '/selling-prices', T.yonas, { productId: P, warehouseId: 'w-kgl', price: 20, shipmentId: shId }), 403, 'a transfer does not open another warehouse');
  expectStatus(await req('POST', '/selling-prices', T.dir, { productId: P, warehouseId: 'w-kgl', price: 20, shipmentId: shId, entityId: E }), 422, 'a price naming a transfer must be for the warehouse it came to');
  r = await req('POST', '/selling-prices', T.yonas, { productId: P, warehouseId: 'w-juba', price: rec, shipmentId: shId, recommended: rec });
  ok(r.status === 201 && r.body.byUserId === 'u-yonas' && r.body.warehouseId === 'w-juba' && r.body.shipmentId === shId && r.body.entityId === E && r.body.at, 'Yonas accepts the recommended price for Juba (who, when and the transfer kept)', r.body);
  const audit = await waitFor(async () => (await env.sql`select summary, user_id from audit_log where record_type = 'selling-price' and record_id = ${P + '/w-juba'} and user_id = 'u-yonas' order by at desc limit 1`)[0]);
  ok(audit && /at .*Juba/.test(audit.summary) && audit.summary.includes(`recommended USD ${rec}`) && audit.user_id === 'u-yonas', 'audited: price, warehouse, recommended price and who', audit);
  m = (await req('GET', `/reexports/transfer/${shId}`, T.dir)).body;
  const set = m.lines.find((l: any) => l.productId === P);
  ok(near(set.price, rec) && set.setHere && set.priceById === 'u-yonas' && set.priceAt, 'directors see the price in force and who set it', set);
  r = await req('POST', '/selling-prices', T.dir, { productId: P, warehouseId: 'w-juba', price: rec + 1, entityId: E });
  ok(r.status === 201, 'a director overrides the price at Juba');
  m = (await req('GET', `/reexports/transfer/${shId}`, T.yonas)).body;
  ok(near(m.lines[0].price, rec + 1) && m.lines[0].priceById === 'u-daniel' && !m.lines[0].setHere, 'the director\'s later price is in force', m.lines[0]);
  const prices = (await req('GET', '/selling-prices', T.dir)).body as any[];
  ok(prices.some((x) => x.byUserId === 'u-yonas' && x.shipmentId === shId), 'the selling prices list keeps the manager\'s row');
}
