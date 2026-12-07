// V3-46: stock cover bands and the low stock rule ("Low · 5 d"), kept small and without imports so the mock in the app
// entry chunk can use them; metrics.ts re-exports everything here.
/** Stock cover bands (days of cover = cases on hand ÷ cases sold per day over the last 30 days). */
export const COVER_DAYS = { atRisk: 7, low: 14, over: 60, noSaleDays: 30 };
export type StockRisk = 'out' | 'stock-out risk' | 'low' | 'ok' | 'overstock' | 'dead';
export function stockRisk(closing: number, perDay: number, daysSinceSale: number): StockRisk {
  const cover = perDay ? closing / perDay : null;
  return closing <= 0 ? 'out' : daysSinceSale >= COVER_DAYS.noSaleDays ? 'dead' : cover !== null && cover < COVER_DAYS.atRisk ? 'stock-out risk'
    : cover !== null && cover < COVER_DAYS.low ? 'low' : cover !== null && cover > COVER_DAYS.over ? 'overstock' : 'ok';
}

// =====================================================================================================================
// V3-46 (RC-3): low stock notices, on the same cover rule as the stock lists ("Low · N d")
// =====================================================================================================================
/** Out of stock, under 7 days (stock-out risk) or under 14 days of cover: what the stock lists show as Low. */
export const isLow = (k: StockRisk) => k === 'out' || k === 'stock-out risk' || k === 'low';
/** A stock drop (a sale, damage, a move out) that brings a product into Low: notify once. A product that was already Low
 *  is not notified again until it recovers (a receipt lifts it out of Low, the next drop notifies again). */
export function lowStockCrossed(before: { closing: number; perDay: number; daysSinceSale: number }, after: { closing: number; perDay: number; daysSinceSale: number }): boolean {
  return !isLow(stockRisk(before.closing, before.perDay, before.daysSinceSale)) && isLow(stockRisk(after.closing, after.perDay, after.daysSinceSale));
}
/** Days of cover shown with a Low warning ("Low · 5 d"); null without recent sales. */
export const coverDays = (closing: number, perDay: number) => (perDay > 0 ? Math.max(0, Math.round(closing / perDay)) : null);
/** V3-46 (RC-3): one stock row's level from cases held and cases sold in the last 30 days (a warehouse stock row): the
 *  same rule and the same days as the stock lists. `low` = show the warning (out of stock after selling, or under 14 d). */
export function stockLevel(held: number, sold30: number): { risk: StockRisk; low: boolean; cover: number | null } {
  const perDay = sold30 / 30;
  const risk = stockRisk(held, perDay, sold30 > 0 ? 0 : 999);
  return { risk, low: isLow(risk) && (held > 0 || sold30 > 0), cover: coverDays(held, perDay) };
}
/** "Low · 5 d", "Out" (the badge of a low row). */
export const lowLabel = (l: { risk: StockRisk; cover: number | null }) => (l.risk === 'out' ? 'Out' : l.cover === null ? 'Low' : `Low · ${l.cover} d`);
/** V3-46 (PL-2): the cases a Home lane shows for an order: in line = ordered; loading now = loaded of ordered; loaded = loaded. */
export function pipelineCases(lane: 'line' | 'now' | 'done', x: { cases: number; loaded?: number | null }): string {
  const f = (n: number) => Math.round(n).toLocaleString('en-US');
  if (lane === 'line' || x.loaded === null || x.loaded === undefined) return `${f(x.cases)} cases`;
  return lane === 'now' && x.loaded !== x.cases ? `${f(x.loaded)} of ${f(x.cases)} cases loaded` : `${f(x.loaded)} cases loaded`;
}
