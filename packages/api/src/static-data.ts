// Static data (docs/12 A-05): companies, suppliers, goods, receiving companies — validation shared by the web forms,
// the mock and the API. Its own module so it stays out of the apps' entry chunks (only admin screens load it).
import type { ID, ProductInput, ProductUses, SizeUnit, SizeUnitDef } from './types';
import { defaultSizeUnit, isSizeUnit, packLabel } from './rules';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// ---- V3-51: several supplier addresses; a PO sent to several of them --------------------------------------------------
export const MAX_SUPPLIER_EMAILS = 10, MAX_RECIPIENTS = 20;
export const isEmail = (v: string) => EMAIL_RE.test(v.trim());
/** "a@x.com; b@y.com, c@z.com" → three addresses (paste into the chips field). */
export const splitEmails = (v: string) => v.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
/** The supplier's address list from a form or a record: `emails` when sent, else the one `email`. Trimmed, blanks dropped. */
export function supplierEmails(s: { email?: string; emails?: unknown }): string[] {
  const list = Array.isArray(s.emails) ? s.emails : txt(s.email) ? [s.email] : [];
  return list.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
}
/** The address list after an edit: `emails` replaces the list; an old client's `email` alone becomes the main address. */
export function mergeSupplierEmails(cur: { email?: string; emails?: string[] } | null | undefined, input: { email?: string; emails?: unknown }): string[] {
  if (Array.isArray(input.emails)) return supplierEmails({ emails: input.emails });
  const now = cur ? supplierEmails(cur) : [];
  if (typeof input.email !== 'string') return now;
  const main = input.email.trim();
  return main ? [main, ...now.slice(1).filter((x) => x.toLowerCase() !== main.toLowerCase())] : now.slice(1);
}
/** Problems with a list of addresses: each valid, none twice, at most `max`. */
export function emailListErrors(list: string[], label = 'Email', max = MAX_SUPPLIER_EMAILS): string[] {
  const out: string[] = [];
  const bad = list.filter((x) => !isEmail(x));
  if (bad.length) out.push(`${label}: ${bad.join(', ')} does not look right`);
  const seen = new Set<string>(); const twice = list.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return true; seen.add(k); return false; });
  if (twice.length) out.push(`${label}: ${twice.join(', ')} is in the list twice`);
  if (list.length > max) out.push(`${label}: at most ${max} addresses`);
  return out;
}
/** Who a PO email goes to: at least one address in To; To and CC valid, none twice across both. */
export function recipientsErrors(to: unknown, cc: unknown = []): string[] {
  if (!Array.isArray(to) || !Array.isArray(cc) || [...to, ...cc].some((x) => typeof x !== 'string')) return ['Send the recipients as lists of addresses'];
  const t = to.map((x: string) => x.trim()).filter(Boolean), c = cc.map((x: string) => x.trim()).filter(Boolean);
  const out: string[] = [];
  if (!t.length) out.push('Add at least one address to send to');
  out.push(...emailListErrors(t, 'To', MAX_RECIPIENTS), ...emailListErrors(c, 'CC', MAX_RECIPIENTS));
  const inTo = new Set(t.map((x) => x.toLowerCase()));
  const both = c.filter((x) => inTo.has(x.toLowerCase()));
  if (both.length) out.push(`${both.join(', ')} is in To and CC`);
  return out;
}
/** V3-52 (MD-2): a PO email's default recipients: the supplier's main address in To, every other address in CC. */
export function poRecipients(s: { email?: string; emails?: unknown }): { to: string[]; cc: string[] } {
  const all = supplierEmails(s);
  return { to: all.slice(0, 1), cc: all.slice(1) };
}
/** Room for 2 more companies (5) and 3 more suppliers (7) — roles document §2; limits to confirm. */
export const MASTER_LIMITS = { entities: 5, suppliers: 7 };
export const CURRENCIES = ['USD', 'KES', 'UGX', 'TZS', 'RWF'] as const;
export const PRODUCT_CATEGORIES = ['spirits', 'beer', 'wine', 'rtd'] as const;
const CODE_RE = /^[A-Z][A-Z0-9]{1,5}$/;
const txt = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** A company logo is a small picture kept with the record (pictures only: an SVG can carry scripts). */
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
export const LOGO_MAX = 160_000;
const ENTITY_LABEL = { website: 'Website', tagline: 'Tagline', footerLine: 'Footer line', kraPin: 'KRA PIN', registrationNo: 'Registration number', registeredOffice: 'Registered office' };
/** The record's new optional details: empty identifiers go back to "to confirm" (docs/06: never invented). */
export function entityExtras(v: Partial<import('./types').EntityInput>, cur: { colors: { primary: string; accent: string; ink: string } } | null | undefined) {
  const id = (x: unknown) => txt(x) || 'to confirm';
  const c = v.colors; const base = cur?.colors ?? { primary: '#062953', accent: '#FE7514', ink: '#0B1B33' };
  return { logo: v.logo || null, footerLine: txt(v.footerLine), kraPin: id(v.kraPin), registrationNo: id(v.registrationNo), registeredOffice: id(v.registeredOffice),
    colors: c && (c.primary !== base.primary || c.accent !== base.accent) ? { primary: c.primary, accent: c.accent, ink: c.primary } : base };
}
/** Problems with a company form. `others` = the other companies (unique code, name and PO prefix). */
export function validateEntity(e: Partial<import('./types').EntityInput>, others: { id: ID; code: string; name: string; poPrefix: string }[], id?: ID | null): string[] {
  const out: string[] = [];
  const code = txt(e.code).toUpperCase(), name = txt(e.name), prefix = txt(e.poPrefix || (code ? `${code}-PO` : '')).toUpperCase();
  if (!CODE_RE.test(code)) out.push('Code must be 2–6 capital letters or digits, starting with a letter (e.g. BTW)');
  else if (others.some((o) => o.id !== id && o.code.toUpperCase() === code)) out.push(`Code ${code} is already used`);
  if (!name) out.push('Enter the legal name');
  else if (name.length > 160) out.push('The name is too long');
  else if (others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase())) out.push(`${name} is already registered`);
  if (prefix && !/^[A-Z][A-Z0-9-]{1,11}$/.test(prefix)) out.push('PO prefix must be capital letters, digits or "-" (e.g. BTW-PO)');
  else if (prefix && others.some((o) => o.id !== id && o.poPrefix.toUpperCase() === prefix)) out.push(`PO prefix ${prefix} is already used`);
  if (e.email !== undefined && txt(e.email) && !EMAIL_RE.test(txt(e.email))) out.push('Email does not look right');
  if (e.reportingCurrency !== undefined && !(CURRENCIES as readonly string[]).includes(e.reportingCurrency)) out.push('Pick a reporting currency');
  for (const k of ['address', 'phones'] as const) if (e[k] !== undefined && !(Array.isArray(e[k]) && e[k]!.every((x) => typeof x === 'string'))) out.push(`${k} must be a list of text lines`);
  if (e.logo !== undefined && e.logo !== null && e.logo !== '') {
    if (typeof e.logo !== 'string' || !LOGO_RE.test(e.logo)) out.push('The logo must be a PNG, JPG or WebP picture');
    else if (e.logo.length > LOGO_MAX) out.push('The logo is too large: use a smaller picture');
  }
  if (e.colors !== undefined && !(e.colors && [e.colors.primary, e.colors.accent].every((x) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)))) out.push('Pick both company colours');
  for (const k of ['website', 'tagline', 'footerLine', 'kraPin', 'registrationNo', 'registeredOffice'] as const) if (e[k] !== undefined && e[k] !== null && (typeof e[k] !== 'string' || e[k]!.length > 200)) out.push(`${ENTITY_LABEL[k]}: text, 200 characters at most`);
  if (e.active !== undefined && typeof e.active !== 'boolean') out.push('active must be true or false');
  if (!id && others.length >= MASTER_LIMITS.entities) out.push(`There is room for ${MASTER_LIMITS.entities} companies. Deactivate or edit one instead`);
  return out;
}
/** Problems with a supplier form (unique code and name; a new supplier needs its loading-point location). */
export function validateSupplier(s: Partial<import('./types').SupplierInput>, others: { id: ID; code: string; name: string }[], id?: ID | null): string[] {
  const out: string[] = [];
  const code = txt(s.code).toUpperCase(), name = txt(s.name);
  if (!CODE_RE.test(code)) out.push('Code must be 2–6 capital letters or digits, starting with a letter (e.g. KBL)');
  else if (others.some((o) => o.id !== id && o.code.toUpperCase() === code)) out.push(`Code ${code} is already used`);
  if (!name) out.push('Enter the supplier name');
  else if (others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase())) out.push(`${name} is already registered`);
  if (!txt(s.city)) out.push('Enter the city of the loading point');
  if (!txt(s.country)) out.push('Enter the country');
  out.push(...emailListErrors(supplierEmails(s), 'Email'));
  // V3-51: the loading point's pin is optional; both or neither
  const none = (v: unknown) => v === undefined || v === null;
  if (!(none(s.lat) && none(s.lng)) && !(typeof s.lat === 'number' && s.lat >= -90 && s.lat <= 90 && typeof s.lng === 'number' && s.lng >= -180 && s.lng <= 180)) out.push('The location is not valid. Search the place again or leave it empty');
  if (s.active !== undefined && typeof s.active !== 'boolean') out.push('active must be true or false');
  if (!id && others.length >= MASTER_LIMITS.suppliers) out.push(`There is room for ${MASTER_LIMITS.suppliers} suppliers. Deactivate or edit one instead`);
  return out;
}
/** Field → message for a goods (product) form: unique SKU, known supplier, case size, size unit (V3-52: no pack needed). */
export type ProductField = 'sku' | 'brand' | 'pack' | 'supplierId' | 'unitsPerCase' | 'sizeMl' | 'sizeUnit' | 'category' | 'price' | 'active';
export function productFieldErrors(p: Partial<ProductInput>, ctx: { products: { id: ID; sku: string }[]; supplierIds: ID[]; units?: string[] }, id?: ID | null): Partial<Record<ProductField, string>> {
  const out: Partial<Record<ProductField, string>> = {};
  const sku = txt(p.sku).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(sku)) out.sku = 'SKU must be letters, digits or "-" (e.g. KBL-42)';
  else if (ctx.products.some((o) => o.id !== id && o.sku.toUpperCase() === sku)) out.sku = `SKU ${sku} is already used`;
  if (!txt(p.brand)) out.brand = 'Enter the brand';
  if (p.pack !== undefined && p.pack !== null && (typeof p.pack !== 'string' || p.pack.length > 80)) out.pack = 'Package label: at most 80 characters';
  if (!ctx.supplierIds.includes(p.supplierId as ID)) out.supplierId = 'Pick the supplier';
  if (!(Number.isInteger(p.unitsPerCase) && (p.unitsPerCase as number) > 0 && (p.unitsPerCase as number) <= 200)) out.unitsPerCase = 'Units per case must be a whole number (1–200)';
  if (!(Number.isInteger(p.sizeMl) && (p.sizeMl as number) > 0 && (p.sizeMl as number) <= 20000)) out.sizeMl = 'Size must be 1 ml to 20 L';
  // V3-65 (UM-3): `ctx.units` = the units this save may use (the active ones and the good's own); without it ml, cl or L
  if (p.sizeUnit !== undefined && !(ctx.units ? ctx.units.includes(p.sizeUnit as string) : isSizeUnit(p.sizeUnit))) out.sizeUnit = `Unit must be ${unitList(ctx.units ?? ['ml', 'cl', 'L'])}`;
  // V3-56 (GP-2): one of PRODUCT_CATEGORIES or a category added by hand ("Cider"), at most 40 characters
  if (p.category !== undefined && p.category !== null && p.category !== '' && !(typeof p.category === 'string' && p.category.trim() && p.category.trim().length <= 40)) out.category = 'Category: at most 40 characters';
  if (p.price !== undefined && p.price !== null && !(typeof p.price === 'number' && p.price >= 0 && p.price < 1e6)) out.price = 'Price must be a number ≥ 0';
  if (p.active !== undefined && typeof p.active !== 'boolean') out.active = 'active must be true or false';
  return out;
}
/** Problems with a goods (product) form, as a list (the API's error message). */
export function validateProduct(p: Partial<ProductInput>, ctx: { products: { id: ID; sku: string }[]; supplierIds: ID[]; units?: string[] }, id?: ID | null): string[] {
  return Object.values(productFieldErrors(p, ctx, id)) as string[];
}
type StoredProduct = { sku: string; brand: string; pack: string; unitsPerCase: number; sizeMl: number; sizeUnit?: SizeUnit | null; supplierId: ID; category?: string | null; active?: boolean; packConfirmed?: boolean };
/** V3-52 (MD-4, MD-6): the values a goods save stores, for the server and the demo alike. The input over the current
 *  record; the unit kept unless sent (an older record: whole litres → L); the package label rebuilt from units per case
 *  and size whenever the case or size is part of the save (a label typed by an older client or import is kept, unless
 *  it is the old "to confirm" text), and then `packConfirmed` is true: the case size was just entered. A save that does
 *  not touch the case (e.g. deactivate) keeps the label and the flag. */
