// V3-54 (IM-1 IM-2): import from Excel on Master data, the pure parts: the template of each kind, a header row matched
// by name (case, spaces and signs ignored, common aliases), a CSV reader, and the sheet's rows mapped to what the API
// takes and checked with the forms' own rules (static-data). Loaded with the import dialog only.
import type { EntityInput, ID, ProductRowInput, ReceivingCompanyInput, SizeUnit, SupplierInput } from '@btw/api';
import { fillBulkSkus, splitEmails, validateEntityRows, validateProductRows, validateReceivingCompanyRows, validateSupplierRows, type RowErrors } from '@btw/api/static-data';
import { isSizeUnit, packLabel } from '@btw/api/rules';
import { parseSize } from './goods-rows';

export type ImportKind = 'entity' | 'supplier' | 'product' | 'receiving-company';
export interface ImportColumn { key: string; label: string; aliases: string[]; example: string | number; required?: boolean }
export interface ImportTemplate { columns: ImportColumn[]; file: string; one: string; many: string }

export const TEMPLATES: Record<ImportKind, ImportTemplate> = {
  entity: { file: 'companies-template.xlsx', one: 'company', many: 'companies', columns: [
    { key: 'code', label: 'Code', aliases: ['companycode', 'shortcode'], example: 'ACME', required: true },
    { key: 'name', label: 'Legal name', aliases: ['name', 'company', 'companyname', 'registeredname'], example: 'Acme Trading Ltd', required: true },
    { key: 'shortName', label: 'Display name', aliases: ['shortname', 'tradingname'], example: 'Acme' },
    { key: 'poPrefix', label: 'PO prefix', aliases: ['prefix'], example: 'ACME-PO' },
    { key: 'reportingCurrency', label: 'Reporting currency', aliases: ['currency'], example: 'USD' },
    { key: 'email', label: 'Email', aliases: ['emailaddress', 'mail'], example: 'orders@acme.example' },
    { key: 'phones', label: 'Phones', aliases: ['phone', 'telephone', 'tel', 'phonenumbers'], example: '+254 700 000 000' },
    { key: 'address', label: 'Address', aliases: ['addresslines', 'postaladdress'], example: 'PO Box 1; Nairobi' },
  ] },
  supplier: { file: 'suppliers-template.xlsx', one: 'supplier', many: 'suppliers', columns: [
    { key: 'code', label: 'Code', aliases: ['suppliercode'], example: 'MSA', required: true },
    { key: 'name', label: 'Name', aliases: ['suppliername', 'supplier', 'company'], example: 'Mombasa Beverages Ltd', required: true },
    { key: 'city', label: 'City', aliases: ['town', 'loadingpoint', 'loadingcity'], example: 'Mombasa', required: true },
    { key: 'country', label: 'Country', aliases: [], example: 'Kenya', required: true },
    { key: 'emails', label: 'Emails', aliases: ['email', 'emailaddress', 'emailaddresses', 'mail'], example: 'orders@msa.example; export@msa.example' },
  ] },
  product: { file: 'goods-template.xlsx', one: 'goods item', many: 'goods', columns: [
    { key: 'supplier', label: 'Supplier code', aliases: ['supplier', 'source', 'loadingpoint'], example: 'KBL' },
    { key: 'category', label: 'Category', aliases: ['type', 'class'], example: 'Beer' },
    { key: 'brand', label: 'Brand', aliases: ['product', 'productname', 'item', 'description', 'name'], example: 'Tusker Lager', required: true },
    { key: 'size', label: 'Size', aliases: ['sizeml', 'sizecl', 'sizel', 'sizeltr', 'packsize', 'bottlesize', 'volume', 'capacity'], example: 500, required: true },
    { key: 'unit', label: 'Unit', aliases: ['sizeunit', 'uom'], example: 'ml' },
    { key: 'unitsPerCase', label: 'Units per case', aliases: ['unitscase', 'percase', 'bottlespercase', 'qtypercase', 'pcspercase', 'casequantity', 'casesize', 'units'], example: 24, required: true },
    { key: 'price', label: 'Price per case (USD)', aliases: ['pricepercase', 'price', 'priceusd', 'caseprice', 'casepriceusd', 'usd'], example: 12.5 },
    { key: 'sku', label: 'SKU', aliases: ['itemcode', 'productcode', 'code'], example: '' },
  ] },
  'receiving-company': { file: 'received-by-template.xlsx', one: 'receiving company', many: 'receiving companies', columns: [
    { key: 'name', label: 'Name', aliases: ['company', 'companyname', 'receivedby', 'receivingcompany'], example: 'Asie Company', required: true },
    { key: 'countries', label: 'Countries', aliases: ['country'], example: 'Rwanda; DR Congo', required: true },
  ] },
};
/** "1 supplier", "3 suppliers", "1 goods item", "12 goods" */
export const countOf = (kind: ImportKind, n: number) => `${n} ${n === 1 ? TEMPLATES[kind].one : TEMPLATES[kind].many}`;

