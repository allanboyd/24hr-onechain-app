// V3-27 test mode: one-tap sign-in instead of the sign-in form, switched on by the server's environment only.
//   TEST_LOGIN=1          on. Enough for local work.
//   With NODE_ENV=production also needed, or it stays off:
//   TEST_LOGIN_KEY        16 characters or more; asked once on each testing device
//   TEST_LOGIN_UNTIL      when it ends by itself, with a time zone (2026-11-29T22:00+03:00), at most 7 days ahead
// Whoever has the key can act as anyone, directors included. Pure, so the rules are tested without a server.
import { timingSafeEqual } from 'node:crypto';

export interface TestLoginEnv { NODE_ENV?: string; TEST_LOGIN?: string; TEST_LOGIN_KEY?: string; TEST_LOGIN_UNTIL?: string }
export interface TestLoginState { on: boolean; needsKey: boolean; until: string | null; /** why it is off although asked for */ reason?: string }
export const MAX_DAYS = 7, MIN_KEY = 16;
/** Sessions made by test mode: the device id says so, so they end with it. */
export const TEST_DEVICE = 'test-';
export const isTestDevice = (id?: string | null) => !!id?.startsWith(TEST_DEVICE);

export function testLoginState(env: TestLoginEnv, now = Date.now()): TestLoginState {
  const off = (reason?: string): TestLoginState => ({ on: false, needsKey: false, until: null, reason });
  if (!/^(1|true|on)$/i.test((env.TEST_LOGIN ?? '').trim())) return off();
  // anything but a named non-production environment counts as production
  const local = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  const key = (env.TEST_LOGIN_KEY ?? '').trim(), raw = (env.TEST_LOGIN_UNTIL ?? '').trim();
  if (key && key.length < MIN_KEY) return off(`TEST_LOGIN_KEY needs ${MIN_KEY} characters or more`);
  if (!local && !key) return off('TEST_LOGIN_KEY is needed in production');
  if (!local && !raw) return off('TEST_LOGIN_UNTIL is needed in production');
  if (raw) {
    const t = /(Z|[+-]\d\d:?\d\d)$/.test(raw) ? Date.parse(raw) : NaN;
    if (Number.isNaN(t)) return off('TEST_LOGIN_UNTIL must be a date and time with a time zone, e.g. 2026-11-29T22:00+03:00');
    if (t <= now) return off('TEST_LOGIN_UNTIL has passed');
    if (!local && t - now > MAX_DAYS * 864e5) return off(`TEST_LOGIN_UNTIL is more than ${MAX_DAYS} days ahead`);
    return { on: true, needsKey: !!key, until: new Date(t).toISOString() };
  }
  return { on: true, needsKey: !!key, until: null };
}
export function testKeyOk(env: TestLoginEnv, given: unknown): boolean {
  const key = (env.TEST_LOGIN_KEY ?? '').trim();
  if (!key) return true;
  if (typeof given !== 'string') return false;
  const a = Buffer.from(key), b = Buffer.from(given.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}
