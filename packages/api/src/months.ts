// V3-90 (R-1): one way to write a date with a short month. en-GB Intl writes September as "Sept" (ICU 72 on); every
// screen, chart, report and export reads "Sep", like the other 3-letter months.
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const cache = new Map<string, Intl.DateTimeFormat>();
/** en-GB date text with the given parts, "Sep" for September: `dateText(at, { month: 'short', year: '2-digit' })` → "Sep 26". */
export function dateText(d: string | number | Date, opts: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) { f = new Intl.DateTimeFormat('en-GB', opts); cache.set(key, f); }
  return f.format(new Date(d)).replace(/\bSept\b/g, 'Sep');
}
