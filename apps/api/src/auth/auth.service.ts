import { secretError } from '@btw/api/rules';
import { featuresFor } from '@btw/api/rules';
import type { Role } from '@btw/api/types';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { db, schema as t } from '../db/client';
import { fail } from '../common/errors';
import { iso, uid } from '../common/ids';
import type { Principal } from './principal';
import { accessOf } from './entity-scope';
import { config } from '../config/config';
import { isTestDevice, TEST_DEVICE, testKeyOk, testLoginState } from './test-login';

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 30 * 864e5;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

// Brute-force guard (a 4-digit PIN has 10,000 combinations): 5 failures within 15 min lock that account for 15 min.
// In-memory per API process — move to Postgres/Redis when running more than one instance.
const MAX_FAILS = 5, WINDOW_MS = 15 * 60_000, LOCK_MS = 15 * 60_000;
const attempts = new Map<string, { fails: number[]; lockedUntil: number }>();
function assertNotLocked(key: string) {
  const a = attempts.get(key);
  if (a && a.lockedUntil > Date.now()) fail(`Too many wrong attempts. Try again in ${Math.ceil((a.lockedUntil - Date.now()) / 60_000)} min or ask an administrator to reset your PIN.`, 429, 'too-many-attempts');
}
function recordFailure(key: string) {
  const now = Date.now();
  const a = attempts.get(key) ?? { fails: [], lockedUntil: 0 };
  a.fails = a.fails.filter((t) => now - t < WINDOW_MS).concat(now);
  if (a.fails.length >= MAX_FAILS) { a.lockedUntil = now + LOCK_MS; a.fails = []; }
  attempts.set(key, a);
}
/** Test hook and admin PIN reset: clear a lockout. */
export const clearLoginLock = (key: string) => attempts.delete(key);

export type LoginInput = { username?: string; password?: string; phone?: string; pin?: string; deviceId?: string; platform?: string; appVersion?: string };

@Injectable()
export class AuthService {
  constructor(private jwt: JwtService) {}

  async toUser(u: typeof t.users.$inferSelect) {
    return { id: u.id, name: u.name, phone: u.phone, roles: u.roles, entityIds: u.entityIds, loadingPointIds: u.loadingPointIds, warehouseIds: u.warehouseIds, pairs: u.pairs ?? [], routeIds: u.routeIds ?? [], username: u.username, driverId: u.driverId, features: featuresFor(u.roles as Role[]), ...(await accessOf(u)) };
  }

  async login(input: LoginInput) {
    let u: typeof t.users.$inferSelect | undefined;
    if (typeof input !== 'object' || Array.isArray(input)) fail('Send {username, password} or {phone, pin}', 400, 'bad-request');
    const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
    const pin = str(input.pin), password = str(input.password), phone = str(input.phone), username = str(input.username);
    if ((phone || username) && pin) {
      const who = (phone ?? username ?? '').trim().toLowerCase();
      [u] = await db.select().from(t.users).where(or(eq(t.users.phone, normalizePhone(who)), eq(t.users.username, who), eq(t.users.id, who)));
      const key = `u:${u?.id ?? normalizePhone(who)}`;
      assertNotLocked(key);
      if (!u?.pinHash || !(await bcrypt.compare(pin, u.pinHash))) { recordFailure(key); fail('Wrong phone number or PIN', 401, 'unauthorized'); }
      attempts.delete(key);
    } else if (username && password) {
      const name = username.trim().toLowerCase();
      [u] = await db.select().from(t.users).where(or(eq(t.users.username, name), eq(t.users.id, name), eq(t.users.phone, normalizePhone(name))));
      const key = `u:${u?.id ?? name}`;
      assertNotLocked(key);
      if (!u?.passwordHash || !(await bcrypt.compare(password, u.passwordHash))) { recordFailure(key); fail('Wrong username or password', 401, 'unauthorized'); }
      attempts.delete(key);
    } else fail('Send {username, password} or {phone, pin}', 400, 'bad-request');
    if (!u!.active) fail('This account is disabled', 403, 'forbidden');
    await db.update(t.users).set({ lastLoginAt: iso() }).where(eq(t.users.id, u!.id)); // docs/12 A-08
    const deviceId = input.deviceId || uid('dev');
    await db.insert(t.devices).values({ id: deviceId, userId: u!.id, platform: input.platform ?? (input.pin ? 'app' : 'web'), appVersion: input.appVersion ?? null })
      .onConflictDoUpdate({ target: t.devices.id, set: { userId: u!.id, revokedAt: null, lastSeenAt: iso(), appVersion: input.appVersion ?? null } });
    return this.issue(u!, deviceId);
  }

