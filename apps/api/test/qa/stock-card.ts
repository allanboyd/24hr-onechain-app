// V3-87: the stock card of the client sheet. The card endpoint (who sees the average and the profit), customer returns
// (stock back, the client's balance, a cash refund), closing a month (refusals) and the new expense types.
import { client, expectStatus, ok, section, type Env } from './harness';
import { monthOf, prevMonth } from '@btw/api/stockcard';

export async function stockCardSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, asie: (await c.login('asie')).accessToken, yonas: (await c.login('yonas')).accessToken, joel: (await c.login('joel')).accessToken, gis: (await c.login('gis-loader')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });
  const near = (a: unknown, b: number, d = 0.011) => typeof a === 'number' && Math.abs(a - b) < d;
  const W = 'w-juba', month = monthOf(Date.now()), last = prevMonth(month);

  section('V3-87 · the stock card endpoint and who sees the average and the profit');
  let r = await req('GET', `/warehouse/stock-card?warehouseId=${W}`, T.dir);
  ok(r.status === 200 && r.body.month === month && r.body.figures === true && Array.isArray(r.body.lines) && r.body.lines.length > 0 && r.body.profit && r.body.canClose === false, 'director: Juba this month, figures and the month profit; the month can\'t be closed before it ends', { ...r.body, lines: r.body.lines?.length });
  const line = r.body.lines.find((l: any) => l.end.qty > 0 && l.entityId === 'e-btw');
  ok(!!line && line.end.avg > 0 && near(line.end.value, line.end.qty * line.end.avg, Math.max(0.02, line.end.qty * 0.005)), 'a line: ending cases × average = value', line);
  const stock = (await req('GET', '/stock', T.dir)).body as any[];
  const row = stock.find((x) => x.entityId === line.entityId && x.warehouseId === W && x.productId === line.productId);
  ok(row && row.closing === line.end.qty && near(row.landedCostPerCase, line.end.avg, 0.006), `the stock list values the same product at the card's average (${row?.landedCostPerCase} vs ${line.end.avg})`, row);
  r = await req('GET', `/warehouse/stock-card?warehouseId=${W}&productId=${line.productId}&entityId=${line.entityId}`, T.dir);
  const es = r.body.entries as any[];
  ok(r.status === 200 && es.length > 0 && es.at(-1).qty === line.end.qty && es.every((e) => e.reason && (e.inQty !== null || e.outQty !== null)), 'one product: its rows, the last balance = the ending balance', es?.slice(-2));
  const y = await req('GET', `/warehouse/stock-card?warehouseId=${W}`, T.yonas);
  ok(y.status === 200 && y.body.figures === true && y.body.profit && y.body.lines.some((l: any) => l.end.avg > 0) && y.body.canRecord === true && y.body.canClose === false, 'Yonas (manager at Juba): his warehouse with the average and the month profit, no close', { figures: y.body.figures, canClose: y.body.canClose });
  expectStatus(await req('GET', '/warehouse/stock-card?warehouseId=w-kgl', T.yonas), 403, 'Yonas: Gisenyi\'s card is not his');
  expectStatus(await req('GET', `/warehouse/stock-card?warehouseId=${W}`, T.joel), 403, 'a loader: no stock card');
  expectStatus(await req('GET', '/warehouse/stock-card?warehouseId=w-kgl', T.gis), 403, 'the Gisenyi loader: no stock card either');
  const pf = (await req('GET', '/warehouse/profit', T.yonas)).body;
  ok(pf.rows.length === 1 && pf.rows[0].warehouseId === W && pf.total === null, 'Yonas: the profit of Juba only', pf);
  const pd = (await req('GET', '/warehouse/profit', T.dir)).body;
  ok(pd.rows.length > 1 && pd.total && near(pd.total.netProfit, pd.rows.reduce((a: number, x: any) => a + x.netProfit, 0), 0.05), 'director: every warehouse and the total', { n: pd.rows.length, total: pd.total?.netProfit });
  expectStatus(await req('GET', '/warehouse/profit', T.joel), 403, 'a loader: no profit');
  const jp = pd.rows.find((x: any) => x.warehouseId === W);
  ok(jp && near(jp.grossProfit, jp.grossSales - jp.cogs) && near(jp.netProfit, jp.grossProfit - jp.totalExpenses), 'profit lines: gross sales − cost of goods sold = gross profit; − expenses = net profit', jp);

  section('V3-87 · customer returns: stock back at the cost it left at, the client\'s balance, a cash refund');
  const P = line.productId, E = line.entityId;
  const cl = await req('POST', '/clients', T.dir, { name: 'QA Return Client', warehouseId: W, entityId: E });
  ok(cl.status === 201 || cl.status === 200, 'a client for the test', cl.body);
  r = await req('POST', '/sales', T.dir, { entityId: E, at: new Date().toISOString(), warehouseId: W, customer: 'QA Return Client', clientId: cl.body.id, salespersonId: 'u-daniel', kind: 'Credit', lines: [{ productId: P, qty: 10, price: 20 }], currency: 'USD', paid: 50 });
  ok(r.status === 201, 'a credit sale of 10 cases at 20 (50 paid)', r.body);
  const sale = r.body;
  const held = async () => (await req('GET', '/stock', T.dir)).body.find((x: any) => x.entityId === E && x.warehouseId === W && x.productId === P)?.closing;
  const owed = async () => (await req('GET', '/clients', T.dir)).body.find((x: any) => x.id === cl.body.id)?.owed;
  const h0 = await held(), o0 = await owed();
  ok(o0 === 150, `the client owes 150 (got ${o0})`);
  expectStatus(await req('POST', `/sales/${sale.id}/returns`, T.joel, { lines: [{ productId: P, qty: 1 }] }), [403, 404], 'a loader cannot record a return');
  expectStatus(await req('POST', `/sales/${sale.id}/returns`, T.asie, { lines: [{ productId: P, qty: 1 }] }), [403, 404], 'Asie (another warehouse) cannot');
  expectStatus(await req('POST', `/sales/${sale.id}/returns`, T.dir, { lines: [{ productId: P, qty: 11 }] }), 422, 'more than was sold: 422');
  expectStatus(await req('POST', `/sales/${sale.id}/returns`, T.dir, { lines: [{ productId: 'p-nope', qty: 1 }] }), 422, 'a product not on the sale: 422');
  r = await req('POST', `/sales/${sale.id}/returns`, T.yonas, { lines: [{ productId: P, qty: 4 }], note: 'QA broken seals' });
  ok(r.status === 201 && r.body.ret.ref.startsWith('RET-') && r.body.ret.value === 80 && r.body.ret.refund === 0 && r.body.sale.lines[0].qty === 6 && r.body.sale.lines[0].returned === 4, 'Yonas records 4 cases back: value 80, no refund (credit), the sale now has 6 cases', r.body);
  ok((await held()) === h0 + 4, 'stock +4');
  ok((await owed()) === 70, `the client owes 150 − 80 = 70 (got ${await owed()})`);
  r = await req('GET', `/warehouse/stock-card?warehouseId=${W}&productId=${P}&entityId=${E}`, T.dir);
  const sold = r.body.entries.find((e: any) => e.ref === sale.ref && e.reason === 'Sales');
  const back = r.body.entries.find((e: any) => e.ref === sale.ref && e.reason === 'Return');
  ok(sold && back && back.inQty === 4 && near(back.inCost, sold.outCost, 0.006) && back.sale?.value === -80 && back.note?.startsWith('RET-'), `on the card: the return comes back at the cost the sale left at (${back?.inCost} = ${sold?.outCost}), sales value −80`, { sold, back });
  const audit = (await env.sql`select summary from audit_log where record_type = 'sale' and record_id = ${sale.id} and summary like '%returned%'`)[0];
  ok(audit && /RET-\d+ 4 .* returned by QA Return Client/.test(audit.summary), 'audited', audit);
  // a cash sale returned: the cash goes back
  r = await req('POST', '/sales', T.dir, { entityId: E, at: new Date().toISOString(), warehouseId: W, customer: 'QA Return Client', clientId: cl.body.id, salespersonId: 'u-daniel', kind: 'Cash', lines: [{ productId: P, qty: 5, price: 20 }], currency: 'USD', paid: 100, payMethod: 'Cash' });
  const cash = r.body;
  r = await req('POST', `/sales/${cash.id}/returns`, T.dir, { lines: [{ productId: P, qty: 2 }] });
  ok(r.status === 201 && r.body.ret.refund === 40 && r.body.sale.paid === 60 && r.body.sale.status === 'Paid', 'a cash sale: 2 cases back, USD 40 paid back, the sale paid 60 and still Paid', r.body);
  const pays = (await req('GET', `/sales/${cash.id}/payments`, T.dir)).body as any[];
  ok(pays.some((p) => p.amount === -40 && p.method === 'Cash' && /^Refund RET-/.test(p.reference)), 'the refund is a cash payment of −40 (cash on hand goes down)', pays);
  ok((await req('GET', `/sales/${cash.id}/returns`, T.dir)).body.length === 1, 'the sale\'s returns are listed');

  section('V3-87 · closing a month: directors only, then entries dated in it are refused');
  expectStatus(await req('POST', '/warehouse/months/close', T.yonas, { month: last, warehouseId: W }), 403, 'Yonas cannot close a month');
  expectStatus(await req('POST', '/warehouse/months/close', T.dir, { month, warehouseId: W }), 422, 'this month has not ended: 422');
  r = await req('POST', '/warehouse/months/close', T.dir, { month: last, warehouseId: W });
  ok(r.status === 200 && r.body.closed.some((x: any) => x.month === last && x.warehouseId === W), `director closes ${last} at Juba (and the open months before it)`, r.body);
  const snap = await env.sql`select count(*)::int as n from stock_month_balances where warehouse_id = ${W} and month = ${last}`;
  ok(snap[0].n > 0, `${last}: the ending balances are stored (${snap[0].n} lines)`);
  r = await req('POST', '/warehouse/months/close', T.dir, { month: last, warehouseId: W });
  ok(r.status === 200 && r.body.closed.length === 0, 'closing it again changes nothing');
  const inLast = new Date(Date.parse(`${last}-15T09:00:00Z`)).toISOString();
  r = await req('POST', '/sales', T.dir, { entityId: E, at: inLast, warehouseId: W, customer: 'QA Return Client', clientId: cl.body.id, salespersonId: 'u-daniel', kind: 'Cash', lines: [{ productId: P, qty: 1, price: 20 }], currency: 'USD', paid: 20 });
  ok(r.status === 409 && /is closed at .*Juba.*Record the correction in an open month/.test(r.body.title), 'a sale dated in the closed month: 409 with the reason', r.body);
  r = await req('POST', '/warehouse/expenses', T.yonas, { warehouseId: W, date: `${last}-20`, category: 'Rent', amount: 100, currency: 'USD' });
  ok(r.status === 409, 'an expense dated in the closed month: 409', r.body);
  r = await req('POST', '/warehouse/expenses', T.yonas, { warehouseId: W, date: new Date().toISOString().slice(0, 10), category: 'Distribution cost', amount: 58, currency: 'USD' });
  ok(r.status === 201 || r.status === 200, 'an expense in the open month, type Distribution cost: saved', r.body);
  r = await req('POST', '/warehouse/expenses', T.yonas, { warehouseId: W, date: new Date().toISOString().slice(0, 10), category: 'Miscellaneous', amount: 145, currency: 'USD' });
  ok(r.status === 201 || r.status === 200, 'Miscellaneous: saved', r.body);
  r = await req('POST', '/warehouse/stock-adjustments', T.yonas, { warehouseId: W, productId: P, entityId: E, kind: 'found', qty: 1, note: 'QA correction' });
  ok(r.status === 201 || r.status === 200, 'a correction goes into the open month (count today): saved', r.body);
  r = await req('GET', `/warehouse/stock-card?warehouseId=${W}&month=${last}`, T.dir);
  ok(r.body.closed === true && r.body.closedById === 'u-daniel' && r.body.canClose === false && r.body.closedMonths.includes(last), 'the closed month shows as closed, by whom', { closed: r.body.closed, by: r.body.closedById });
  const cur = (await req('GET', `/warehouse/stock-card?warehouseId=${W}`, T.dir)).body;
  const lastEnd = r.body.lines.find((l: any) => l.entityId === E && l.productId === P)?.end;
  const curBegin = cur.lines.find((l: any) => l.entityId === E && l.productId === P)?.begin;
  ok(lastEnd && curBegin && lastEnd.qty === curBegin.qty && near(lastEnd.value, curBegin.value, 0.02), `this month's beginning balance = ${last}'s ending balance (${curBegin?.qty} cases)`, { lastEnd, curBegin });
  expectStatus(await req('POST', '/warehouse/months/close', T.dir, { month: 'Nov' }), 422, 'a month that is not a month: 422');
}
