// FA-10: saves that the phone cannot queue yet (payments, expenses, goods transfers, stock changes) say plainly that
// nothing was saved when there is no signal, instead of the browser's "Failed to fetch". Sales go through the outbox.
import { outbox } from '@btw/api/outbox';

export const NO_SIGNAL = 'No signal, nothing was saved. Try again when you have signal.';
export const offline = () => outbox.forcedOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
/** The message for a failed save: "no signal" for a network failure, else the server's reason. */
export const failText = (e: unknown) => (offline() || e instanceof TypeError ? NO_SIGNAL : (e as Error)?.message || 'Could not save. Try again.');
