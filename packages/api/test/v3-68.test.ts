// V3-68: damaged or short cases on a receipt are a "Damaged goods" expense of the receiving warehouse (DT-1..3); a tax rate
// on every warehouse expense (DT-4). Rules + the demo.
import * as api from '../src/index';
import * as M from '../src/money';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const status = async (f: () => Promise<unknown>) => { try { await f(); return 200; } catch (e) { return (e as { status?: number }).status ?? 500; } };

// ---- DT-4 tax -----------------------------------------------------------------------------------------------------------
{ const t = M.expenseTax(1000, 16); ok(t.net === 1000 && t.taxAmount === 160 && t.total === 1160 && t.taxRate === 16, 'DT-4 16% of 1,000 is 160, total 1,160', t); }
{ const t = M.expenseTax(250, null); ok(t.taxAmount === 0 && t.total === 250 && t.taxRate === 0, 'DT-4 no rate = 0%', t); }
ok(M.expenseTax(99.99, 18).taxAmount === 18 && M.expenseTax(99.99, 18).total === 117.99, 'DT-4 tax rounds to cents');
ok(M.expenseTotal({ amount: 100 }) === 100 && M.expenseTotal({ amount: 100, taxAmount: 18 }) === 118, 'DT-4 total: older expenses without tax stay as they are');
const base = { warehouseId: 'w1', date: new Date().toISOString().slice(0, 10), category: 'Rent' as const, amount: 100, currency: 'USD' as const };
const v = (taxRate: unknown) => M.validateExpense({ ...base, taxRate: taxRate as number }, { warehouseIds: ['w1'] });
ok(v(0).length === 0 && v(16).length === 0 && v(100).length === 0 && v(undefined).length === 0 && v(null).length === 0, 'DT-4 0 to 100 (or none) passes');
ok([-1, 100.5, 101, NaN, '16'].every((r) => v(r).includes('Tax must be between 0 and 100%')), 'DT-4 below 0, above 100, not a number: refused');

// ---- DT-1 damage amount ------------------------------------------------------------------------------------------------
const per = (pid: string) => (pid === 'a' ? 12.5 : 20);
const name = (pid: string) => (pid === 'a' ? 'Primus' : 'Mutzig');
{ const d = M.damageExpenseOf([{ productId: 'a', expected: 100, received: 98, damaged: 3 }, { productId: 'b', expected: 50, received: 50, damaged: 0 }], per, name);
  // V3-70: the 2 short cases are the transporter's, not the warehouse's
  ok(d?.cases === 3 && d.amount === 37.5, 'DT-1 3 damaged of Primus at USD 12.50 = USD 37.50 (V3-70: short cases not here)', d);
  ok(!!d && /^Primus: 3 damaged$/.test(d.note) && !/Mutzig|USD|short/.test(d.note), 'DT-1 the note names the product and the damaged cases, not the price per case', d?.note); }
ok(M.damageExpenseOf([{ productId: 'a', expected: 10, received: 10, damaged: 0 }], per, name) === null, 'DT-1 nothing lost = no expense');
ok(M.lostCases({ expected: 10, received: 12, damaged: 0 }) === 0, 'DT-1 more received than expected is not a loss');
{ const lp = M.landingPerCase({ shipments: [], costs: [], plans: [], pos: [], priceList: [{ productId: 'a', price: 10 }] as never, products: [{ id: 'a' }] as never }, 'sh1');
  ok(lp('a') === 12.1 && lp('zz') === 0, 'DT-1 landing cost per case comes from landedCostMap (list price × 1.21 with no deliveries)'); }
ok(M.damageExpenseId('ack-1') === M.damageExpenseId('ack-1'), 'DT-2 one fixed id per receipt');

// ---- DT-3 who changes it -------------------------------------------------------------------------------------------------
const asie = { id: 'u-asie', roles: ['receiver' as const], warehouseIds: ['w1'] };
const dir = { id: 'u-daniel', roles: ['director' as const], warehouseIds: [] };
ok(M.canEditExpense(asie, { warehouseId: 'w1', byUserId: 'u-asie' }) && !M.canEditExpense(asie, { warehouseId: 'w1', byUserId: 'u-asie', ackId: 'ack-1' }), 'DT-3 the receiver changes her own expense, not the one from a receipt');
ok(M.canEditExpense(dir, { warehouseId: 'w1', byUserId: 'u-asie', ackId: 'ack-1' }), 'DT-3 a director does');

