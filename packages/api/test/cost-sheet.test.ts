// V3-39 (FX-4): the cost sheet, with the figures of the client's paper (truck KDX 573J, 16 Oct 2026, GRN 121).
import { COST_ITEMS, costItemsFor, costKindOf, costSheetError, pairCostLines, plainCostName, sheetAmount, tripStatement } from '../src/money';
import type { TripCost } from '../src/types';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d ?? ''); } else console.log('ok  ', m); };
// CN-1: the paper's 12 lines with plain names; parking money, clearing fees, entry cards and road user are paid twice or more
const PAPER: [string, number, number][] = [['Entry cards', 1, 23], ['Parking money', 1, 4], ['Clearing fees', 1, 100], ['Tax clearance', 3200, 2.5], ['O.C.C', 1, 150], ['Parking money', 1, 50],
  ['Clearing fees', 1, 100], ['Manpower', 1, 100], ['Road user', 1, 200], ['Entry cards', 1, 20], ['Road user', 1, 152], ['Entry cards', 1, 23]];
const lines = PAPER.map(([item, qty, unitPrice]) => ({ item, qty, unitPrice }));
ok(PAPER.every(([n]) => COST_ITEMS.some((x) => x.item === n)) && lines.reduce((a, l) => a + sheetAmount(l), 0) === 8922, 'the 12 costs of the paper add up to 8,922, each from the list');
ok(costSheetError({ currency: 'USD', lines }) === null, 'the sheet is accepted');
const cost = (x: Partial<TripCost>): TripCost => ({ id: String(Math.random()), entityId: 'e', shipmentId: 's', kind: 'Other', amount: 0, currency: 'USD', ...x });
const costs = [cost({ kind: 'Transport', amount: 4200 }), ...lines.map((l) => cost({ ...l, kind: costKindOf(l.item), amount: sheetAmount(l) }))];
const st = tripStatement(costs, []); ok(st.items.length === 12 && st.otherUsd === 8922 && st.totalUsd === 13122 && st.other.length === 0, 'with the 4,200 transport: 13,122', [st.otherUsd, st.totalUsd]);
const mixed = tripStatement([...costs, cost({ kind: 'Storage', amount: 10 })], []); ok(mixed.other.length === 1 && mixed.otherUsd === 8932 && mixed.totalUsd === 13132, 'older costs stay by type and count once');
ok(/Say what/.test(costSheetError({ currency: 'USD', lines: [{ item: ' ', qty: 1, unitPrice: 1 }] })!) && /quantity/.test(costSheetError({ currency: 'USD', lines: [{ item: 'x', qty: 0, unitPrice: 1 }] })!) && /price/.test(costSheetError({ currency: 'USD', lines: [{ item: 'x', qty: 1, unitPrice: NaN }] })!) && /currency/.test(costSheetError({ currency: 'EUR' as never, lines: [] })!), 'what is missing is named');
ok(costItemsFor({ country: 'Congo' }).length === 7 && costItemsFor({ country: 'Rwanda' }).length === 3 && costItemsFor({ country: 'South Sudan' }).length === 0, 'Congo: all 7, Rwanda: its 3, elsewhere: typed');
ok(costKindOf('O.C.C') === 'Taxes & duties' && costKindOf('weighbridge fine') === 'Other' && costKindOf('Offloading') === 'Loading & offloading', 'each line has its group in the reports');
// CN-1: names without the country or side
const PLACES = /\b(kenya|uganda|rwanda|congo|drc|tanzania|south sudan|burundi|side)\b/i;
ok(COST_ITEMS.every((x) => !PLACES.test(x.item)) && new Set(COST_ITEMS.map((x) => x.item.toLowerCase())).size === COST_ITEMS.length, 'the list has no country or side words and no name twice', COST_ITEMS.map((x) => x.item));
const OLD: [string, string][] = [['Entry cards Uganda to Rwanda', 'Entry cards'], ['Parking money Rwanda side', 'Parking money'], ['Clearing fees Rwanda side', 'Clearing fees'], ['Tax clearance Congo side', 'Tax clearance'],
  ['O.C.C', 'O.C.C'], ['Parking money Congo side', 'Parking money'], ['Clearing fees Congo side', 'Clearing fees'], ['Manpower Congo side', 'Manpower'], ['Road user Rwanda to Congo', 'Road user'],
  ['Entry cards Rwanda to Congo', 'Entry cards'], ['Road user Congo to Rwanda', 'Road user'], ['Entry cards Congo to Rwanda', 'Entry cards'], ['Tax clearance Congo side · Primus 24 x 50 cl', 'Tax clearance · Primus 24 x 50 cl'],
  ['parking money RWANDA SIDE', 'parking money'], ['Parking (Kenya side)', 'Parking'], ['Escort, South Sudan side', 'Escort'], ['Fuel from DRC to Burundi', 'Fuel'], ['Permit Tanzania to Uganda ', 'Permit'],
  ['Night guard', 'Night guard'], ['Rwanda side', 'Rwanda side'], ['Congo visa', 'Congo visa'], ['Rwandaside fee', 'Rwandaside fee'], ['Bribe Congolese side', 'Bribe Congolese side']];
const bad = OLD.filter(([a, b]) => plainCostName(a) !== b); ok(!bad.length, 'plainCostName drops the country or side ending only', bad.map(([a]) => [a, plainCostName(a)]));
ok(costKindOf('Parking money Congo side') === 'Other' && costKindOf('Manpower Congo side') === 'Loading & offloading' && costKindOf('Clearing fees') === 'Clearing & forwarding', 'old names count in the same group as the plain ones');
// the same cost twice on one truck: accepted, two lines, both counted
const twice = [{ item: 'Parking money', qty: 1, unitPrice: 4 }, { item: 'Parking money', qty: 1, unitPrice: 50 }];
ok(costSheetError({ currency: 'USD', lines: twice }) === null, 'two "Parking money" lines are accepted');
const st2 = tripStatement(twice.map((l) => cost({ ...l, item: l.item, kind: costKindOf(l.item), amount: sheetAmount(l) })), []); ok(st2.items.length === 2 && st2.otherUsd === 54, 'both lines are on the statement and count once each', [st2.items.length, st2.otherUsd]);
ok(JSON.stringify(pairCostLines(['Parking money', 'Entry cards', 'Parking money'], ['parking money', 'Parking money', 'Parking money', 'Road user'])) === '[0,2,null,null]', 'copying prices: each line fills its own row, extra ones are new rows');
console.log(failed ? `${failed} FAILED` : 'all cost sheet checks passed'); process.exit(failed ? 1 : 0);