export function mergeProduct(cur: StoredProduct | null | undefined, input: Partial<ProductInput>): { v: Partial<ProductInput> & { pack: string }; packConfirmed: boolean } {
  const base = { sku: cur?.sku, brand: cur?.brand, unitsPerCase: cur?.unitsPerCase, sizeMl: cur?.sizeMl, supplierId: cur?.supplierId, category: cur?.category ?? null, active: cur?.active ?? true, ...input };
  const sizeUnit = input.sizeUnit !== undefined ? input.sizeUnit : cur?.sizeUnit && isSizeUnit(cur.sizeUnit) ? cur.sizeUnit : typeof base.sizeMl === 'number' ? defaultSizeUnit(base.sizeMl) : 'ml';
  const caseTouched = !cur || (['unitsPerCase', 'sizeMl', 'sizeUnit', 'pack'] as const).some((k) => k in input);
  if (!caseTouched && cur) return { v: { ...base, sizeUnit, pack: cur.pack }, packConfirmed: cur.packConfirmed !== false };
  const given = txt(input.pack);
  const keep = given && !/confirm/i.test(given) && (!cur || given !== cur.pack);
  const built = Number.isInteger(base.unitsPerCase) && Number.isInteger(base.sizeMl) && isSizeUnit(sizeUnit) ? packLabel(base.unitsPerCase as number, base.sizeMl as number, sizeUnit) : '';
  return { v: { ...base, sizeUnit, pack: keep ? given : built }, packConfirmed: true };
}

