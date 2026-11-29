// V3-22 on a real API. Run: cd apps/api && node -r @swc-node/register test/money-details.e2e.ts   (needs `docker compose up -d db`)
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } else console.log('ok  ', m); };
(async () => {
  const e = await boot('btw_moneydet', 3197); const { req } = client(e.base) as any;
  const T: Record<string, any> = {}; for (const u of ['daniel', 'yonas', 'asie', 'testfie', 'kabonge']) T[u] = { token: (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken };
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), today = day(0);
  const exp = (o: any) => req('POST', '/warehouse/expenses', { ...T.yonas, body: { warehouseId: 'w-juba', date: today, category: 'Other', amount: 40, currency: 'USD', ...o } });
  ok((await exp({})).status >= 400, 'Other without what it was is refused');
  const x = await exp({ detail: 'Generator fuel' }); ok(x.status < 300 && x.body.detail === 'Generator fuel', 'with it, it is saved', x.body);
  ok((await exp({ category: 'Rent', detail: 'ignored' })).body.detail === null, 'other categories keep no text');
  ok((await req('GET', '/warehouse/expenses?category=Other', T.daniel)).body.some((r: any) => r.detail === 'Generator fuel'), 'and it is in the list');
  const ch = await req('PATCH', `/warehouse/expenses/${x.body.id}`, { ...T.yonas, body: { amount: 41 } }); ok(ch.status === 200 && ch.body.detail === 'Generator fuel', 'kept when the amount changes');
  // bank accounts
  const send = (o: any = {}) => req('POST', '/warehouse/cash/transfers', { ...T.yonas, body: { warehouseId: 'w-juba', amount: 100, currency: 'USD', date: today, ...o } });
  ok((await send()).status === 200, 'before any account is set up, cash is sent as before');
  const b = { companyId: 'e-btw', bank: 'Equity', branch: 'Juba', accountName: 'BTW Main', number: '0987654321', currency: 'USD' };
  for (const u of ['yonas', 'kabonge', 'testfie']) ok((await req('POST', '/warehouse/bank-accounts', { ...T[u], body: b })).status === 403 && (await req('GET', '/warehouse/bank-accounts', T[u])).status === 403, `${u} cannot add or list accounts`);
  const a = await req('POST', '/warehouse/bank-accounts', { ...T.daniel, body: b }); ok(a.status < 300 && a.body.last4 === '4321', 'a director adds one', a.body);
  ok((await req('POST', '/warehouse/bank-accounts', { ...T.daniel, body: { ...b, number: '098-765-4321' } })).status === 409 && (await req('POST', '/warehouse/bank-accounts', { ...T.daniel, body: { ...b, number: '1' } })).status === 422 && (await req('POST', '/warehouse/bank-accounts', { ...T.daniel, body: { ...b, companyId: 'nope', number: '55555' } })).status === 422, 'refused: the same account, a bad number, no such company');
  const ov = (await req('GET', '/warehouse/cash', T.yonas)).body; ok(ov.accounts.length === 1 && ov.accounts[0].last4 === '4321' && !JSON.stringify(ov).includes('0987654321'), 'Yonas sees the name and the last four digits');
  ok((await send()).status === 422 && (await send({ bankAccountId: 'nope' })).status === 422, 'now the account must be chosen');
  const s = await send({ bankAccountId: a.body.id }); ok(s.status === 200 && /Equity · BTW Main · ending 4321/.test(s.body.bankAccount), 'cash sent to it', s.body);
  ok((await req('PATCH', `/warehouse/bank-accounts/${a.body.id}`, { ...T.daniel, body: { active: false } })).status === 200 && (await send({ bankAccountId: a.body.id })).status === 422 && (await send()).status === 200, 'an account turned off is not offered');
  ok(!JSON.stringify((await req('GET', '/audit?pageSize=100', T.daniel)).body).includes('0987654321'), 'the audit log does not hold the number');
  // trip payments
  const trips = (await req('GET', '/finance/trips', T.daniel)).body as any[]; const tr = trips.find((t) => t.costs.some((c: any) => c.kind === 'Transport' && c.currency === 'USD') && t.balance > 100);
  const D = { token: T.daniel.token, headers: { 'x-entity-id': tr.shipment.entityId } }, cost = tr.costs.find((c: any) => c.kind === 'Transport');
  const pay = (o: any = {}) => req('POST', '/finance/payments', { ...D, body: { shipmentId: tr.shipment.id, costId: cost.id, amount: 10, reference: 'CHQ 77', confirmUnusual: true, ...o } });
  const p1 = await pay({ kind: 'Deposit', method: 'Cheque', paidOn: day(-5) }); ok(p1.status < 300 && p1.body.kind === 'Deposit' && p1.body.method === 'Cheque' && p1.body.paidOn === day(-5) && !p1.body.clearedOn, 'a deposit by cheque', p1.body);
  ok((await pay({ paidOn: day(2) })).status === 422 && (await pay({ paidOn: day(-2), clearedOn: day(-3) })).status === 422 && (await pay({ method: 'Gold' })).status === 422, 'refused: a future date, cleared before paid, unknown method');
  ok((await pay()).status < 300, 'an app that sends none of it still works');
  const clr = (d: any, w: any = D) => req('POST', `/finance/payments/${p1.body.id}/cleared`, { ...w, body: { clearedOn: d } });
  ok((await clr(day(-6))).status === 422 && (await clr(today, T.testfie)).status === 403 && (await clr(day(-1))).body.clearedOn === day(-1), 'the clearing date, by the directors only, never before it was paid');
  const t2 = (await req('GET', '/finance/trips', T.daniel)).body.find((t: any) => t.shipment.id === tr.shipment.id); ok(Math.abs(t2.balance - (tr.balance - 20)) < 0.01, 'what is owed moved by the payments only');
  ok((await req('GET', '/finance/fees', T.testfie)).status === 200, 'the fee report still opens');
  await e.stop(); console.log(fails ? `${fails} FAILED` : 'all money detail checks passed'); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
