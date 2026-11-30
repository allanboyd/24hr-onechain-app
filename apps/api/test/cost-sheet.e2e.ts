// V3-39 on a real API: the cost sheet of a truck. Run: cd apps/api && node -r @swc-node/register test/cost-sheet.e2e.ts   (needs `docker compose up -d db`)
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 400)); } else console.log('ok  ', m); };
(async () => {
  const e = await boot('btw_costsheet', 3198); const { req } = client(e.base) as any;
  const T: Record<string, string> = {}; for (const u of ['daniel', 'testfie', 'kabonge', 'joel', 'asie']) T[u] = (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken;
  const D = { token: T.daniel, headers: { 'x-entity-id': 'e-btw' } };
  const trips = (await req('GET', '/finance/trips', D)).body as any[]; const [t, t2] = trips; const id = t.shipment.id;
  const put = (body: any, a: any = D, s = id) => req('PUT', `/finance/trips/${s}/cost-sheet`, { ...a, body: { currency: 'USD', ...body } });
  const get = async (s = id) => ((await req('GET', '/finance/trips', D)).body as any[]).find((x) => x.shipment.id === s);
  const L = [{ item: 'Entry cards Uganda to Rwanda', qty: 1, unitPrice: 23 }, { item: 'Tax clearance Congo side', qty: 3200, unitPrice: 2.5 }, { item: 'Night guard', qty: 2, unitPrice: 15 }];
  let r = await put({ lines: L, grn: ' 121 ' }, { token: T.testfie, headers: { 'x-entity-id': 'e-btw' } });
  ok(r.status === 200 && r.body.grn === '121' && r.body.costs.filter((c: any) => c.item).length === 3, 'Testfie saves the sheet with its GRN', [r.status, r.body]);
  let now = await get(); ok(Math.abs(now.expenses - t.expenses - 8053) < 0.01 && now.shipment.grn === '121', 'the trip costs 8,053 more (23 + 8,000 + 30)', [t.expenses, now.expenses]);
  const its = now.costs.filter((c: any) => c.item); ok(its.find((c: any) => c.item.startsWith('Tax')).kind === 'Taxes & duties' && its.find((c: any) => c.item === 'Night guard').kind === 'Other', 'each line has its group');
  const keep = its.map((c: any) => ({ id: c.id, item: c.item, qty: c.qty, unitPrice: c.unitPrice })); const g = keep.find((x: any) => x.item === 'Night guard');
  r = await put({ lines: keep.filter((x: any) => x !== g).map((x: any) => (x.item.startsWith('Entry') ? { ...x, unitPrice: 25 } : x)), removed: [g.id], grn: '121' }); now = await get();
  ok(r.status === 200 && now.costs.filter((c: any) => c.item).length === 2 && Math.abs(now.expenses - t.expenses - 8025) < 0.01, 'a line is changed and one removed', [r.status, now.expenses - t.expenses]);
  ok((await put({ lines: [{ id: g.id, item: 'x', qty: 1, unitPrice: 1 }] })).status === 409, 'a line removed meanwhile is refused, nothing lost');
  const tr = t.costs.find((c: any) => c.kind === 'Transport'); if (tr) ok((await put({ lines: [], removed: [tr.id] })).status === 409, 'the agreed transport cannot be removed here');
  ok((await put({ lines: [], grn: '121' }, D, t2.shipment.id)).status === (t2.shipment.entityId === t.shipment.entityId ? 409 : 200), 'the same GRN on another truck is refused');
  const c0 = (await get()).costs.find((c: any) => c.item); const pay = await req('POST', '/finance/payments', { ...D, body: { shipmentId: id, costId: c0.id, amount: 5, reference: 'R1' } });
  ok(pay.status === 201 && (await put({ lines: [], removed: [c0.id] })).status === 409 && (await put({ lines: [{ id: c0.id, item: c0.item, qty: c0.qty, unitPrice: 1 }] })).status === 409 && (await put({ lines: [{ id: c0.id, item: c0.item, qty: c0.qty, unitPrice: c0.unitPrice }] })).status === 200, 'a paid line stays as it is', pay.status);
  ok((await put({ lines: [{ item: 'Big', qty: 1, unitPrice: 20000 }] })).body.code === 'unusual-amount' && (await put({ lines: [{ item: 'Big', qty: 1, unitPrice: 20000 }], confirmUnusual: true })).status === 200, 'an unusual amount is asked about first');
  const n = (await get()).costs.length; ok((await put({ lines: [{ item: 'ok', qty: 1, unitPrice: 5 }, { item: '', qty: 1, unitPrice: 5 }] })).status === 422 && (await get()).costs.length === n, 'one bad line: nothing is saved');
  for (const u of ['kabonge', 'joel', 'asie']) ok((await put({ lines: [] }, { token: T[u], headers: { 'x-entity-id': 'e-btw' } })).status === 403, `${u} cannot`);
  ok((await put({ lines: [] }, { token: T.daniel, headers: { 'x-entity-id': 'e-nud' } })).status >= 403, 'not from another company');
  console.log(fails ? `${fails} FAILED` : 'all cost sheet checks passed'); await e.stop(); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
