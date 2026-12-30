// V3-47: rules checked when a record is written (the API and the in-browser demo), beside rules.ts and in their own module
// so the web entry stays inside its size budget (the demo loads this file only when it records something).
import { ackProblems, amount, fxFor } from './rules';
/** Why a truck loads below its minimum (QA-14). The planner is told. */
export const PART_LOAD_REASONS = ['Not enough stock at the supplier', 'Order is less than a full truck', 'Truck smaller than planned', 'Other'] as const;
export const partLoadReasonOk = (r: unknown): r is string => typeof r === 'string' && (PART_LOAD_REASONS as readonly string[]).includes(r);
const fmtN = (n: number) => n.toLocaleString('en-US');
import type { FxRate, ID } from './types';
const BUSY_LEG = (status: string) => status !== 'Acknowledged' && status !== 'Cancelled';

/** The receipt as sent (server and mock): a name, at least one counted line, each a product on this truck, whole cases,
 *  damaged not above received. The reasons are checked against money.ACK_REASONS where they are stored. */
export function ackInputError(onTruck: { productId: ID; loadedQty?: number }[], input: { receiverName?: unknown; at?: unknown; lines?: { productId: ID; received: number; damaged: number; reason?: string | null; remarks?: string | null }[] }, now = Date.now()): string | undefined {
  if (typeof input?.receiverName !== 'string' || !input.receiverName.trim()) return 'Enter the name of the person signing';
  if (!Array.isArray(input.lines) || !input.lines.length) return 'Count at least one line';
  const seen = new Set<ID>();
  for (const l of input.lines) {
    if (!l || typeof l !== 'object') return 'Each line needs a product and the cases counted';
    if (!onTruck.some((x) => x.productId === l.productId)) return `${l.productId} is not on this truck`;
    if (seen.has(l.productId)) return 'Count each product once'; // V3-47 (QA-4)
    seen.add(l.productId);
    if (![l.received, l.damaged].every((n) => Number.isInteger(n) && n >= 0) || l.damaged > l.received) return 'Received and damaged must be whole numbers ≥ 0, and damaged cannot exceed received';
  }
  // V3-47 (QA-2, QA-5): the form's own rule, now on the server too: not more than loaded; a reason on each short or damaged line
  const expected = (pid: ID) => onTruck.find((x) => x.productId === pid)?.loadedQty;
  if (onTruck.every((x) => x.loadedQty !== undefined)) {
    const p = ackProblems(input.lines.map((l) => ({ ...l, expected: expected(l.productId)! })));
    if (p.length) return p[0];
  }
  return eventDateError(input.at, now, 'receipt date'); // V3-47 (QA-6)
}
/** V3-47 (QA-3): a product on the truck that the receipt leaves out is short: 0 received, flagged for the planner. */
export function withMissingLines<L extends { productId: ID; received: number; damaged: number; reason?: string; remarks?: string }>(onTruck: { productId: ID }[], lines: L[]): (L | { productId: ID; received: number; damaged: number; reason: string; remarks: string })[] {
  const missing = onTruck.filter((x) => !lines.some((l) => l.productId === x.productId));
  return [...lines, ...missing.map((x) => ({ productId: x.productId, received: 0, damaged: 0, reason: 'Other', remarks: NOT_COUNTED }))];
}
/** V3-47 (QA-6): a date sent with a receipt or loading: a real date, not in the future (5 minutes for clocks). Empty = now. */
export function eventDateError(at: unknown, now = Date.now(), what = 'date'): string | undefined {
  if (at === undefined || at === null || at === '') return;
  if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return `The ${what} is not a valid date`;
  if (Date.parse(at) > now + 5 * 60_000) return `The ${what} cannot be in the future`;
}

// ---- V3-47: sales money (QA-11, QA-12) ----------------------------------------------------------------------------------
/** A sale's currency: USD, or a currency with an approved rate for the sale's month (or earlier). */
export function saleCurrencyError(currency: unknown, rates: FxRate[], at: string | number): string | undefined {
  if (currency === undefined || currency === null || currency === 'USD') return;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return 'Pick the currency from the list';
  try { fxFor(rates, currency, at); } catch { return `No approved exchange rate for ${currency}. A director adds it under Settings, Exchange rates`; }
}
/** Paid when the sale is made: not more than the sale total. */
export function salePaidError(lines: { qty: number; price: number }[], paid: unknown): string | undefined {
  const total = lines.reduce((a, l) => a + amount(Number(l.qty), Number(l.price)), 0);
  if (paid !== undefined && paid !== null && Number(paid) > total + 0.005) return `Paid is more than the sale total of ${total.toFixed(2)}`;
}
/** V3-47 (QA-9): a truck still carrying goods (a leg not received) is not loaded, re-exported or sent on. */
export function onTripError(truck: { id: ID; reg: string }, legs: { truckId: ID; status: string }[]): string | undefined {
  if (legs.some((l) => l.truckId === truck.id && BUSY_LEG(l.status))) return `${truck.reg} is on a trip. It can load again once its goods are received`;
}
/** A busy truck as every company sees it (V3-47, UI-A1 / FA-2): no refs or goods of another company, only where it is. */
export interface BusyTruck { truckId: ID; why: 'queued' | 'trip'; place: string; /** V3-93: the loading point (supplier or warehouse) of its queue */ at?: ID }


export const NOT_COUNTED = 'Not on the receipt';
/** The planner's notice for a receipt with a difference: only the lines that differ. */
export function discrepancyText(lines: { productId: ID; expected: number; received: number; damaged: number; remarks?: string }[], name: (productId: ID) => string): string {
  return lines.filter((l) => l.received !== l.expected || l.damaged > 0).map((l) => l.remarks === NOT_COUNTED && l.received === 0
    ? `${name(l.productId)} not counted (${fmtN(l.expected)} cases)`
    : `${name(l.productId)} ${fmtN(l.expected - l.received + l.damaged)} cases short or damaged`).join(', ');
}

/** V3-47 (QA-6, QA-9, QA-14): what stops a loading before the quantities are checked (server order: driver, truck, time, reason). */
export function loadingInputError(input: { driverId?: unknown; loadedAt?: unknown; partLoadReason?: unknown }, truck: { id: ID; reg: string; active?: boolean; providerId: ID },
  ctx: { drivers: { id: ID }[]; providers: { id: ID; active?: boolean }[]; legs: { truckId: ID; status: string }[] }, now = Date.now()): { error: string; status: 409 | 422 } | undefined {
  if (!input.driverId || !ctx.drivers.some((d) => d.id === input.driverId)) return { error: 'Pick the driver from the list', status: 422 };
  if (truck.active === false || ctx.providers.find((p) => p.id === truck.providerId)?.active === false) return { error: `${truck.reg} is deactivated. Reactivate it in master data first`, status: 409 };
  const trip = onTripError(truck, ctx.legs); if (trip) return { error: trip, status: 409 };
  const date = eventDateError(input.loadedAt, now, 'loading time'); if (date) return { error: date, status: 422 };
  if (input.partLoadReason && !partLoadReasonOk(input.partLoadReason)) return { error: `Pick why it loads less: ${PART_LOAD_REASONS.join(', ')}`, status: 422 };
}
/** The planner's "Part load" notice: a truck loaded below its minimum with nothing left behind. */
export const partLoadText = (poRef: string, truckNo: number, reg: string, loaded: number, min: number, reason: string) =>
  `${poRef}: truck ${truckNo} (${reg}) loaded ${fmtN(loaded)} cases, below its ${fmtN(min)}-case minimum: ${reason}`;
