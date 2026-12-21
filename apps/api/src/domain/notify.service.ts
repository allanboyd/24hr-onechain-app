import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, arrayOverlaps, eq, isNotNull, isNull, inArray } from 'drizzle-orm';
import { db, schema as t, type Tx } from '../db/client';
import { uid, iso } from '../common/ids';
import { MAIL, PUSH, SMS, type MailPort, type PushPort, type SmsPort } from '../integrations/ports';
import { entityAccess, moneyRecipients, withTruckPlanner } from '@btw/api/rules';
import type { Role } from '@btw/api/types';

/** NT-01: in-app row for the roles, then best-effort delivery (push to their devices, email to office roles). */
@Injectable()
export class NotifyService {
  private log = new Logger('Notify');
  constructor(@Inject(PUSH) private push: PushPort, @Inject(MAIL) private mail: MailPort, @Inject(SMS) private sms: SmsPort) {}

  /** `entityId`: the company the event belongs to — only users of that company see and receive it. */
  async notify(q: typeof db | Tx, title: string, body: string, link: string | undefined, forRoles0: Role[], opts: { email?: boolean; entityId?: string | null } = {}) {
    const id = uid('n');
    const forRoles = withTruckPlanner(forRoles0); // fleet follow-up news also reaches truck planners
    await q.insert(t.notifications).values({ id, at: iso(), title, body, link: link ?? null, forRoles, entityId: opts.entityId ?? null });
    setImmediate(() => this.deliver(title, body, link, forRoles, opts.email ?? false, opts.entityId ?? null).catch((e) => this.log.warn(`delivery failed: ${e?.message ?? e}`)));
    return id;
  }

  private async deliver(title: string, body: string, link: string | undefined, forRoles: Role[], email: boolean, entityId: string | null) {
    const roles = [...new Set<Role>([...forRoles, 'director'])];
    const all = (await db.select({ id: t.entities.id }).from(t.entities)).map((e) => e.id);
    const users = (await db.select().from(t.users).where(arrayOverlaps(t.users.roles, roles)))
      .filter((u) => !entityId || entityAccess({ roles: u.roles as Role[], entityIds: u.entityIds, warehouseIds: u.warehouseIds }, all).allowedEntityIds.includes(entityId));
    if (!users.length) return;
    const devs = await db.select().from(t.devices).where(and(inArray(t.devices.userId, users.map((u) => u.id)), isNotNull(t.devices.pushToken), isNull(t.devices.revokedAt)));
    if (devs.length) {
      const res = await this.push.send(devs.map((d) => d.pushToken!), { title, body, data: link ? { link } : undefined });
      if (res.failed?.length) await db.update(t.devices).set({ pushToken: null }).where(inArray(t.devices.pushToken, res.failed)); // unregistered tokens
    }
    if (email) {
      const to = users.filter((u) => u.email && u.roles.some((r) => ['director', 'planner', 'operations', 'fleet', 'truck_planner', 'accounts'].includes(r))).map((u) => u.email!);
      if (to.length) await this.mail.send({ to, subject: title, text: `${body}${link ? `\n\nOpen: ${link}` : ''}` });
    }
  }

