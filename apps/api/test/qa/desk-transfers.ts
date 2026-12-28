// V3-88: the Truck desk Goods transfers tab, on the server. The transport manager (Testfie) lists the company's transfers,
// assigns a truck (it then waits to load at the warehouse: busy for the PO queues and the other transfers), loads with the
// agreed price, enters the trip costs and pays the transporter (one truck and several at once). Loaders and warehouse
// managers can't pay. The tab's data (transfers, trips, fees) is scoped to the company asked for.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function deskTransfersSuite(env: Env) {
  const c = client(env.base);
  const login = async (who: string) => (await c.login(who)).accessToken;
  const T = { tf: await login('testfie'), dir: await login('daniel'), gl: await login('gis-loader'), asie: await login('asie'), yonas: await login('yonas') };
  const req = (m: string, p: string, token: string, body?: unknown, headers?: Record<string, string>) => c.req(m, p, { token, body, headers });
  const E = 'e-btw', H = { 'X-Entity-Id': E }, P = 'p-b500';
  const today = new Date().toISOString().slice(0, 10);
  const raise = () => req('POST', '/reexports', T.tf, { fromWarehouseId: 'w-kgl', toWarehouseId: 'w-juba', entityId: E, lines: [{ productId: P, qty: 10, price: 30 }] }, H);

  section('V3-88 · Testfie lists the company\'s transfers, trips and fees');
  let r = await req('GET', '/reexports', T.tf, undefined, H);
  ok(r.status === 200 && (r.body as any[]).length > 0 && (r.body as any[]).every((x) => x.entityId === E), 'the transfers of the company asked for only', r.status);
  const fees0 = (await req('GET', '/finance/fees', T.tf, undefined, H)).body as any[];
  ok(fees0.every((x) => x.entityId === E), 'the fees of that company only');
  ok(((await req('GET', '/finance/trips', T.tf, undefined, H)).body as any[]).every((x) => x.shipment.entityId === E), 'the trips of that company only');
  const other = (await req('GET', '/me', T.tf)).body?.allowedEntityIds?.find((x: string) => x !== E);
  if (other) ok(((await req('GET', '/reexports', T.tf, undefined, { 'X-Entity-Id': other })).body as any[]).every((x) => x.entityId === other), `in ${other}: only its transfers`);

  section('V3-88 · the assigned truck waits to load at the warehouse');
  const a = (await raise()).body, b = (await raise()).body;
  ok(a?.id && b?.id, 'Testfie raises two transfers', a);
  const busy = new Set(((await req('GET', '/trucks/busy', T.tf)).body as any[]).map((x) => x.truckId));
  const trucks = (await req('GET', '/ref', T.dir)).body.trucks as any[];
  const free = trucks.filter((t) => t.active !== false && !busy.has(t.id) && t.defaultDriverId);
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: free[0].id, driverId: free[0].defaultDriverId }, H);
  ok(r.status === 200 && r.body.truckId === free[0].id, 'Testfie assigns a truck', r.body);
  const bz = ((await req('GET', '/trucks/busy', T.tf)).body as any[]).find((x) => x.truckId === free[0].id);
  ok(bz?.why === 'queued' && /waiting to load at/.test(bz.place), 'it shows as waiting to load at the warehouse', bz);
  r = await req('POST', `/reexports/${b.id}/truck`, T.tf, { truckId: free[0].id, driverId: free[0].defaultDriverId }, H);
  ok(r.status === 409 && /waiting list/.test(JSON.stringify(r.body)), 'another transfer can\'t take it (409)', r.body);
  const lp = (await req('GET', '/ref', T.dir)).body.suppliers[0].id;
  r = await req('POST', `/loading-points/${lp}/waiting`, T.tf, { truckId: free[0].id, driverId: free[0].defaultDriverId, entityId: E }, H);
  ok(r.status === 409 && /waiting list/.test(JSON.stringify(r.body)), 'a PO queue can\'t take it (409)', r.body);
  r = await req('POST', `/reexports/${a.id}/truck`, T.tf, { truckId: free[0].id, driverId: free[0].defaultDriverId }, H);
  ok(r.status === 200, 'the same transfer can keep its own truck', r.body);

  section('V3-88 · load with the agreed price, trip costs');
  r = await req('POST', `/reexports/${a.id}/load`, T.tf, { truckId: free[0].id, driverId: free[0].defaultDriverId, agreedTransport: 420, transportCurrency: 'USD' }, H);
  ok(r.status === 200 && r.body.status === 'Loaded', 'Testfie loads it on its truck with the agreed price', r.body);
  const shA = r.body.shipmentId as string;
  let fee = ((await req('GET', '/finance/fees', T.tf, undefined, H)).body as any[]).find((x) => x.shipmentId === shA);
  ok(fee?.reexport === true && fee.agreed?.amount === 420 && fee.agreed?.currency === 'USD' && !!fee.providerId && fee.status === 'Unpaid', 'the trip is in the fees: goods transfer, transporter, agreed price', fee);
  r = await req('POST', `/reexports/${b.id}/load`, T.gl, { market: { company: 'QA Desk', reg: 'RAD 388Q', driverName: 'QA Desk Driver' }, agreedTransport: 999, transportCurrency: 'USD' }, H);
  ok(r.status === 200, 'the Gisenyi loader loads the other one (market truck)', r.body);
  const shB = r.body.shipmentId as string;
  fee = ((await req('GET', '/finance/fees', T.tf, undefined, H)).body as any[]).find((x) => x.shipmentId === shB);
  ok(fee && fee.agreed === null && fee.status === 'Not recorded', 'a loader\'s agreed price is ignored', fee);
  r = await req('POST', `/shipments/${shB}/agreed-price`, T.tf, { amount: 380, currency: 'USD', confirmUnusual: true }, H);
  ok(r.status === 200 || r.status === 201, 'Testfie records its agreed price after loading', r.body);
  r = await req('PUT', `/finance/trips/${shA}/no-extra-costs`, T.tf, { on: true }, H);
  ok(r.status === 200, 'Testfie marks one "No extra costs"', r.body);
  ok((await req('GET', `/reexports/transfer/${shA}`, T.tf)).body.costsEntered === true, 'its trip costs step is done');

  section('V3-88 · paying transfer trips');
  const fees = (await req('GET', '/finance/fees', T.tf, undefined, H)).body as any[];
  const fa = fees.find((x) => x.shipmentId === shA), fb = fees.find((x) => x.shipmentId === shB);
  const tc = (f: any) => f.costs.find((k: any) => k.kind === 'Transport').id;
  const one = (f: any, amount: number, reference: string) => ({ shipmentId: f.shipmentId, costId: tc(f), amount, reference, kind: 'Payment', method: 'Bank transfer', paidOn: today, confirmUnusual: true });
  for (const [who, tk] of [['the Gisenyi loader', T.gl], ['Asie (warehouse manager)', T.asie], ['Yonas (warehouse manager)', T.yonas]] as const)
    expectStatus(await req('POST', '/finance/payments', tk, one(fa, 10, 'QA-V388-X'), H), 403, `${who} can't pay a transfer trip`);
  r = await req('POST', '/finance/payments', T.tf, one(fa, 420, 'QA-V388-1'), H);
  ok(r.status === 201 && r.body.status === 'Paid', 'Testfie pays one transfer trip (under the limit)', r.body);
  ok(((await req('GET', '/finance/fees', T.tf, undefined, H)).body as any[]).find((x) => x.shipmentId === shA)?.status === 'Paid', 'that trip is paid');
  r = await req('POST', '/finance/payments/bulk', T.tf, { reference: 'QA-V388-BULK', method: 'Bank transfer', paidOn: today, confirmUnusual: true, groups: [{ providerId: fb.providerId, lines: [{ shipmentId: shB, amount: 380 }] }] }, { ...H, 'idempotency-key': 'qa-v388-bulk' });
  ok(r.status === 200 && r.body.payments?.length === 1, 'Testfie pays a transfer trip with Several trucks', r.body);
}