// ---- V3-52 (MD-3): goods added many at a time, one supplier, all rows saved or none --------------------------------
export const MAX_PRODUCT_ROWS = 500; // V3-54: an Excel import may bring a whole price list (the rows form keeps 100)
/** Errors of a rows grid: row index → field → message (what LineGrid's `errors` takes). */
export type RowErrors = Record<number, Record<string, string>>;
/** Next free SKUs for a supplier: `suggestSkus('KBL', ['KBL-131', 'kbl-7'], 2)` = ['KBL-132', 'KBL-133'] (after the
 *  highest number used with that code, so a gap left by a removed item is not reused). */
export function suggestSkus(supplierCode: string, existing: string[], n = 1): string[] {
  const code = txt(supplierCode).toUpperCase() || 'SKU';
  const re = new RegExp(`^${code.replace(/[^A-Z0-9]/g, '')}-(\\d+)$`, 'i');
  const max = existing.reduce((a, s) => { const m = re.exec(txt(s)); return m ? Math.max(a, Number(m[1])) : a; }, 0);
  return Array.from({ length: Math.max(0, n) }, (_, i) => `${code}-${max + 1 + i}`);
}
/** The next free SKU for a supplier (`KBL-132`). */
export const suggestSku = (supplierCode: string, existing: string[]) => suggestSkus(supplierCode, existing, 1)[0];
/** Problems with a bulk add: the supplier, 1 to 100 rows, each row as the goods form, SKUs unique in the batch and
 *  against the goods already there. `rows` maps a row to its field errors; `list` names them ("rows[2].brand: ...").
 *  Rows are checked as sent: fill missing SKUs first (`fillRowSkus`). */
