// Static data (docs/12 A-05): companies, suppliers, goods, receiving companies — validation shared by the web forms,
// the mock and the API. Its own module so it stays out of the apps' entry chunks (only admin screens load it).
import type { ID } from './types';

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
  if (!id && others.length >= MASTER_LIMITS.entities) out.push(`There is room for ${MASTER_LIMITS.entities} companies — deactivate or edit one instead`);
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
  if (!(none(s.lat) && none(s.lng)) && !(typeof s.lat === 'number' && s.lat >= -90 && s.lat <= 90 && typeof s.lng === 'number' && s.lng >= -180 && s.lng <= 180)) out.push('Loading point location: set both latitude and longitude, in range, or leave it empty');
  if (s.active !== undefined && typeof s.active !== 'boolean') out.push('active must be true or false');
  if (!id && others.length >= MASTER_LIMITS.suppliers) out.push(`There is room for ${MASTER_LIMITS.suppliers} suppliers — deactivate or edit one instead`);
  return out;
}
/** Problems with a goods (product) form: unique SKU, known supplier, pack and case size. */
export function validateProduct(p: Partial<import('./types').ProductInput>, ctx: { products: { id: ID; sku: string }[]; supplierIds: ID[] }, id?: ID | null): string[] {
  const out: string[] = [];
  const sku = txt(p.sku).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(sku)) out.push('SKU must be letters, digits or "-" (e.g. KBL-42)');
  else if (ctx.products.some((o) => o.id !== id && o.sku.toUpperCase() === sku)) out.push(`SKU ${sku} is already used`);
  if (!txt(p.brand)) out.push('Enter the brand');
  if (!txt(p.pack)) out.push('Enter the pack (e.g. 24 x 330 ml cans)');
  if (!ctx.supplierIds.includes(p.supplierId as ID)) out.push('Pick the supplier');
  if (!(Number.isInteger(p.unitsPerCase) && (p.unitsPerCase as number) > 0 && (p.unitsPerCase as number) <= 200)) out.push('Units per case must be a whole number (1–200)');
  if (!(Number.isInteger(p.sizeMl) && (p.sizeMl as number) > 0 && (p.sizeMl as number) <= 20000)) out.push('Size must be a whole number of ml (1–20,000)');
  if (p.category !== undefined && p.category !== null && p.category !== '' && !(PRODUCT_CATEGORIES as readonly string[]).includes(p.category)) out.push('Category must be spirits, beer, wine or rtd');
  if (p.price !== undefined && p.price !== null && !(typeof p.price === 'number' && p.price >= 0 && p.price < 1e6)) out.push('Price must be a number ≥ 0');
  if (p.active !== undefined && typeof p.active !== 'boolean') out.push('active must be true or false');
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
