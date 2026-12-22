// V3-87: the client's StockControl sheet. The stock card runs a moving weighted average per company × warehouse ×
// product; damaged goods stay in the landing; months close; returns come back at the cost they left at; the month profit
// is the sheet's Profit page.
import { cardKey, cardSheetRows, closedMonthError, closeMonthError, costing, monthEndBalances, monthOf, monthProfit, monthRange, prevMonth, profitTotal, startsFrom, stockCards, balanceOut } from '../src/stockcard';
import { landingOf } from '../src/landed';
import { damageExpenseOf, validateExpense, WAREHOUSE_EXPENSE_CATEGORIES } from '../src/money';
import type { StockMove } from '../src/rules';
import type { Sale, Shipment } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const near = (a: number | null | undefined, b: number, d = 0.005) => typeof a === 'number' && Math.abs(a - b) < d;

const E = 'e-btw', W = 'w-goma', T = 'p-tusker', RL = 'p-redlabel';
const day = (d: number) => new Date(Date.UTC(2026, 0, d, 9)).toISOString();
const mv = (d: number, p: string, kind: StockMove['kind'], qty: number, ref: string, cost?: number): StockMove => ({ entityId: E, warehouseId: W, productId: p, kind, qty, at: day(d), ref, ...(cost !== undefined ? { cost } : {}) });
const sale = (ref: string, p: string, kind: Sale['kind'], qty: number, price: number, d: number) => ({ ref, kind, customer: 'Biniam', currency: 'USD' as const, at: day(d), lines: [{ productId: p, qty, price }] });
const sales = [sale('S1', T, 'Credit', 50, 15, 3), sale('S2', T, 'Cash', 200, 16, 5), sale('S3', RL, 'Credit', 50, 94, 2), sale('S4', RL, 'Cash', 200, 92, 4)];
const none = { shipments: [], costs: [], plans: [], pos: [], priceList: [], products: [] };
const C = costing({ ...none, sales });