export function validateProductRows(input: { supplierId?: unknown; rows?: unknown }, ctx: { products: { id: ID; sku: string }[]; supplierIds: ID[]; units?: string[] }): { rows: RowErrors; list: string[] } {
  const rows: RowErrors = {}, list: string[] = [];
  // V3-54 (IM-1): a row may name its own supplier (an import with a "Supplier code" column); the others take the top one
  const own = (r: unknown) => { const s = r && typeof r === 'object' ? (r as { supplierId?: unknown }).supplierId : undefined; return typeof s === 'string' && s ? s : undefined; };
  const topSent = input.supplierId !== undefined && input.supplierId !== null && input.supplierId !== '';
  const needTop = !Array.isArray(input.rows) || !input.rows.length || input.rows.some((r) => !own(r));
  if ((needTop || topSent) && !ctx.supplierIds.includes(input.supplierId as ID)) list.push('supplierId: Pick the supplier');
  if (!Array.isArray(input.rows) || !input.rows.length) { list.push('rows: Add at least one row'); return { rows, list }; }
  if (input.rows.length > MAX_PRODUCT_ROWS) { list.push(`rows: at most ${MAX_PRODUCT_ROWS} rows at a time`); return { rows, list }; }
  const seen = new Map<string, number>();
  input.rows.forEach((raw, i) => {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ProductInput>;
    const mine = own(raw);
    const e: Record<string, string> = { ...productFieldErrors({ ...r, supplierId: (mine ?? input.supplierId) as ID, active: undefined }, ctx) };
    if (!mine) delete e.supplierId; // named once above
    const sku = txt(r.sku).toUpperCase();
    if (!e.sku && seen.has(sku)) e.sku = `SKU ${sku} is in row ${seen.get(sku)! + 1} too`;
    if (sku && !seen.has(sku)) seen.set(sku, i);
    if (Object.keys(e).length) { rows[i] = e; for (const [k, msg] of Object.entries(e)) list.push(`rows[${i}].${k}: ${msg}`); }
  });
  return { rows, list };
}
/** Rows without a SKU get the next free ones for the supplier (in row order, after any SKU used, the batch's included). */
export function fillRowSkus<T extends { sku?: string }>(rows: T[], supplierCode: string, existing: string[]): (T & { sku: string })[] {
  const taken = [...existing, ...rows.map((r) => txt(r?.sku))];
  const free = suggestSkus(supplierCode, taken, rows.filter((r) => !txt(r?.sku)).length);
  return rows.map((r) => ({ ...r, sku: txt(r?.sku) || free.shift()! }));
}
/** V3-54 (IM-1): as `fillRowSkus`, each row with the code of its own supplier (`supplierId` on the row, else `supplierId`). */
export function fillBulkSkus<T extends { sku?: string; supplierId?: ID }>(rows: T[], supplierId: unknown, suppliers: { id: ID; code: string }[], existing: string[]): (T & { sku: string })[] {
  const out = rows.map((r) => ({ ...r, sku: txt(r?.sku) }));
  const taken = [...existing, ...out.map((r) => r.sku).filter(Boolean)];
  const groups = new Map<string, number[]>();
  out.forEach((r, i) => { if (r.sku) return; const sid = (typeof r.supplierId === 'string' && r.supplierId) || supplierId; const code = suppliers.find((s) => s.id === sid)?.code ?? ''; groups.set(code, [...(groups.get(code) ?? []), i]); });
  for (const [code, idx] of groups) { const free = suggestSkus(code, taken, idx.length); idx.forEach((i, k) => { out[i].sku = free[k]; taken.push(free[k]); }); }
  return out;
}

