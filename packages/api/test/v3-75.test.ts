// V3-75: goods moved between warehouses start from the sending warehouse's landing cost. The user's example (17 Dec):
// Nairobi → Juba at 10 a case becomes 11.20 at Juba (V3-72 formula); Juba → Gisenyi then starts at 11.20 and adds the
// transfer's own trip costs: + 400 ÷ 500 (common) + 100 ÷ 500 (Tusker's own) = 12.20 at Gisenyi. At a 20 % target
// margin the recommended price at Gisenyi is 12.20 ÷ 0.8 = 15.25.
import { landedByWarehouse, landingOf, stockLanding, transferBaseFor } from '../src/landed';
import { canSetSellingPrice, landingPerCase, sellingPriceAccessError, shipmentLanding } from '../src/money';
import { priceInForce, productsToPrice, transferPriceLines, transferStages } from '../src/transfers';
import type { Leg, Plan, PurchaseOrder, Role, SellingPrice, Shipment, TripCost } from '../src/types';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };

const leg = (id: string, lines: [string, number][], from: string, to: string, departed: string, arrived: string) => ({
  id, seq: 1, routeId: 'r', fromId: from, toId: to, truckId: 't', driverId: 'd', status: 'Acknowledged', plannedArrival: arrived, issues: [],
  passes: [{ checkpointId: from, departedAt: departed }, { checkpointId: to, arrivedAt: arrived }], lines: lines.map(([productId, loadedQty]) => ({ productId, loadedQty })),
}) as unknown as Leg;
// Nairobi → Juba: the V3-72 worked example (A 600 at 10, B 400 at 12; transport 900 + entry cards 100; A's own 120, B's own 200)
const N = { id: 'N', entityId: 'e', ref: 'N', poId: 'po', truckNo: 1, receivingCompanyId: 'rc', warehouseId: 'w-juba', status: 'Acknowledged',
  legs: [leg('lN', [['A', 600], ['B', 400]], 'nbo', 'cp-juba', '2026-12-01T08:00:00Z', '2026-12-05T08:00:00Z')] } as Shipment;
const nCosts = [
  { shipmentId: 'N', kind: 'Transport', amount: 900, amountUsd: 900 },
  { shipmentId: 'N', kind: 'Other', item: 'Entry cards', amount: 100, amountUsd: 100 },
  { shipmentId: 'N', kind: 'Taxes & duties', item: 'Tax', amount: 120, amountUsd: 120, productId: 'A' },
  { shipmentId: 'N', kind: 'Taxes & duties', item: 'Tax', amount: 200, amountUsd: 200, productId: 'B' },
] as TripCost[];
// Juba → Gisenyi: a goods transfer of 500 cases of A (no parent, no PO: poId is the order id). Transport 400, A's own 100.
const T = (extra: Partial<Shipment> = {}) => ({ id: 'T', entityId: 'e', ref: 'RX-1', poId: 'rx-1', truckNo: 1, receivingCompanyId: 'rc2', warehouseId: 'w-gis', status: 'Acknowledged',
  fromWarehouseId: 'w-juba', parentShipmentId: null, legs: [leg('lT', [['A', 500]], 'cp-juba', 'cp-gis', '2026-12-10T08:00:00Z', '2026-12-12T08:00:00Z')], ...extra }) as Shipment;
const tCosts = [
  { shipmentId: 'T', kind: 'Transport', amount: 400, amountUsd: 400 },
  { shipmentId: 'T', kind: 'Taxes & duties', item: 'Entry tax', amount: 100, amountUsd: 100, productId: 'A' },
] as TripCost[];
const plans = [{ id: 'pl', lines: [{ productId: 'A', price: 10 }, { productId: 'B', price: 12 }] }] as unknown as Plan[];
const data = (shipments: Shipment[], costs: TripCost[] = [...nCosts, ...tCosts]) => ({ shipments, costs, plans, pos: [{ id: 'po', planId: 'pl' }] as unknown as PurchaseOrder[], priceList: [{ productId: 'A', price: 9 }] as never, products: [{ id: 'A' }, { id: 'B' }] as never, targetMargin: 0.2 });

