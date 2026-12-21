// V3-24 on a real API: Asie and Yonas sell from their own warehouses, at the directors' price, and see nothing else.
// Run: cd apps/api && node -r @swc-node/register test/own-sales.e2e.ts   (needs `docker compose up -d db`)
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } else console.log('ok  ', m); };
(async () => {
  const e = await boot('btw_ownsales', 3196); const { req } = client(e.base) as any;
  const T: Record<string, string> = {}; for (const u of ['daniel', 'asie', 'yonas', 'kabonge', 'joel']) T[u] = (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken;
  const Y = { token: T.yonas, headers: { 'x-entity-id': 'e-btw' } }, D = { token: T.daniel, headers: { 'x-entity-id': 'e-btw' } };
  const stock = (await req('GET', '/warehouse/stock', { token: T.daniel })).body as any[]; const row = stock.find((r) => r.warehouseId === 'w-juba' && r.entityId === 'e-btw' && r.held > 40);
  const setp = async (wh: string | null, price: number) => req('POST', '/selling-prices', { ...D, body: { productId: row.productId, warehouseId: wh, price } });
  ok((await setp('w-juba', 30)).status < 300 && (await setp('w-kgl', 99)).status < 300, 'a director sets the prices (Juba 30, Gisenyi 99)');
  const sale = (o: any, a: any = Y) => req('POST', '/sales', { ...a, body: { warehouseId: 'w-juba', customer: 'Juba Corner Shop', kind: 'Credit', lines: [{ productId: row.productId, qty: 2, price: 30 }], paid: 0, currency: 'USD', salespersonId: 'u-daniel', ...o } });
  const cr = await sale({}); ok(cr.status < 300 && cr.body.status === 'Unpaid' && cr.body.salespersonId === 'u-yonas', 'Yonas sells on credit; the seller is Yonas', [cr.status, cr.body]);
  const cash = await sale({ kind: 'Cash', paid: 60 }); ok(cash.status < 300 && cash.body.status === 'Paid', 'and for cash', [cash.status, cash.body]);
  const held2 = (await req('GET', '/warehouse/stock', { token: T.daniel })).body.find((r: any) => r.warehouseId === 'w-juba' && r.entityId === 'e-btw' && r.productId === row.productId).held; ok(held2 === row.held - 4, 'stock went down by 4');
  { const r = await sale({ kind: 'Batch', paid: 60 }, D); ok(r.status === 422 && /cash or credit/i.test(r.body.title ?? ''), 'FX-14: nobody records a batch sale, not a director either', [r.status, r.body]); }
  for (const [o, why, st] of [[{ lines: [{ productId: row.productId, qty: 1, price: 25 }] }, 'a lower price', 422], [{ lines: [{ productId: row.productId, qty: 1, price: 35 }] }, 'a higher price', 422], [{ warehouseId: 'w-kgl', lines: [{ productId: row.productId, qty: 1, price: 99 }] }, 'another warehouse', 403], [{ kind: 'Batch' }, 'a batch sale', 422], [{ paid: 1000 }, 'more paid than it is worth', 422], [{ counterpartyEntityId: 'e-nud' }, 'a sale between our companies', 422], [{ lines: [{ productId: row.productId, qty: 999999, price: 30 }], override: true }, 'more than the stock, even with override', 403], [{ at: '2026-01-01T00:00:00Z' }, 'an old date', 422]] as const) { const r = await sale(o); ok(r.status === st || (why.startsWith('more than the stock') && r.status >= 400), `refused: ${why} (${r.status})`, r.body); }
  const np = stock.find((r) => r.warehouseId === 'w-juba' && r.entityId === 'e-btw' && r.productId !== row.productId && r.held > 0);
  if (np) { await e.sql`delete from selling_prices where product_id = ${np.productId}`; const r = await sale({ lines: [{ productId: np.productId, qty: 1, price: 5 }] }); ok(r.status === 422 && /no selling price/.test(r.body.title), 'refused: no selling price set', r.body); }
  const pay = await req('POST', `/sales/${cr.body.id}/payments`, { ...Y, body: { amount: 20, method: 'Cash' } }); ok(pay.status < 300 && pay.body.sale.status === 'Part-paid', 'records a payment on that sale', pay.body);
  const other = (await e.sql`select id, client_id from sales where warehouse_id = 'w-kgl' and status <> 'Paid' limit 1`)[0];
  ok((await req('POST', `/sales/${other.id}/payments`, { ...Y, body: { amount: 1, method: 'Cash' } })).status === 404, 'not on another warehouse’s sale');
  const list = (await req('GET', '/sales', { token: T.yonas })).body as any[]; ok(list.length > 0 && list.every((s) => s.warehouseId === 'w-juba'), `sees only Juba sales (${list.length})`);
  ok(((await req('GET', '/sales?warehouseId=w-kgl', { token: T.yonas })).body as any[]).length === 0, 'also when asking for another warehouse');
  const al = (await req('GET', '/sales', { token: T.asie })).body as any[]; ok(al.length > 0 && al.every((s) => ['w-kgl', 'w-goma'].includes(s.warehouseId)), `Asie sees Gisenyi and Goma only (${al.length})`);
  const cl = (await req('GET', '/clients', { token: T.yonas })).body as any[], full = (await req('GET', '/clients', { token: T.daniel })).body as any[];
  const juba = new Set((await e.sql`select client_id from sales where warehouse_id = 'w-juba'`).map((x: any) => x.client_id)); ok(cl.length < full.length && cl.every((c) => !c.warehouseId || c.warehouseId === 'w-juba' || juba.has(c.id)), `clients of Juba only (${cl.length} of ${full.length})`);
  const own = (await e.sql`select coalesce(sum(0),0) z`)[0]; void own;
  const mk = await req('POST', '/clients', { ...Y, body: { name: 'New Juba Client', warehouseId: 'w-juba' } }); ok(mk.status < 300, 'adds a client for Juba', mk.body);
  ok((await req('POST', '/clients', { ...Y, body: { name: 'X', warehouseId: 'w-kgl' } })).status === 403 && (await req('POST', '/clients', { ...Y, body: { name: 'Y2', warehouseId: 'w-juba', termsDays: 90 } })).status === 403, 'not for another warehouse, not other credit days');
  ok((await req('PATCH', `/clients/${mk.body.id}`, { ...Y, body: { termsDays: 60 } })).status === 403 && (await req('PATCH', `/clients/${mk.body.id}`, { ...Y, body: { phone: '+211900000099' } })).status < 300, 'changes the phone, not the credit days');
  const kglClient = (await e.sql`select id from clients where warehouse_id = 'w-kgl' limit 1`)[0]; if (kglClient) ok((await req('PATCH', `/clients/${kglClient.id}`, { ...Y, body: { phone: '1' } })).status === 403, 'not another warehouse’s client');
  const pr = (await req('GET', '/selling-prices', { token: T.yonas })).body as any[]; ok(pr.length > 0 && pr.every((x) => !x.warehouseId || x.warehouseId === 'w-juba') && (await req('POST', '/selling-prices', { ...Y, body: { productId: row.productId, warehouseId: 'w-kgl', price: 1 } })).status === 403, 'reads the Juba prices, cannot set another warehouse\'s (V3-75: own warehouse only)');
  for (const p of ['/reports/sales', '/reports/inventory', '/performance', '/dashboards?keys=sales-summary', '/dashboards?keys=mgmt-clients', '/dashboards?keys=profit-margin']) { const r = await req('GET', p, { token: T.yonas }); ok(r.status >= 400, `closed: ${p} (${r.status})`); }
  const dash = await req('GET', '/dashboards?keys=warehouse-today', { token: T.yonas }); ok(!/revenue|landed|margin|profit/i.test(JSON.stringify(dash.body.results)), 'no money in the dashboards');
  ok(((await req('GET', '/inventory/stock', { token: T.yonas })).body as any[]).every((r) => r.landedCostPerCase !== undefined), 'the landing per case on his own stock (V3-86)');
  ok((await sale({}, { token: T.joel })).status === 403 && (await sale({}, { token: T.kabonge, headers: { 'x-entity-id': 'e-btw' } })).status === 403, 'loaders and planners still cannot sell');
  // ---- driver papers (WA-34) ----
  const dr = (await e.sql`select id from drivers limit 1`)[0].id;
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const up = await req('POST', '/files', { token: T.yonas, body: { kind: 'photo', name: 'licence.png', contentType: 'image/png', dataBase64: png } });
  const ad = await req('POST', `/masterdata/drivers/${dr}/papers`, { token: T.yonas, body: { kind: 'Licence', number: 'DL-1', fileId: up.body.id, fileName: 'licence.png', expires: '2026-12-10' } }); ok(ad.status < 300 && ad.body.kind === 'Licence' && !('fileId' in ad.body), 'Yonas adds a licence', ad.body);
  ok((await req('GET', '/masterdata/driver-papers', { token: T.kabonge })).body.length === 1, 'the people who edit drivers see it');
  ok((await req('GET', '/masterdata/driver-papers', { token: T.joel })).status === 403 && (await req('GET', `/masterdata/driver-papers/${ad.body.id}/link`, { token: T.joel })).status === 403, 'loaders do not');
  const ln = await req('GET', `/masterdata/driver-papers/${ad.body.id}/link`, { token: T.asie }); const ttl = Number(new URL(ln.body.url).searchParams.get('exp')) - Date.now() / 1000; ok(ln.status === 200 && ttl > 200 && ttl <= 301, 'it opens by a five minute link', ln.body);
  ok((await req('POST', `/masterdata/drivers/${dr}/papers`, { token: T.yonas, body: { kind: 'Licence', fileId: 'x', fileName: 'x' } })).status === 422 && (await req('POST', `/masterdata/drivers/${dr}/papers`, { token: T.yonas, body: { kind: 'Visa', fileId: up.body.id, fileName: 'x' } })).status === 422, 'refused: no such file, unknown kind');
  ok(!JSON.stringify((await req('GET', '/ref', { token: T.joel })).body).includes('DL-1'), 'paper numbers are not in the shared reference data');
  ok((await req('PATCH', `/masterdata/drivers/${dr}`, { token: T.yonas, body: { name: 'Nope' } })).status === 403, 'Yonas still cannot edit the driver');
  ok((await req('DELETE', `/masterdata/driver-papers/${ad.body.id}`, { token: T.kabonge })).status === 200 && (await req('GET', '/masterdata/driver-papers', { token: T.kabonge })).body.length === 0, 'and it can be removed');
  await e.stop(); console.log(fails ? `${fails} FAILED` : 'all own-warehouse sales checks passed'); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
