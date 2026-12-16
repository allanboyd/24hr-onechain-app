// V3-52 (MD-3): the goods rows form (GoodsRowsDialog), pure parts: rows ↔ what the API takes, SKU suggestions that
// follow the rows, a pasted size ("750 ml", "1 L"), and the server's "rows[2].brand: ..." errors mapped back to the grid.
// Loaded with the dialog only (it imports static-data).
import type { ProductRowInput, SizeUnit } from '@btw/api';
import { fillRowSkus, type RowErrors } from '@btw/api/static-data';
import { isSizeUnit, sizeToMl } from '@btw/api/rules';
import { findSizeUnit } from '@btw/api/static-data';
import { ref } from '@btw/api';

export interface GoodsRow {
  [k: string]: unknown;
  category: string; brand: string; sizeMl: number | ''; sizeUnit: SizeUnit; unitsPerCase: number | ''; price: number | ''; sku: string;
  /** the SKU last suggested for this row: while the cell still shows it, a new suggestion may replace it */
  auto: string;
}
export const CATEGORY_OPTIONS = [
  { value: 'spirits', label: 'Spirits' }, { value: 'beer', label: 'Beer' }, { value: 'wine', label: 'Wine' }, { value: 'rtd', label: 'RTD & other' },
];
export const categoryLabel = (c?: string | null) => CATEGORY_OPTIONS.find((o) => o.value === c)?.label ?? '-';

export const newGoodsRow = (category = '', sizeUnit: SizeUnit = 'ml'): GoodsRow => ({ category, brand: '', sizeMl: '', sizeUnit, unitsPerCase: '', price: '', sku: '', auto: '' });
/** Nothing typed in it (a category, unit or suggested SKU alone does not count): skipped on save. */
export const isBlankRow = (r: GoodsRow) => !String(r.brand ?? '').trim() && r.sizeMl === '' && r.unitsPerCase === '' && r.price === '' && (!r.sku.trim() || r.sku === r.auto);
const num = (v: number | '') => (v === '' || v === null || v === undefined || !Number.isFinite(v) ? undefined : Number(v));

/** The rows to send (blank rows left out) and, for each one, its row in the grid. */
export function toPayload(rows: GoodsRow[]): { rows: ProductRowInput[]; index: number[] } {
  const index: number[] = [], out: ProductRowInput[] = [];
  rows.forEach((r, i) => {
    if (isBlankRow(r)) return;
    index.push(i);
    const price = num(r.price);
    out.push({ brand: r.brand.trim(), category: r.category || null, sizeMl: num(r.sizeMl) as number, sizeUnit: r.sizeUnit, unitsPerCase: num(r.unitsPerCase) as number,
      ...(price !== undefined ? { price } : {}), ...(r.sku.trim() ? { sku: r.sku.trim().toUpperCase() } : {}) });
  });
  return { rows: out, index };
}
/** Errors keyed by the sent row → keyed by the grid row. */
export function toGridErrors(errs: RowErrors, index: number[]): RowErrors {
  const out: RowErrors = {};
  for (const [k, v] of Object.entries(errs)) { const g = index[Number(k)]; if (g !== undefined) out[g] = { ...(out[g] ?? {}), ...v }; }
  return out;
}
/** The API's message ("rows[2].brand: Enter the brand; supplierId: Pick the supplier") → grid errors and the rest. */
export function errorsFromMessage(message: string, index: number[]): { rows: RowErrors; other: string[] } {
  const rows: RowErrors = {}, other: string[] = [];
  for (const part of message.split(/;\s*/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^rows\[(\d+)\]\.(\w+):\s*(.+)$/.exec(part);
    const g = m ? index[Number(m[1])] : undefined;
    if (m && g !== undefined) rows[g] = { ...(rows[g] ?? {}), [m[2]]: m[3] };
    else other.push(part.replace(/^(supplierId|rows):\s*/, ''));
  }
  return { rows, other };
}
/** The SKU each row shows: a SKU typed by hand stays; the others get the next free ones for the supplier, in row order.
 *  Without a supplier there is nothing to suggest. Returns one SKU per row. */
export function rowSkus(rows: GoodsRow[], supplierCode: string, existing: string[]): string[] {
  const own = (r: GoodsRow) => !!r.sku.trim() && r.sku !== r.auto;
  if (!supplierCode) return rows.map((r) => (own(r) ? r.sku : ''));
  return fillRowSkus(rows.map((r) => ({ sku: own(r) ? r.sku : '' })), supplierCode, existing).map((r) => r.sku);
}
/** A pasted size: "750 ml", "75cl", "1 L", "1.5L", "750" (a bare number is ml). Nothing readable → empty. */
export function parseSize(text: string, unit: SizeUnit = 'ml'): { ml: number | ''; unit: SizeUnit } {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([A-Za-z][A-Za-z0-9.]*)?\s*$/i.exec(text);
  if (!m) return { ml: '', unit };
  // ml, cl and litres as before; V3-65: any unit from Settings ("5 kg")
  const u = !m[2] ? 'ml' : /^(ml|cl)$/i.test(m[2]) ? m[2].toLowerCase() : /^(l|ltr|litres?|liters?)$/i.test(m[2]) ? 'L' : findSizeUnit(m[2], ref().sizeUnits) ?? '';
  if (u === '') return { ml: '', unit };
  const unitOk: SizeUnit = isSizeUnit(u) ? u : 'ml';
  return { ml: sizeToMl(Number(m[1].replace(',', '.')), unitOk), unit: unitOk };
}