// ---- TL-1: the base is Juba's landing cost; Gisenyi adds the transfer's costs -------------------------------------------------
{
  const dt = data([N, T()]);
  ok(shipmentLanding(dt, 'N').A === 11.2, 'Nairobi → Juba: 10 → 11.20 a case (V3-72 formula)');
  const before = shipmentLanding(data([N, T()].map((s) => ({ ...s, fromWarehouseId: null }))), 'T').A;
  ok(before === 10, 'before V3-75 a goods transfer started from the PO / list price (here the list price 9 + 1.00), not Juba', before);
  const t = landingOf(dt)(T()).get('A')!;
  ok(Math.abs(t.base - 11.2) < 0.005, 'no base recorded: the goods start from Juba\'s landing 11.20', t);
  ok(shipmentLanding(dt, 'T').A === 12.2, 'Juba → Gisenyi: 11.20 + 400 ÷ 500 + 100 ÷ 500 = 12.20', shipmentLanding(dt, 'T'));
  const rec = transferBaseFor(dt, 'w-juba', ['A', 'B']);
  ok(rec.A === 11.2 && rec.B === 13.5, 'the base recorded at loading = Juba\'s landing per case per product', rec);
  // later costs at Juba (another 600 on the Nairobi truck) do not rewrite Gisenyi's history once the base is recorded
  const later = data([N, T({ transferBase: rec })], [...nCosts, { shipmentId: 'N', kind: 'Other', item: 'Late invoice', amount: 600, amountUsd: 600 } as TripCost, ...tCosts]);
  ok(shipmentLanding(later, 'N').A === 11.8, 'a later cost at Juba moves Juba to 11.80');
  ok(shipmentLanding(later, 'T').A === 12.2, 'Gisenyi keeps 12.20: the base was recorded when the goods left', shipmentLanding(later, 'T'));
  const unrec = data([N, T()], later.costs);
  ok(shipmentLanding(unrec, 'T').A === 12.8, 'without a record it would follow Juba now (12.80)');
  // a truck that reached Juba after the transfer left does not count in the base
  const N2 = { ...N, id: 'N2', ref: 'N2', legs: [leg('lN2', [['A', 600]], 'nbo', 'cp-juba', '2026-12-11T08:00:00Z', '2026-12-14T08:00:00Z')] } as Shipment;
  ok(shipmentLanding(data([N, N2, T()], [...nCosts, { shipmentId: 'N2', kind: 'Transport', amount: 6000, amountUsd: 6000 } as TripCost, ...tCosts]), 'T').A === 12.2, 'trucks received at Juba after the transfer left are not in its base');
}
// ---- the send-on path (a new shipment with the Juba shipment as parent) follows the same rule -----------------------------------
{
  const S = T({ id: 'S', ref: 'SHP-2', poId: 'po', parentShipmentId: 'N' });
  const costs = [...nCosts, ...tCosts.map((c) => ({ ...c, shipmentId: 'S' }))];
  ok(shipmentLanding(data([N, S], costs), 'S').A === 12.2, 'send on, no record: the parent truck\'s 11.20 + 1.00 = 12.20');
  const rec = transferBaseFor(data([N, S], costs), 'w-juba', ['A']);
  ok(shipmentLanding(data([N, { ...S, transferBase: rec }], costs), 'S').A === 12.2, 'send on with the recorded base: 12.20');
}
// ---- TL-2: everything at Gisenyi reads 12.20 ------------------------------------------------------------------------------------
{
  const dt = data([N, T({ transferBase: { A: 11.2 } })]);
  ok(landedByWarehouse(dt).get('w-gis|A') === 12.2 && landedByWarehouse(dt).get('w-juba|A') === 11.2, 'stock value: Gisenyi 12.20, Juba 11.20');
  const st = stockLanding(dt);
  ok(st.suggest({ landedCostPerCase: st.of('A', 'w-gis')! }).suggestedPrice === 15.25, 'suggested price on a sale at Gisenyi: 12.20 ÷ 0.8 = 15.25');
  ok(landingPerCase(dt, 'T')('A') === 12.2, 'damaged goods and missing cases on the transfer use 12.20 a case');
}
// ---- TM-1 / TP-2: the figures per product and the recommended price ---------------------------------------------------------------
{
  const sh = T({ transferBase: { A: 11.2 } });
  const dt = data([N, sh]);
  const prices: SellingPrice[] = [{ id: 'p0', entityId: 'e', productId: 'A', warehouseId: null, price: 14, currency: 'USD', from: '2026-11-01', byUserId: 'u-michael', at: '2026-11-01T08:00:00Z' }];
  const [d] = transferPriceLines(dt, sh, prices, 0.2, true, '2026-12-17T08:00:00Z');
  ok(d.base === 11.2 && d.transferCosts === 1 && d.landing === 12.2 && d.recommended === 15.25 && d.price === 14 && !d.setHere, 'directors: base 11.20 → transfer costs 1.00 → landing 12.20 → recommended 15.25; price in force 14 (company-wide)', d);
  const [m] = transferPriceLines(dt, sh, prices, 0.2, false, '2026-12-17T08:00:00Z');
  ok(m.recommended === 15.25 && !('base' in m) && !('landing' in m) && !('transferCosts' in m), 'the warehouse manager sees the recommended price only (A-04)', m);
  const set = [...prices, { id: 'p1', entityId: 'e', productId: 'A', warehouseId: 'w-gis', price: 15.5, currency: 'USD', from: '2026-12-17', byUserId: 'u-gis', at: '2026-12-17T07:00:00Z', shipmentId: 'T' } as SellingPrice];
  const [s] = transferPriceLines(dt, sh, set, 0.2, false, '2026-12-17T08:00:00Z');
  ok(s.price === 15.5 && s.priceById === 'u-gis' && s.setHere, 'the manager\'s price for Gisenyi is in force there, with who set it', s);
  ok(priceInForce(set, 'e', 'w-juba', 'A', '2026-12-17T08:00:00Z')?.price === 14, 'Juba keeps the company-wide price');
  ok(productsToPrice(sh, prices) === 1 && productsToPrice(sh, set) === 0 && productsToPrice({ ...sh, status: 'In transit' }, []) === 0 && productsToPrice({ ...sh, transferBase: null }, []) === 0, 'products to price: received and not priced for this transfer (not older transfers)');
  const st = transferStages(sh, { createdAt: '2026-12-09T08:00:00Z', createdById: 'u1', loadedAt: '2026-12-10T07:00:00Z', loadedById: 'u1' }, { at: '2026-12-12T09:00:00Z', receiverName: 'Gisenyi manager' }, () => 'Yonas');
  ok(st.map((x) => x.key).join() === 'raised,loaded,road,received' && st.every((x) => x.at) && st[3].byName === 'Gisenyi manager', 'stages: raised, loaded, on the road, received', st);
  ok(transferStages(sh, null, null, () => null).map((x) => x.key).join() === 'loaded,road,received', 'goods sent on: no raised step');
}
// ---- TP-1: who sets a price ------------------------------------------------------------------------------------------------------
{
  const mgr = { roles: ['receiver'] as Role[], warehouseIds: ['w-gis'] }, dir = { roles: ['director'] as Role[], warehouseIds: [] }, planner = { roles: ['planner'] as Role[], warehouseIds: ['w-gis'] };
  ok(canSetSellingPrice(mgr, 'w-gis') && !canSetSellingPrice(mgr, 'w-juba') && !canSetSellingPrice(mgr, null) && !canSetSellingPrice(mgr), 'a warehouse manager: own warehouse only, never company-wide');
  ok(canSetSellingPrice(dir, null) && canSetSellingPrice(dir, 'w-juba') && canSetSellingPrice(dir), 'directors: any warehouse or company-wide');
  ok(!canSetSellingPrice(planner, 'w-gis'), 'other roles: no');
  ok(sellingPriceAccessError(mgr, 'w-juba') === 'You set prices for your own warehouse only' && sellingPriceAccessError(planner, 'w-gis') === 'Selling prices are set by the directors' && sellingPriceAccessError(dir, null) === null, 'the refusals say why');
}

console.log(fails ? `\n${fails} FAILED` : '\nall V3-75 transfer landing checks passed');
process.exitCode = fails ? 1 : 0;
