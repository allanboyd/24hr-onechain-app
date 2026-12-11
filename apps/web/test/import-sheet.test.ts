// V3-54 (IM-1 IM-2): import from Excel, the pure parts: headers matched by name and alias, CSV, rows mapped to what the
// API takes and checked with the forms' rules (all or none, room for 7 suppliers). Run: npx tsx apps/web/test/import-sheet.test.ts
import { cellNumber, countOf, matchHeaders, parseCsv, readImport, templateRows, TEMPLATES, type ImportCtx } from '../src/lib/import-sheet';
import { validateProductRows, validateSupplierRows, fillBulkSkus, roomText } from '@btw/api/static-data';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };

const ctx: ImportCtx = {
  suppliers: [{ id: 's-kbl', code: 'KBL', name: 'Kenya Breweries' }, { id: 's-nrb', code: 'NRB', name: 'Nairobi Spirits' }],
  entities: [{ id: 'e-btw', code: 'BTW', name: 'BTW Global', poPrefix: 'BTW-PO' }],
  receivingCompanies: [{ id: 'rc-asie', name: 'Asie Company' }],
  products: [{ id: 'p1', sku: 'KBL-131' }],
};

// ---- headers ----
let h = matchHeaders('product', ['  supplier CODE ', 'Pack size', 'Units / case', 'Price per case (USD)', 'Brand', 'Notes']);
ok(h.at.supplier === 0 && h.at.size === 1 && h.at.unitsPerCase === 2 && h.at.price === 3 && h.at.brand === 4, 'goods headers by name and alias, case and spaces ignored', h);
ok(h.ignored.join() === 'Notes' && !h.missing.length, 'an unknown column is ignored, nothing required missing', h);
h = matchHeaders('product', ['Brand', 'Size (cl)', 'Bottles per case']);
ok(h.sizeUnit === 'cl' && h.at.unitsPerCase === 2, '"Size (cl)" gives the unit', h);
h = matchHeaders('product', ['Supplier code', 'Code', 'Brand', 'Size', 'Units per case']);
ok(h.at.supplier === 0 && h.at.sku === 1, '"Supplier code" and "Code" (the SKU) go to their own columns', h);
h = matchHeaders('supplier', ['Code', 'Name', 'Town']);
ok(h.missing.join() === 'Country' && h.at.city === 2, 'a required column missing is named', h);
ok(matchHeaders('entity', templateRows('entity')[0]).missing.length === 0 && Object.keys(matchHeaders('entity', templateRows('entity')[0]).at).length === TEMPLATES.entity.columns.length, 'the template header matches every column');
for (const k of ['supplier', 'product', 'receiving-company'] as const) ok(Object.keys(matchHeaders(k, templateRows(k)[0]).at).length === TEMPLATES[k].columns.length, `${k}: the template header matches every column`);

// ---- CSV and numbers ----
const csv = parseCsv('﻿Code;Name;City;Country;Emails\r\nMSA;"Mombasa; Beverages";Mombasa;Kenya;"a@x.example; b@x.example"\r\n');
ok(csv.length === 2 && csv[1][1] === 'Mombasa; Beverages' && csv[1][4] === 'a@x.example; b@x.example', 'CSV: semicolon file, quotes kept', csv);
ok(parseCsv('a,b\n"say ""hi""",2')[1][0] === 'say "hi"', 'CSV: doubled quotes');
ok(cellNumber('USD 1,250.50') === 1250.5 && cellNumber('') === undefined && Number.isNaN(cellNumber('twelve')) && cellNumber(24) === 24, 'numbers: currency and commas, blank, text');

// ---- suppliers ----
let r = readImport('supplier', [['Code', 'Name', 'City', 'Country', 'Emails'], ['msa', 'Mombasa Beverages', 'Mombasa', 'Kenya', 'a@x.example; b@x.example'], [], ['KBL', 'Other', 'Nairobi', 'Kenya', ''], ['MSA', 'Again', 'Mombasa', 'Kenya', 'bad']], ctx);
ok(r.rows.length === 3 && r.rows[0].line === 2 && r.rows[1].line === 4, 'blank rows skipped, sheet line numbers kept', r.rows.map((x) => x.line));
ok(JSON.stringify(r.rows[0].payload.emails) === '["a@x.example","b@x.example"]' && !Object.keys(r.rows[0].errors).length, 'row 1 ready, emails split', r.rows[0]);
ok(/Code KBL is already used/.test(r.rows[1].errors.code ?? ''), 'an existing code is refused on its row', r.rows[1].errors);
ok(/in row 1 too/.test(r.rows[2].errors.code ?? '') && /does not look right/.test(r.rows[2].errors.emails ?? ''), 'a code twice in the file and a bad email', r.rows[2].errors);
const many = Array.from({ length: 6 }, (_, i) => [`S${i}X`, `Supplier ${i}`, 'Kampala', 'Uganda', '']);
r = readImport('supplier', [['Code', 'Name', 'City', 'Country'], ...many], ctx);
ok(r.other.join() === roomText('suppliers', 7, 2), 'room for 7 suppliers: 6 more with 2 refused as a whole', r.other);
ok(validateSupplierRows({ rows: [] }, []).list.join() === 'rows: Add at least one row', 'no rows is refused');

