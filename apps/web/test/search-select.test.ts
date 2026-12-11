// V3-56 (GP-1 GP-2): search select options (lib/search-select.ts), custom categories (lib/products.ts) and where a floating
// list goes (lib/float-list.ts). Run: npx tsx apps/web/test/search-select.test.ts
import { addLabel, brandOptions, canAdd, categoryOptions, exactOption, filterOptions } from '../src/lib/search-select';
import { categoryName, categoryOf, categoryValue, groupProducts } from '../src/lib/products';
import { floatBox } from '../src/lib/float-list';
import type { Product } from '@btw/api';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };

// brands: one per name whatever the case, A to Z, the chosen supplier's first, extra names added
const prods = [
  { brand: 'Tusker Lager', supplierId: 's-kbl' }, { brand: 'tusker lager', supplierId: 's-kbl' }, { brand: 'Bell Lager', supplierId: 's-ubl' },
  { brand: 'Guinness', supplierId: 's-kbl' }, { brand: '  Nile  Special ', supplierId: 's-ubl' }, { brand: '', supplierId: 's-ubl' },
];
const all = brandOptions(prods);
ok(all.map((o) => o.label).join('|') === 'Bell Lager|Guinness|Nile Special|Tusker Lager', 'distinct brands, A to Z, spaces tidied, the first spelling kept', all);
ok(all.every((o) => o.value === o.label), 'a brand option is its own value');
const ubl = brandOptions(prods, 's-ubl');
ok(ubl.map((o) => o.label).join('|') === 'Bell Lager|Nile Special|Guinness|Tusker Lager', "the chosen supplier's brands first", ubl);
ok(brandOptions(prods, '', ['Tusker Lite', 'TUSKER LAGER']).map((o) => o.label).join('|') === 'Bell Lager|Guinness|Nile Special|Tusker Lager|Tusker Lite', 'names typed in other rows are added once');

// categories: the four (by key), then the ones added by hand, by name, once whatever the case
const cats = categoryOptions(['beer', 'Cider', 'cider', 'spirits', null, '', 'Soft drinks', 'rtd', 'Beer', 'Water']);
ok(cats.map((o) => o.label).join('|') === 'Spirits|Beer|Wine|RTD & other|Cider|Soft drinks|Water', 'the four first, then custom categories A to Z, once each', cats);
ok(cats.slice(0, 4).map((o) => o.value).join() === 'spirits,beer,wine,rtd' && cats[4].value === 'Cider', 'the four keep their stored keys, a custom one is its text');
ok(categoryOptions([]).length === 4, 'no custom categories: the four');

// the add option: only when no option is exactly the text (any case and spacing)
ok(!canAdd(cats, 'beer') && !canAdd(cats, '  BEER ') && !canAdd(cats, 'rtd & other') && !canAdd(cats, 'cider'), 'no add when the text names an option (label or value, any case)');
ok(canAdd(cats, 'Cid') && canAdd(cats, 'Tusker Lite') && !canAdd(cats, '   '), 'add for new text, not for nothing');
ok(exactOption(cats, 'RTD')?.label === 'RTD & other' && exactOption(all, 'TUSKER lager')?.value === 'Tusker Lager', 'an exact match by value or label, any case');
ok(addLabel('  Tusker   Lite ') === 'Add “Tusker Lite”', 'the add option label');

// filtering: every typed word, in the label or the hint, any case
const sups = [{ value: 's-kbl', label: 'KBL', hint: 'Nairobi, Kenya' }, { value: 's-gbi', label: 'GBI', hint: 'Mombasa, Kenya' }, { value: 's-ubl', label: 'UBL', hint: 'Kampala, Uganda' }];
ok(filterOptions(sups, 'kenya').length === 2 && filterOptions(sups, 'KENYA mom').map((o) => o.value).join() === 's-gbi' && filterOptions(sups, '').length === 3 && !filterOptions(sups, 'rwanda').length, 'filter by words in label and hint');
ok(filterOptions(all, 'lager').map((o) => o.label).join('|') === 'Bell Lager|Tusker Lager', 'brands filter');

// custom categories on screen: their own name, ordered after the four
ok(categoryName('rtd') === 'RTD & other' && categoryName('Beer') === 'Beer' && categoryName(' Cider ') === 'Cider' && categoryName('') === null && categoryName(null) === null, 'stored category → its name');
ok(categoryValue('beer') === 'beer' && categoryValue(' Spirits ') === 'spirits' && categoryValue('RTD & other') === 'rtd' && categoryValue('Cider') === 'Cider' && categoryValue('x'.repeat(50)).length === 40 && categoryValue('') === '', 'typed or pasted category → stored value');
const p = (brand: string, category: string | null, id = brand): Product => ({ id, sku: id, brand, pack: '24 x 330 ml', unitsPerCase: 24, sizeMl: 330, supplierId: 's-kbl', category } as Product);
ok(categoryOf(p('Strongbow', 'Cider')) === 'Cider' && categoryOf(p('Tusker', 'beer')) === 'Beer' && categoryOf(p('Tusker Lager', null)) === 'Beer', 'categoryOf: a custom category is its own name, not RTD & other');
const g = groupProducts([p('Zed', 'Water'), p('Strongbow', 'Cider'), p('Tusker', 'beer'), p('Gin', 'spirits'), p('Savanna', 'rtd')]);
ok(g[0].categories.map((c) => c.category).join('|') === 'Spirits|Beer|RTD & other|Cider|Water', 'grouped: the four in order, then custom A to Z', g[0].categories.map((c) => c.category));

// where the floating list goes: below, or above when there is more room there; inside the screen; its own scroll
const view = { width: 390, height: 844 };
const below = floatBox({ top: 100, bottom: 140, left: 16, width: 300 }, view, 300);
ok(!below.up && below.top === 144 && below.maxHeight === 280 && below.left === 16 && below.width === 300, 'room below: under the input, at most 280 high', below);
const up = floatBox({ top: 700, bottom: 740, left: 16, width: 300 }, view, 300);
ok(up.up && up.bottom === 844 - 700 + 4 && up.top === null && up.maxHeight === 280, 'no room below: above the input', up);
const wide = floatBox({ top: 100, bottom: 140, left: 300, width: 80 }, view, 100, { minWidth: 240 });
ok(wide.width === 240 && wide.left + wide.width <= 390 - 8 && wide.left >= 8, 'a narrow cell: the list as wide as asked, kept on the screen', wide);
const fits = floatBox({ top: 380, bottom: 420, left: 0, width: 500 }, { width: 400, height: 500 }, 60);
ok(!fits.up && fits.maxHeight === 500 - 420 - 12 && fits.width === 384, 'a short list that fits below stays below; never wider than the screen', fits);
const tall = floatBox({ top: 380, bottom: 420, left: 0, width: 300 }, { width: 400, height: 500 }, 400);
ok(tall.up && tall.maxHeight === 280, 'a long list with more room above opens above and scrolls', tall);

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
