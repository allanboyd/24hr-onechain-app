// V3-65: units of measure kept by the admin (UM-1 add / disable / enable / delete, UM-2 delete refused while goods use
// it, UM-3 an off unit is refused on new goods, kept on an edited good) and goods deleted only when unused (GD-1).
import { client, expectStatus, ok, section, type Env } from './harness';

export async function unitsSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, kab: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const ref = async () => (await req('GET', '/ref', T.kab)).body;
  const msg = (r: { body: any }) => r.body?.detail ?? r.body?.title ?? '';

  section('V3-65 · UM-1 units of measure in Settings');
  const [{ n: tables }] = await env.sql`select count(*)::int as n from size_units`;
  ok(tables === 3, 'migration 0032: size_units seeded with three units', tables);
  ok((await ref()).sizeUnits.map((u: any) => u.code).join() === 'ml,cl,L', 'the ref data has ml, cl, L in order', (await ref()).sizeUnits);
  expectStatus(await req('POST', '/masterdata/units', T.kab, { code: 'kg', factor: 1000 }), 403, 'Kabonge (goods, not admin) cannot add a unit');
  expectStatus(await req('POST', '/masterdata/units', T.joel, { code: 'kg', factor: 1000 }), 403, 'a loader cannot add a unit');
  let r = await req('POST', '/masterdata/units', T.dir, { code: 'kg', factor: 1000 });
  ok(r.status === 201 && r.body.code === 'kg' && r.body.factor === 1000 && r.body.active === true, 'a director adds kg (1000 base units)', r.body);
  expectStatus(await req('POST', '/masterdata/units', T.dir, { code: 'KG' }), 409, 'kg in another case is refused');
  expectStatus(await req('POST', '/masterdata/units', T.dir, { code: '5x' }), 422, 'a code that does not start with a letter is refused');
  expectStatus(await req('POST', '/masterdata/units', T.dir, { code: 'box', factor: -1 }), 422, 'base units below 0 are refused');
  r = await req('POST', '/masterdata/units', T.dir, { code: 'pcs' });
  ok(r.status === 201 && r.body.factor === 1, 'pcs added with 1 base unit by default', r.body);
  ok((await ref()).sizeUnits.map((u: any) => u.code).join() === 'ml,cl,L,kg,pcs', 'new units come after the seeded ones', (await ref()).sizeUnits);

  section('V3-65 · UM-3 goods use the active units');
  r = await req('POST', '/masterdata/products', T.kab, { sku: 'qa-rice', brand: 'QA Rice', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg', supplierId: 's-kbl', category: 'other' });
  ok(r.status === 201 && r.body.pack === '10 x 5 kg' && r.body.sizeUnit === 'kg', 'goods in kg: "10 x 5 kg"', r.body);
  const rice = r.body;
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [{ brand: 'QA Pens', unitsPerCase: 12, sizeMl: 10, sizeUnit: 'pcs', category: 'other' }] });
  ok(r.status === 201 && r.body[0].pack === '12 x 10 pcs', 'Add goods (rows) with pcs', r.body);
  const pens = r.body[0];
  expectStatus(await req('PATCH', '/masterdata/units/kg', T.kab, { active: false }), 403, 'Kabonge cannot disable a unit');
  r = await req('PATCH', '/masterdata/units/kg', T.dir, { active: false });
  ok(r.status === 200 && r.body.active === false, 'a director disables kg', r.body);
  ok((await ref()).sizeUnits.find((u: any) => u.code === 'kg').active === false, 'ref data: kg is off');
  r = await req('POST', '/masterdata/products', T.kab, { sku: 'qa-beans', brand: 'QA Beans', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg', supplierId: 's-kbl' });
  ok(r.status === 422 && /Unit must be ml, cl, L or pcs/.test(msg(r)), 'an off unit is refused on new goods, the units on are named', r.body);
  r = await req('POST', '/masterdata/products/bulk', T.kab, { supplierId: 's-kbl', rows: [{ brand: 'QA Beans', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg' }] });
  ok(r.status === 422, 'an off unit is refused in Add goods (rows)', r.body);
  r = await req('PATCH', `/masterdata/products/${rice.id}`, T.kab, { sku: rice.sku, brand: 'QA Rice white', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg', supplierId: 's-kbl' });
  ok(r.status === 200 && r.body.sizeUnit === 'kg' && r.body.brand === 'QA Rice white', 'a good keeps its own unit when edited, even off', r.body);
  expectStatus(await req('PATCH', '/masterdata/units/kg', T.dir, { active: true }), 200, 'kg enabled again');
  expectStatus(await req('PATCH', '/masterdata/units/gal', T.dir, { active: false }), 404, 'an unknown unit is not found');

  section('V3-65 · UM-2 delete refused while goods use the unit');
  r = await req('DELETE', '/masterdata/units/kg', T.dir);
  ok(r.status === 409 && msg(r) === '1 good uses kg. Disable it instead.', 'kg in use: refused with a plain message', r.body);
  const [{ n: cl }] = await env.sql`select count(*)::int as n from products where size_unit = 'ml'`;
  r = await req('DELETE', '/masterdata/units/ml', T.dir);
  ok(r.status === 409 && msg(r) === `${cl.toLocaleString('en-US')} goods use ml. Disable it instead.`, 'ml (seeded goods): refused with the count', r.body);
  expectStatus(await req('DELETE', '/masterdata/units/pcs', T.kab), 403, 'Kabonge cannot delete a unit');

  section('V3-65 · GD-1 goods deleted only when unused');
  expectStatus(await req('DELETE', `/masterdata/products/${pens.id}`, T.joel), 403, 'a loader cannot delete goods');
  const [used] = await env.sql`select product_id as id, count(*)::int as n from stock_moves group by product_id order by n desc limit 1`;
  r = await req('DELETE', `/masterdata/products/${used.id}`, T.kab);
  ok(r.status === 409 && /^Used in .*stock records?.*\. Deactivate it instead\.$/.test(msg(r)), 'goods with stock records are refused with where they are used', r.body);
  const [onPo] = await env.sql`select p.id from products p where exists (select 1 from plans x where x.po_id is not null and x.lines @> jsonb_build_array(jsonb_build_object('productId', p.id))) limit 1`;
  r = await req('DELETE', `/masterdata/products/${onPo.id}`, T.kab);
  ok(r.status === 409 && /\d+ purchase orders?/.test(msg(r)), 'goods on a purchase order are refused', r.body);
  ok((await ref()).products.some((x: any) => x.id === used.id), 'the refused good is still there');
  r = await req('DELETE', `/masterdata/products/${pens.id}`, T.kab);
  ok(r.status === 200 && r.body.ok === true, 'unused goods are deleted', r.body);
  ok(!(await ref()).products.some((x: any) => x.id === pens.id) && !(await env.sql`select 1 from products where id = ${pens.id}`).length, 'gone from the ref data and the database');
  const [audit] = await env.sql`select summary from audit_log where record_id = ${pens.id} order by at desc limit 1`;
  ok(/deleted/.test(audit?.summary ?? ''), 'the delete is in the audit log', audit);
  expectStatus(await req('DELETE', `/masterdata/products/${pens.id}`, T.kab), 404, 'deleting again: not found');

  section('V3-65 · UM-2 unit deleted once unused, the last unit on stays');
  r = await req('DELETE', '/masterdata/units/pcs', T.dir);
  ok(r.status === 200 && !(await ref()).sizeUnits.some((u: any) => u.code === 'pcs'), 'pcs deleted once no goods use it', r.body);
  for (const u of ['cl', 'L', 'kg']) expectStatus(await req('PATCH', `/masterdata/units/${u}`, T.dir, { active: false }), 200, `${u} disabled`);
  r = await req('PATCH', '/masterdata/units/ml', T.dir, { active: false });
  ok(r.status === 409 && msg(r) === 'Keep at least one unit on', 'the last unit on cannot be disabled', r.body);
  for (const u of ['cl', 'L', 'kg']) await req('PATCH', `/masterdata/units/${u}`, T.dir, { active: true });
}
