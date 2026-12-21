// V3-86: the stock side panel shows the landing cost per case and the suggested price. Anyone who sees prices sees
// them; a warehouse manager sees them on their own warehouses only; loaders, reexport users and drivers never.
// `landingEstimated` marks a warehouse with no truck delivered yet (the product average or list price is used).
import { seesStockLanding } from '../src/access';
import { stockLanding } from '../src/landed';

let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const u = (roles: string[], warehouseIds: string[] = []) => ({ id: 'u', roles, entityIds: ['e-btw'], warehouseIds, pairs: [], loadingPointIds: [] }) as never;

ok(seesStockLanding(u(['director']), 'w-juba'), 'director: any warehouse');
ok(seesStockLanding(u(['truck_planner']), 'w-juba'), 'truck follow-up officer: any warehouse');
ok(seesStockLanding(u(['receiver'], ['w-juba']), 'w-juba'), 'warehouse manager: own warehouse');
ok(!seesStockLanding(u(['receiver'], ['w-juba']), 'w-gis'), 'warehouse manager: not another warehouse');
ok(!seesStockLanding(u(['loader'], ['w-juba']), 'w-juba'), 'loader: never');
ok(!seesStockLanding(u(['reexport'], ['w-juba']), 'w-juba'), 'reexport user: never');
ok(!seesStockLanding(u(['driver']), 'w-juba'), 'driver: never');

// one truck delivered 100 cases of p1 at Juba: PO price 10, transport 100 → 11.00 a case
const dt = {
  shipments: [{ id: 's1', status: 'Acknowledged', warehouseId: 'w-juba', poId: 'po1', parentShipmentId: null, legs: [{ id: 'l1', lines: [{ productId: 'p1', loadedQty: 100 }] }] }],
  costs: [{ shipmentId: 's1', amount: 100, amountUsd: 100, productId: null }],
  plans: [{ id: 'pl1', lines: [{ productId: 'p1', price: 10 }] }], pos: [{ id: 'po1', planId: 'pl1' }],
  priceList: [{ productId: 'p1', price: 9 }], products: [{ id: 'p1' }], targetMargin: 0.2,
} as never;
const ld = stockLanding(dt);
const juba = ld.suggest({ warehouseId: 'w-juba', productId: 'p1', landedCostPerCase: ld.of('p1', 'w-juba') ?? 0 });
const gis = ld.suggest({ warehouseId: 'w-gis', productId: 'p1', landedCostPerCase: ld.of('p1', 'w-gis') ?? 0 });
ok(juba.landedCostPerCase === 11, `Juba landing from its truck: 10 + 100 ÷ 100 = ${juba.landedCostPerCase}`);
ok(juba.landingEstimated === false, 'Juba: from a delivered truck, not estimated');
ok(juba.suggestedPrice === Math.round(juba.landedCostPerCase / 0.8 * 100) / 100, `suggested price ${juba.suggestedPrice} = landing ÷ 0.8`);
ok(gis.landingEstimated === true, 'Gisenyi: no truck delivered yet, estimated');

console.log(fails ? `\n${fails} FAILED` : '\nall V3-86 checks passed');
process.exitCode = fails ? 1 : 0;
