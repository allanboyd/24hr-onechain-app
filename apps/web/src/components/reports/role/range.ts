// V3-89: the period of the loader and driver reports (months of trips and loadings, so longer than the dashboards' 30 days).
export type RangeKey = '90' | '180' | '365' | 'ytd';
export const RANGES: [RangeKey, string][] = [['90', 'Last 90 days'], ['180', 'Last 6 months'], ['365', 'Last 12 months'], ['ytd', 'This year']];
const DAY = 864e5;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** `from` (first day) and `to` (the day after today), as the dashboards API takes them. */
export function rangeOf(k: RangeKey, now = Date.now()): { from: string; to: string } {
  const d = new Date(now); const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const from = k === 'ytd' ? Date.UTC(d.getUTCFullYear(), 0, 1) : k === '180' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5, 1) : k === '365' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11, 1) : today - 89 * DAY;
  return { from: ymd(from), to: ymd(today + DAY) };
}