/** "Price per case (USD)" → "pricepercaseusd": header names compared without case, spaces or signs. */
export const headerKey = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export interface HeaderMatch {
  /** column key → its index in the sheet */
  at: Record<string, number>;
  /** required columns the header row lacks (their labels) */
  missing: string[];
  /** header cells no column took (ignored) */
  ignored: string[];
  /** "Size (ml)", "Size (cl)", "Size (L)": the unit the size column is in */
  sizeUnit?: SizeUnit;
}
/** Each header cell to the first column whose label or alias it matches; a column is taken once. */
export function matchHeaders(kind: ImportKind, header: unknown[]): HeaderMatch {
  const cols = TEMPLATES[kind].columns;
  const at: Record<string, number> = {}, ignored: string[] = [];
  let sizeUnit: SizeUnit | undefined;
  // exact labels first, aliases second: "Supplier code" and a "Code" (SKU alias) in the same sheet go to the right columns
  const keys = header.map(headerKey);
  for (const pass of [0, 1] as const) keys.forEach((k, i) => {
    if (!k || Object.values(at).includes(i)) return;
    const c = cols.find((c) => !(c.key in at) && (pass === 0 ? headerKey(c.label) === k || c.key.toLowerCase() === k : c.aliases.includes(k)));
    if (!c) return;
    at[c.key] = i;
    if (c.key === 'size') { const u = /^size(ml|cl|l|ltr)$/.exec(k)?.[1]; if (u) sizeUnit = u === 'ml' || u === 'cl' ? u : 'L'; }
  });
  keys.forEach((k, i) => { if (k && !Object.values(at).includes(i)) ignored.push(String(header[i]).trim()); });
  return { at, missing: cols.filter((c) => c.required && !(c.key in at)).map((c) => c.label), ignored, sizeUnit };
}

/** A CSV file → rows of cells. The separator is the one the header line uses most (comma, semicolon or tab); quotes
 *  ("a, b" and "" inside) are kept; Windows line ends are fine. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** A cell as text: numbers as typed (no thousands commas), dates as 2026-12-11, nothing as ''. */
export const cellText = (v: unknown): string => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
/** "USD 1,250.50" → 1250.5; '' → undefined; text that is no number → NaN (the row shows the error). */
export function cellNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  const t = cellText(v).replace(/[\s,]/g, '').replace(/^(usd|\$)/i, '');
  if (!t) return undefined;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}
/** "a; b", "a, b" or lines → the list (blanks dropped). */
export const cellList = (v: unknown) => cellText(v).split(/\s*[;\n]\s*/).map((x) => x.trim()).filter(Boolean);
const CATEGORY_WORDS: Record<string, string> = { spirits: 'spirits', spirit: 'spirits', beer: 'beer', beers: 'beer', wine: 'wine', wines: 'wine', rtd: 'rtd', rtdother: 'rtd', rtdandother: 'rtd', readytodrink: 'rtd', other: 'rtd' };

