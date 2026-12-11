// V3-56 (GP-2): the options of a search select (SearchSelect.svelte), pure: filtering, the "Add …" option, and the
// option lists of the goods forms (categories with the ones added by hand, the brands already in the catalogue).
import { CATEGORIES, CATEGORY_KEYS, byCategory, categoryName } from './products';

export interface SelectOption { value: string; label: string; hint?: string }

export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const words = (q: string) => norm(q).split(' ').filter(Boolean);

/** Options whose label or hint has every typed word (any case). Nothing typed: all of them. */
export function filterOptions(options: SelectOption[], q: string): SelectOption[] {
  const ws = words(q);
  if (!ws.length) return options;
  return options.filter((o) => { const hay = norm(`${o.label} ${o.hint ?? ''}`); return ws.every((w) => hay.includes(w)); });
}
/** The option the text names exactly (its label or value, any case and spacing), if any. */
export const exactOption = (options: SelectOption[], q: string) => { const t = norm(q); return t ? options.find((o) => norm(o.label) === t || norm(o.value) === t) : undefined; };
/** "Add “…”" is offered when something is typed and no option is exactly that. */
export const canAdd = (options: SelectOption[], q: string) => !!norm(q) && !exactOption(options, q);
/** The label of the add option. */
export const addLabel = (q: string) => `Add “${q.trim().replace(/\s+/g, ' ')}”`;

/** The four categories (stored as their keys), then every other category already on goods or typed in the form, by
 *  its own name (A to Z, one per name whatever the case). */
export function categoryOptions(used: (string | null | undefined)[]): SelectOption[] {
  const fixed: SelectOption[] = Object.entries(CATEGORY_KEYS).map(([value, label]) => ({ value, label }));
  const seen = new Set(CATEGORIES.map((c) => norm(c)));
  const own: SelectOption[] = [];
  for (const c of used) {
    const n = categoryName(c);
    if (!n || seen.has(norm(n))) continue;
    seen.add(norm(n));
    own.push({ value: n, label: n });
  }
  return [...fixed, ...own.sort((a, b) => byCategory(a.label, b.label))];
}

/** Distinct brands of the catalogue (one per name whatever the case, the first spelling kept), A to Z; the chosen
 *  supplier's brands first. Extra names (typed in other rows) are added. */
export function brandOptions(products: { brand: string; supplierId?: string }[], supplierId = '', extra: string[] = []): SelectOption[] {
  const by = new Map<string, { label: string; mine: boolean }>();
  const put = (b: string, mine: boolean) => {
    const label = b.trim().replace(/\s+/g, ' ');
    if (!label) return;
    const k = norm(label), cur = by.get(k);
    if (!cur) by.set(k, { label, mine });
    else if (mine) cur.mine = true;
  };
  for (const p of products) put(p.brand, !!supplierId && p.supplierId === supplierId);
  for (const b of extra) put(b, !!supplierId);
  return [...by.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label)).map((x) => ({ value: x.label, label: x.label }));
}
