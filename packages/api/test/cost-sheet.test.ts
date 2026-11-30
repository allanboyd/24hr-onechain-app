// V3-39 (FX-4): the cost sheet, with the figures of the client's paper (truck KDX 573J, 16 Oct 2026, GRN 121).
import { COST_ITEMS, costItemsFor, costKindOf, costSheetError, sheetAmount, tripStatement } from '../src/money';
import type { TripCost } from '../src/types';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d ?? ''); } else console.log('ok  ', m); };
const PRICE = [23, 4, 100, 2.5, 150, 50, 100, 100, 200, 20, 152, 23];
const lines = COST_ITEMS.map((x, i) => ({ item: x.item, qty: x.cases ? 3200 : 1, unitPrice: PRICE[i] }));
ok(COST_ITEMS.length === 12 && lines.reduce((a, l) => a + sheetAmount(l), 0) === 8922, 'the 12 costs of the paper add up to 8,922');
ok(costSheetError({ currency: 'USD', lines }) === null, 'the sheet is accepted');
const cost = (x: Partial<TripCost>): TripCost => ({ id: String(Math.random()), entityId: 'e', shipmentId: 's', kind: 'Other', amount: 0, currency: 'USD', ...x });
const costs = [cost({ kind: 'Transport', amount: 4200 }), ...lines.map((l) => cost({ ...l, kind: costKindOf(l.item), amount: sheetAmount(l) }))];
const st = tripStatement(costs, []); ok(st.items.length === 12 && st.otherUsd === 8922 && st.totalUsd === 13122 && st.other.length === 0, 'with the 4,200 transport: 13,122', [st.otherUsd, st.totalUsd]);
const mixed = tripStatement([...costs, cost({ kind: 'Storage', amount: 10 })], []); ok(mixed.other.length === 1 && mixed.otherUsd === 8932 && mixed.totalUsd === 13132, 'older costs stay by type and count once');
ok(/Say what/.test(costSheetError({ currency: 'USD', lines: [{ item: ' ', qty: 1, unitPrice: 1 }] })!) && /quantity/.test(costSheetError({ currency: 'USD', lines: [{ item: 'x', qty: 0, unitPrice: 1 }] })!) && /price/.test(costSheetError({ currency: 'USD', lines: [{ item: 'x', qty: 1, unitPrice: NaN }] })!) && /currency/.test(costSheetError({ currency: 'EUR' as never, lines: [] })!), 'what is missing is named');
ok(costItemsFor({ country: 'Congo' }).length === 12 && costItemsFor({ country: 'Rwanda' }).length === 3 && costItemsFor({ country: 'South Sudan' }).length === 0, 'Congo: all 12, Rwanda: its 3, elsewhere: typed');
ok(costKindOf('O.C.C') === 'Taxes & duties' && costKindOf('weighbridge fine') === 'Other' && costKindOf('Offloading') === 'Loading & offloading', 'each line has its group in the reports');
console.log(failed ? `${failed} FAILED` : 'all cost sheet checks passed'); process.exit(failed ? 1 : 0);