  // ---- V3-27 test mode (test-login.ts): off unless the server's environment says otherwise --------------------------
  testStatus() { const { on, needsKey, until } = testLoginState(config); return { on, needsKey, until }; }
  private assertTest(key: unknown) {
    if (!testLoginState(config).on) fail('Not available', 404, 'not-found');
    if (!testKeyOk(config, key)) fail('Wrong test key', 403, 'test-key');
  }
  async testAccounts(key: unknown) {
    this.assertTest(key);
    const rows = await db.select().from(t.users).where(eq(t.users.active, true));
    return rows.map((u) => ({ id: u.id, name: u.name, username: u.username, roles: u.roles, entityIds: u.entityIds })).sort((a, b) => a.name.localeCompare(b.name));
  }
  /** Signs in as this account without its password. The session is marked by its device id and ends with test mode. */
  async testLogin(input: { key?: unknown; user?: unknown }) {
    this.assertTest(input?.key);
    const who = typeof input?.user === 'string' ? input.user.trim().toLowerCase() : '';
    const [u] = who ? await db.select().from(t.users).where(or(eq(t.users.id, who), eq(t.users.username, who))) : [];
    if (!u) fail('No such account', 404, 'not-found');
    if (!u!.active) fail('This account is disabled', 403, 'forbidden');
    const deviceId = `${TEST_DEVICE}${uid('dev')}`;
    await db.insert(t.devices).values({ id: deviceId, userId: u!.id, platform: 'test' });
    await db.insert(t.auditLog).values({ userId: u!.id, channel: 'web', method: 'POST', path: '/v1/auth/test-login', status: 200, feature: 'auth', recordType: 'user', recordId: u!.id, summary: `Test mode: signed in as ${u!.name} without a password` });
    return this.issue(u!, deviceId);
  }

  private async issue(u: typeof t.users.$inferSelect, deviceId: string) {
    // `sid` ties the access token to its refresh token, so logout ends exactly this session (and older ones on
    // the device) — never a newer sign-in on the same device id that raced ahead of a slow logout request.
    const sid = uid('rt');
    const accessToken = await this.jwt.signAsync({ sub: u.id, tv: u.tokenVersion, dev: deviceId, sid }, { expiresIn: ACCESS_TTL_S });
    const refreshToken = randomBytes(32).toString('base64url');
    await db.insert(t.refreshTokens).values({ id: sid, userId: u.id, deviceId, tokenHash: hash(refreshToken), expiresAt: iso(Date.now() + REFRESH_TTL_MS) });
    return { accessToken, refreshToken, expiresIn: ACCESS_TTL_S, deviceId, user: await this.toUser(u), ...(isTestDevice(deviceId) ? { test: true } : {}) };
  }