/** One sheet row in the preview: the cells shown (by column key), what is sent, and its problems (field → message). */
export interface ImportRow { line: number; cells: Record<string, string>; payload: Record<string, unknown>; errors: Record<string, string>; /** goods: the SKU the server will give */ auto?: string }
export interface ImportCtx {
  suppliers: { id: ID; code: string; name: string }[];
  entities: { id: ID; code: string; name: string; poPrefix: string }[];
  receivingCompanies: { id: ID; name: string }[];
  products: { id: ID; sku: string }[];
  /** goods: the supplier for rows without a "Supplier code" */
  supplierId?: ID;
}
export interface ImportCheck { rows: ImportRow[]; missing: string[]; ignored: string[]; other: string[] }

/** The sheet (header row first; blank rows skipped) → preview rows, checked with the forms' rules. */
export function readImport(kind: ImportKind, sheet: unknown[][], ctx: ImportCtx): ImportCheck {
  const lines = sheet.map((r, i) => ({ r: Array.isArray(r) ? r : [], i })).filter(({ r }) => r.some((c) => cellText(c) !== ''));
  if (!lines.length) return { rows: [], missing: TEMPLATES[kind].columns.filter((c) => c.required).map((c) => c.label), ignored: [], other: [] };
  const head = matchHeaders(kind, lines[0].r);
  if (head.missing.length) return { rows: [], missing: head.missing, ignored: head.ignored, other: [] };
  const rows: ImportRow[] = lines.slice(1).map(({ r, i }) => {
    const cells: Record<string, string> = {};
    for (const [k, at] of Object.entries(head.at)) cells[k] = cellText(r[at]);
    const raw = (k: string) => (k in head.at ? r[head.at[k]] : undefined);
    return { line: i + 1, cells, payload: toPayload(kind, cells, raw, head, ctx), errors: {} };
  });
  return { ...checkRows(kind, rows, ctx), missing: [], ignored: head.ignored };
}

function toPayload(kind: ImportKind, c: Record<string, string>, raw: (k: string) => unknown, head: HeaderMatch, ctx: ImportCtx): Record<string, unknown> {
  const opt = (k: string) => (c[k] ? { [k]: c[k] } : {});
  if (kind === 'supplier') return { code: c.code ?? '', name: c.name ?? '', city: c.city ?? '', country: c.country ?? '', emails: splitEmails(c.emails ?? '') } satisfies Partial<SupplierInput>;
  if (kind === 'receiving-company') return { name: c.name ?? '', countries: (c.countries ?? '').split(/\s*[;,\n]\s*/).filter(Boolean) } satisfies Partial<ReceivingCompanyInput>;
  if (kind === 'entity') return { code: c.code ?? '', name: c.name ?? '', ...opt('shortName'), ...opt('poPrefix'), ...opt('email'),
    ...(c.reportingCurrency ? { reportingCurrency: c.reportingCurrency.toUpperCase() } : {}), phones: cellList(raw('phones')), address: cellList(raw('address')) } as Partial<EntityInput>;
  // goods: the size as "330 ml", "75cl", "1 L", or a number with the "Unit" column (or the unit in the header)
  const unitCell = (c.unit ?? '').trim();
  const unitWord = /^l(trs?|itres?|iters?)?$/i.test(unitCell) ? 'L' : unitCell.toLowerCase();
  const sizeTxt = c.size ?? '';
  const unit: SizeUnit = isSizeUnit(unitWord) ? unitWord : head.sizeUnit ?? 'ml';
  const bare = /^\s*\d+(?:[.,]\d+)?\s*$/.test(sizeTxt);
  const size = bare ? parseSize(`${sizeTxt} ${unit}`, unit) : parseSize(sizeTxt, unit);
  const code = (c.supplier ?? '').trim().toUpperCase();
  const sup = code ? ctx.suppliers.find((s) => s.code.toUpperCase() === code) : undefined;
  const price = cellNumber(raw('price'));
  const units = cellNumber(raw('unitsPerCase'));
  const catKey = headerKey(c.category);
  return { brand: c.brand ?? '', category: catKey ? CATEGORY_WORDS[catKey] ?? (c.category ?? '').trim().replace(/\s+/g, ' ') : null, // V3-56: a new category keeps its name
    sizeMl: size.ml === '' ? (sizeTxt ? NaN : undefined) : size.ml, sizeUnit: size.ml === '' ? unit : size.unit,
    unitsPerCase: units, ...(price !== undefined ? { price } : {}), ...(c.sku ? { sku: c.sku.toUpperCase() } : {}),
    supplierId: code ? sup?.id ?? `?${code}` : ctx.supplierId ?? '' } as Partial<ProductRowInput> & { supplierId: string };
}

