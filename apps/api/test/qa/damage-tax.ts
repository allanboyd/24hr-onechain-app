// V3-68: damaged or short cases on a receipt become a "Damaged goods" expense of the receiving warehouse (lost cases ×
// landing cost per case, USD, reference = the shipment, one per receipt, directors change it); a tax rate (0 to 100) on every
// warehouse expense, with the tax stored and USD = the total with tax.
import { client, enterTripCosts, expectStatus, ok, section, type Env } from './harness';

export async function damageTaxSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const today = new Date().toISOString().slice(0, 10);
  const r2 = (n: number) => Math.round(n * 100) / 100;

  section('V3-68 · damaged goods on a receipt are a warehouse expense');
  const ref = (await req('GET', '/ref', T.dir)).body;
  const whOfCp = new Map<string, any>(ref.warehouses.map((w: any) => [w.checkpointId, w]));
  const ships = (await req('GET', '/shipments', T.dir)).body as any[];
  const cand = ships.flatMap((s) => s.legs.map((l: any) => ({ s, l }))).find((x) => !['Acknowledged', 'Cancelled', 'Planned'].includes(x.l.status) && whOfCp.has(x.l.toId) && x.l.lines.some((y: any) => y.loadedQty > 10));
  ok(!!cand, 'a truck on its way to a warehouse', ships.length);
  if (!cand) return;
  const wh = whOfCp.get(cand.l.toId);
  const first = cand.l.lines.find((y: any) => y.loadedQty > 10);
  // V3-67: receiving waits for the trip costs; the loss is valued at that product's landing per case on this shipment
  await enterTripCosts(env, cand.s.id);
  const trip = ((await req('GET', '/finance/trips', T.dir)).body as any[]).find((x) => x.shipment.id === cand.s.id);
  const each = trip?.landingLines?.find((x: any) => x.productId === first.productId)?.perCase;
  ok(typeof each === 'number' && each > 0, 'landing cost per case of the product on this shipment', each);
  const lines = cand.l.lines.map((y: any) => (y === first ? { productId: y.productId, received: y.loadedQty - 2, damaged: 3, reason: 'Breakage in transit', remarks: '3 crushed, 2 missing' } : { productId: y.productId, received: y.loadedQty, damaged: 0 }));
  let r = await req('POST', `/legs/${cand.l.id}/acknowledgement`, T.dir, { receiverName: 'QA receiver', lines });
  ok(r.status === 201, 'the receipt is saved', [r.status, r.body]);
  const ack = r.body;
  const rows = await env.sql`select * from warehouse_expenses where ack_id = ${ack.id}`;
  ok(rows.length === 1 && rows[0].category === 'Damaged goods' && rows[0].warehouse_id === wh.id && rows[0].reference === cand.s.ref && rows[0].currency === 'USD', 'one Damaged goods expense at the receiving warehouse, reference = the shipment', rows);
  ok(rows.length === 1 && Math.abs(rows[0].amount - r2(3 * each)) < 0.02 && rows[0].amount_usd === rows[0].amount && rows[0].tax_rate === 0, `3 damaged = 3 cases × USD ${each} = USD ${r2(3 * each)} (V3-70: the 2 short are the transporter's)`, rows[0]?.amount);
  ok(rows.length === 1 && /: 3 damaged$/.test(rows[0].note ?? '') && !/short/.test(rows[0].note ?? ''), 'the note names the damaged cases only', rows[0]?.note);
  const list = (await req('GET', `/warehouse/expenses?warehouseId=${wh.id}`, T.dir)).body as any[];
  ok(list.some((x) => x.ackId === ack.id && x.category === 'Damaged goods'), 'it is in the warehouse expense list');
  expectStatus(await req('POST', `/legs/${cand.l.id}/acknowledgement`, T.dir, { receiverName: 'QA receiver', lines }), 409, 'the receipt cannot be saved twice');
  ok((await env.sql`select count(*)::int n from warehouse_expenses where ack_id = ${ack.id}`)[0].n === 1, 'still one expense for the receipt');
  let dup = ''; try { await env.sql`insert into warehouse_expenses (id, warehouse_id, receiving_company_id, date, category, amount, currency, amount_usd, by_user_id, ack_id) values ('wx-qa-dup', ${wh.id}, ${wh.receivingCompanyId}, ${today}, 'Damaged goods', 1, 'USD', 1, 'u-daniel', ${ack.id})`; } catch (e) { dup = (e as Error).message; }
  ok(/unique|duplicate/i.test(dup), 'the database keeps one expense per receipt (unique ack_id)', dup);
  // the receiver of that warehouse sees it but does not change it
  const rcv = ['asie', 'yonas'].find((n) => ((n === 'asie' ? ['w-kgl', 'w-goma'] : ['w-juba']) as string[]).includes(wh.id)) as 'asie' | 'yonas' | undefined;
  if (rcv) {
    const mine = (await req('GET', `/warehouse/expenses?warehouseId=${wh.id}`, T[rcv])).body as any[];
    ok(mine.some((x) => x.ackId === ack.id), `${rcv} sees the receipt expense of her or his warehouse`);
    expectStatus(await req('PATCH', `/warehouse/expenses/${rows[0].id}`, T[rcv], { amount: 1 }), 403, `${rcv} cannot change the receipt expense`);
  }
  expectStatus(await req('PATCH', `/warehouse/expenses/${rows[0].id}`, T.dir, { note: 'checked' }), 200, 'a director can');
  // a receipt with nothing lost records no expense
  const cand2 = ((await req('GET', '/shipments', T.dir)).body as any[]).flatMap((s) => s.legs.map((l: any) => ({ s, l }))).find((x) => !['Acknowledged', 'Cancelled', 'Planned'].includes(x.l.status) && whOfCp.has(x.l.toId) && x.l.id !== cand.l.id);
  if (cand2) {
    await enterTripCosts(env, cand2.s.id);
    r = await req('POST', `/legs/${cand2.l.id}/acknowledgement`, T.dir, { receiverName: 'QA receiver', lines: cand2.l.lines.map((y: any) => ({ productId: y.productId, received: y.loadedQty, damaged: 0 })) });
    ok(r.status === 201 && (await env.sql`select count(*)::int n from warehouse_expenses where ack_id = ${r.body.id}`)[0].n === 0, 'received in full: no expense');
  }

  section('V3-68 · tax rate on a warehouse expense');
  r = await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Utilities', amount: 1000, currency: 'USD', taxRate: 18 });
  ok(r.status === 201 && r.body.amount === 1000 && r.body.taxRate === 18 && r.body.taxAmount === 180 && r.body.amountUsd === 1180, 'USD 1,000 at 18%: tax 180, USD total 1,180', r.body);
  const id = r.body.id;
  const row = (await env.sql`select amount, tax_rate, tax_amount, amount_usd from warehouse_expenses where id = ${id}`)[0];
  ok(row && row.tax_rate === 18 && row.tax_amount === 180 && row.amount_usd === 1180, 'rate and tax amount stored', row);
  r = await req('PATCH', `/warehouse/expenses/${id}`, T.asie, { note: 'power bill' });
  ok(r.status === 200 && r.body.taxRate === 18 && r.body.amountUsd === 1180, 'an edit keeps the rate');
  r = await req('PATCH', `/warehouse/expenses/${id}`, T.asie, { taxRate: 0 });
  ok(r.status === 200 && r.body.taxAmount === 0 && r.body.amountUsd === 1000, 'rate set to 0: total = net');
  const rwf = await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Rent', amount: 100000, currency: 'RWF', taxRate: 18, confirmUnusual: true });
  ok(rwf.status === 201 && rwf.body.taxAmount === 18000 && Math.abs(rwf.body.amountUsd - r2(118000 / rwf.body.fxRate)) < 0.02, 'another currency: tax in that currency, USD from the total', rwf.body);
  for (const bad of [101, -1, 'ten']) expectStatus(await req('POST', '/warehouse/expenses', T.asie, { warehouseId: 'w-kgl', date: today, category: 'Rent', amount: 10, currency: 'USD', taxRate: bad }), 422, `tax ${JSON.stringify(bad)}% is refused`);
  expectStatus(await req('PATCH', `/warehouse/expenses/${id}`, T.asie, { taxRate: 150 }), 422, 'and on an edit');
}
