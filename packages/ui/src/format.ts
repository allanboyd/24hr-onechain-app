// Display formatting. Times shown in East Africa Time; dates as 17 Dec 2026 (§12 Localisation).
// Unknown values show "-" (house rule for empty cells; V3-49 UI-A6, was an em dash).
import { dateText, MONTHS as MON } from '@btw/api/months';
/** en-GB date text with "Sep", never "Sept" (V3-90 R-1): use for every date with a short month. */
export { dateText };
const TZ = 'Africa/Nairobi';
/** "17 Dec 2026" (docs/LANGUAGE.md, asked 17 Dec): day without a leading zero, 3-letter month, in `tz` (East Africa by default). */
export function dayMonYear(d: string | number | Date, tz = TZ): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: tz }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${Number(p.day)} ${MON[Number(p.month) - 1]} ${p.year}`;
}
export const fmtDate = (d?: string | number) => (d == null ? '-' : dayMonYear(d));
export const fmtShortDate = (d?: string | number) => (d == null ? '-' : dateText(d, { day: '2-digit', month: 'short', timeZone: TZ }));
export const fmtTime = (d?: string | number) => (d == null ? '-' : new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(d)));
export const fmtDateTime = (d?: string | number) => (d == null ? '-' : `${fmtShortDate(d)}, ${fmtTime(d)}`);
export const fmtNum = (n: number, dp = 0) => new Intl.NumberFormat('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }).format(n);
export const fmtMoney = (n: number, cur = 'USD') => `${cur} ${fmtNum(n, 2)}`;
/** Dollars with the minus in front: -$8,972, $1,250.50; "-" when unknown (V3-49, UI-A11: was "$-8,972"). */
export function fmtUsd(n: number | null | undefined, dp = 0) {
  if (n == null || !Number.isFinite(n)) return '-';
  const v = Number(n.toFixed(dp));
  return `${v < 0 ? '-' : ''}$${fmtNum(Math.abs(v), dp)}`;
}
export const fmtCompact = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
/** "5 min ago", "14 h ago", "3 days ago". */
export function ago(d?: string) {
  if (!d) return '-';
  const m = Math.round((Date.now() - Date.parse(d)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export const hoursLabel = (h: number) => (h >= 48 ? `${Math.round(h / 24)} d` : `${h} h`);
