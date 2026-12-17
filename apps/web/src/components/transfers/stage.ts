// V3-75: the words and steps of a goods transfer, shared by the list and the detail page.
import type { ReexportOrder } from '@btw/api';
type S = ReexportOrder['status'];
export const STAGE_LABEL: Record<S, string> = { Open: 'To load', Loaded: 'Loaded', 'In transit': 'On the road', Delivered: 'Received', Cancelled: 'Cancelled' };
export const STAGE_TONE: Record<S, string> = { Open: 'none', Loaded: 'warn', 'In transit': 'warn', Delivered: 'good', Cancelled: 'none' };
/** steps done: raised 1, loaded 2, on the road 3, received 4 (cancelled 0) */
export const STAGE_STEP: Record<S, number> = { Open: 1, Loaded: 2, 'In transit': 3, Delivered: 4, Cancelled: 0 };
export type TabKey = 'all' | 'open' | 'road' | 'received' | 'price' | 'cancelled';
export const TAB_LABEL: Record<TabKey, string> = { all: 'All', open: 'To load', road: 'On the road', received: 'Received', price: 'Prices to set', cancelled: 'Cancelled' };
export function inTab(o: ReexportOrder, k: TabKey): boolean {
  if (k === 'all') return true;
  if (k === 'open') return o.status === 'Open';
  if (k === 'road') return o.status === 'Loaded' || o.status === 'In transit';
  if (k === 'received') return o.status === 'Delivered';
  if (k === 'price') return o.status === 'Delivered' && (o.toPrice ?? 0) > 0;
  return o.status === 'Cancelled';
}