  /** V3-12: a money record (advance, credit note, cash sent to the company). In-app to the company's directors, with push;
   *  email and SMS only to the directors who turned them on (Management → Settings → My notifications). */
  async notifyMoney(q: typeof db | Tx, title: string, body: string, link: string | undefined, entityId: string | null) {
    const id = uid('n');
    await q.insert(t.notifications).values({ id, at: iso(), title, body, link: link ?? null, forRoles: ['director'], entityId });
    setImmediate(() => this.deliverMoney(title, body, link, entityId).catch((e) => this.log.warn(`money delivery failed: ${e?.message ?? e}`)));
    return id;
  }
  private async deliverMoney(title: string, body: string, link: string | undefined, entityId: string | null) {
    const all = (await db.select({ id: t.entities.id }).from(t.entities)).map((e) => e.id);
    const users = (await db.select().from(t.users).where(arrayOverlaps(t.users.roles, ['director'])))
      .filter((u) => !entityId || entityAccess({ roles: u.roles as Role[], entityIds: u.entityIds, warehouseIds: u.warehouseIds }, all).allowedEntityIds.includes(entityId));
    const to = moneyRecipients(users.map((u) => ({ ...u, roles: u.roles as Role[] })));
    if (!to.inApp.length) return;
    const devs = await db.select().from(t.devices).where(and(inArray(t.devices.userId, to.inApp), isNotNull(t.devices.pushToken), isNull(t.devices.revokedAt)));
    if (devs.length) await this.push.send(devs.map((d) => d.pushToken!), { title, body, data: link ? { link } : undefined });
    if (to.email.length) await this.mail.send({ to: to.email, subject: title, text: `${body}${link ? `\n\nOpen: ${link}` : ''}` });
    for (const phone of to.sms) await this.smsTo(phone, `${title}: ${body}`);
  }

  /** V3-46: everyone who may be told by name (planners by pair, warehouse managers, truck follow-up officers). */
  async people(q: typeof db | Tx = db) {
    return (await q.select({ id: t.users.id, roles: t.users.roles, entityIds: t.users.entityIds, pairs: t.users.pairs, warehouseIds: t.users.warehouseIds, active: t.users.active }).from(t.users))
      .map((u) => ({ ...u, roles: u.roles as Role[] }));
  }
  /** V3-46: one in-app row per person (forUserId), with push to their devices. */
  async notifyUsers(q: typeof db | Tx, userIds: string[], title: string, body: string, link: string | undefined, entityId: string | null) {
    const ids = [...new Set(userIds)];
    for (const id of ids) await q.insert(t.notifications).values({ id: uid('n'), at: iso(), title, body, link: link ?? null, forRoles: [], forUserId: id, entityId });
    if (ids.length) setImmediate(() => this.pushTo(ids, title, body, link).catch((e) => this.log.warn(`delivery failed: ${e?.message ?? e}`)));
  }
  private async pushTo(userIds: string[], title: string, body: string, link?: string) {
    const devs = await db.select().from(t.devices).where(and(inArray(t.devices.userId, userIds), isNotNull(t.devices.pushToken), isNull(t.devices.revokedAt)));
    if (!devs.length) return;
    const res = await this.push.send(devs.map((d) => d.pushToken!), { title, body, data: link ? { link } : undefined });
    if (res.failed?.length) await db.update(t.devices).set({ pushToken: null }).where(inArray(t.devices.pushToken, res.failed));
  }

  /** In-app notification + push to a driver's phone(s) (hand-over done, trip assigned). Drivers without the app get SMS elsewhere. */
  async pushToDriver(driverId: string, title: string, body: string, link?: string) {
    try {
      const us = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.driverId, driverId));
      if (!us.length) return;
      for (const u of us) await db.insert(t.notifications).values({ id: uid('n'), at: iso(), title, body, link: link ?? null, forRoles: [], forUserId: u.id });
      const devs = await db.select().from(t.devices).where(and(inArray(t.devices.userId, us.map((u) => u.id)), isNotNull(t.devices.pushToken), isNull(t.devices.revokedAt)));
      if (!devs.length) return;
      const res = await this.push.send(devs.map((d) => d.pushToken!), { title, body, data: link ? { link } : undefined });
      if (res.failed?.length) await db.update(t.devices).set({ pushToken: null }).where(inArray(t.devices.pushToken, res.failed));
    } catch (e) { this.log.warn(`driver push failed: ${(e as Error).message}`); }
  }

  /** Direct SMS to a driver (e.g. reply to an SMS check-in, or "you are loaded, go"). */
  async smsTo(phone: string, text: string) { try { await this.sms.send(phone, text); } catch (e) { this.log.warn(`sms failed: ${(e as Error).message}`); } }
}