// ---- 1. the sheet's own prices: every row of the Tusker card to 2 decimals -----------------------------------------------
{
  // the sheet's rows (Stock Card A6:M16): in at its land price, out at the price it typed (J ÷ H)
  const rows: [StockMove, number, number, number][] = [
    [mv(1, T, 'adjustment', 1000, 'Opening balance', 10), 1000, 10, 10000],
    [mv(2, T, 'received', 100, 'PO-1', 10.5), 1100, 10.05, 11050],
    [mv(3, T, 'sold', 50, 'S1', 502.5 / 50), 1050, 10.05, 10547.5],
    [mv(4, T, 'received', 500, 'PO-2', 11), 1550, 10.35, 16047.5],
    [mv(5, T, 'sold', 200, 'S2', 2072 / 200), 1350, 10.35, 13975.5],
    [mv(6, T, 'damaged', 10, 'ADJ', 103.6 / 10), 1340, 10.35, 13871.9],
    [mv(7, T, 'transferOut', 1000, 'TR-1', 10.36), 340, 10.33, 3511.9],
    [mv(8, T, 'received', 500, 'PO-3', 12), 840, 11.32, 9511.9],
    [mv(9, T, 'returned', 4, 'S1', 10.5), 844, 11.32, 9553.9],
    [mv(10, T, 'transferIn', 100, 'TR-2', 11), 944, 11.29, 10653.9],
    [mv(31, T, 'adjustment', 2, 'ADJ-2', 22.58 / 2), 946, 11.29, 10676.48],
  ];
  const card = stockCards(rows.map((x) => x[0]), C, { rows: () => true }).get(cardKey(E, W, T))!;
  rows.forEach(([m, q, a, v], i) => { const r = card.rows![i]; ok(r.qty === q && near(r.avg, a) && near(r.value, v), `sheet row ${i + 6} ${r.reason}: ${r.qty} cases, average ${r.avg}, value ${r.value}`, { want: [q, a, v], m: m.kind }); });
  ok(card.end.qty === 946 && near(card.end.value, 10676.48), 'sheet prices: ending balance 946 cases, USD 10,676.48 (Stock Card M17)');
  ok(near(card.cogs, 2574.5), `cost of goods sold = sales out: 502.50 + 2,072 = 2,574.50 (J23), got ${card.cogs}`);
  ok(near(card.sales, 3890), `gross sales net of the return: 750 + 3,200 − 60 = 3,890 (Q23), got ${card.sales}`);
  ok(near(card.damaged, 103.6), 'damaged out: 103.60');
  ok(card.rows!.map((r) => r.reason).join() === 'Opening,Purchase,Sales,Purchase,Sales,Damaged,Transfer (out),Purchase,Return,Transfer (in),Adjusting entries', 'reasons as the sheet');
  ok(card.rows![2].sale?.kind === 'Credit' && card.rows![2].sale?.price === 15 && card.rows![2].sale?.value === 750 && card.rows![8].sale?.value === -60, 'sales rows carry credit / cash, selling price and sales value; the return −60');

  // the Profit sheet: both products, the Expenses sheet
  const rl: StockMove[] = [mv(1, RL, 'adjustment', 1000, 'Opening balance', 80), mv(2, RL, 'sold', 50, 'S3', 80), mv(13, RL, 'received', 500, 'PO-4', 82), mv(14, RL, 'sold', 200, 'S4', 16138 / 200),
    mv(15, RL, 'damaged', 20, 'ADJ', 1613.8 / 20), mv(16, RL, 'transferOut', 1000, 'TR-3', 80.69), mv(17, RL, 'received', 500, 'PO-5', 85), mv(31, RL, 'adjustment', 3, 'ADJ-3', 250.92 / 3)];
  const all = stockCards([...rows.map((x) => x[0]), ...rl], C, monthRange('2026-01'));
  const red = all.get(cardKey(E, W, RL))!;
  ok(red.end.qty === 733 && near(red.end.value, 61309.12), `Red Label ending 733 cases, USD 61,309.12 (M35), got ${red.end.qty} / ${red.end.value}`);
  const ex = [['Utilities', 100], ['Salary', 350], ['Rent', 150], ['Miscellaneous', 145], ['Distribution cost', 58], ['Damaged goods', 999]].map(([category, amountUsd]) => ({ warehouseId: W, date: '2026-01-20', category, amountUsd })) as never;
  const p = monthProfit(W, '2026-01', [...all.values()], ex);
  ok(near(p.grossSales, 26990) && near(p.cogs, 22712.5) && near(p.grossProfit, 4277.5), `Profit sheet: gross sales 26,990 − cost of goods sold 22,712.50 = gross profit 4,277.50`, p);
  ok(near(p.damaged, 1717.4) && near(p.totalExpenses, 2520.4) && near(p.netProfit, 1757.1), `Expenses: damaged 1,717.40 + 803 = 2,520.40; net profit 1,757.10 (the receipt's "Damaged goods" row is not counted twice)`, p);
  ok(p.expenses[0].category === 'Damaged goods' && p.expenses.length === 6, 'expense lines: damaged first, then the month\'s categories', p.expenses);
  const tot = profitTotal([p, p], '2026-01');
  ok(near(tot.netProfit, 3514.2) && near(tot.grossSales, 53980), 'directors: the total of the warehouses');
  const sheet = cardSheetRows({ sku: '2978', name: 'Tusker Lager 24X1 500ml' }, '2026-01', balanceOut({ qty: 0, value: 0 }, null, true), card.rows!, balanceOut(card.end, card.lastAvg, true));
  ok(sheet[0][3] === 'Beginning balance' && sheet.at(-1)![3] === 'Ending balance' && sheet.at(-1)![10] === 946 && sheet[3][13] === 'Credit' && sheet.length === 13, 'export: the sheet\'s columns, Beginning balance first and Ending balance last');
}

