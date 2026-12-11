// V3-52: master data. An edited case shows at once (MD-6), sizes with a unit and the package label built from the case
// (MD-4, MD-5), goods added many at a time, all or none (MD-3), a PO to the main address with the others in CC (MD-2).
import { poRecipients, suggestSkus } from '@btw/api/static-data';
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function masterdataSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, kab: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const ref = async () => (await req('GET', '/ref', T.kab)).body;

  section('V3-52 · MD-6 units per case edited shows at once');
  const tbc = (await ref()).products.find((x: any) => x.packConfirmed === false && x.pack === 'to confirm');
  ok(tbc, 'a seeded product with the case size to confirm', tbc);
  // the goods form as it was: it sends every field, the old "to confirm" text included
  let r = await req('PATCH', `/masterdata/products/${tbc.id}`, T.kab, { sku: tbc.sku, brand: tbc.brand, pack: tbc.pack, unitsPerCase: 12, sizeMl: tbc.sizeMl, supplierId: tbc.supplierId, category: tbc.category });
  ok(r.status === 200 && r.body.packConfirmed === true && r.body.unitsPerCase === 12 && r.body.pack === `12 x ${tbc.sizeMl} ml`, 'the edit confirms the pack and rebuilds the label', r.body);
  const [row] = await env.sql`select pack, pack_confirmed, units_per_case from products where id = ${tbc.id}`;
  ok(row.pack_confirmed === true && row.units_per_case === 12, 'stored: pack confirmed, 12 per case', row);
  const inRef = (await ref()).products.find((x: any) => x.id === tbc.id);
  ok(inRef.packConfirmed === true && inRef.unitsPerCase === 12, 'the ref data the table reads has it at once', inRef);
  const other = (await ref()).products.find((x: any) => x.packConfirmed === false && x.id !== tbc.id);
  r = await req('PATCH', `/masterdata/products/${other.id}`, T.kab, { active: false });
  ok(r.status === 200 && r.body.packConfirmed === false && r.body.pack === other.pack, 'a deactivation does not confirm the pack', r.body);

  section('V3-52 · MD-4 MD-5 size unit and package label');
  const prods = (await ref()).products;
  ok(prods.filter((x: any) => x.sizeMl === 1000).every((x: any) => x.sizeUnit === 'L') && prods.filter((x: any) => x.sizeMl === 750).every((x: any) => x.sizeUnit === 'ml'), 'seeded goods: whole litres in L, the rest in ml');
  const [col] = await env.sql`select column_default, is_nullable from information_schema.columns where table_name = 'products' and column_name = 'size_unit'`;
  ok(col && col.is_nullable === 'NO' && /'ml'/.test(col.column_default), 'migration 0029: size_unit not null, default ml', col);
  r = await req('POST', '/masterdata/products', T.kab, { sku: 'qa-gin-75', brand: 'QA Gin', unitsPerCase: 6, sizeMl: 750, sizeUnit: 'cl', supplierId: 's-kbl', category: 'spirits', price: 30 });
  ok(r.status === 201 && r.body.pack === '6 x 75 cl' && r.body.sizeUnit === 'cl' && r.body.sizeMl === 750 && r.body.packConfirmed === true, 'added without a pack: the label is built, size kept in ml', r.body);
  ok((await env.sql`select size_unit from products where id = ${r.body.id}`)[0].size_unit === 'cl', 'the unit is stored');
  expectStatus(await req('POST', '/masterdata/products', T.kab, { sku: 'qa-gal', brand: 'QA', unitsPerCase: 6, sizeMl: 750, sizeUnit: 'gal', supplierId: 's-kbl' }), 422, 'an unknown unit is refused');
  r = await req('POST', '/masterdata/products', T.kab, { sku: 'qa-old', brand: 'QA Old', pack: '24 x 330 ml cans', unitsPerCase: 24, sizeMl: 330, supplierId: 's-kbl' });
  ok(r.status === 201 && r.body.pack === '24 x 330 ml cans' && r.body.sizeUnit === 'ml', 'an older client sending a pack keeps it', r.body);

  section('V3-52 · MD-3 goods added in rows, all or none');
  const kbl = async () => Number((await env.sql`select count(*)::int n from products where supplier_id = 's-kbl'`)[0].n);
  const n0 = await kbl();
  const rowOf = (x: object = {}) => ({ brand: 'QA Lager', unitsPerCase: 24, sizeMl: 330, sizeUnit: 'ml', category: 'beer', price: 12, ...x });
  expectStatus(await req('POST', '/masterdata/products/bulk', T.joel, { supplierId: 's-kbl', rows: [rowOf()] }), 403, 'a loader cannot add goods');
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [rowOf({ brand: 'QA One' }), rowOf({ brand: ' ' }), rowOf({ brand: 'QA Three', unitsPerCase: 0 })] });
  ok(r.status === 422 && /rows\[1\]\.brand/.test(r.body.detail) && /rows\[2\]\.unitsPerCase/.test(r.body.detail), 'bad rows refused, the message names row and field', r.body);
  ok((await kbl()) === n0, 'nothing saved');
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [rowOf({ sku: 'QA-GIN-75' }), rowOf()] });
  ok(r.status === 409 && /already used/.test(r.body.detail) && (await kbl()) === n0, 'a SKU already used: 409, nothing saved', r.body);
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [rowOf({ sku: 'QA-B1' }), rowOf({ sku: 'qa-b1' })] });
  ok(r.status === 422 && /rows\[1\]\.sku/.test(r.body.detail), 'the same SKU twice in the batch is refused', r.body);
  expectStatus(await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-nope', rows: [rowOf()] }), 422, 'an unknown supplier is refused');
  expectStatus(await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [] }), 422, 'no rows is refused');
  const next = suggestSkus('KBL', (await env.sql`select sku from products`).map((x: any) => x.sku), 3);
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [rowOf({ brand: 'QA One', sizeMl: 1000, sizeUnit: 'L', unitsPerCase: 12 }), rowOf({ brand: 'QA Two' }), rowOf({ brand: 'QA Three', sizeMl: 330, sizeUnit: 'cl', price: 9.999 })] });
  ok(r.status === 201 && r.body.length === 3 && r.body.map((x: any) => x.sku).join() === next.join(), 'three rows saved with the next free SKUs', r.body);
  ok(r.body[0].pack === '12 x 1 L' && r.body[2].pack === '24 x 33 cl' && r.body.every((x: any) => x.packConfirmed === true && x.supplierId === 's-kbl'), 'labels built from the case and unit');
  ok((await kbl()) === n0 + 3, 'three more goods for the supplier');
  const prices = await env.sql`select product_id, price from price_list where product_id in ${env.sql(r.body.map((x: any) => x.id))} order by price`;
  ok(prices.length === 3 && Number(prices[0].price) === 10 && Number(prices[2].price) === 12, 'each row price is in the price list (cents)', prices);
  const audit = await waitFor(async () => (await env.sql`select summary from audit_log where record_type = 'product' and record_id = ${r.body[0].id}`)[0] ?? null);
  ok(audit && audit.summary.startsWith('3 goods added: QA One 12 x 1 L, QA Two 24 x 330 ml'), 'one audit row naming every item', audit);
  ok((await ref()).products.filter((x: any) => x.brand.startsWith('QA ') && x.supplierId === 's-kbl').length >= 3, 'the new goods are in the ref data');

  section('V3-52 · MD-2 the main address To, the others CC');
  const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const three = ['orders@kbl.example', 'export@kbl.example', 'logistics@kbl.example'];
  expectStatus(await req('PATCH', '/masterdata/suppliers/s-kbl', T.kab, { emails: three }), 200, 'the supplier has three addresses');
  const sup = (await ref()).suppliers.find((x: any) => x.id === 's-kbl');
  const rec = poRecipients(sup);
  ok(rec.to.join() === three[0] && rec.cc.join() === three.slice(1).join(), 'poRecipients: main in To, the other two in CC', rec);
  const po = await req('POST', '/pos', T.kab, { entityId: 'e-btw', supplierId: 's-kbl', title: 'QA main and copies', lines: [{ truckNo: 1, productId: 'p-a300', qty: 3000, price: 999, routeId: 'r-nbo-goma', deliveredToId: 'rc-asie' }] });
  ok(po.status === 201, 'a PO issued', po.body);
  if (po.body.status === 'Awaiting approval') expectStatus(await req('POST', `/pos/${po.body.id}/decision`, T.dir, { action: 'approved', signature: SIG }), 200, 'approved');
  r = await req('POST', `/pos/${po.body.id}/send`, T.kab, rec);
  ok(r.status === 200 && r.body.sentTo.join() === rec.to.join() && r.body.sentCc.join() === rec.cc.join(), 'sent: To main, CC the others', r.body);
  const mail = (await req('GET', '/dev/mail', T.dir)).body as any[];
  const m = mail.find((x) => x.subject.includes(po.body.ref));
  ok(m && m.to.join() === three[0] && m.cc.join() === three.slice(1).join(), 'the email itself has the copies in CC', m);
}
