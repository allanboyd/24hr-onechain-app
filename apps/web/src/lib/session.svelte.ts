// Web session on top of @btw/api: restore (validates the stored token and loads the reference cache),
// sign-in, sign-out, and expiry (the client reports a refresh it couldn't make via auth.onExpired).
import { tick } from 'svelte';
import { auth, configure, ready } from '@btw/api';
import type { User } from '@btw/api';
import { describe } from './errors';

configure({ channel: 'web' });
export const session = $state<{ user: User | null; notice: string; ready: boolean }>({ user: null, notice: '', ready: false });

auth.onExpired(() => expire());

export async function restore() {
  try { await ready(); session.user = auth.me(); }
  catch (e) { if (describe(e).kind !== 'auth') console.warn('session restore failed', e); }
  session.ready = true;
}

export async function signIn(username: string, password: string) {
  // The API matches `username` against username, id or phone; `phone` is only for the field app's PIN sign-in.
  const id = username.trim();
  const name = /^\+?\d[\d\s]{6,}$/.test(id) ? id.replace(/\s/g, '') : id;
  // V3-69: drivers have a PIN, not a password. A 4 to 6 digit secret that is not the password is tried as the PIN.
  const u = await auth.signIn({ username: name, password }).catch((e) => {
    if (!/^\d{4,6}$/.test(password) || (e as { status?: number })?.status !== 401) throw e;
    return auth.signIn({ username: name, pin: password });
  });
  if (!u) throw Object.assign(new Error('Wrong username or password.'), { status: 401 });
  session.notice = '';
  session.user = u;
  return u;
}

/** V3-27 test mode: sign in as this account (the server checks that test mode is on, and its key). */
export async function testSignIn(user: string, key?: string) {
  const u = await auth.testLogin.signIn(user, key);
  session.notice = '';
  session.user = u;
  return u;
}

export async function signOut(notice = '') {
  // Unmount the screens first (tick) so nothing refetches while the token is being revoked.
  session.user = null;
  session.notice = notice;
  location.hash = '/';
  await tick();
  // The client awaits the revoke and mints a fresh device id on the next web sign-in, so no local cleanup is needed.
  await Promise.resolve(auth.logout()).catch(() => { /* offline: the server session expires on its own */ });
}

/** A request came back 401 and the token couldn't be refreshed. */
export function expire() {
  if (!session.user) return;
  signOut('Your session expired. Sign in again to continue.');
}