// ---- 2. our rule (exact average, the return at the cost it left at): where the sheet differs ------------------------------
{
  const ms = [mv(1, T, 'adjustment', 1000, 'Opening balance', 10), mv(2, T, 'received', 100, 'PO-1', 10.5), mv(3, T, 'sold', 50, 'S1'), mv(4, T, 'received', 500, 'PO-2', 11), mv(5, T, 'sold', 200, 'S2'),
    mv(6, T, 'damaged', 10, 'ADJ'), mv(7, T, 'transferOut', 1000, 'TR-1'), mv(8, T, 'received', 500, 'PO-3', 12), mv(9, T, 'returned', 4, 'S1'), mv(10, T, 'transferIn', 100, 'TR-2', 11), mv(31, T, 'adjustment', 2, 'ADJ-2')];
  const card = stockCards(ms, C, { rows: () => true }).get(cardKey(E, W, T))!;
  const r = card.rows!;
  ok(near(r[2].outCost, 10.05) && near(r[2].outAmount, 502.27), `sale of 50 at the exact average 10.0455 = 502.27 (the sheet typed 502.50: it rounds the price to 10.05)`, r[2]);
  ok(near(r[4].outAmount, 2070.67) && near(r[5].outAmount, 103.53) && near(r[6].outAmount, 10353.37), `outs at 10.3534: 2,070.67, 103.53, 10,353.37 (the sheet typed 10.36: 2,072, 103.60, 10,360)`, [r[4], r[5], r[6]]);
  ok(near(r[8].inCost, 10.05) && near(r[8].inAmount, 40.18), `the return comes back at the cost the sale left at, 4 × 10.0455 = 40.18 (the sheet used the purchase price 10.50 = 42)`, r[8]);
  ok(near(r[10].inCost, 11.29) && near(r[10].inAmount, 22.59), 'the count up enters at the average then, 11.29', r[10]);
  ok(card.end.qty === 946 && near(card.end.value, 10682.91, 0.01), `ending 946 cases, USD ${card.end.value.toFixed(2)}: 6.43 above the sheet's 10,676.48 = 8.26 the sheet took out with rounded prices − 1.82 more on its return + 0.01`);
  ok(near(card.cogs, 2572.95) && near(card.damaged, 103.53), `cost of goods sold 2,572.95 (sheet 2,574.50), damaged 103.53 (sheet 103.60)`);
  // averages when stock runs out and comes back
  const z = stockCards([mv(1, T, 'received', 10, 'A', 5), mv(2, T, 'sold', 10, 'S1'), mv(3, T, 'received', 10, 'B', 7)], C, { rows: () => true }).get(cardKey(E, W, T))!;
  ok(z.rows![1].qty === 0 && z.rows![1].value === 0 && near(z.rows![1].avg, 5) && near(z.end.value / z.end.qty, 7), 'empty: value 0, the last average shown; the next in sets the average');
  const open = stockCards([mv(1, T, 'adjustment', 5, 'Opening balance')], { ...C, fallback: () => 9.5 }).get(cardKey(E, W, T))!;
  ok(near(open.end.value, 47.5), 'an opening balance with no cost enters at the old landing figure (9.50)');
}

// ---- 3. damaged goods stay in the landing (decision 2) -----------------------------------------------------------------
{
  const leg = { id: 'l', seq: 1, status: 'Acknowledged', passes: [{ arrivedAt: day(5) }], lines: [{ productId: T, loadedQty: 100 }] };
  const sh = { id: 'sh1', ref: 'PO-9', poId: 'po1', status: 'Acknowledged', warehouseId: W, entityId: E, parentShipmentId: null, legs: [leg] } as unknown as Shipment;
  const dt = { ...none, shipments: [sh], costs: [{ shipmentId: 'sh1', amount: 60, amountUsd: 60, productId: null }] as never, plans: [{ id: 'pl', lines: [{ productId: T, price: 10 }] }] as never, pos: [{ id: 'po1', planId: 'pl' }] as never, acks: [{ shipmentId: 'sh1', warehouseId: W, at: day(5) }] };
  const per = landingOf(dt)(sh).get(T)!.perCase;
  ok(near(per, 10.6), `landing per case 10 + 60 ÷ 100 cases loaded = ${per}`);
  ok(landingOf({ ...dt, shipments: [{ ...sh }] })({ ...sh }).get(T)!.perCase === per, 'a receipt with 6 damaged does not change it (cases loaded, not received good)');
  const exp = damageExpenseOf([{ productId: T, expected: 100, received: 100, damaged: 6 }] as never, () => per, () => 'Tusker');
  ok(near(exp?.amount, 63.6), `damaged expense = 6 × ${per} = ${exp?.amount}`);
  const c2 = costing(dt);
  const card = stockCards([{ ...mv(1, T, 'received', 50, 'X', 12) }, { ...mv(5, T, 'received', 100, 'PO-9'), at: day(5) }, { ...mv(5, T, 'damaged', 6, 'PO-9'), at: day(5) }], c2, { rows: () => true }).get(cardKey(E, W, T))!;
  ok(near(card.rows![1].inCost, 10.6) && near(card.rows![2].outCost, 10.6) && near(card.damaged, 63.6), 'on the card the truck comes in at 10.60 and its damaged cases leave at 10.60 (the expense), not at the average', card.rows);
  ok(card.end.qty === 144 && near(card.end.value, 50 * 12 + 94 * 10.6), 'the average is as if only the 94 good cases came in');
}

