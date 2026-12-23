// V3-67: landing cost per product. Trip costs common to the truck and costs of one product; the common cost split in
// Settings; no receipt before the trip costs are entered (409); stock value at the landing cost of that warehouse; the
// suggested selling price on stock rows.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function landingSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, tf: (await c.login('testfie')).accessToken, asie: (await c.login('asie')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const near = (a: number, b: number, d = 0.011) => Math.abs(a - b) < d;

  section('V3-67 · landing cost per product, trip costs before receiving');
  // a truck on its way to one of Asie's warehouses with two products or more
  const shs = (await req('GET', '/shipments', T.dir)).body as any[];
  const sh = shs.find((s) => ['w-kgl', 'w-goma'].includes(s.warehouseId) && s.legs.length === 1 && ['In transit', 'Arrived', 'At checkpoint', 'Delayed'].includes(s.legs[0].status) && new Set(s.legs[0].lines.map((l: any) => l.productId)).size >= 2);
  ok(!!sh, 'seed: a truck on its way to Gisenyi or Goma with two products', shs.map((s) => [s.ref, s.warehouseId, s.legs[0]?.status, s.legs[0]?.lines.length]));
  if (!sh) return;
  const leg = sh.legs[0];
  await env.sql`delete from trip_costs where shipment_id = ${sh.id} and kind <> 'Transport'`;
  const full = leg.lines.map((l: any) => ({ productId: l.productId, received: l.loadedQty, damaged: 0 }));
  let r = await req('GET', `/finance/legs/${leg.id}/costs-entered`, T.asie);
  ok(r.status === 200 && r.body.entered === false && r.body.shipmentId === sh.id, 'the receiver reads that the costs are not entered (no amounts)', r.body);
  r = await req('POST', `/legs/${leg.id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines: full });
  ok(r.status === 409 && r.body.code === 'costs-missing' && r.body.title === 'Trip costs are not entered yet. Ask the truck follow-up officer to enter them.', 'no receipt before the trip costs are entered → 409', r.body);
  r = await req('POST', `/legs/${leg.id}/acknowledgement`, T.dir, { receiverName: 'QA Daniel', lines: full });
  ok(r.status === 409, 'a director neither', r.status);

  // the cost sheet: common lines and lines for each product
  const [pa, pb] = [...new Set<string>(leg.lines.map((l: any) => l.productId))];
  const put = (lines: any[]) => req('PUT', `/finance/trips/${sh.id}/cost-sheet`, T.tf, { currency: 'USD', lines });
  expectStatus(await put([{ item: 'Tax clearance', qty: 1, unitPrice: 5, productId: 'p-not-on-truck' }]), 422, 'a product that is not on the truck is refused');
  expectStatus(await put([{ item: 'Tax clearance', qty: 1, unitPrice: 5, productId: 42 }]), 422, 'a product that is not text is refused');
  r = await put([{ item: 'Entry cards', qty: 1, unitPrice: 100 }, { item: 'Tax clearance', qty: 1, unitPrice: 120, productId: pa }, { item: 'Tax clearance', qty: 1, unitPrice: 1000, productId: pb }]);
  ok(r.status === 200 && r.body.costs.filter((x: any) => x.item).length === 3 && r.body.costs.some((x: any) => x.productId === pa && x.amount === 120) && r.body.costs.some((x: any) => x.productId === pb && x.amount === 1000) && r.body.costs.some((x: any) => x.item === 'Entry cards' && !x.productId), 'the truck follow-up officer saves common and product costs, each line keeps its product', r.body);
  const stored = await env.sql`select item, product_id from trip_costs where shipment_id = ${sh.id} and item is not null order by amount`;
  ok(stored.map((x) => x.product_id).join() === `,${pa},${pb}`, 'stored: product_id empty for common, set for product lines', stored);
  r = await req('GET', `/finance/legs/${leg.id}/costs-entered`, T.asie);
  ok(r.body.entered === true, 'now the costs are entered', r.body);

  // landing cost per case per product: price + (common + own) ÷ cases, the common split from Settings
  const trip = async () => ((await req('GET', '/finance/trips', T.dir)).body as any[]).find((x) => x.shipment.id === sh.id);
  let t = await trip();
  const common = t.costs.filter((x: any) => !x.productId).reduce((a: number, x: any) => a + (x.amountUsd ?? x.amount), 0);
  const cases = (pid: string) => leg.lines.filter((l: any) => l.productId === pid).reduce((a: number, l: any) => a + l.loadedQty, 0);
  const line = (pid: string) => t.landingLines.find((x: any) => x.productId === pid);
  const all = leg.lines.reduce((a: number, l: any) => a + l.loadedQty, 0);
  // V3-72: by cases is the default: PO price + (common lines + agreed transport) ÷ all cases + own costs ÷ its cases
  ok(t.commonSplit === 'cases' && t.landingLines?.length >= 2, 'directors see the landing per product, split "by cases" by default (V3-72)', t.landingLines);
  ok(near(line(pa).perCase, line(pa).base + common / all + 120 / cases(pa)) && near(line(pb).perCase, line(pb).base + common / all + 1000 / cases(pb)), 'by cases: common ÷ all cases + own ÷ its cases (V3-72)', { common, all, a: line(pa), b: line(pb) });
  const tfTrip = ((await req('GET', '/finance/trips', T.tf)).body as any[]).find((x) => x.shipment.id === sh.id);
  ok(tfTrip && (tfTrip.landingLines?.length ?? 0) >= 2 && tfTrip.goods === undefined, 'V3-85: the truck follow-up officer sees the landing per product (cost sheet), not the goods value', tfTrip && { landingLines: tfTrip.landingLines?.length, goods: tfTrip.goods });

  expectStatus(await req('PUT', '/settings/money', T.dir, { commonSplit: 'half' }), 422, 'the split must be one of the list');
  expectStatus(await req('PUT', '/settings/money', T.dir, { targetMargin: 1.2 }), 422, 'target margin 0 to 90 %');
  expectStatus(await req('PUT', '/settings/money', T.tf, { commonSplit: 'full' }), 403, 'only directors and the administrator change it');
  r = await req('PUT', '/settings/money', T.dir, { commonSplit: 'full' });
  ok(r.status === 200 && r.body.commonSplit === 'full', 'a director sets "full on each product"', r.body);
  t = await trip();
  ok(near(line(pa).perCase, line(pa).base + (common + 120) / cases(pa)) && near(line(pb).perCase, line(pb).base + (common + 1000) / cases(pb)), 'full: each product carries all the common costs plus its own, per case', { common, a: line(pa), b: line(pb) });
  await req('PUT', '/settings/money', T.dir, { commonSplit: 'cases' });

  // receive, then the stock value of that warehouse takes this truck's landing into its running average (V3-87: the
  // stock card's weighted average; before V3-87 it was the average landing of every truck delivered there)
  t = await trip();
  const before = ((await req('GET', '/stock', T.dir)).body as any[]).find((x) => x.warehouseId === sh.warehouseId && x.productId === pa && x.entityId === sh.entityId);
  const q0 = Math.max(0, before?.closing ?? 0), a0 = before?.landedCostPerCase ?? 0, L = line(pa).perCase, n = cases(pa);
  r = await req('POST', `/legs/${leg.id}/acknowledgement`, T.asie, { receiverName: 'QA Uwase', lines: full });
  ok(r.status === 201, 'with the costs entered, the receiver receives', r.body);
  const want = (q0 * a0 + n * L) / (q0 + n);
  const stock = (await req('GET', '/stock', T.dir)).body as any[];
  const row = stock.find((x) => x.warehouseId === sh.warehouseId && x.productId === pa && x.entityId === sh.entityId);
  ok(row && row.closing === q0 + n && near(row.landedCostPerCase, want, 0.02), 'stock value: the truck\'s landing mixes into the running average of that product at that warehouse (V3-87)', { row: row?.landedCostPerCase, want, q0, a0, n, L });
  const money = (await req('GET', '/settings/money', T.dir)).body;
  ok(near(row.suggestedPrice, row.landedCostPerCase / (1 - (money.targetMargin ?? 0.2)), 0.02), 'suggested price = landing ÷ (1 − target margin)', { row, tm: money.targetMargin });
  const mine = ((await req('GET', '/stock', T.asie)).body as any[]).find((x) => x.warehouseId === sh.warehouseId && x.productId === pa && x.entityId === sh.entityId);
  ok(mine && near(mine.landedCostPerCase, row.landedCostPerCase) && near(mine.suggestedPrice, row.suggestedPrice), 'the warehouse manager sees the landing cost and the suggested price on their warehouse (V3-86)', mine);
}