/** Problems with a receiving-company form (unique name, at least one country). */
export function validateReceivingCompany(r: Partial<import('./types').ReceivingCompanyInput>, others: { id: ID; name: string }[], id?: ID | null): string[] {
  const out: string[] = [];
  const name = txt(r.name);
  if (!name) out.push('Enter the company name');
  else if (others.some((o) => o.id !== id && o.name.trim().toLowerCase() === name.toLowerCase())) out.push(`${name} is already registered`);
  if (!(Array.isArray(r.countries) && r.countries.length && r.countries.every((c) => typeof c === 'string' && c.trim()))) out.push('Add at least one country');
  if (r.active !== undefined && typeof r.active !== 'boolean') out.push('active must be true or false');
  return out;
}

// ---- V3-54 (IM-1 IM-2): companies, suppliers and receiving companies imported many at a time, all or none ----------
/** Rows one import may bring (goods: `MAX_PRODUCT_ROWS`). */
export const MAX_IMPORT_ROWS = 200;
/** `RowErrors` for a bulk add plus the API's message parts ("rows[3].code: Code KBL is already used"). */
export interface BulkCheck { rows: RowErrors; list: string[] }
type Unique<T> = { field: string; of: (r: Partial<T>) => string; label: (v: string) => string };
/** Each row checked by the form's own validator (`one`), its messages put on a field (`fieldOf`), values that must be
 *  unique checked across the batch too ("Code KBL is in row 2 too"). A room limit refuses the whole import. */
