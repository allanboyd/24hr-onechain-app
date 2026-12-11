// Product helpers for the client's catalogue (131 SKUs from Source.xlsx: KBL, GBI, SBL, UBL).
// The API may supply `category`, `packToConfirm` and `priceToConfirm`; until then they are derived here.
import { lookup, type Product } from '@btw/api';
import { cleanPack } from '@btw/api/rules';

export type FixedCategory = 'Spirits' | 'Beer' | 'Wine' | 'RTD & other';
/** One of the four, or a category added by hand (V3-56: shown under its own name). */
export type Category = string;
export const CATEGORIES: FixedCategory[] = ['Spirits', 'Beer', 'Wine', 'RTD & other'];
/** The stored keys of the four (what the API keeps), and the words that mean them. */
export const CATEGORY_KEYS: Record<string, FixedCategory> = { spirits: 'Spirits', beer: 'Beer', wine: 'Wine', rtd: 'RTD & other' };
const CATEGORY_WORDS: Record<string, string> = { spirit: 'spirits', spirits: 'spirits', beer: 'beer', beers: 'beer', wine: 'wine', wines: 'wine', rtd: 'rtd', 'rtd & other': 'rtd', 'rtd and other': 'rtd', other: 'rtd', 'ready to drink': 'rtd' };
const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
/** Typed or pasted category text → what is stored: the key of one of the four ("Beer" → beer), or the text itself (at
 *  most 40 characters). Nothing → ''. */
export function categoryValue(text?: string | null): string {
  const t = squash(text ?? '');
  return CATEGORY_WORDS[t.toLowerCase()] ?? t.slice(0, 40);
}
/** A stored category → its name on screen ("rtd" → "RTD & other", "Cider" → "Cider"); null when there is none. */
export function categoryName(c?: string | null): Category | null {
  const t = squash(c ?? '');
  if (!t) return null;
  const k = CATEGORY_WORDS[t.toLowerCase()];
  return k ? CATEGORY_KEYS[k] : t;
}
/** The four first, in their order, then the others A to Z. */
export const byCategory = (a: Category, b: Category) => {
  const i = CATEGORIES.indexOf(a as FixedCategory), j = CATEGORIES.indexOf(b as FixedCategory);
  return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || a.localeCompare(b);
};

const BEER = /tusker|guinness|white ?cap|barozi|balozi|heineken|serengeti|bell lager|lager|pilsner/i;
const WINE = /claret|cellar cask|chamdor|overmeer|four cousins|4th street|nederburg|wine/i;
const RTD = /guarana|savanna|smirnoff ice|cider/i;

type Extra = Product & { category?: string; packConfirmed?: boolean; packToConfirm?: boolean; priceToConfirm?: boolean };

export function categoryOf(p: Product): Category {
  const c = categoryName((p as Extra).category);
  if (c) return c;
  const name = `${p.brand} ${p.pack}`;
  if (RTD.test(name)) return 'RTD & other';
  if (WINE.test(name)) return 'Wine';
  if (BEER.test(name)) return 'Beer';
  return 'Spirits';
}

/** The case size still has to be confirmed. V3-52 (MD-6): a record saved as confirmed is never "to confirm" because of an
 *  old pack text; the text is only a fallback for records without the flag. */
export const packToConfirm = (p: Product) => {
  const x = p as Extra;
  if (x.packToConfirm === true || x.packConfirmed === false) return true;
  if (x.packConfirmed === true) return false;
  return !p.pack || /confirm/i.test(p.pack);
};
export const priceToConfirm = (p: Product) => (p as Extra).priceToConfirm !== false; // the sheet has no prices yet
export const sourceCode = (p: Product) => lookup.supplier(p.supplierId)?.code ?? '-';
/** V3-57: never "to confirm"; a product without a known pack shows its brand only. */
export const productPack = (p: Product) => cleanPack(p.pack);
export const productLabel = (p: Product) => (productPack(p) ? `${p.brand} · ${productPack(p)}` : p.brand);

/** Group products as Source → Category → products (sorted by brand), for pickers and master data. */
export function groupProducts(list: Product[]) {
  const bySource = new Map<string, Map<Category, Product[]>>();
  for (const p of [...list].sort((a, b) => a.brand.localeCompare(b.brand) || a.pack.localeCompare(b.pack))) {
    const s = sourceCode(p);
    if (!bySource.has(s)) bySource.set(s, new Map());
    const cats = bySource.get(s)!;
    const c = categoryOf(p);
    if (!cats.has(c)) cats.set(c, []);
    cats.get(c)!.push(p);
  }
  return [...bySource.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([source, cats]) => ({
    source, categories: [...cats.keys()].sort(byCategory).map((c) => ({ category: c, products: cats.get(c)! })),
  }));
}

export const matches = (p: Product, q: string) => {
  if (!q.trim()) return true;
  const hay = `${p.brand} ${p.pack} ${p.sku} ${sourceCode(p)} ${categoryOf(p)}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((t) => hay.includes(t));
};
