// V3-52: types and pure helpers of LineGrid (the editable rows grid used for goods now, PO and period plan lines later).
// No goods-specific code here: a grid is columns + rows of plain objects.
import type { Snippet } from 'svelte';

export type GridRow = Record<string, unknown>;
export interface GridOption { value: string; label: string }
export interface GridColumn<T extends GridRow = GridRow> {
  /** the row field this column edits (or a name for a computed / snippet column) */
  key: string;
  label: string;
  /** CSS width of the column, e.g. '10rem' (the table scrolls sideways when the columns do not fit) */
  width?: string;
  /** text (default), number, select (with `options`), or snippet (the cell is `cell(row, index)`) */
  kind?: 'text' | 'number' | 'select' | 'snippet';
  options?: GridOption[];
  placeholder?: string;
  /** shown, not edited (a computed column with `value` is always read-only) */
  readonly?: boolean;
  align?: 'left' | 'right';
  /** marks the header (the check itself is the caller's, through `errors`) */
  required?: boolean;
  /** a computed read-only cell, e.g. a line total */
  value?: (row: T, index: number) => string | number;
  /** a total for the totals row under the grid, e.g. the sum of a column */
  total?: (rows: T[]) => string | number;
  /** the cell of a `snippet` column; it gets the row (a live object: write to it) and its index */
  cell?: Snippet<[T, number]>;
  /** number inputs */
  step?: number | 'any'; min?: number; max?: number;
  /** how a pasted value becomes the field (default: numbers for number columns, the option for selects, text) */
  parse?: (text: string, row: T) => unknown;
}
/** Row index → field → message (what `validateProductRows` gives as `rows`). */
export type GridErrors = Record<number, Record<string, string>>;

/** Columns a paste or Enter can reach: edited in place (not computed, not read-only, not a snippet without `parse`). */
export const editable = <T extends GridRow>(c: GridColumn<T>) => !c.readonly && !c.value && (c.kind !== 'snippet' || !!c.parse);

/** "1,200.50" → 1200.5; '' for nothing; NaN stays out (the cell keeps the text the caller can check). */
export function parseNumber(text: string): number | '' {
  const t = text.trim().replace(/[\s,]/g, '');
  if (!t) return '';
  const n = Number(t);
  return Number.isFinite(n) ? n : '';
}
/** A pasted value for one column: numbers, an option by value or label (any case), or the text. */
export function parseCell<T extends GridRow>(c: GridColumn<T>, text: string, row: T): unknown {
  if (c.parse) return c.parse(text, row);
  if (c.kind === 'number') return parseNumber(text);
  if (c.kind === 'select') {
    const t = text.trim().toLowerCase();
    return c.options?.find((o) => o.value.toLowerCase() === t || o.label.toLowerCase() === t)?.value ?? '';
  }
  return text.trim();
}
/** Text copied from a spreadsheet → lines of cells (tab separated). Blank lines dropped; a lone line without a tab is
 *  one cell. Windows line ends and a trailing newline are fine. */
export function splitPaste(text: string): string[][] {
  return text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '').map((l) => l.split('\t'));
}
/** Is this paste for the grid (several lines or several cells), or plain text for one cell? */
export const isGridPaste = (text: string) => /\t|\n./.test(text.replace(/\r\n?/g, '\n').trim());

/** Apply a paste at row `at`, column `fromKey`: line 1 fills that row, the next lines the rows below (new rows from
 *  `newRow` when the grid runs out). Cells go into the editable columns from `fromKey` on, in order. Returns the rows. */
export function pasteRows<T extends GridRow>(rows: T[], columns: GridColumn<T>[], at: number, fromKey: string, text: string, newRow: () => T, max = Infinity): T[] {
  const cols = columns.filter(editable);
  const start = Math.max(0, cols.findIndex((c) => c.key === fromKey));
  const lines = splitPaste(text);
  const out = [...rows];
  lines.forEach((cells, li) => {
    const r = at + li;
    if (r >= max) return;
    const row = (out[r] ?? newRow()) as T;
    cells.forEach((v, ci) => { const c = cols[start + ci]; if (c) (row as GridRow)[c.key] = parseCell(c, v, row); });
    out[r] = row;
  });
  return out;
}
