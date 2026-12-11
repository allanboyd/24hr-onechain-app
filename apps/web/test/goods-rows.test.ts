// V3-52 (MD-3 MD-6): the goods rows form's pure parts (lib/goods-rows.ts) and, on the demo, an edited units per case
// shown at once (the human's "4th Street" report). Run: npx tsx apps/web/test/goods-rows.test.ts
import { errorsFromMessage, isBlankRow, newGoodsRow, parseSize, rowSkus, toGridErrors, toPayload, type GoodsRow } from '../src/lib/goods-rows';
import { validateProductRows } from '@btw/api/static-data';
import { fmtSize, packLabel } from '@btw/api/rules';
import { packToConfirm } from '../src/lib/products';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const row = (x: Partial<GoodsRow>): GoodsRow => ({ ...newGoodsRow(), ...x });

// blank rows are skipped, the rest keep their place in the grid
const grid = [
  row({ brand: 'Tusker Lager', sizeMl: 500, unitsPerCase: 24, category: 'beer', sku: 'KBL-132', auto: 'KBL-132' }),
  row({ category: 'beer', sizeUnit: 'L', sku: 'KBL-133', auto: 'KBL-133' }),
  row({ brand: ' ', sizeMl: 1000, sizeUnit: 'L', unitsPerCase: 12, price: 45.5, sku: 'kbl-900', auto: 'KBL-134' }),
];
ok(!isBlankRow(grid[0]) && isBlankRow(grid[1]) && !isBlankRow(grid[2]), 'a row with only a category, unit and suggested SKU is blank');
const p = toPayload(grid);
ok(JSON.stringify(p.index) === '[0,2]', 'sent rows map to grid rows 1 and 3', p.index);
ok(p.rows[1].sku === 'KBL-900' && p.rows[1].price === 45.5 && p.rows[1].sizeUnit === 'L' && p.rows[1].sizeMl === 1000 && !('price' in p.rows[0]), 'payload: SKU upper case, price only when given, unit sent', p.rows);
ok(p.rows[0].category === 'beer' && p.rows[1].category === null, 'no category is null');

// client checks: the API's rules, keyed back to the grid row
const ctx = { products: [{ id: 'p1', sku: 'KBL-131' }], supplierIds: ['s-kbl'] };
const v = validateProductRows({ supplierId: 's-kbl', rows: p.rows }, ctx);
const ge = toGridErrors(v.rows, p.index);
ok(!ge[0] && ge[2]?.brand === 'Enter the brand' && !ge[1], 'a missing brand shows on grid row 3, not on the sent index', ge);

// server errors ("rows[1].brand: ...; rows[0].sku: ...; supplierId: ...") back to the grid
const se = errorsFromMessage('rows[1].brand: Enter the brand; rows[0].sku: SKU KBL-132 is already used; supplierId: Pick the supplier', p.index);
ok(se.rows[2]?.brand === 'Enter the brand' && se.rows[0]?.sku === 'SKU KBL-132 is already used', 'server row errors land on grid rows 3 and 1', se.rows);
ok(se.other.length === 1 && se.other[0] === 'Pick the supplier', 'other errors are kept without the field name', se.other);
ok(errorsFromMessage('Not allowed', [0]).other[0] === 'Not allowed', 'a plain message stays a message');

// SKU suggestions: after the highest used, a typed SKU stays, none without a supplier
const skuRows = [row({ sku: '', auto: '' }), row({ sku: 'KBL-200', auto: '' }), row({ sku: 'KBL-140', auto: 'KBL-140' })];
const s = rowSkus(skuRows, 'KBL', ['KBL-131', 'GBI-7']);
ok(JSON.stringify(s) === '["KBL-201","KBL-200","KBL-202"]', 'suggested after the highest number, typed SKU kept', s);
ok(JSON.stringify(rowSkus(skuRows, '', ['KBL-131'])) === '["","KBL-200",""]', 'no supplier: no suggestion');

// pasted sizes
ok(parseSize('750 ml').ml === 750 && parseSize('75cl').ml === 750 && parseSize('75cl').unit === 'cl', 'paste: ml and cl');
ok(parseSize('1 L').ml === 1000 && parseSize('1.5L').ml === 1500 && parseSize('1,5 l').unit === 'L' && parseSize('330').ml === 330 && parseSize('330').unit === 'ml', 'paste: litres, decimal comma, bare number is ml');
ok(parseSize('big').ml === '', 'paste: unreadable is empty');

// labels the table and the forms show
ok(packLabel(12, 750, 'ml') === '12 x 750 ml' && fmtSize({ sizeMl: 1000, sizeUnit: 'L' }) === '1 L' && fmtSize({ sizeMl: 750, sizeUnit: 'cl' }) === '75 cl', 'package label and size with unit');

// MD-6 on the demo: "4th Street" (case size to confirm) edited to 6 units → confirmed, 6 shown, label rebuilt
const api = await import('@btw/api');
const { masterdata, ref, auth } = api as any;
try {
  await auth.login('u-kabonge', '');
  const before = ref().products.find((x: any) => x.brand === '4th Street');
  ok(before && packToConfirm(before), '4th Street starts "to confirm"', before);
  const after = await masterdata.saveProduct(before.id, { sku: before.sku, brand: before.brand, unitsPerCase: 6, sizeMl: 750, sizeUnit: 'ml', supplierId: before.supplierId, category: before.category, active: true });
  const inRef = ref().products.find((x: any) => x.id === before.id);
  ok(after.unitsPerCase === 6 && !packToConfirm(inRef) && inRef.unitsPerCase === 6 && inRef.pack === '6 x 750 ml', 'edit units to 6: confirmed, 6 per case, "6 x 750 ml" in the list at once', inRef);
} catch (e) { ok(false, 'demo edit of 4th Street', String(e)); }

console.log(fails ? `\n${fails} failed` : '\nall passed');
if (fails) process.exit(1);
