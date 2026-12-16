// Business rules over HTTP, against docs/inspiration requirements and packages/api/src/rules.ts.
import { payPo } from './pay';
import { client, enterTripCosts, expectStatus, ok, section, type Env } from './harness';

const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const BAD_SIG = 'data:image/png;base64,iVBORw0KGgo=';

export async function rulesSuite(env: Env) {
  const c = client(env.base);
  const T = {
    dir: (await c.login('daniel')).accessToken, plan: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken,
    asie: (await c.login('asie')).accessToken, acc: (await c.login('michael')).accessToken, tf: (await c.login('testfie')).accessToken, drv1: (await c.login('+254702750019', '1234')).accessToken,
  };
  const year = new Date().getFullYear();
  const ref = (await c.req('GET', '/ref', { token: T.dir })).body;

  section('Rules · config.toml injected (CONFIG_FILE: director approval on, ±5 %, no alternatives)');
  ok(ref.config?.approvals?.purchaseOrders === true && ref.config.loading.allowancePct === 5 && ref.config.loading.allowAlternatives === false, 'GET /ref carries the config file values', ref.config);

  section('Rules · purchase orders: created (no drafts), approval on, numbering, update = revision (docs/09 §4, PO-*)');
  const line = (truckNo: number, productId: string, qty: number, routeId: string, deliveredToId = 'rc-asie') => ({ truckNo, productId, qty, price: 999, routeId, deliveredToId });
  const create = (body: any) => c.req('POST', '/pos', { token: T.plan, body });
  expectStatus(await create({ entityId: 'e-btw', supplierId: 's-kbl', title: 'QA rules', lines: [] }), 422, 'a PO without lines is refused');
  expectStatus(await create({ entityId: 'e-btw', supplierId: 's-kbl', title: 'QA rules', lines: [line(1, 'p-a300', 0, 'r-nbo-goma')] }), 422, 'a line with 0 cases is refused');
  expectStatus(await create({ entityId: 'e-btw', supplierId: 's-kbl', title: '', lines: [line(1, 'p-a300', 10, 'r-nbo-goma')] }), 422, 'a PO needs a title');
  let r = await create({ entityId: 'e-btw', supplierId: 's-kbl', title: 'QA rules', lines: [line(1, 'p-a300', 1000, 'r-nbo-goma'), line(1, 'p-b500', 900, 'r-nbo-goma')] });
  const a = r.body;
  ok(r.status === 201 && a.status === 'Awaiting approval' && a.stage === 'Awaiting approval', 'approvals on: a created PO awaits a director (no draft object)', r.body);
  const b = (await create({ entityId: 'e-btw', supplierId: 's-kbl', title: 'QA rules b', lines: [line(1, 'p-a300', 100, 'r-nbo-goma')] })).body;
  const n = (await create({ entityId: 'e-nud', supplierId: 's-ubl', title: 'QA rules n', lines: [line(1, 'p-c200', 100, 'r-kla-kgl')] })).body;
  const num = (x: string) => +x.split('-').at(-1)!;
  ok(new RegExp(`^BTW-PO-${year}-\\d{4}$`).test(a.ref) && num(b.ref) === num(a.ref) + 1, `BTW refs are sequential per entity and year (${a.ref}, ${b.ref})`);
  ok(n.ref?.startsWith('NUD-PO-'), `NUD has its own sequence (${n.ref})`);
  const ap = (await c.req('GET', `/plans/${a.planId}`, { token: T.plan })).body;
  ok(ap.lines.every((l: any) => l.price === ref.priceList.find((x: any) => x.productId === l.productId).price), 'planner cannot override price list (§7.2)', ap.lines?.map((l: any) => l.price));
  ok(!((await c.req('GET', '/loadings?loadingPointId=s-kbl', { token: T.joel })).body as any[]).some((l) => l.poId === a.id), 'nothing to load while awaiting approval');
  expectStatus(await c.req('POST', `/pos/${a.id}/sent`, { token: T.plan }), 409, 'not sent to the supplier before approval');
  expectStatus(await c.req('POST', `/pos/${a.id}/decision`, { token: T.plan, body: { action: 'approved', signature: SIG } }), 403, 'a planner cannot approve');
  expectStatus(await c.req('POST', `/pos/${a.id}/decision`, { token: T.dir, body: { action: 'approved' } }), 422, 'approval needs a signature (PL-03)');
  expectStatus(await c.req('POST', `/pos/${a.id}/decision`, { token: T.dir, body: { action: 'rejected' } }), 422, 'reject needs a comment');
  expectStatus(await c.req('POST', `/pos/${a.id}/decision`, { token: T.dir, body: { action: 'approved', signature: BAD_SIG } }), 422, 'a corrupt signature image is refused at approval');
  expectStatus(await c.req('POST', `/pos/${a.id}/decision`, { token: T.dir, body: { action: 'maybe' } }), [400, 422], 'unknown decision rejected');
  r = await c.req('POST', `/pos/${a.id}/decision`, { token: T.dir, body: { action: 'approved', signature: SIG } });
  ok(r.status === 200 && r.body.status === 'Issued' && r.body.approval === 'director', 'director approves → issued (PO-01)', r.body);
  const poId = a.id;
  expectStatus(await c.req('POST', `/pos/${a.id}/decision`, { token: T.dir, body: { action: 'approved', signature: SIG } }), 409, 'cannot decide twice');
  r = await c.req('POST', `/pos/${b.id}/decision`, { token: T.dir, body: { action: 'rejected', comment: 'QA: not needed' } });
  ok(r.status === 200 && r.body.status === 'Deleted' && /Rejected by/.test(r.body.deleteReason), 'reject → soft-deleted with the comment', r.body);
  for (const [m, path] of [['POST', '/plans'], ['PUT', `/plans/${a.planId}`], ['POST', `/plans/${a.planId}/submit`], ['POST', `/plans/${a.planId}/decision`], ['POST', `/plans/${a.planId}/amendments`]] as const)
    expectStatus(await c.req(m, path, { token: T.dir, body: {} }), 404, `no draft endpoint: ${m} ${path.replace(a.planId, ':id')}`);
  const po = (await c.req('GET', `/pos/${poId}`, { token: T.plan })).body;
  ok(po.po.ref === a.ref && po.plan.lines.length === 2 && po.versions.length === 1 && po.versions[0].kind === 'original', 'PO carries its ref, lines and the original snapshot');
  const pdf = await c.req('GET', `/pos/${poId}/pdf`, { token: T.plan });
  ok(pdf.status === 200 && String(pdf.body).startsWith('%PDF'), 'PO PDF renders', { status: pdf.status, type: pdf.headers.get('content-type'), head: typeof pdf.body === 'string' ? pdf.body.slice(0, 60) : pdf.body });
  await env.sql`update pos set signature = ${BAD_SIG} where id = ${poId}`; // a corrupt image stored before validation existed
  const pdf2 = await c.req('GET', `/pos/${poId}/pdf`, { token: T.plan });
  ok(pdf2.status === 200 && String(pdf2.body).startsWith('%PDF'), 'PO PDF still renders when a stored signature image is corrupt', pdf2.status);
  await env.sql`update pos set signature = ${SIG} where id = ${poId}`;

  section('Rules · loading (LD-*, §7.3, §17.5)');
  const loadings = ((await c.req('GET', '/loadings?loadingPointId=s-kbl', { token: T.joel })).body as any[]).filter((l) => l.poId === poId);
  ok(loadings.length === 1 && loadings[0].lines.length === 2, 'one loading per truck, mixed-load truck has 2 lines', loadings);
  const ld = loadings[0];
  const qty = (o: number, p: number) => ({ [ld.lines[0].planLineId]: o, [ld.lines[1].planLineId]: p });
  const truck = ref.trucks.find((x: any) => x.reg === 'SSD 879T');
  await payPo(c, T.dir, 'e-btw', poId);
  expectStatus(await c.req('POST', `/loadings/${ld.id}/confirm`, { token: T.joel, body: { truckId: truck.id, driverId: 'd3', loadedQty: qty(1500, 900), agreedTransport: 1500 } }), 422, `over capacity (2,400 > ${truck.capacityCases}) refused`);
  r = await c.req('POST', `/loadings/${ld.id}/confirm`, { token: T.joel, body: { truckId: truck.id, driverId: 'd3', loadedQty: qty(1000, 800), agreedTransport: 1500 } });
  ok(r.status === 422 && /Below the 5% loading allowance/.test(r.body.title), 'config allowance (±5 %) enforced: 1,800 of 1,900 refused', r.body);
  r = await c.req('POST', `/loadings/${ld.id}/confirm`, { token: T.joel, body: { truckId: truck.id, driverId: 'd3', loadedQty: qty(1000, 880), agreedTransport: 1500, alternatives: [{ productId: 'p-a300', qty: 10 }] } });
  ok(r.status === 422 && /switched off/.test(r.body.title), 'alternatives refused when allow_alternatives = false', r.body);
  r = await c.req('POST', `/loadings/${ld.id}/confirm`, { token: T.joel, body: { truckId: truck.id, driverId: 'd3', loadedQty: qty(1000, 880), agreedTransport: 1500, documents: ['dn.jpg'] } });
  ok(r.status === 201 && r.body.poId !== poId && /-rev001$/.test((await c.req('GET', `/pos/${r.body.poId}`, { token: T.plan })).body.po.ref), 'a variance at loading revises the director-approved PO automatically (no approval needed)', r.body.poId);
  ok(r.status === 201 && r.body.legs[0].lines.find((l: any) => l.productId === 'p-b500').loadedQty === 880, 'loaded qty (with variance) recorded on the leg (LD-02)', r.body);
  const sh = r.body; const leg1 = sh.legs[0];
  expectStatus(await c.req('POST', `/loadings/${ld.id}/confirm`, { token: T.joel, body: { truckId: truck.id, driverId: 'd3', loadedQty: qty(10, 10), agreedTransport: 1 } }), 409, 'cannot load the same truck line twice');
  const queue = (await c.req('GET', '/waiting?loadingPointId=s-kbl', { token: T.joel })).body as any[];
  ok(!queue.some((w) => w.truckId === truck.id && w.status === 'Waiting'), 'loaded truck leaves the waiting list');

  section('Rules · onward shipment, acknowledgement, stock (doc 08 §2, AK-*, IN-*)');
  const stockAt = async (wh: string, pid: string, entityId: string = sh.entityId) => ((await c.req('GET', '/stock', { token: T.dir })).body as any[]).find((x) => x.entityId === entityId && x.warehouseId === wh && x.productId === pid) ?? { received: 0, closing: 0, inTransit: 0, transfersIn: 0, transfersOut: 0 };
  const kglBefore = await stockAt('w-kgl', 'p-a300'); const gomaBefore = await stockAt('w-goma', 'p-a300');
  ok(gomaBefore.inTransit >= 1000, 'in-transit stock shows at the final warehouse before arrival (IN-01)', gomaBefore);
  expectStatus(await c.req('POST', `/legs/${leg1.id}/split`, { token: T.tf, body: { checkpointId: 'cp-gisenyi-wh' } }), 200, 'the truck follow-up officer makes the Gisenyi warehouse the first destination');
  await c.req('POST', `/legs/${leg1.id}/dispatch`, { token: T.joel, body: {} });
  const lines1 = [{ productId: 'p-a300', expected: 1, received: 990, damaged: 4, reason: 'Breakage in transit', remarks: '10 short' }, { productId: 'p-b500', expected: 1, received: 880, damaged: 0 }];
  await enterTripCosts(env, sh.id); // V3-67: receiving waits for the trip costs
  r = await c.req('POST', `/legs/${leg1.id}/acknowledgement`, { token: T.asie, body: { receiverName: 'QA Uwase', lines: lines1, signature: SIG } });
  ok(r.status === 201 && r.body.isFinal === false && r.body.lines[0].expected === 1000, 'acknowledgement short of the planned destination; expected taken from the loading (not the client)', r.body);
  const kglMid = await stockAt('w-kgl', 'p-a300');
  ok(kglMid.received - kglBefore.received === 990 && kglMid.closing - kglBefore.closing === 986, 'goods post into Gisenyi stock on acknowledgement: +990 received, 4 damaged (doc 08 §2)', { kglBefore, kglMid });
  const first = (await c.req('GET', `/shipments/${sh.id}`, { token: T.dir })).body;
  ok(first.status === 'Acknowledged' && first.warehouseId === 'w-kgl' && first.plannedWarehouseId === 'w-goma', 'first shipment ends at Gisenyi (planned Goma kept)', first);
  const notes = (await c.req('GET', '/notifications', { token: T.dir })).body as any[];
  ok(notes.some((x) => x.title === 'Delivery discrepancy' && x.body.includes(sh.ref)), 'discrepancy alert raised (AK-04)');
  expectStatus(await c.req('POST', `/legs/${leg1.id}/acknowledgement`, { token: T.asie, body: { receiverName: 'again', lines: lines1 } }), 409, 'cannot acknowledge twice');
  // V3-47 (QA-9): the onward truck must be free; RAE 551F is on a trip in the seed, the truck that just delivered goes on
  const t8 = ref.trucks.find((x: any) => x.id === leg1.truckId);
  expectStatus(await c.req('POST', `/shipments/${sh.id}/send-on`, { token: T.asie, body: { routeId: 'r-nbo-kgl', truckId: t8.id, driverId: 'd5' } }), 422, 'onward route must start at the warehouse where the goods were received');
  expectStatus(await c.req('POST', `/shipments/${sh.id}/send-on`, { token: T.asie, body: { routeId: 'r-kgl-goma', truckId: t8.id, driverId: 'd5', lines: [{ productId: 'p-a300', loadedQty: 10_000_000 }] } }), 422, 'cannot send on more than is in stock');
  r = await c.req('POST', `/shipments/${sh.id}/send-on`, { token: T.asie, body: { routeId: 'r-kgl-goma', truckId: t8.id, driverId: 'd5' } });
  const sh2 = r.body; const leg2 = sh2?.legs?.[0];
  ok(r.status === 201 && sh2.id !== sh.id && sh2.ref !== sh.ref && sh2.parentShipmentId === sh.id && sh2.originShipmentId === sh.id && sh2.fromWarehouseId === 'w-kgl' && sh2.warehouseId === 'w-goma', 'send-on creates a NEW shipment linked to the first (doc 08 §2)', sh2);
  ok(leg2?.lines.find((l: any) => l.productId === 'p-a300').loadedQty === 986, 'onward shipment carries the GOOD quantity received (990 − 4 damaged)', leg2?.lines);
  ok((await stockAt('w-kgl', 'p-a300')).closing === kglMid.closing - 986, 'stock leaves Gisenyi at dispatch (transfer out 986)');
  await c.req('POST', `/legs/${leg2.id}/dispatch`, { token: T.asie, body: {} });
  await c.req('POST', `/legs/${leg2.id}/passes`, { token: T.tf, body: { checkpointId: 'cp-goma', kind: 'arrived' } });
  await enterTripCosts(env, sh2.id);
  r = await c.req('POST', `/legs/${leg2.id}/acknowledgement`, { token: T.asie, body: { receiverName: 'QA Goma', lines: [{ productId: 'p-a300', expected: 0, received: 986, damaged: 1, reason: 'Poor stacking', remarks: '1 crushed' }, { productId: 'p-b500', expected: 0, received: 880, damaged: 0 }], signature: SIG } });
  ok(r.status === 201 && r.body.isFinal === true, 'final acknowledgement at Goma', r.body);
  const gomaAfter = await stockAt('w-goma', 'p-a300');
  ok(gomaAfter.transfersIn - (gomaBefore.transfersIn ?? 0) === 986 && gomaAfter.closing - gomaBefore.closing === 985, 'stock posts into Goma on acknowledgement: +986 transfer in, 1 damaged (AK-05)', { gomaBefore, gomaAfter });
  const final = (await c.req('GET', `/shipments/${sh2.id}`, { token: T.dir })).body;
  ok(final.status === 'Acknowledged', 'onward shipment status derived = Acknowledged (DS-05)', final.status);
  const jr = (await c.req('GET', `/shipments/${sh2.id}/journey`, { token: T.dir })).body as any[];
  ok(Array.isArray(jr) && jr.length === 2 && jr[0].shipmentId === sh.id && jr[0].received === 1870 && jr[1].loaded === 1866 && jr[1].received === 1866, 'journey: loaded vs received per shipment, origin first', jr);
  const ackPdf = await c.req('GET', `/acks/${r.body.id}/pdf`, { token: T.asie });
  ok(ackPdf.status === 200 && String(ackPdf.body).startsWith('%PDF'), 'acknowledgement PDF (AK-03)', { status: ackPdf.status, head: typeof ackPdf.body === 'string' ? ackPdf.body.slice(0, 60) : ackPdf.body });

  section('Rules · sales & stock limits (SL-02)');
  const kgl = await stockAt('w-kgl', 'p-e330', 'e-kivu');
  const sale = (qty: number, override = false) => ({ entityId: 'e-kivu', warehouseId: 'w-kgl', customer: 'QA', kind: 'Cash', lines: [{ productId: 'p-e330', qty, price: 20 }], currency: 'USD', paid: 0, at: new Date().toISOString(), override });
  expectStatus(await c.req('POST', '/sales', { token: T.dir, body: sale(kgl.closing + 1) }), 422, `sale above stock (${kgl.closing}) blocked`);
  expectStatus(await c.req('POST', '/sales', { token: T.asie, body: sale(kgl.closing + 1, true) }), 403, 'receivers record no sales (directors only, §7)');
  r = await c.req('POST', '/sales', { token: T.dir, body: sale(kgl.closing + 1, true) });
  ok(r.status === 201, 'director override records the sale', r.body);
  ok((await stockAt('w-kgl', 'p-e330', 'e-kivu')).closing === -1, 'stock goes negative only through the audited override', (await stockAt('w-kgl', 'p-e330', 'e-kivu')).closing);
  r = await c.req('POST', '/sales', { token: T.dir, body: { ...sale(1), lines: [{ productId: 'p-e330', qty: 1, price: 20 }], paid: 0 } });
  ok(r.status === 422, 'with stock at −1, even 1 case is blocked', r.body);

  section('Rules · trip financials & landing cost (FN-*, §17.6)');
  const trips0 = (await c.req('GET', '/finance/trips', { token: T.acc })).body as any[];
  const trip0 = trips0.find((x) => x.shipment.id === sh.id);
  ok(trip0 && trip0.transport === 0 && trip0.agreedRecorded === false, 'the loader recorded no price: agreed transport "not recorded yet" (A-04)', trip0 && { transport: trip0.transport, agreedRecorded: trip0.agreedRecorded });
  expectStatus(await c.req('POST', `/shipments/${sh.id}/agreed-price`, { token: T.joel, body: { amount: 1500, currency: 'USD' } }), 403, 'a loader cannot record the agreed price');
  expectStatus(await c.req('POST', `/shipments/${sh.id}/agreed-price`, { token: T.tf, body: { amount: 0 } }), 422, 'agreed price must be above zero');
  expectStatus(await c.req('POST', `/shipments/${sh.id}/agreed-price`, { token: T.tf, body: { amount: 1500, currency: 'USD', docRef: 'QA agreed' } }), 200, 'Testfie records the agreed price after loading');
  const trips = (await c.req('GET', '/finance/trips', { token: T.acc })).body as any[];
  const trip = trips.find((x) => x.shipment.id === sh.id);
  // V3-70: this truck was received short: the missing cases charged to the provider come off the balance
  ok(trip && trip.transport === 1500 && Math.abs(trip.balance - (1500 - (trip.deductedUsd ?? 0))) < 0.005, 'the agreed price becomes the trip\'s Transport cost', trip && { transport: trip.transport, balance: trip.balance, deducted: trip.deductedUsd });
  const cost = trip.costs.find((x: any) => x.kind === 'Transport');
  await c.req('POST', '/finance/costs', { token: T.acc, body: { shipmentId: sh.id, kind: 'Taxes & duties', amount: 2000, currency: 'USD', docRef: 'QA-TAX' } });
  const threshold = ref.settings.paymentApprovalThreshold;
  r = await c.req('POST', '/finance/payments', { token: T.acc, body: { shipmentId: sh.id, costId: cost.id, amount: threshold - 1, reference: 'QA small' } });
  ok(r.body.status === 'Paid', `payment ≤ threshold (${threshold}) is paid at once`, r.body);
  r = await c.req('POST', '/finance/payments', { token: T.acc, body: { shipmentId: sh.id, costId: cost.id, amount: threshold + 1, reference: 'QA big' } });
  ok(r.body.status === 'Pending approval', 'payment above threshold waits for a director (FN-03)', r.body);
  expectStatus(await c.req('POST', `/finance/payments/${r.body.id}/approve`, { token: T.tf }), 403, 'the truck follow-up officer cannot approve');
  expectStatus(await c.req('POST', `/finance/payments/${r.body.id}/approve`, { token: T.dir }), 200, 'director approves');
  expectStatus(await c.req('POST', '/finance/payments', { token: T.acc, body: { shipmentId: sh.id, costId: cost.id, amount: 1500, reference: 'QA overpay' } }), 422, 'overpaying a cost is refused');
  expectStatus(await c.req('POST', '/finance/payments', { token: T.acc, body: { shipmentId: sh.id, costId: 'cost-of-another-trip', amount: 1, reference: 'QA' } }), 422, 'cost line must belong to the trip');
  const t2 = ((await c.req('GET', '/finance/trips', { token: T.acc })).body as any[]).find((x) => x.shipment.id === sh.id);
  const goods = 1000 * ref.priceList.find((x: any) => x.productId === 'p-a300').price + 880 * ref.priceList.find((x: any) => x.productId === 'p-b500').price;
  ok(Math.abs(t2.goods - goods) < 0.01 && Math.abs(t2.landing - (goods + 1500 + 2000)) < 0.01 && Math.abs(t2.perCase - t2.landing / 1880) < 0.01, 'landing cost = goods + transport + taxes; per case over cases loaded', { goods: t2.goods, landing: t2.landing, perCase: t2.perCase });

  section('Rules · ETA, overdue, dwell, undo (TR-04, §17.5)');
  const work = (await c.req('GET', '/field/driver', { token: T.drv1 })).body;
  const trip1 = work.trips[0];
  ok(trip1 && ['Early', 'On time', 'Late'].includes(trip1.eta.state) && typeof trip1.eta.hours === 'number', `driver working set has ETA (${trip1?.eta.state} ${trip1?.eta.hours} h)`);
  ok(trip1.overdue === null || typeof trip1.overdue?.hours === 'number', 'overdue computed', trip1.overdue);
  const legK = trip1.leg; const next = legK.passes.find((x: any) => !x.arrivedAt);
  const lateBefore = trip1.eta;
  r = await c.req('POST', `/legs/${legK.id}/passes`, { token: T.drv1, headers: { 'x-channel': 'app' }, body: { checkpointId: next.checkpointId, kind: 'arrived' } });
  ok(r.status === 200 && r.body.passes.find((x: any) => x.checkpointId === next.checkpointId).source === 'driver', 'driver check-in recorded with source driver');
  expectStatus(await c.req('POST', `/legs/${legK.id}/passes/${next.checkpointId}/undo`, { token: T.drv1, body: { kind: 'arrived' } }), 200, 'driver undoes own check-in within 10 min');
  const old = new Date(Date.now() - 20 * 60_000).toISOString();
  await c.req('POST', `/legs/${legK.id}/passes`, { token: T.drv1, headers: { 'x-channel': 'app' }, body: { checkpointId: next.checkpointId, kind: 'arrived', at: old } });
  expectStatus(await c.req('POST', `/legs/${legK.id}/passes/${next.checkpointId}/undo`, { token: T.drv1, body: { kind: 'arrived' } }), 422, 'undo after 10 min refused for the driver');
  expectStatus(await c.req('POST', `/legs/${legK.id}/passes/${next.checkpointId}/undo`, { token: T.tf, body: { kind: 'arrived' } }), 200, 'office can correct any time');
  const audit = await env.sql`select count(*)::int as n from audit_log where method = 'UNDO'`;
  ok(audit[0].n >= 2, 'undo is audited', audit[0]);
  const after = (await c.req('GET', '/field/driver', { token: T.drv1 })).body.trips[0];
  ok(after.leg.passes.find((x: any) => x.checkpointId === next.checkpointId).arrivedAt === undefined, 'after undo the checkpoint is open again');
  ok(after.eta.state === lateBefore.state, 'ETA recomputed back to the pre-check-in state', { before: lateBefore, after: after.eta });
  const future = new Date(Date.now() + 6 * 3600_000).toISOString();
  r = await c.req('POST', `/legs/${legK.id}/passes`, { token: T.drv1, headers: { 'x-channel': 'app' }, body: { checkpointId: next.checkpointId, kind: 'arrived', at: future } });
  ok(r.status >= 400, `check-in time far in the future is refused (${r.status})`, r.body?.passes?.find?.((x: any) => x.checkpointId === next.checkpointId));

  section('Rules · velocity classes & flags (§9)');
  const vel = (await c.req('GET', '/analytics/velocity', { token: T.dir })).body as any[];
  const th = (await c.req('GET', '/ref', { token: T.dir })).body.settings.thresholds ?? { fast: 120, normal: 80, slow: 40, deadDays: 30 };
  const expected = (v: any) => (v.daysSinceSale >= th.deadDays && v.cover > 0 ? 'Stagnant' : v.index >= th.fast ? 'Fast' : v.index >= th.normal ? 'Normal' : v.index >= th.slow ? 'Slow' : 'Stagnant');
  const wrong = vel.filter((v) => v.cls !== expected(v) && !(v.daysSinceSale >= th.deadDays));
  ok(vel.length > 5 && !wrong.length, `velocity classes follow the index thresholds (${vel.length} rows)`, wrong.slice(0, 3));
  ok(vel.filter((v) => v.flags.includes('stock-out-risk')).every((v) => v.cls === 'Fast'), 'stock-out risk only on Fast items');
  ok(vel.filter((v) => v.flags.includes('overstock')).every((v) => v.cover > (th.overstockDays ?? 60)), 'overstock only above cover limit');
  r = await c.req('PUT', '/analytics/thresholds', { token: T.dir, body: { fast: 500 } });
  const vel2 = (await c.req('GET', '/analytics/velocity', { token: T.dir })).body as any[];
  ok(vel2.every((v) => v.cls !== 'Fast' || v.index >= 500), 'raising the Fast threshold reclassifies immediately', vel2.filter((v) => v.cls === 'Fast').map((v) => v.index));
  expectStatus(await c.req('PUT', '/analytics/thresholds', { token: T.dir, body: { fast: -5 } }), [400, 422], 'nonsense thresholds refused');
  await c.req('PUT', '/analytics/thresholds', { token: T.dir, body: { fast: 120 } });
  return { sh };
}