/** Column key of the sheet ← field the rules name. */
const FIELD_TO_COL: Partial<Record<ImportKind, Record<string, string>>> = {
  product: { supplierId: 'supplier', sizeMl: 'size', sizeUnit: 'unit' },
};
/** Check every row as the server will (the same validators, SKUs filled the same way) and put the errors on the rows. */
export function checkRows(kind: ImportKind, rows: ImportRow[], ctx: ImportCtx): { rows: ImportRow[]; other: string[] } {
  const payloads = rows.map((r) => r.payload);
  let res: { rows: RowErrors; list: string[] };
  if (kind === 'supplier') res = validateSupplierRows({ rows: payloads }, ctx.suppliers);
  else if (kind === 'entity') res = validateEntityRows({ rows: payloads }, ctx.entities);
  else if (kind === 'receiving-company') res = validateReceivingCompanyRows({ rows: payloads }, ctx.receivingCompanies);
  else {
    const filled = fillBulkSkus(payloads as (ProductRowInput & { supplierId?: ID })[], undefined, ctx.suppliers, ctx.products.map((p) => p.sku));
    // a row without a supplier is checked against no supplier, so the error is on the row
    res = validateProductRows({ rows: filled.map((p) => ({ ...p, supplierId: p.supplierId || '-' })) }, { products: ctx.products, supplierIds: ctx.suppliers.map((s) => s.id) });
    rows.forEach((r, i) => {
      const sid = String(r.payload.supplierId ?? '');
      const e = res.rows[i] ?? {};
      if (sid.startsWith('?')) e.supplierId = `Supplier code ${sid.slice(1)} is not in the list`;
      else if (!sid) e.supplierId = 'Add the supplier code or pick the supplier';
      if (Object.keys(e).length) res.rows[i] = e;
    });
  }
  const map = FIELD_TO_COL[kind] ?? {};
  const auto = kind === 'product' ? fillBulkSkus(payloads as (ProductRowInput & { supplierId?: ID })[], undefined, ctx.suppliers, ctx.products.map((p) => p.sku)).map((p, i) => (rows[i].payload.sku ? undefined : p.sku)) : [];
  const out = rows.map((r, i) => ({ ...r, auto: auto[i], errors: Object.fromEntries(Object.entries(res.rows[i] ?? {}).map(([f, m]) => [map[f] ?? f, m])) }));
  const other = res.list.filter((x) => !/^rows\[\d+\]/.test(x) && !/^supplierId:/.test(x)).map((x) => x.replace(/^rows:\s*/, ''));
  return { rows: out, other };
}
/** What is sent for the rows (goods: each row with its own supplier; SKUs left out are given by the server). */
export const sendRows = (rows: ImportRow[]) => rows.map((r) => r.payload);
/** The package label a goods row will get ("24 x 500 ml"), '-' while the case or size is missing. */
export const goodsPack = (p: Record<string, unknown>) => (Number.isInteger(p.unitsPerCase) && Number.isInteger(p.sizeMl) && isSizeUnit(p.sizeUnit) ? packLabel(p.unitsPerCase as number, p.sizeMl as number, p.sizeUnit) : '-');
/** The template sheet: the header row and one example row. */
export const templateRows = (kind: ImportKind) => [TEMPLATES[kind].columns.map((c) => c.label), TEMPLATES[kind].columns.map((c) => c.example)];