  /** Rotating refresh: the old token is revoked; reuse of a revoked token revokes the whole device session. */
  async refresh(refreshToken: string) {
    const [rt] = await db.select().from(t.refreshTokens).where(eq(t.refreshTokens.tokenHash, hash(refreshToken ?? '')));
    if (!rt) fail('Session expired, sign in again', 401, 'unauthorized');
    if (rt!.revokedAt) {
      await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(and(eq(t.refreshTokens.deviceId, rt!.deviceId ?? ''), isNull(t.refreshTokens.revokedAt)));
      fail('Session expired, sign in again', 401, 'unauthorized');
    }
    if (Date.parse(rt!.expiresAt) < Date.now()) fail('Session expired, sign in again', 401, 'unauthorized');
    const [dev] = rt!.deviceId ? await db.select().from(t.devices).where(eq(t.devices.id, rt!.deviceId)) : [];
    if (dev?.revokedAt) fail('This device was signed out remotely', 401, 'device-revoked');
    if (isTestDevice(rt!.deviceId) && !testLoginState(config).on) {
      await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(and(eq(t.refreshTokens.deviceId, rt!.deviceId!), isNull(t.refreshTokens.revokedAt)));
      fail('Test mode has ended. Sign in with your password.', 401, 'unauthorized');
    }
    const [u] = await db.select().from(t.users).where(eq(t.users.id, rt!.userId));
    if (!u?.active) fail('This account is disabled', 403, 'forbidden');
    await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(eq(t.refreshTokens.id, rt!.id));
    return this.issue(u!, rt!.deviceId ?? uid('dev'));
  }

  async logout(p: Principal) {
    if (p.sessionId) {
      const [cur] = await db.select().from(t.refreshTokens).where(eq(t.refreshTokens.id, p.sessionId));
      if (cur) {
        await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(and(
          isNull(t.refreshTokens.revokedAt), eq(t.refreshTokens.userId, p.id),
          cur.deviceId ? and(eq(t.refreshTokens.deviceId, cur.deviceId), lte(t.refreshTokens.createdAt, cur.createdAt)) : eq(t.refreshTokens.id, cur.id),
        ));
        return;
      }
    }
    if (p.deviceId) await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(and(eq(t.refreshTokens.deviceId, p.deviceId), isNull(t.refreshTokens.revokedAt)));
  }

  /** New PIN/password, or role/scope change: end every session of that user. */
  async endAllSessions(userId: string) {
    await db.update(t.users).set({ tokenVersion: sql`${t.users.tokenVersion} + 1` }).where(eq(t.users.id, userId));
    await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(and(eq(t.refreshTokens.userId, userId), isNull(t.refreshTokens.revokedAt)));
  }

  /** V3-14: a person changes their own password or PIN. The current one is checked; every other session ends and this
   *  device gets a fresh session, so the person stays signed in here. */
  async changeOwnSecret(p: Principal, input: { current?: string; password?: string; pin?: string }) {
    const [u] = await db.select().from(t.users).where(eq(t.users.id, p.id));
    if (!u) fail('Account not found', 404, 'not-found');
    const err = secretError(input ?? {});
    if (err) fail(err, 422);
    const hashOf = input.pin !== undefined ? u!.pinHash : u!.passwordHash;
    if (!hashOf || !(await bcrypt.compare(String(input.current ?? ''), hashOf))) fail(input.pin !== undefined ? 'Your current PIN is not right' : 'Your current password is not right', 422);
    const set: Partial<typeof t.users.$inferInsert> = input.pin !== undefined ? { pinHash: await bcrypt.hash(String(input.pin), 10) } : { passwordHash: await bcrypt.hash(String(input.password), 10) };
    await db.update(t.users).set(set).where(eq(t.users.id, p.id));
    await this.endAllSessions(p.id);
    const [fresh] = await db.select().from(t.users).where(eq(t.users.id, p.id));
    return this.issue(fresh!, p.deviceId ?? uid('dev'));
  }

  /** MA-08 remote logout of a lost device: revokes its refresh tokens and blocks its access tokens. */
  async revokeDevice(deviceId: string) {
    await db.update(t.devices).set({ revokedAt: iso() }).where(eq(t.devices.id, deviceId));
    await db.update(t.refreshTokens).set({ revokedAt: iso() }).where(and(eq(t.refreshTokens.deviceId, deviceId), isNull(t.refreshTokens.revokedAt)));
  }
}

export function normalizePhone(p: string) {
  const d = p.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d;
  if (/^0\d{9}$/.test(d)) return '+254' + d.slice(1); // local Kenyan format 07xx…
  return d.length > 9 ? '+' + d : d;
}
