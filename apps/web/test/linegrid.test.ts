// V3-52: LineGrid's paste logic (components/line-grid.ts) and the free place search's result reading (lib/places.ts).
// Run: npx tsx apps/web/test/linegrid.test.ts
import { editable, isGridPaste, parseCell, parseNumber, pasteRows, splitPaste, type GridColumn } from '../src/components/line-grid';
import { photonHit, placeWords } from '../src/lib/places';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
type L = { brand: string; category: string; units: number | ''; price: number | ''; total?: string };
const cols: GridColumn<L>[] = [
  { key: 'brand', label: 'Brand' },
  { key: 'category', label: 'Category', kind: 'select', options: [{ value: 'beer', label: 'Beer' }, { value: 'rtd', label: 'RTD & other' }] },
  { key: 'units', label: 'Units', kind: 'number' },
  { key: 'total', label: 'Total', value: () => '-' },
  { key: 'price', label: 'Price', kind: 'number' },
];
const blank = (): L => ({ brand: '', category: '', units: '', price: '' });

ok(parseNumber(' 1,200.50 ') === 1200.5 && parseNumber('') === '' && parseNumber('abc') === '', 'numbers: thousands commas, blank, not a number');
ok(parseCell(cols[1], 'beer', blank()) === 'beer' && parseCell(cols[1], 'rtd & OTHER', blank()) === 'rtd' && parseCell(cols[1], 'wine', blank()) === '', 'select: by value or label, any case; unknown is empty');
ok(cols.filter(editable).map((c) => c.key).join() === 'brand,category,units,price', 'computed columns are skipped by a paste');
ok(JSON.stringify(splitPaste('a\tb\r\nc\td\r\n\r\n')) === '[["a","b"],["c","d"]]', 'lines and tabs; Windows line ends; blank lines dropped');
ok(isGridPaste('a\tb') && isGridPaste('a\nb') && !isGridPaste('Tusker Lager') && !isGridPaste('Tusker\n'), 'a single value is a normal paste');

let rows = [blank(), blank()];
rows = pasteRows(rows, cols, 0, 'brand', 'Tusker\tBeer\t24\t14.5\nGuinness\tbeer\t24\t18\nSavanna\tRTD & other\t6\t1,020', blank);
ok(rows.length === 3 && rows[0].brand === 'Tusker' && rows[0].category === 'beer' && rows[0].units === 24 && rows[0].price === 14.5, 'line 1 fills the row pasted into (the computed column is skipped)', rows[0]);
ok(rows[1].brand === 'Guinness' && rows[2].brand === 'Savanna' && rows[2].category === 'rtd' && rows[2].price === 1020, 'the next lines fill the rows below, new rows added', rows);
rows = pasteRows(rows, cols, 1, 'units', '12\t9\n6', blank);
ok(rows[1].units === 12 && rows[1].price === 9 && rows[1].brand === 'Guinness' && rows[2].units === 6 && rows[2].price === 1020, 'pasted from a middle column: cells go from that column on, the rest untouched', rows);
rows = pasteRows([blank()], cols, 0, 'brand', 'a\nb\nc\nd', blank, 2);
ok(rows.length === 2, 'never more rows than max');

// the free place search (Photon GeoJSON)
const town = photonHit({ geometry: { coordinates: [36.8219, -1.2921] }, properties: { name: 'Nairobi', type: 'city', osm_value: 'city', country: 'Kenya', countrycode: 'ke', state: 'Nairobi County' } });
ok(town && town.city === 'Nairobi' && town.country === 'Kenya' && town.countryCode === 'KE' && town.lat === -1.2921 && town.lng === 36.8219 && town.label === 'Nairobi, Nairobi County, Kenya', 'a town: it is the city; lat and lng in the right order', town);
const border = photonHit({ geometry: { coordinates: [34.09, 0.46] }, properties: { name: 'Busia One Stop Border Post', osm_value: 'border_control', city: 'Busia', country: 'Kenya' } });
ok(border && border.city === 'Busia' && placeWords(border) === 'Busia One Stop Border Post, Busia, Kenya', 'a place in a town: its city; in words', border);
ok(photonHit({ properties: { name: 'x' } }) === null && photonHit({ geometry: { coordinates: [1, 2] }, properties: {} }) === null, 'no point or no name: skipped');

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log('\nline grid: all passed');
