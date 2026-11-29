// V3-34: period plans as a year line per company. A company's plans never overlap, so each is one bar; a month is open
// when it is this month or later and no plan touches it (past months cannot be planned any more).
import type { ID, PeriodPlan } from './types';

export interface PlanBar { plan: PeriodPlan; /** in months from the start of the year, 0 to 12 */ left: number; width: number; state: 'past' | 'now' | 'next'; fromBefore: boolean; toAfter: boolean }
export interface PlanRow { entityId: ID; bars: PlanBar[]; /** month numbers 0 to 11 that can still be planned */ open: number[]; /** past months without a plan */ missed: number[] }
const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const at = (day: string, year: number, end: boolean) => {
  const y = +day.slice(0, 4), m = +day.slice(5, 7) - 1, d = +day.slice(8, 10);
  return Math.max(0, Math.min(12, (y - year) * 12 + m + (end ? d : d - 1) / daysIn(y, m)));
};
export function planYear(plans: PeriodPlan[], entityIds: ID[], year: number, today: string): PlanRow[] {
  const first = `${year}-01-01`, last = `${year}-12-31`;
  return entityIds.map((entityId) => {
    const mine = plans.filter((p) => p.entityId === entityId && p.status === 'Active' && p.from <= last && p.to >= first).sort((a, b) => (a.from < b.from ? -1 : 1));
    const bars = mine.map((plan): PlanBar => {
      const left = at(plan.from, year, false);
      return { plan, left, width: at(plan.to, year, true) - left, state: plan.to.slice(0, 10) < today ? 'past' : plan.from.slice(0, 10) > today ? 'next' : 'now', fromBefore: plan.from < first, toAfter: plan.to > last };
    });
    const open: number[] = [], missed: number[] = [];
    for (let m = 0; m < 12; m++) {
      const ym = `${year}-${pad(m + 1)}`;
      if (mine.some((p) => p.from.slice(0, 7) <= ym && p.to.slice(0, 7) >= ym)) continue;
      (ym >= today.slice(0, 7) ? open : missed).push(m);
    }
    return { entityId, bars, open, missed };
  });
}
/** Companies with the same open months together: what to plan next. */
export function openGroups(rows: PlanRow[]): { entityIds: ID[]; months: number[] }[] {
  const out = new Map<string, { entityIds: ID[]; months: number[] }>();
  for (const r of rows) { if (!r.open.length) continue; const k = r.open.join(), g = out.get(k) ?? { entityIds: [], months: r.open }; g.entityIds.push(r.entityId); out.set(k, g); }
  return [...out.values()];
}
/** 'November', 'November and December', 'January to March and June'. */
export function monthWords(months: number[], names: string[]): string {
  const runs: number[][] = [];
  for (const m of months) { const l = runs.at(-1); if (l && l.at(-1) === m - 1) l.push(m); else runs.push([m]); }
  return listWords(runs.flatMap((r) => (r.length > 2 ? [`${names[r[0]]} to ${names[r.at(-1)!]}`] : r.map((m) => names[m]))));
}
export const listWords = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