// ---- the demo ----------------------------------------------------------------------------------------------------------------
await api.auth.login('u-daniel', '');
{ const ld = (await api.shipments.list()).flatMap((s) => s.legs.map((l) => ({ s, l }))).find((x) => x.l.status !== 'Acknowledged' && x.l.status !== 'Cancelled' && x.l.lines.length >= 1 && x.l.lines[0].loadedQty > 5)!;
  const l = ld.l; const first = l.lines[0];
  const lines = l.lines.map((x, i) => ({ productId: x.productId, expected: x.loadedQty, received: i === 0 ? x.loadedQty - 2 : x.loadedQty, damaged: i === 0 ? 4 : 0, ...(i === 0 ? { reason: 'Breakage in transit', remarks: 'Crushed cases' } : {}) }));
  await api.finance.saveCostSheet(ld.s.id, { currency: 'USD', lines: [{ item: 'Entry cards', qty: 1, unitPrice: 20 }] }); // V3-67: trip costs first
  const ack = await api.shipments.acknowledge(l.id, { receiverName: 'QA', lines });
  const exp = (await api.warehouse.expenses({ warehouseId: ack.warehouseId })).filter((e) => e.ackId === ack.id);
  // V3-67: that product's landing per case on this shipment
  const each = M.landingPerCase((await import('../src/mock/db')).landingData(), ld.s.id)(first.productId);
  ok(exp.length === 1 && exp[0].category === 'Damaged goods' && exp[0].warehouseId === ack.warehouseId && exp[0].reference === ld.s.ref, 'DT-1 demo: one Damaged goods expense at the receiving warehouse, reference = shipment', exp);
  ok(exp.length === 1 && Math.abs(exp[0].amount - Math.round(4 * each * 100) / 100) < 0.02 && exp[0].amountUsd === exp[0].amount && exp[0].currency === 'USD', 'DT-1 demo: 4 damaged cases × landing cost per case, USD (V3-70: the 2 short are the transporter\'s)', [exp[0]?.amount, each]);
  // DT-2: the receipt run again (retry, later edit) replaces the row
  const mm = await import('../src/mock/money');
  mm.recordDamage({ ...ack, lines: ack.lines.map((x, i) => (i === 0 ? { ...x, damaged: 1, received: x.expected } : x)) }, 'u-daniel');
  const again = (await api.warehouse.expenses({ warehouseId: ack.warehouseId })).filter((e) => e.ackId === ack.id);
  ok(again.length === 1 && Math.abs(again[0].amount - Math.round(each * 100) / 100) < 0.02, 'DT-2 demo: run again = still one row, amount updated', again.map((x) => x.amount));
  mm.recordDamage({ ...ack, lines: ack.lines.map((x) => ({ ...x, damaged: 0, received: x.expected })) }, 'u-daniel');
  ok((await api.warehouse.expenses({ warehouseId: ack.warehouseId })).filter((e) => e.ackId === ack.id).length === 0, 'DT-2 demo: nothing lost any more = the expense is removed');
  mm.recordDamage(ack, 'u-asie');
  const row = (await api.warehouse.expenses({ warehouseId: ack.warehouseId })).find((e) => e.ackId === ack.id)!;
  await api.auth.login('u-asie', '');
  if (api.ref().warehouses.some((w) => w.id === ack.warehouseId) && (await api.auth.me())?.warehouseIds.includes(ack.warehouseId))
    ok(await status(() => api.warehouse.updateExpense(row.id, { amount: 1 })) === 403, 'DT-3 demo: the receiver cannot change the receipt expense');
  await api.auth.login('u-daniel', ''); }

// DT-4 in the demo
await api.auth.login('u-asie', '');
{ const me = (await api.auth.me())!; const wh = me.warehouseIds[0];
  const x = await api.warehouse.addExpense({ warehouseId: wh, date: new Date().toISOString().slice(0, 10), category: 'Utilities', amount: 1000, currency: 'USD', taxRate: 18 });
  ok(x.amount === 1000 && x.taxRate === 18 && x.taxAmount === 180 && x.amountUsd === 1180, 'DT-4 demo: rate and tax stored, USD is the total with tax', x);
  const y = await api.warehouse.updateExpense(x.id, { note: 'changed' });
  ok(y.taxRate === 18 && y.amountUsd === 1180, 'DT-4 demo: an edit keeps the rate', y);
  ok(await status(() => api.warehouse.addExpense({ warehouseId: wh, date: new Date().toISOString().slice(0, 10), category: 'Utilities', amount: 10, currency: 'USD', taxRate: 101 })) === 422, 'DT-4 demo: 101% is refused'); }

console.log(failed ? `${failed} failed` : 'v3-68 ok'); process.exit(failed ? 1 : 0);