function bulkCheck<T>(raw: unknown, one: (r: Partial<T>, i: number) => string[], fieldOf: (msg: string) => string, uniques: Unique<T>[], room?: { now: number; max: number; noun: string }): BulkCheck {
  const rows: RowErrors = {}, list: string[] = [];
  if (!Array.isArray(raw) || !raw.length) return { rows, list: ['rows: Add at least one row'] };
  if (raw.length > MAX_IMPORT_ROWS) return { rows, list: [`rows: at most ${MAX_IMPORT_ROWS} rows at a time`] };
  if (room && room.now + raw.length > room.max) list.push(`rows: ${roomText(room.noun, room.max, room.now)}`);
  const seen = uniques.map(() => new Map<string, number>());
  raw.forEach((x, i) => {
    const r = (x && typeof x === 'object' && !Array.isArray(x) ? x : {}) as Partial<T>;
    const e: Record<string, string> = {};
    for (const msg of one(r, i)) { const f = fieldOf(msg); if (!e[f]) e[f] = msg; }
    uniques.forEach((u, k) => {
      const v = u.of(r), key = v.toLowerCase(); if (!key) return;
      const j = seen[k].get(key);
      if (j === undefined) seen[k].set(key, i); else if (!e[u.field]) e[u.field] = `${u.label(v)} is in row ${j + 1} too`;
    });
    if (Object.keys(e).length) { rows[i] = e; for (const [k, msg] of Object.entries(e)) list.push(`rows[${i}].${k}: ${msg}`); }
  });
  return { rows, list };
}
/** "There is room for 7 suppliers and 5 are in the list. Import 2 at most" */
export const roomText = (noun: string, max: number, now: number) => `There is room for ${max} ${noun} and ${now} ${now === 1 ? 'is' : 'are'} in the list. Import ${Math.max(0, max - now)} at most`;
const fieldBy = (rules: [RegExp, string][]) => (msg: string) => rules.find(([re]) => re.test(msg))?.[1] ?? 'row';
// A row's own id (`import-<i>`) keeps the form validator's room check out of the row: the import checks the room once.
/** Suppliers to import: each as the supplier form, codes and names unique, room for `MASTER_LIMITS.suppliers`. */
export function validateSupplierRows(input: { rows?: unknown }, others: { id: ID; code: string; name: string }[]): BulkCheck {
  return bulkCheck<import('./types').SupplierInput>(input?.rows, (r, i) => validateSupplier(r, others, `import-${i}`),
    fieldBy([[/^Code/, 'code'], [/supplier name|already registered/, 'name'], [/city/, 'city'], [/country/, 'country'], [/^Email/, 'emails'], [/location/, 'location'], [/^active/, 'active']]),
    [{ field: 'code', of: (r) => txt(r.code).toUpperCase(), label: (v) => `Code ${v}` }, { field: 'name', of: (r) => txt(r.name), label: (v) => v }],
    { now: others.length, max: MASTER_LIMITS.suppliers, noun: 'suppliers' });
}
/** Companies to import: each as the company form, codes, names and PO prefixes unique, room for `MASTER_LIMITS.entities`. */
export function validateEntityRows(input: { rows?: unknown }, others: { id: ID; code: string; name: string; poPrefix: string }[]): BulkCheck {
  return bulkCheck<import('./types').EntityInput>(input?.rows, (r, i) => validateEntity(r, others, `import-${i}`),
    fieldBy([[/^Code/, 'code'], [/legal name|name is too long|already registered/, 'name'], [/^PO prefix/, 'poPrefix'], [/^Email/, 'email'], [/currency/, 'reportingCurrency'], [/^address/, 'address'], [/^phones/, 'phones'], [/^Website/, 'website'], [/^Tagline/, 'tagline']]),
    [{ field: 'code', of: (r) => txt(r.code).toUpperCase(), label: (v) => `Code ${v}` }, { field: 'name', of: (r) => txt(r.name), label: (v) => v },
      { field: 'poPrefix', of: (r) => txt(r.poPrefix || (txt(r.code) ? `${txt(r.code)}-PO` : '')).toUpperCase(), label: (v) => `PO prefix ${v}` }],
    { now: others.length, max: MASTER_LIMITS.entities, noun: 'companies' });
}
/** Receiving companies to import: each as the form, names unique. */
export function validateReceivingCompanyRows(input: { rows?: unknown }, others: { id: ID; name: string }[]): BulkCheck {
  return bulkCheck<import('./types').ReceivingCompanyInput>(input?.rows, (r, i) => validateReceivingCompany(r, others, `import-${i}`),
    fieldBy([[/company name|already registered/, 'name'], [/country/, 'countries'], [/^active/, 'active']]),
    [{ field: 'name', of: (r) => txt(r.name), label: (v) => v }]);
}

