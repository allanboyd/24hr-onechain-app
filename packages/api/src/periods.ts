// Report periods (V3-69): split from reports.ts so the demo client can keep these at hand and load the report
// builders only with the first report. reports.ts re-exports both.
import { DAY } from './rules';
import type { PeriodPreset } from './reports';

const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;
export function quarterOf(ms: number) { const d = new Date(ms); return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`; }

/** Resolve a preset to an ISO range [from, to). Future presets start today. */
export function resolvePeriod(p: PeriodPreset, now: number): { from: string; to: string; label: string } {
  const d0 = dayStart(now), d = new Date(now);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), q = Math.floor(m / 3);
  const R = (f: number, to: number, label: string) => ({ from: new Date(f).toISOString(), to: new Date(to).toISOString(), label });
  switch (p) {
    case 'today': return R(d0, d0 + DAY, 'Today');
    case 'last-7': return R(d0 - 6 * DAY, d0 + DAY, 'Last 7 days');
    case 'last-30': return R(d0 - 29 * DAY, d0 + DAY, 'Last 30 days');
    case 'last-90': return R(d0 - 89 * DAY, d0 + DAY, 'Last 90 days');
    case 'this-month': return R(Date.UTC(y, m, 1), d0 + DAY, 'This month');
    case 'last-month': return R(Date.UTC(y, m - 1, 1), Date.UTC(y, m, 1), 'Last month');
    case 'this-quarter': return R(Date.UTC(y, q * 3, 1), d0 + DAY, 'This quarter');
    case 'last-quarter': return R(Date.UTC(y, q * 3 - 3, 1), Date.UTC(y, q * 3, 1), 'Last quarter');
    case 'ytd': return R(Date.UTC(y, 0, 1), d0 + DAY, 'Year to date');
    case 'last-12m': return R(Date.UTC(y - 1, m + 1, 1), d0 + DAY, 'Last 12 months');
    case 'next-30': return R(d0 + DAY, d0 + 31 * DAY, 'Next 30 days');
    case 'next-60': return R(d0 + DAY, d0 + 61 * DAY, 'Next 60 days');
    case 'next-90': return R(d0 + DAY, d0 + 91 * DAY, 'Next 90 days');
    case 'next-quarter': return R(Date.UTC(y, q * 3 + 3, 1), Date.UTC(y, q * 3 + 6, 1), 'Next quarter');
  }
}
