// V3-67: landing cost per product per case. Common costs (transport, entry cards...) and costs of one product; the split
// setting (full on each product by default, by cases, by value, equally); onward legs carry the landing cost before them.
import { landedByWarehouse, landedCostMap, landingPerProduct, suggestedPrice } from '../src/landed';
import { landingPerCase, landingSettingsError, shipmentLanding, tripCostsEntered } from '../src/money';
import type { Leg, Plan, PurchaseOrder, Shipment, TripCost } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 0.005;

// ---- the user's example (16 Dec): common 100, product A own 120, product B own 1000 --------------------------------------
{
  // price 0 so the figures are the costs themselves; one case each so per case = the total
  const lines = [{ productId: 'A', cases: 1, base: 0 }, { productId: 'B', cases: 1, base: 0 }];
  const full = landingPerProduct(lines, 100, new Map(Object.entries({ A: 120, B: 1000 })));
  ok(near(full[0].perCase, 220) && near(full[1].perCase, 1100), 'full on each product (default): A = 100 + 120 = 220, B = 100 + 1000 = 1100', full);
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
  const stray = landingPerProduct([lines[0]], 0, new Map(Object.entries({ A: 0, Z: 30 })));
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
  const sa = shipmentLanding(dt(), 'A');
  ok(sa.p1 === 12 && sa.p2 === 23.5, 'full: p1 10 + (1500 + 500) ÷ 1000 = 12; p2 20 + (1500 + 250) ÷ 500 = 23.5', sa);
  const sc = shipmentLanding(dt('cases'), 'A');
  ok(sc.p1 === 11.5 && sc.p2 === 21.5, 'by cases: p1 10 + (1000 + 500) ÷ 1000; p2 20 + (500 + 250) ÷ 500', sc);
  const sb = shipmentLanding(dt(), 'B');
  ok(sb.p1 === 12.5, 'onward leg: 12 at the first warehouse + 200 ÷ 400 = 12.5', sb);
  const byWh = landedByWarehouse(dt());
  ok(byWh.get('w1|p1') === 12 && byWh.get('w2|p1') === 12.5 && byWh.get('w1|p2') === 23.5, 'landing per warehouse: each warehouse its own figure', [...byWh]);
  const per = landingPerCase(dt(), 'A');
  ok(per('p1') === 12 && per('p2') === 23.5, 'damaged goods (V3-68) use that product\'s landing per case on the shipment', [per('p1'), per('p2')]);
  const all = landedCostMap(dt());
  ok(all.get('p1') === 12.14, 'all warehouses: by cases (1000 × 12 + 400 × 12.5) ÷ 1400', all.get('p1'));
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
