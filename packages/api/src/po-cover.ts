// V3-62 (TS-2): the office words on an order's steps: what is paid, which trucks it covers, what the next truck needs.
// Kept apart from po-steps.ts so the phone entry stays small (the demo loads it when the steps are shown).
import { hasSteps, loadBlock, truckShares, why, type Base, type Money } from './po-steps';
import type { PurchaseOrder } from './types';

/** V3-62 (TS-2): for the office. Trucks not loaded yet taken in order: those the payments cover, and how much more the next needs. */
export function truckCover(m: Money, lines: { truckNo: number; qty: number; price?: number }[], trucks: { truckNo: number; loaded: boolean }[]) {
  const sh = truckShares(lines, m.proforma), can: number[] = [];
  let cum = trucks.reduce((a, t) => a + (t.loaded ? sh[t.truckNo] ?? 0 : 0), 0);
  for (const t of [...trucks].filter((x) => !x.loaded).sort((a, b) => a.truckNo - b.truckNo)) {
    cum = Math.min(m.proforma, cum + (sh[t.truckNo] ?? 0));
    if (m.advances >= cum - 0.005) can.push(t.truckNo);
    else return { can, next: { truckNo: t.truckNo, more: Math.round((cum - m.advances) * 100) / 100 } };
  }
  return { can, next: null };
}
/** V3-62 (TS-2): the office line on the order's steps, with amounts: "Paid USD 200,000.00 of USD 780,000.00 · truck 1 can load · truck 2 needs USD 180,000.00 more". */
export function coverLine(cur: string, m: Money, c: ReturnType<typeof truckCover>): string {
  const f = (n: number) => `${cur} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const list = (n: number[]) => (n.length === 1 ? `truck ${n[0]}` : `trucks ${n.slice(0, -1).join(', ')} and ${n.at(-1)}`);
  return [`Paid ${f(m.advances)} of ${f(m.proforma)}`, c.can.length ? `${list(c.can)} can load` : '', c.next ? `truck ${c.next.truckNo} needs ${f(c.next.more)} more` : ''].filter(Boolean).join(' · ');
}
/** V3-62: the steps card of an order: why the next truck may not load yet, and the paid line (null when there is nothing to say). */
export function stepsTrucks(base: Base & Pick<PurchaseOrder, 'currency'>, m: Money, lines: { truckNo: number; qty: number; price?: number }[], trucks: { truckNo: number; loaded: boolean }[]) {
  if (!hasSteps(base) || base.loadOverride || !trucks.some((t) => !t.loaded)) return { block: null, cover: null };
  if (!(m.proforma > 0)) return { block: loadBlock(base, m), cover: null };
  const c = truckCover(m, lines, trucks);
  return { block: c.next ? why(base, m, m.advances + c.next.more, `Truck ${c.next.truckNo}`) : null, cover: m.advances >= m.proforma - 0.005 ? null : coverLine(base.currency, m, c) };
}