// ---- goods ----
r = readImport('product', [
  ['Supplier code', 'Category', 'Brand', 'Size', 'Unit', 'Units per case', 'Price per case (USD)', 'SKU'],
  ['KBL', 'Beer', 'Tusker', 500, 'ml', 24, 12.5, ''],
  ['kbl', 'RTD & other', 'Snapp', '330 ml', '', '24', 'USD 10', ''],
  ['', 'Spirits', 'Gin', '75cl', '', 6, '', ''],
  ['XYZ', 'Spirits', 'Rum', '1 L', '', 12, '', ''],
  ['NRB', 'x'.repeat(41), '', 'big', '', 0, -1, 'KBL-131'], // V3-56: any category up to 40 characters
], ctx);
const [a, b, c, d, e] = r.rows;
ok(a.payload.sizeMl === 500 && a.payload.sizeUnit === 'ml' && a.payload.unitsPerCase === 24 && a.payload.price === 12.5 && a.payload.supplierId === 's-kbl' && a.payload.category === 'beer' && !Object.keys(a.errors).length, 'goods row: number size with the unit column', a);
ok(b.payload.sizeMl === 330 && b.payload.category === 'rtd' && b.payload.price === 10 && !Object.keys(b.errors).length, '"330 ml" in the size, the category label', b);
ok(a.auto === 'KBL-132' && b.auto === 'KBL-133', 'SKUs the server will give, in row order', [a.auto, b.auto]);
ok(c.payload.sizeMl === 750 && c.payload.sizeUnit === 'cl' && /supplier/.test(c.errors.supplier ?? ''), '"75cl"; no supplier code and none picked: an error on the row', c);
ok(/XYZ is not in the list/.test(d.errors.supplier ?? '') && d.payload.sizeMl === 1000 && d.payload.sizeUnit === 'L', 'an unknown supplier code; "1 L"', d);
ok(readImport('product', [['Supplier code', 'Category', 'Brand', 'Size', 'Units per case'], ['KBL', ' Soft  drinks ', 'Krest', '300 ml', 24]], ctx).rows[0].payload.category === 'Soft drinks', 'a new category keeps its name (V3-56)');
ok(e.errors.brand && e.errors.size && e.errors.unitsPerCase && e.errors.category && e.errors.price && /already used/.test(e.errors.sku ?? ''), 'every bad cell named', e.errors);
r = readImport('product', [['Brand', 'Size (cl)', 'Units per case'], ['Gin', 75, 6]], { ...ctx, supplierId: 's-nrb' });
ok(r.rows[0].payload.supplierId === 's-nrb' && r.rows[0].payload.sizeMl === 750 && r.rows[0].payload.sizeUnit === 'cl' && !Object.keys(r.rows[0].errors).length, 'the supplier picked in the dialog; the unit from the header', r.rows[0]);
// the API's bulk check with a supplier on each row (no top supplier) and SKUs per supplier code
const rows = fillBulkSkus([{ brand: 'A', sizeMl: 500, unitsPerCase: 24, supplierId: 's-kbl' }, { brand: 'B', sizeMl: 750, unitsPerCase: 6, supplierId: 's-nrb' }, { brand: 'C', sizeMl: 750, unitsPerCase: 6 }], 's-kbl', ctx.suppliers, ['KBL-131', 'NRB-9']);
ok(rows.map((x) => x.sku).join() === 'KBL-132,NRB-10,KBL-133', 'fillBulkSkus: each row with its own supplier code', rows);
ok(!validateProductRows({ rows: rows.slice(0, 2) }, { products: ctx.products, supplierIds: ['s-kbl', 's-nrb'] }).list.length, 'rows with their own supplier need no top supplier');
ok(validateProductRows({ rows }, { products: ctx.products, supplierIds: ['s-kbl', 's-nrb'] }).list.includes('supplierId: Pick the supplier'), 'a row without one needs the top supplier');
ok(/rows\[0\]\.supplierId/.test(validateProductRows({ supplierId: 's-kbl', rows: [{ ...rows[0], supplierId: 's-x' }] }, { products: [], supplierIds: ['s-kbl'] }).list.join()), 'an unknown row supplier is named on the row');

// ---- companies and receiving companies ----
r = readImport('entity', [['Code', 'Legal name', 'PO prefix', 'Reporting currency', 'Phones', 'Address'], ['acme', 'Acme Ltd', '', 'usd', '+254 1; +254 2', 'PO Box 1; Nairobi'], ['BTW', 'BTW Global', 'BTW-PO', 'EUR', '', '']], ctx);
ok(!Object.keys(r.rows[0].errors).length && JSON.stringify(r.rows[0].payload.address) === '["PO Box 1","Nairobi"]' && r.rows[0].payload.reportingCurrency === 'USD', 'company row: lists split, currency upper case', r.rows[0]);
ok(r.rows[1].errors.code && r.rows[1].errors.name && r.rows[1].errors.poPrefix && r.rows[1].errors.reportingCurrency, 'existing code, name and prefix, unknown currency', r.rows[1].errors);
r = readImport('receiving-company', [['Received by', 'Country'], ['Yonas Company', 'Rwanda, Burundi'], ['asie company', 'DRC'], ['New One', '']], ctx);
ok(JSON.stringify(r.rows[0].payload.countries) === '["Rwanda","Burundi"]' && !Object.keys(r.rows[0].errors).length, 'received by: countries split', r.rows[0]);
ok(/already registered/.test(r.rows[1].errors.name ?? '') && /country/.test(r.rows[2].errors.countries ?? ''), 'a name already there; no country', r.rows.map((x) => x.errors));
ok(readImport('supplier', [['Code', 'Name']], ctx).missing.join() === 'City,Country', 'a file without the needed columns says which');
ok(countOf('product', 1) === '1 goods item' && countOf('supplier', 3) === '3 suppliers', 'counts in words');

if (fails) { console.error(`${fails} failed`); process.exit(1); } else console.log('import-sheet: all ok');