// ---- V3-65 (UM-1, UM-2, GD-1): units of measure kept by the admin, goods deleted only when unused ------------------
// (here, not in rules.ts: only the admin screens, the demo's admin chunk and the server use them; the app entries stay small)
export const MAX_SIZE_UNITS = 30;
/** The list a new system starts with (migration and demo seed); sizes saved before stay as they are. */
export const DEFAULT_SIZE_UNITS: SizeUnitDef[] = [{ code: 'ml', factor: 1, active: true }, { code: 'cl', factor: 10, active: true }, { code: 'L', factor: 1000, active: true }];
/** The units list from the reference data, or the defaults (older server or cache). */
export const sizeUnitsOf = (list?: readonly SizeUnitDef[] | null): SizeUnitDef[] => (list?.length ? [...list] : DEFAULT_SIZE_UNITS.map((u) => ({ ...u })));
/** The units a goods form offers: the active ones, plus `keep` (the unit of the good being edited) even when it is off. */
export function unitChoices(list: readonly SizeUnitDef[] | null | undefined, keep?: string | null): string[] {
  const all = sizeUnitsOf(list);
  const out = all.filter((u) => u.active).map((u) => u.code);
  if (keep && !out.includes(keep)) out.push(keep);
  return out.length ? out : ['ml'];
}
/** A typed or pasted unit word to a unit of the list, any case ("KG" → "kg"); undefined when unknown. */
export const findSizeUnit = (w: string, list?: readonly SizeUnitDef[] | null): SizeUnit | undefined => sizeUnitsOf(list).find((u) => u.code.toLowerCase() === w.trim().toLowerCase())?.code;
/** "ml, cl or L" */
export const unitList = (codes: readonly string[]) => (codes.length < 2 ? codes.join('') : `${codes.slice(0, -1).join(', ')} or ${codes[codes.length - 1]}`);
const sameCode = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Problems with a new unit: a short code (letters first), not in the list yet, base units above 0, room for 30. */
export function sizeUnitError(input: { code?: unknown; factor?: unknown } | null | undefined, all: readonly SizeUnitDef[]): string | null {
  const code = typeof input?.code === 'string' ? input.code.trim() : '';
  if (!code) return 'Enter the unit';
  if (!/^[A-Za-z][A-Za-z0-9.]{0,9}$/.test(code)) return 'Unit: letters and digits, at most 10 (e.g. kg)';
  if (all.some((u) => sameCode(u.code, code))) return `${code} is already in the list`;
  const f = input?.factor === undefined || input?.factor === null || input?.factor === '' ? 1 : input.factor;
  if (!(typeof f === 'number' && Number.isFinite(f) && f > 0 && f <= 1e6)) return 'Base units must be a number above 0';
  if (all.length >= MAX_SIZE_UNITS) return `There is room for ${MAX_SIZE_UNITS} units. Delete one first`;
  return null;
}
/** Turning a unit off: at least one unit stays on (goods need one). */
export function unitOffError(code: string, all: readonly SizeUnitDef[]): string | null {
  return all.some((u) => u.active && u.code !== code) ? null : 'Keep at least one unit on';
}
/** Deleting a unit: refused while goods use it ("12 goods use cl. Disable it instead.") or when it is the last one on. */
export function unitDeleteError(code: string, goodsUsing: number, all: readonly SizeUnitDef[]): string | null {
  if (goodsUsing > 0) return `${goodsUsing.toLocaleString('en-US')} ${goodsUsing === 1 ? 'good uses' : 'goods use'} ${code}. Disable it instead.`;
  const u = all.find((x) => x.code === code);
  return u?.active ? unitOffError(code, all) : null;
}
const usesText = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** Deleting goods: refused when they are on a purchase order, a plan, a shipment, in stock records, sales or re-exports
 *  ("Used in 3 purchase orders and 2 sales. Deactivate it instead."); null = it can go. */
export function productDeleteError(u: ProductUses): string | null {
  const parts = ([
    [u.purchaseOrders, 'purchase order', 'purchase orders'], [u.plans, 'plan', 'plans'], [u.shipments, 'shipment', 'shipments'],
    [u.stockMoves, 'stock record', 'stock records'], [u.sales, 'sale', 'sales'], [u.reexports, 're-export', 're-exports'],
  ] as const).filter(([n]) => (n ?? 0) > 0).map(([n, one, many]) => usesText(n as number, one, many));
  return parts.length ? `Used in ${unitList(parts).replace(/ or ([^,]*)$/, ' and $1')}. Deactivate it instead.` : null;
}