// ---- 4. months, close, snapshots ---------------------------------------------------------------------------------------
{
  ok(monthOf('2026-01-31T22:00:00Z') === '2026-02' && monthOf('2026-01-31T20:59:00Z') === '2026-01', 'months run on East Africa Time');
  ok(prevMonth('2026-01') === '2025-12', 'previous month');
  ok(closeMonthError('2026-12', Date.parse('2026-12-22T00:00:00Z')) === 'A month can be closed after it has ended' && closeMonthError('2026-11', Date.parse('2026-12-22T00:00:00Z')) === null && !!closeMonthError('Nov'), 'a month closes after it ends');
  const closes = [{ warehouseId: W, month: '2026-11' }];
  ok(closedMonthError(closes, W, '2026-11-30T10:00:00Z', 'DR Congo - Goma') === 'Nov 2026 is closed at DR Congo - Goma. Record the correction in an open month', 'an entry dated in a closed month is refused');
  ok(closedMonthError(closes, W, '2026-10-02T10:00:00Z') !== null && closedMonthError(closes, W, '2026-12-01T10:00:00Z') === null && closedMonthError(closes, 'w-other', '2026-11-30T10:00:00Z') === null, 'months before it closed too; the open month and other warehouses are not');
  // a closed month's balances start the replay: later changes before it do not move the beginning balance
  const ms = [mv(2, T, 'received', 100, 'A', 10)];
  const jan = stockCards(ms, C, monthRange('2026-01'));
  const snap = monthEndBalances(jan, W).map((b) => ({ ...b, month: '2026-01' }));
  ok(snap[0].qty === 100 && snap[0].value === 1000, 'January ending balance stored: 100 cases, 1,000');
  const st = startsFrom([{ warehouseId: W, month: '2026-01' }], snap);
  const feb = stockCards([...ms, { ...mv(3, T, 'received', 100, 'late', 99) }, { ...mv(1, T, 'sold', 10, 'S1'), at: '2026-02-03T09:00:00Z' }], C, { ...monthRange('2026-02'), starts: st }).get(cardKey(E, W, T))!;
  ok(feb.begin.qty === 100 && near(feb.begin.value, 1000) && feb.end.qty === 90 && near(feb.end.value, 900), 'February begins at January\'s stored ending balance (a January move added later is ignored)', feb);
}

// ---- 5. expense types ---------------------------------------------------------------------------------------------------
{
  ok(WAREHOUSE_EXPENSE_CATEGORIES.includes('Distribution cost') && WAREHOUSE_EXPENSE_CATEGORIES.includes('Miscellaneous') && WAREHOUSE_EXPENSE_CATEGORIES.includes('Damaged goods') && WAREHOUSE_EXPENSE_CATEGORIES.includes('Other'), 'Distribution cost and Miscellaneous added; Damaged goods and Other kept');
  const e = (category: string) => validateExpense({ warehouseId: W, category: category as never, amount: 58, currency: 'USD', date: '2026-12-20' }, { warehouseIds: [W], now: Date.parse('2026-12-22') });
  ok(!e('Distribution cost').length && !e('Miscellaneous').length && !e('Salary').length && e('Bribes').length, 'the new types are accepted, an unknown one is not');
}

console.log(fails ? `\n${fails} FAILED` : '\nall V3-87 checks passed');
process.exitCode = fails ? 1 : 0;
