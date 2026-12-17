// V3-67: landing cost per product per case. Common costs (transport, entry cards...) and costs of one product; the split
// setting (V3-72: by cases by default; full on each product, by value, equally); onward legs carry the landing cost before them.
import { DEFAULT_SPLIT, landedByWarehouse, landedCostMap, landingOf, landingPerProduct, suggestedPrice } from '../src/landed';
import { COMMON_SPLITS, landingPerCase, landingSettingsError, landingSettingsSummary, shipmentLanding, tripCostsEntered, tripLanding } from '../src/money';
import type { Leg, Plan, PurchaseOrder, Shipment, TripCost } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 0.005;

// ---- the user's example (16 Dec): common 100, product A own 120, product B own 1000 --------------------------------------
{
  // price 0 so the figures are the costs themselves; one case each so per case = the total
  const lines = [{ productId: 'A', cases: 1, base: 0 }, { productId: 'B', cases: 1, base: 0 }];
  const full = landingPerProduct(lines, 100, new Map(Object.entries({ A: 120, B: 1000 })), 'full');
  ok(near(full[0].perCase, 220) && near(full[1].perCase, 1100), 'full on each product: A = 100 + 120 = 220, B = 100 + 1000 = 1100', full);
  const eq = landingPerProduct(lines, 100, new Map(Object.entries({ A: 120, B: 1000 })), 'equal');
  ok(near(eq[0].perCase, 170) && near(eq[1].perCase, 1050), 'equally: A = 50 + 120, B = 50 + 1000', eq);
}
// ---- per case, and each split mode ------------------------------------------------------------------------------------
{
  // A: 300 cases at 10, B: 100 cases at 30 (value 3,000 each); common 400; own: A 60, B 50
  const lines = [{ productId: 'A', cases: 300, base: 10 }, { productId: 'B', cases: 100, base: 30 }];
  const own = new Map(Object.entries({ A: 60, B: 50 }));
  const f = Object.fromEntries(landingPerProduct(lines, 400, own, 'full').map((x) => [x.productId, x.perCase]));
  ok(near(f.A, 10 + (400 + 60) / 300) && near(f.B, 30 + (400 + 50) / 100), 'full: price + (all common + own) ÷ its cases', f);
  const c = Object.fromEntries(landingPerProduct(lines, 400, own, 'cases').map((x) => [x.productId, x.perCase]));
  ok(near(c.A, 10 + (300 + 60) / 300) && near(c.B, 30 + (100 + 50) / 100), 'by cases: A 3/4 of the common, B 1/4', c);
  const v = Object.fromEntries(landingPerProduct(lines, 400, own, 'value').map((x) => [x.productId, x.perCase]));
  ok(near(v.A, 10 + (200 + 60) / 300) && near(v.B, 30 + (200 + 50) / 100), 'by value: same value, half each', v);
  const e = Object.fromEntries(landingPerProduct(lines, 400, own, 'equal').map((x) => [x.productId, x.perCase]));
  ok(near(e.A, 10 + (200 + 60) / 300) && near(e.B, 30 + (200 + 50) / 100), 'equally: half each', e);
  const stray = landingPerProduct([lines[0]], 0, new Map(Object.entries({ A: 0, Z: 30 })), 'full');
  ok(near(stray[0].perCase, 10 + 30 / 300), 'a cost of a product not on the truck counts as common', stray);
  const one = landingPerProduct([{ productId: 'A', cases: 1000, base: 9 }], 1000, new Map(), 'full');
  ok(near(one[0].perCase, 10), 'one product: every split is the same, (9 × 1000 + 1000) ÷ 1000 = 10');
}
// ---- trucks, chained legs, per warehouse ---------------------------------------------------------------------------------
{
  const leg = (id: string, lines: [string, number][]) => ({ id, seq: 1, routeId: 'r', fromId: 'a', toId: 'b', truckId: 't', driverId: 'd', status: 'Acknowledged', plannedArrival: '', passes: [], issues: [], lines: lines.map(([productId, loadedQty]) => ({ productId, loadedQty })) }) as unknown as Leg;
  const a = { id: 'A', entityId: 'e', ref: 'A', poId: 'po', truckNo: 1, receivingCompanyId: 'rc', warehouseId: 'w1', legs: [leg('la', [['p1', 1000], ['p2', 500]])], status: 'Acknowledged' } as Shipment;
  const b = { ...a, id: 'B', ref: 'B', warehouseId: 'w2', legs: [leg('lb', [['p1', 400]])], parentShipmentId: 'A', originShipmentId: 'A', fromWarehouseId: 'w1' } as Shipment;
  const costs = [
    { shipmentId: 'A', kind: 'Transport', amount: 1500, amountUsd: 1500 },
    { shipmentId: 'A', kind: 'Taxes & duties', item: 'Tax clearance', amount: 500, amountUsd: 500, productId: 'p1' },
    { shipmentId: 'A', kind: 'Taxes & duties', item: 'Tax clearance', amount: 250, amountUsd: 250, productId: 'p2' },
    { shipmentId: 'B', kind: 'Transport', amount: 200, amountUsd: 200 },
  ] as TripCost[];
  const plans = [{ id: 'pl', lines: [{ productId: 'p1', price: 10 }, { productId: 'p2', price: 20 }] }] as unknown as Plan[];
  const pos = [{ id: 'po', planId: 'pl' }] as unknown as PurchaseOrder[];
  const dt = (split?: 'full' | 'cases') => ({ shipments: [a, b], costs, plans, pos, priceList: [], products: [{ id: 'p1' }, { id: 'p2' }] as never, split });
  const sa = shipmentLanding(dt('full'), 'A');
  ok(sa.p1 === 12 && sa.p2 === 23.5, 'full: p1 10 + (1500 + 500) ÷ 1000 = 12; p2 20 + (1500 + 250) ÷ 500 = 23.5', sa);
  const sc = shipmentLanding(dt('cases'), 'A');
  ok(sc.p1 === 11.5 && sc.p2 === 21.5, 'by cases: p1 10 + (1000 + 500) ÷ 1000; p2 20 + (500 + 250) ÷ 500', sc);
  const sd = shipmentLanding(dt(), 'A');
  ok(sd.p1 === 11.5 && sd.p2 === 21.5, 'V3-72 no setting stored: by cases', sd);
  ok(shipmentLanding(dt(), 'B').p1 === 12, 'V3-72 onward leg, by cases: 11.5 at the first warehouse + 200 ÷ 400 = 12');
  const sb = shipmentLanding(dt('full'), 'B');
  ok(sb.p1 === 12.5, 'onward leg: 12 at the first warehouse + 200 ÷ 400 = 12.5', sb);
  const byWh = landedByWarehouse(dt('full'));
  ok(byWh.get('w1|p1') === 12 && byWh.get('w2|p1') === 12.5 && byWh.get('w1|p2') === 23.5, 'landing per warehouse: each warehouse its own figure', [...byWh]);
  const per = landingPerCase(dt('full'), 'A');
  ok(per('p1') === 12 && per('p2') === 23.5, 'damaged goods (V3-68) use that product\'s landing per case on the shipment', [per('p1'), per('p2')]);
  const all = landedCostMap(dt('full'));
  ok(all.get('p1') === 12.14, 'all warehouses: by cases (1000 × 12 + 400 × 12.5) ÷ 1400', all.get('p1'));
}
// ---- V3-72: the user's formula (17 Dec) -----------------------------------------------------------------------------------
// landing = PO price + (common entries + agreed transport) ÷ total cases + product's own costs ÷ its cases.
// PO price A 10, B 12 per case; common lines 100 + agreed transport 900; A 600 cases, B 400; A's own costs 120, B's 200.
// A = 10 + 1000 ÷ 1000 + 120 ÷ 600 = 11.20 · B = 12 + 1000 ÷ 1000 + 200 ÷ 400 = 13.50
{
  ok(DEFAULT_SPLIT === 'cases' && COMMON_SPLITS[0].id === 'cases' && COMMON_SPLITS.map((x) => x.id).join() === 'cases,full,value,equal', 'by cases is the default and first; the other three stay', COMMON_SPLITS);
  const leg = { id: 'l', seq: 1, routeId: 'r', fromId: 'a', toId: 'b', truckId: 't', driverId: 'd', status: 'Acknowledged', plannedArrival: '', passes: [], issues: [], lines: [{ productId: 'A', loadedQty: 600 }, { productId: 'B', loadedQty: 400 }] } as unknown as Leg;
  const sh = { id: 'S', entityId: 'e', ref: 'S', poId: 'po', truckNo: 1, receivingCompanyId: 'rc', warehouseId: 'w', legs: [leg], status: 'Acknowledged' } as Shipment;
  const costs = [
    { shipmentId: 'S', kind: 'Transport', amount: 900, amountUsd: 900 }, // the agreed transport: no product, so common
    { shipmentId: 'S', kind: 'Other', item: 'Entry cards', amount: 100, amountUsd: 100 },
    { shipmentId: 'S', kind: 'Taxes & duties', item: 'Tax clearance', amount: 120, amountUsd: 120, productId: 'A' },
    { shipmentId: 'S', kind: 'Taxes & duties', item: 'Tax clearance', amount: 200, amountUsd: 200, productId: 'B' },
  ] as TripCost[];
  const plans = [{ id: 'pl', lines: [{ productId: 'A', price: 10 }, { productId: 'B', price: 12 }] }] as unknown as Plan[];
  const dt = { shipments: [sh], costs, plans, pos: [{ id: 'po', planId: 'pl' }] as unknown as PurchaseOrder[], priceList: [], products: [{ id: 'A' }, { id: 'B' }] as never };
  const got = shipmentLanding(dt, 'S');
  ok(got.A === 11.2 && got.B === 13.5, 'worked example: A = 10 + 1000/1000 + 120/600 = 11.20, B = 12 + 1 + 0.50 = 13.50', got);
  const parts = landingOf(dt)(sh).get('A')!;
  ok(near(parts.common / parts.cases, 1) && near(parts.own / parts.cases, 0.2) && parts.base === 10, 'the parts per case: price 10, common 1.00 (transport included), product 0.20', parts);
  const tl = tripLanding(dt)('S');
  ok(tl.commonSplit === 'cases' && tl.landingLines?.map((x) => x.perCase).join() === '11.2,13.5', 'the trips list (directors) says by cases', tl);
  ok(landingPerCase(dt, 'S')('A') === 11.2, 'damaged goods and missing cases use 11.20 for A');
  ok(landedCostMap(dt).get('B') === 13.5, 'stock value uses 13.50 for B');
  ok(suggestedPrice(landedCostMap(dt).get('A')!, 0.2) === 14, 'suggested price for A at 20 %: 11.20 ÷ 0.8 = 14');
  const noTransport = shipmentLanding({ ...dt, costs: costs.slice(1) }, 'S');
  ok(noTransport.A === 10.3, 'without the agreed transport A is 10 + 100/1000 + 0.20 = 10.30 (the transport was common)', noTransport);
  ok(landingSettingsSummary({ commonSplit: 'cases' }, {}) === 'Common trip costs on each product: by cases', 'audit words with no stored split say by cases');
}
// ---- costs entered, suggested price, settings ---------------------------------------------------------------------------
{
  ok(!tripCostsEntered([{ shipmentId: 's', kind: 'Transport' }], 's'), 'the agreed transport alone: costs not entered');
  ok(tripCostsEntered([{ shipmentId: 's', kind: 'Other', item: 'Entry cards' }], 's') && !tripCostsEntered([{ shipmentId: 'x', kind: 'Other', item: 'Entry cards' }], 's'), 'a cost sheet line of that truck: entered');
  ok(suggestedPrice(16, 0.2) === 20 && suggestedPrice(16, 0) === 16 && suggestedPrice(0, 0.2) === null, 'suggested = landing ÷ (1 − target), the landing cost with no target');
  ok(!landingSettingsError({ commonSplit: 'value', targetMargin: 0.25 }) && !!landingSettingsError({ commonSplit: 'half' }) && !!landingSettingsError({ targetMargin: 1.5 }), 'settings: the split from the list, target 0 to 90 %');
}

console.log(fails ? `\n${fails} FAILED` : '\nall landing cost checks passed');
process.exitCode = fails ? 1 : 0;
