// SEC-3 sign-in limits. A 4-digit PIN has 10,000 combinations, so guessing must be slow, but a stranger who knows a
// phone number must not be able to keep its owner (a director) locked out. Three layers, in memory per API process
// (move to Postgres or Redis when running more than one instance):
//  1. Per address: at most `perMinute` sign-in tries a minute, and `ipFails` wrong ones in 15 min, from one address.
//  2. Per account and address: 5 wrong tries in 15 min lock that account for 15 min from that address only.
//  3. Per account, from every address: 10 wrong tries in 15 min start a short pause (1 min, then 2, 4, … up to 15 min),
//     so guessing from many addresses stays slow while the owner waits a minute at most after the first round.
export interface LoginLimitOptions { perMinute: number; ipFails: number; exempt: string[] }

const MIN = 60_000, WINDOW = 15 * MIN;
const PAIR_FAILS = 5, PAIR_LOCK = 15 * MIN;
const ACCOUNT_FAILS = 10, PAUSE_FIRST = MIN, PAUSE_MAX = 15 * MIN, PAUSE_RESET = 60 * MIN;

type Hits = { at: number[]; until: number };
type Pause = { fails: number[]; until: number; next: number; last: number };

export class LoginLimits {
  private ipTries = new Map<string, number[]>();
  private ipFails = new Map<string, Hits>();
  private pairs = new Map<string, Hits>();
  private accounts = new Map<string, Pause>();
  constructor(private o: LoginLimitOptions, private now: () => number = Date.now) {}

  private exempt(ip: string) { return this.o.exempt.includes(ip); }
  private sweep() {
    if (this.ipTries.size + this.pairs.size + this.accounts.size + this.ipFails.size < 10_000) return;
    const t = this.now();
    for (const [k, v] of this.ipTries) if (!v.some((x) => t - x < MIN)) this.ipTries.delete(k);
    for (const m of [this.ipFails, this.pairs]) for (const [k, v] of m) if (v.until < t && !v.at.some((x) => t - x < WINDOW)) m.delete(k);
    for (const [k, v] of this.accounts) if (v.until < t && t - v.last > PAUSE_RESET) this.accounts.delete(k);
  }

  /** Before checking the secret. Returns the reason to refuse (with seconds to wait), or null. Counts the try. */
  check(account: string, ip: string): { message: string; retryAfter: number } | null {
    const t = this.now();
    this.sweep();
    const wait = (until: number) => Math.max(1, Math.ceil((until - t) / 1000));
    if (!this.exempt(ip)) {
      const tries = (this.ipTries.get(ip) ?? []).filter((x) => t - x < MIN);
      if (tries.length >= this.o.perMinute) return { message: 'Too many sign-in tries from this network. Wait a minute and try again.', retryAfter: wait(tries[0] + MIN) };
      tries.push(t); this.ipTries.set(ip, tries);
      const f = this.ipFails.get(ip);
      if (f && f.until > t) return { message: 'Too many wrong sign-ins from this network. Try again later.', retryAfter: wait(f.until) };
    }
    const pair = this.pairs.get(`${account}|${ip}`);
    if (pair && pair.until > t) return { message: `Too many wrong attempts. Try again in ${Math.ceil((pair.until - t) / MIN)} min or ask an administrator to reset your PIN.`, retryAfter: wait(pair.until) };
    const acc = this.accounts.get(account);
    if (acc && acc.until > t) return { message: `Too many wrong attempts on this account. Try again in ${Math.ceil((acc.until - t) / MIN)} min.`, retryAfter: wait(acc.until) };
    return null;
  }

  /** A wrong secret (or an unknown account). */
  failed(account: string, ip: string) {
    const t = this.now();
    if (!this.exempt(ip)) {
      const f = this.ipFails.get(ip) ?? { at: [], until: 0 };
      f.at = f.at.filter((x) => t - x < WINDOW).concat(t);
      if (f.at.length >= this.o.ipFails) { f.until = t + WINDOW; f.at = []; }
      this.ipFails.set(ip, f);
    }
    const key = `${account}|${ip}`;
    const p = this.pairs.get(key) ?? { at: [], until: 0 };
    p.at = p.at.filter((x) => t - x < WINDOW).concat(t);
    if (p.at.length >= PAIR_FAILS) { p.until = t + PAIR_LOCK; p.at = []; }
    this.pairs.set(key, p);
    const a = this.accounts.get(account) ?? { fails: [], until: 0, next: PAUSE_FIRST, last: 0 };
    if (t - a.last > PAUSE_RESET) a.next = PAUSE_FIRST;
    a.fails = a.fails.filter((x) => t - x < WINDOW).concat(t);
    if (a.fails.length >= ACCOUNT_FAILS) { a.until = t + a.next; a.last = t; a.next = Math.min(a.next * 2, PAUSE_MAX); a.fails = []; }
    this.accounts.set(account, a);
  }

  /** The right secret: this account starts clean (from this address and everywhere). */
  succeeded(account: string, ip: string) {
    this.pairs.delete(`${account}|${ip}`);
    this.accounts.delete(account);
  }

  /** Admin PIN reset and tests: clear every lock on an account. */
  clear(account: string) {
    for (const k of this.pairs.keys()) if (k.startsWith(`${account}|`)) this.pairs.delete(k);
    this.accounts.delete(account);
  }
}
