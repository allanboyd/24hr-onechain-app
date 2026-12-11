// V3-52: master data. An edited case shows at once (MD-6), sizes with a unit and the package label built from the case
// (MD-4, MD-5), goods added many at a time, all or none (MD-3), a PO to the main address with the others in CC (MD-2).
import { poRecipients, suggestSkus } from '@btw/api/static-data';
import { costNamesSuite } from './cost-names';
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function masterdataSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, kab: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const ref = async () => (await req('GET', '/ref', T.kab)).body;

  section('V3-52 · MD-6 units per case edited shows at once');
  const all0 = (await ref()).products;
  ok(all0.every((x: any) => !/confirm/i.test(x.pack ?? '')), 'V3-57: no goods pack says "to confirm"', all0.filter((x: any) => /confirm/i.test(x.pack ?? '')).slice(0, 3));
  const m30 = (await env.sql`select btrim(regexp_replace(${'1 L — case size to confirm'}::text, ${String.raw`\s*[,—–-]?\s*case size to confirm\s*$`}::text, '', 'i')) as v`)[0].v; // same pattern as drizzle/0030
  ok(m30 === '1 L', 'V3-57: migration 0030 keeps the size and drops "case size to confirm"', m30);
  const tbc = all0.find((x: any) => x.packConfirmed === false && x.pack === '');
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

  section('V3-54 · IM-1 IM-2 import from Excel, all or none');
  const count = async (tbl: string) => Number((await env.sql`select count(*)::int n from ${env.sql(tbl)}`)[0].n);
  const tag = () => `Q${Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}`;
  // suppliers
  const supOf = (code: string, x: object = {}) => ({ code, name: `QA import ${code}`, city: 'Kampala', country: 'Uganda', emails: [`orders@${code.toLowerCase()}.example`], ...x });
  const s0 = await count('suppliers');
  expectStatus(await req('POST', '/masterdata/suppliers/bulk', T.joel, { rows: [supOf(tag())] }), 403, 'a loader cannot import suppliers');
  r = await req('POST', '/masterdata/suppliers/bulk', T.kab, { rows: [supOf(tag()), supOf(tag(), { city: '' })] });
  ok(r.status === 422 && /rows\[1\]\.city/.test(r.body.detail) && (await count('suppliers')) === s0, 'one bad row: 422 naming the row, nothing saved', r.body);
  r = await req('POST', '/masterdata/suppliers/bulk', T.kab, { rows: [supOf('KBL', { name: 'QA dup' })] });
  ok(r.status === 409 && /rows\[0\]\.code: Code KBL is already used/.test(r.body.detail), 'a code already there: 409', r.body);
  r = await req('POST', '/masterdata/suppliers/bulk', T.kab, { rows: Array.from({ length: 8 - s0 }, () => supOf(tag())) });
  ok(r.status === 422 && /room for 7 suppliers/.test(r.body.detail) && (await count('suppliers')) === s0, 'past the room for 7: the whole import refused', r.body);
  if (s0 < 7) {
    const code = tag();
    r = await req('POST', '/masterdata/suppliers/bulk', T.kab, { rows: [supOf(code)] });
    ok(r.status === 201 && r.body.length === 1 && r.body[0].code === code && r.body[0].emails.length === 1 && (await count('suppliers')) === s0 + 1, 'a supplier imported', r.body);
    const [cp] = await env.sql`select kind from checkpoints where id = ${r.body[0].checkpointId}`;
    ok(cp?.kind === 'loading', 'with its loading-point checkpoint', cp);
    const a = await waitFor(async () => (await env.sql`select summary from audit_log where record_type = 'supplier' and record_id = ${r.body[0].id}`)[0] ?? null);
    ok(a && a.summary === `1 supplier imported: ${code}`, 'one audit row', a);
  } else ok(true, 'no room left for a supplier (checked the refusal above)');
  // companies
  const e0 = await count('entities');
  const entOf = (code: string, x: object = {}) => ({ code, name: `QA company ${code}`, reportingCurrency: 'USD', address: ['PO Box 1', 'Nairobi'], ...x });
  expectStatus(await req('POST', '/masterdata/entities/bulk', T.joel, { rows: [entOf(tag())] }), 403, 'a loader cannot import companies');
  r = await req('POST', '/masterdata/entities/bulk', T.kab, { rows: [entOf(tag()), entOf(tag(), { reportingCurrency: 'EUR' })] });
  ok(r.status === 422 && /rows\[1\]\.reportingCurrency/.test(r.body.detail) && (await count('entities')) === e0, 'companies: one bad row, nothing saved', r.body);
  r = await req('POST', '/masterdata/entities/bulk', T.kab, { rows: Array.from({ length: 6 - e0 }, () => entOf(tag())) });
  ok(r.status === 422 && /room for 5 companies/.test(r.body.detail), 'companies: past the room for 5, refused', r.body);
  if (e0 < 5) {
    const code = tag();
    r = await req('POST', '/masterdata/entities/bulk', T.kab, { rows: [entOf(code)] });
    ok(r.status === 201 && r.body[0].code === code && r.body[0].poPrefix === `${code}-PO` && r.body[0].address.join() === 'PO Box 1,Nairobi', 'a company imported', r.body);
    const [me] = await env.sql`select entity_ids from users where username = 'kabonge'`;
    ok(me.entity_ids.includes(r.body[0].id), 'Kabonge works in it at once', me);
  }
  // receiving companies
  const rc0 = await count('receiving_companies');
  expectStatus(await req('POST', '/masterdata/receiving-companies/bulk', T.joel, { rows: [{ name: 'QA RC', countries: ['Rwanda'] }] }), 403, 'a loader cannot import receiving companies');
  r = await req('POST', '/masterdata/receiving-companies/bulk', T.kab, { rows: [{ name: 'QA RC One', countries: ['Rwanda'] }, { name: 'qa rc one', countries: ['Burundi'] }] });
  ok(r.status === 422 && /rows\[1\]\.name: qa rc one is in row 1 too/.test(r.body.detail) && (await count('receiving_companies')) === rc0, 'a name twice in the file: refused, nothing saved', r.body);
  r = await req('POST', '/masterdata/receiving-companies/bulk', T.kab, { rows: [{ name: `QA RC ${tag()}`, countries: ['Rwanda', 'Burundi'] }, { name: `QA RC ${tag()}`, countries: ['DR Congo'] }] });
  ok(r.status === 201 && r.body.length === 2 && r.body[0].countries.join() === 'Rwanda,Burundi' && (await count('receiving_companies')) === rc0 + 2, 'two receiving companies imported', r.body);
  // goods: each row with its own supplier (the "Supplier code" column), no top supplier
  const p0 = await count('products');
  const [kblNext] = suggestSkus('KBL', (await env.sql`select sku from products`).map((x: any) => x.sku), 1);
  r = await req('POST', '/masterdata/products/bulk', T.kab, { rows: [rowOf({ brand: 'QA Imp One', supplierId: 's-kbl' }), rowOf({ brand: 'QA Imp Two', supplierId: 's-nope' })] });
  ok(r.status === 422 && /rows\[1\]\.supplierId/.test(r.body.detail) && (await count('products')) === p0, 'goods: an unknown supplier on a row, nothing saved', r.body);
  const other2 = (await ref()).suppliers.find((x: any) => x.id !== 's-kbl' && x.active !== false);
  r = await req('POST', '/masterdata/products/bulk', T.kab, { rows: [rowOf({ brand: 'QA Imp One', supplierId: 's-kbl' }), rowOf({ brand: 'QA Imp Two', supplierId: other2.id, sizeMl: 750, unitsPerCase: 6 })] });
  ok(r.status === 201 && r.body[0].supplierId === 's-kbl' && r.body[0].sku === kblNext && r.body[1].supplierId === other2.id && r.body[1].sku.startsWith(`${other2.code}-`) && r.body[1].pack === '6 x 750 ml', 'goods of two suppliers in one import, SKUs by supplier code', r.body);

  section('V3-56 · GP-2 a category added by hand');
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [rowOf({ brand: 'QA Cider One', category: 'Cider' })] });
  ok(r.status === 201 && r.body[0].category === 'Cider', 'a new category text is saved', r.body);
  ok((await env.sql`select category from products where id = ${r.body[0]?.id ?? ''}`)[0]?.category === 'Cider', 'and stored');
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [rowOf({ brand: 'QA Cider Two', category: 'x'.repeat(41) })] });
  ok(r.status === 422 && /rows\[0\]\.category/.test(r.body.detail), 'a category over 40 characters is refused', r.body);
  await costNamesSuite(env); // V3-59 CN-1
}
