import { Injectable } from '@nestjs/common';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { db, schema as t, type Tx } from '../db/client';
import { seesTransferLanding, costKindOf, costSheetError, deductedOn, deductionIn, hasCostLines, noExtraCosts, shipmentLandingLines, tripCostsEntered, moneyByCurrency, paidDay, payInfoError, payManyError, sheetAmount } from '@btw/api/money';
import type { CostSheetInput, Currency, TripCost, TripPayInfo, TripPayManyInput, TripPayManyResult } from '@btw/api/types';
import { canRecordPayment, seesShipment } from '@btw/api/access';
import { auditNote } from '../common/audit-context';
import { fail, forbidden, notFound } from '../common/errors';
import { hasFeature, seesTrips } from '@btw/api/rules';
import { iso, uid } from '../common/ids';
import { assertEntity, canSeeEntity, has, type Principal } from '../auth/principal';
import { saneAmount, usdOf } from './companies';
import { unusualNote } from '@btw/api/amounts';
import { NotifyService } from './notify.service';
import { RefService } from './ref.service';
import { loadShipments, map, publicShipment } from './store';
import { landingData } from './landing';
import { deductionsOf } from './transport-deduction';

/** FN-01..04 + §17.6 landing cost per truck. */
@Injectable()
export class FinanceService {
  constructor(private ref: RefService, private notify: NotifyService) {}
  /** Roles document §7: trip financials (goods value, landed cost, payments approval) are the directors'; the truck
   *  follow-up officer reads the transport side (agreed price, expenses, payments against references) and adds expenses. */
  private assert(p: Principal) { if (!seesTrips(p.roles)) forbidden(); } // the Truck desk Costs tab (rules.transportMoney)
  private assertExpenses(p: Principal) { if (!hasFeature(p.roles, 'truck-expenses')) forbidden('Truck expenses are recorded by the truck follow-up officer and the directors'); }

  async trips(p: Principal) {
    this.assert(p);
    const full = hasFeature(p.roles, 'finance');
    const cps = (await this.ref.get()).bundle.warehouses.filter((w) => p.warehouseIds.includes(w.id)).map((w) => w.checkpointId);
    const shs = (await loadShipments(db)).filter((s) => canSeeEntity(p, s.entityId) && seesShipment(p, s, { loadingPointId: s.loadingPointId, myWarehouseCps: cps }));
    if (!shs.length) return [];
    const ids = shs.map((s) => s.id);
    const [costs, pays, plans, pos, deds] = await Promise.all([
      db.select().from(t.tripCosts).where(inArray(t.tripCosts.shipmentId, ids)), db.select().from(t.tripPayments).where(inArray(t.tripPayments.shipmentId, ids)),
      db.select().from(t.plans), db.select().from(t.pos), deductionsOf(db, ids),
    ]);
    // V3-67: landing cost per case per product of each truck (directors), with the common cost split of Settings
    const lands = full || seesTransferLanding(p); // V3-85: the truck follow-up officer sees the per-case landing too
    const ld = lands ? await landingData(this.ref) : null;
    return shs.map((s) => {
      // totals in USD (stored amountUsd at the approved month-average rate); lines keep their own currency
      const c = costs.filter((x) => x.shipmentId === s.id).map(map.cost).map((x) => ({ ...x, amountUsd: x.amountUsd ?? x.amount }));
      const py = pays.filter((x) => x.shipmentId === s.id).map(map.payment);
      const transport = c.filter((x) => x.kind === 'Transport').reduce((a, x) => a + x.amountUsd, 0);
      const paid = py.filter((x) => x.status !== 'Pending approval').reduce((a, x) => a + (x.amountUsd ?? x.amount), 0);
      const po = pos.find((x) => x.id === s.poId); const plan = plans.find((x) => x.id === po?.planId);
      const goods = s.legs[0].lines.reduce((a, l) => a + l.loadedQty * (plan?.lines.find((pl) => pl.productId === l.productId)?.price ?? 0), 0);
      const cases = s.legs[0].lines.reduce((a, l) => a + l.loadedQty, 0);
      const expenses = c.reduce((a, x) => a + x.amountUsd, 0);
      // A-04: no agreed price yet → `agreedRecorded: false` (shown as "not recorded", never as a zero price)
      // V3-70: missing cases charged to the provider come off what is owed
      const deductions = deds.filter((x) => x.shipmentId === s.id), deductedUsd = deductedOn(deductions, s.id);
      const row = { shipment: publicShipment(s), costs: c, payments: py, deductions, deductedUsd, transport, paid, balance: transport - deductedUsd - paid, goods, expenses, landing: goods + expenses, cases, perCase: cases ? (goods + expenses) / cases : 0, agreedRecorded: c.some((x) => x.kind === 'Transport') };
      if (full) return { ...row, landingLines: shipmentLandingLines(ld!, s.id), commonSplit: ld!.split };
      const { goods: _g, landing: _l, perCase: _pc, ...transportSide } = row;
      return lands ? { ...transportSide, landingLines: shipmentLandingLines(ld!, s.id), commonSplit: ld!.split } : transportSide;
    });
  }
  /** docs/12 A-04: the agreed transport price of a loaded truck, recorded after loading (Testfie, directors). Creates the
   *  trip's Transport cost line, or corrects it while nothing has been paid against it. */
  async setAgreedPrice(p: Principal, shipmentId: string, input: { amount?: number; currency?: string; docRef?: string; confirmUnusual?: boolean }) {
    this.assertExpenses(p);
    const s = await this.shipmentScope(p, shipmentId);
    const amount = Number(input?.amount);
    if (!(amount > 0)) fail('Enter the agreed transport price (above zero)');
    if (input?.docRef !== undefined && (typeof input.docRef !== 'string' || input.docRef.length > 120)) fail('Reference must be text (120 characters at most)', 400, 'bad-request');
    // docs/17 F4: the currency is always explicit (never taken from a default) and the amount must be plausible for it
    const check = await saneAmount(db, 'transport', amount, input?.currency, Date.now(), input?.confirmUnusual);
    const [ld] = await db.select().from(t.loadings).where(eq(t.loadings.poId, s.poId)).then((rows) => rows.filter((x) => x.truckNo === s.truckNo && x.status === 'Loaded'));
    const currency = check.currency as Currency;
    return db.transaction(async (tx) => {
      const [cur] = await tx.select().from(t.tripCosts).where(and(eq(t.tripCosts.shipmentId, s.id), eq(t.tripCosts.kind, 'Transport')));
      if (cur && (await tx.select({ id: t.tripPayments.id }).from(t.tripPayments).where(eq(t.tripPayments.costId, cur.id))).length) fail('Payments were made against this price. Record a correction as another cost instead', 409, 'state');
      const [leg] = await tx.select({ id: t.legs.id }).from(t.legs).where(eq(t.legs.shipmentId, s.id)).orderBy(t.legs.seq).limit(1);
      const x = { id: cur?.id ?? uid('cost'), entityId: s.entityId, shipmentId: s.id, legId: leg?.id ?? null, kind: 'Transport', amount, currency, docRef: input?.docRef?.trim() || `Agreed after loading ${iso().slice(0, 10)}`, ...(await usdOf(tx, amount, currency)) };
      if (cur) await tx.update(t.tripCosts).set(x).where(eq(t.tripCosts.id, cur.id)); else await tx.insert(t.tripCosts).values(x);
      if (ld && !s.fromWarehouseId) await tx.update(t.loadings).set({ agreedTransport: amount, transportCurrency: currency }).where(eq(t.loadings.id, ld.id));
      auditNote({ recordType: 'shipment', recordId: s.id, summary: `${s.ref}: agreed transport ${currency} ${amount}${unusualNote(check)}`, entityId: s.entityId, before: cur ? { amount: cur.amount, currency: cur.currency } : null, after: { amount, currency } });
      return map.cost(x as typeof t.tripCosts.$inferSelect);
    });
  }
  private async shipmentScope(p: Principal, shipmentId: string) {
    const [s] = await db.select().from(t.shipments).where(eq(t.shipments.id, shipmentId));
    if (!s) return notFound('Shipment');
    assertEntity(p, s.entityId);
    return s;
  }
  async addCost(p: Principal, c: Omit<TripCost, 'id'> & { confirmUnusual?: boolean }) {
    this.assertExpenses(p);
    if (!(c.amount > 0)) fail('Amount must be above zero');
    const s = await this.shipmentScope(p, c.shipmentId);
    // a cost belongs to the trip's company; naming another one is refused
    if (c.entityId && c.entityId !== s.entityId) fail('That trip belongs to another company', 403, 'forbidden');
    const check = await saneAmount(db, c.kind === 'Transport' ? 'transport' : 'trip-expense', c.amount, c.currency, Date.now(), c.confirmUnusual);
    const currency = check.currency as Currency;
    const x = { id: uid('cost'), entityId: s.entityId, shipmentId: c.shipmentId, legId: c.legId ?? null, kind: c.kind, amount: c.amount, currency, docRef: c.docRef ?? null, ...(await usdOf(db, c.amount, currency)) };
    await db.insert(t.tripCosts).values(x);
    const undone = x.kind !== 'Transport' ? await this.undoNoExtra(db, s) : ''; // V3-70
    auditNote({ recordType: 'cost', recordId: x.id, entityId: s.entityId, summary: `${s.ref}: ${x.kind} ${currency} ${x.amount}${unusualNote(check)}${undone}`, after: { kind: x.kind, amount: x.amount, currency, ...(check.level === 'unusual' ? { confirmUnusual: true } : {}) } });
    return map.cost(x as typeof t.tripCosts.$inferSelect);
  }
  /** V3-67: are the trip costs of the truck on this leg entered (receiving waits for them)? No amounts. */
  async costsEntered(p: Principal, legId: string) {
    const [leg] = await db.select({ shipmentId: t.legs.shipmentId }).from(t.legs).where(eq(t.legs.id, legId));
    if (!leg) return notFound('Trip');
    const s = await this.shipmentScope(p, leg!.shipmentId);
    const costs = await db.select({ shipmentId: t.tripCosts.shipmentId, kind: t.tripCosts.kind, item: t.tripCosts.item }).from(t.tripCosts).where(eq(t.tripCosts.shipmentId, s.id));
    const marked = (await db.select({ x: t.legs.noExtraCosts }).from(t.legs).where(eq(t.legs.shipmentId, s.id))).some((l) => l.x);
    return { shipmentId: s.id, entered: tripCostsEntered(costs, s.id, marked), noExtraCosts: marked };
  }
  /** V3-70: mark a truck "No extra costs" (it counts as trip costs entered, the goods can be received), or unmark it. By
   *  whoever records trip costs; refused while it has cost lines (they are its costs). Stored on its legs, audited. */
  async setNoExtraCosts(p: Principal, shipmentId: string, on: unknown) {
    this.assertExpenses(p);
    if (typeof on !== 'boolean') fail('Say if the truck has no extra costs', 422);
    const s = await this.shipmentScope(p, shipmentId);
    return db.transaction(async (tx) => {
      const legs = await tx.select({ id: t.legs.id, x: t.legs.noExtraCosts }).from(t.legs).where(eq(t.legs.shipmentId, s.id)).for('update');
      const was = legs.some((l) => l.x);
      if (on && hasCostLines(await tx.select({ shipmentId: t.tripCosts.shipmentId, kind: t.tripCosts.kind, item: t.tripCosts.item }).from(t.tripCosts).where(eq(t.tripCosts.shipmentId, s.id)), s.id)) fail('This truck has trip costs. Remove them first', 409, 'state');
      if (was !== on) {
        await tx.update(t.legs).set({ noExtraCosts: on as boolean }).where(eq(t.legs.shipmentId, s.id));
        auditNote({ recordType: 'shipment', recordId: s.id, entityId: s.entityId, summary: `${s.ref}: ${on ? 'no extra costs' : 'no extra costs undone'}`, before: { noExtraCosts: was }, after: { noExtraCosts: on } });
      }
      return { shipmentId: s.id, noExtraCosts: on as boolean };
    });
  }
  /** V3-70: a cost line was added: the truck is no longer "No extra costs". Returns the words for the request's audit row. */
  private async undoNoExtra(tx: Tx | typeof db, s: { id: string }) {
    const done = await tx.update(t.legs).set({ noExtraCosts: false }).where(and(eq(t.legs.shipmentId, s.id), eq(t.legs.noExtraCosts, true))).returning({ id: t.legs.id });
    return done.length ? ' · no extra costs undone, a cost was added' : '';
  }
  /** FX-4: the cost sheet of a truck, saved as one: new lines, changed lines, removed lines and the GRN number. A line with
   *  a payment stays as it is. Lines recorded by someone else meanwhile are not touched. */
  async saveCostSheet(p: Principal, shipmentId: string, input: CostSheetInput) {
    this.assertExpenses(p);
    const bad = costSheetError(input); if (bad) fail(bad, 422);
    const s = await this.shipmentScope(p, shipmentId);
    // V3-67: a line for one product names a product of this truck; no product = common to the truck
    const onTruck = new Set((await db.select({ lines: t.legs.lines }).from(t.legs).where(eq(t.legs.shipmentId, s.id))).flatMap((l) => l.lines.map((x) => x.productId)));
    for (const l of input.lines) if (l.productId && !onTruck.has(l.productId)) fail(`${l.item.trim()}: that product is not on this truck`, 422);
    const pid = (l: { productId?: string | null }) => l.productId || null;
    const grn = input.grn === undefined ? undefined : input.grn?.trim() || null;
    const currency = input.currency as Currency;
    const notes: string[] = [];
    for (const l of input.lines) { const c = await saneAmount(db, 'trip-expense', sheetAmount(l), currency, Date.now(), input.confirmUnusual); const n = unusualNote(c); if (n) notes.push(`${l.item.trim()}${n}`); }
    return db.transaction(async (tx) => {
      await tx.select({ id: t.shipments.id }).from(t.shipments).where(eq(t.shipments.id, s.id)).for('update');
      if (grn) { const [other] = await tx.select({ ref: t.shipments.ref }).from(t.shipments).where(and(eq(t.shipments.entityId, s.entityId), eq(t.shipments.grn, grn), ne(t.shipments.id, s.id))); if (other) fail(`GRN ${grn} is already on ${other.ref}`, 409, 'conflict'); }
      const cur = await tx.select().from(t.tripCosts).where(eq(t.tripCosts.shipmentId, s.id));
      const paid = new Set((await tx.select({ costId: t.tripPayments.costId }).from(t.tripPayments).where(eq(t.tripPayments.shipmentId, s.id))).map((x) => x.costId));
      const line = (id: string) => { const c = cur.find((x) => x.id === id); if (!c || !c.item || c.kind === 'Transport') fail('That line is not on this cost sheet any more. Close it and open it again.', 409, 'conflict'); return c!; };
      for (const id of input.removed ?? []) { const c = line(id); if (paid.has(id)) fail(`${c.item}: a payment was made, it cannot be removed`, 409, 'state'); await tx.delete(t.tripCosts).where(eq(t.tripCosts.id, id)); }
      let added = 0, changed = 0;
      for (const l of input.lines) {
        const item = l.item.trim(), amount = sheetAmount(l);
        if (l.id) {
          const c = line(l.id);
          if (c.item === item && c.qty === l.qty && c.unitPrice === l.unitPrice && c.currency === currency && (c.productId ?? null) === pid(l)) continue;
          if (paid.has(l.id)) fail(`${c.item}: a payment was made, it cannot be changed`, 409, 'state');
          await tx.update(t.tripCosts).set({ item, qty: l.qty, unitPrice: l.unitPrice, productId: pid(l), kind: costKindOf(item), amount, currency, ...(await usdOf(tx, amount, currency)) }).where(eq(t.tripCosts.id, l.id)); changed++;
        } else { await tx.insert(t.tripCosts).values({ id: uid('cost'), entityId: s.entityId, shipmentId: s.id, legId: null, kind: costKindOf(item), amount, currency, docRef: null, item, qty: l.qty, unitPrice: l.unitPrice, productId: pid(l), ...(await usdOf(tx, amount, currency)) }); added++; }
      }
      if (grn !== undefined) await tx.update(t.shipments).set({ grn }).where(eq(t.shipments.id, s.id));
      const now = await tx.select().from(t.tripCosts).where(eq(t.tripCosts.shipmentId, s.id));
      const undone = hasCostLines(now, s.id) ? await this.undoNoExtra(tx, s) : ''; // V3-70: the truck has costs now
      const brief = (xs: typeof cur) => xs.filter((x) => x.item).map((x) => ({ item: x.item, qty: x.qty, price: x.unitPrice, currency: x.currency, ...(x.productId ? { productId: x.productId } : {}) }));
      auditNote({ recordType: 'shipment', recordId: s.id, entityId: s.entityId, summary: `${s.ref}: cost sheet, ${added} added, ${changed} changed, ${input.removed?.length ?? 0} removed${notes.length ? ` · ${notes.join(' · ')}` : ''}${undone}`, before: { grn: s.grn ?? null, lines: brief(cur) }, after: { grn: grn === undefined ? s.grn ?? null : grn, lines: brief(now) } });
      return { grn: grn === undefined ? s.grn ?? null : grn, costs: now.map(map.cost) };
    });
  }
  /** FN-02/03: payments above the director-set threshold wait for approval. */
  async pay(p: Principal, input: { shipmentId: string; costId: string; amount: number; reference: string; receiptFileId?: string; confirmUnusual?: boolean } & TripPayInfo) {
    if (!canRecordPayment(p)) forbidden('Only directors and the truck follow-up officer record transport payments');
    const info = { kind: input.kind ?? undefined, method: input.method ?? undefined, paidOn: input.paidOn || undefined, clearedOn: input.clearedOn || undefined };
    const bad = payInfoError(info, iso().slice(0, 10));
    if (bad) fail(bad, 422);
    if (!(input.amount > 0)) fail('Amount must be above zero');
    if (!input.reference?.trim()) fail('Enter the payment reference');
    const s = await this.shipmentScope(p, input.shipmentId);
    const [cost] = await db.select().from(t.tripCosts).where(eq(t.tripCosts.id, input.costId ?? ''));
    if (!cost || cost.shipmentId !== input.shipmentId || cost.entityId !== s.entityId) fail('Pick a cost line of this trip');
    // V3-70: on the agreed transport, missing cases charged to the provider come off the balance
    const less = cost!.kind === 'Transport' ? deductionIn({ currency: cost!.currency as Currency, fxRate: cost!.fxRate }, deductedOn(await deductionsOf(db, [s.id]), s.id)) : 0;
    const overBalance = async (q: typeof db | Tx, amt: number) => {
      const paidSoFar = (await q.select().from(t.tripPayments).where(eq(t.tripPayments.costId, cost!.id))).reduce((a, x) => a + x.amount, 0);
      if (input.amount > amt - less - paidSoFar + 0.005) fail(`That is more than the balance of ${cost!.currency} ${(amt - less - paidSoFar).toFixed(2)} on this cost`);
    };
    await overBalance(db, cost!.amount);
    const check = await saneAmount(db, 'payment', input.amount, cost!.currency, Date.now(), input.confirmUnusual);
    // paid in the cost's currency at the cost's rate; the approval threshold is in USD
    const fxRate = cost!.fxRate || 1, amountUsd = Math.round((input.amount / fxRate) * 100) / 100;
    const threshold = (await this.ref.get()).bundle.settings.paymentApprovalThreshold;
    const status = amountUsd > threshold ? 'Pending approval' : 'Paid';
    const row = { id: uid('pay'), entityId: s.entityId, fxRate, amountUsd, shipmentId: input.shipmentId, costId: input.costId, amount: input.amount, at: iso(), reference: input.reference.trim(), status, approvedById: null, receiptFileId: input.receiptFileId ?? null, kind: info.kind ?? null, method: info.method ?? null, paidOn: info.paidOn ?? null, clearedOn: info.clearedOn ?? null };
    await db.transaction(async (tx) => {
      // V3-47 (QA-7): the balance is read under a lock on the cost line, so two submits at once cannot both pay it
      const [locked] = await tx.select().from(t.tripCosts).where(eq(t.tripCosts.id, cost!.id)).for('update');
      if (!locked) fail('Pick a cost line of this trip');
      await overBalance(tx, locked!.amount);
      await tx.insert(t.tripPayments).values(row);
      if (status === 'Pending approval') await this.notify.notify(tx, 'Payment needs approval', `${cost!.currency} ${input.amount} · ${input.reference} · ${s.ref}`, '#/trucks?tab=costs&by=trips', ['director'], { email: true, entityId: s.entityId });
    });
    auditNote({ recordType: 'payment', recordId: row.id, entityId: s.entityId, summary: `${s.ref}: paid ${cost!.currency} ${input.amount} · ${row.reference}${unusualNote(check)}` });
    return map.payment(row as typeof t.tripPayments.$inferSelect);
  }
  /** PM-1 PM-2: several transport payments at once (one per truck, the Transport line of each), all or none, with the same
   *  reference, date and method. Each truck must be the provider's, still owe, and not get more than its balance. */
  async payMany(p: Principal, input: TripPayManyInput): Promise<TripPayManyResult> {
    if (!canRecordPayment(p)) forbidden('Only directors and the truck follow-up officer record transport payments');
    const bad = payManyError(input, iso().slice(0, 10)); if (bad) fail(bad, 422);
    const info = { kind: input.kind ?? undefined, method: input.method ?? undefined, paidOn: input.paidOn || undefined, clearedOn: input.clearedOn || undefined };
    const reference = input.reference.trim(), note = input.note?.trim() || null;
    const lines = input.groups.flatMap((g) => g.lines.map((l) => ({ ...l, providerId: g.providerId })));
    const ids = lines.map((l) => l.shipmentId);
    const [ships, legs, providers] = await Promise.all([
      db.select().from(t.shipments).where(inArray(t.shipments.id, ids)), db.select().from(t.legs).where(inArray(t.legs.shipmentId, ids)), db.select().from(t.providers),
    ]);
    const truckIds = [...new Set(legs.map((l) => l.truckId))];
    const trucks = truckIds.length ? await db.select().from(t.trucks).where(inArray(t.trucks.id, truckIds)) : [];
    const provName = (id: string) => providers.find((x) => x.id === id)?.name ?? id;
    // what is wrong with one truck: the message names it, and `shipmentId` lets the form show it on its row
    const rowFail = (shipmentId: string, msg: string, status = 422, code = 'rule'): never => fail(msg, status, code, { shipmentId });
    const plan = lines.map((l) => {
      const s = ships.find((x) => x.id === l.shipmentId); if (!s) return rowFail(l.shipmentId, 'Shipment not found', 404, 'not-found');
      assertEntity(p, s.entityId);
      const leg0 = legs.filter((x) => x.shipmentId === s.id).sort((a, b) => a.seq - b.seq)[0];
      const truck = trucks.find((x) => x.id === leg0?.truckId);
      if (!truck || truck.providerId !== l.providerId) rowFail(s.id, `${s.ref}: this truck is not ${provName(l.providerId)}'s`);
      return { ...l, s, reg: truck!.reg };
    });
    const checks: string[] = [];
    const costsOf = await db.select().from(t.tripCosts).where(inArray(t.tripCosts.shipmentId, ids));
    for (const x of plan) {
      const cost = costsOf.filter((c) => c.shipmentId === x.s.id && c.kind === 'Transport').sort((a, b) => a.id.localeCompare(b.id))[0];
      if (!cost) rowFail(x.s.id, `${x.s.ref}: record the agreed price first`);
      const c = await saneAmount(db, 'payment', x.amount, cost!.currency as Currency, Date.now(), input.confirmUnusual); const n = unusualNote(c); if (n) checks.push(`${x.s.ref}${n}`);
    }
    const threshold = (await this.ref.get()).bundle.settings.paymentApprovalThreshold;
    const deds = await deductionsOf(db, ids); // V3-70: missing cases charged to the provider
    return db.transaction(async (tx) => {
      const rows: (typeof t.tripPayments.$inferInsert)[] = [];
      const done: { provider: string; currency: Currency; amount: number }[] = [];
      for (const x of plan) {
        // the balance is read under a lock on the Transport line (V3-47), so a single payment at the same time cannot overpay it
        const [cost] = await tx.select().from(t.tripCosts).where(and(eq(t.tripCosts.shipmentId, x.s.id), eq(t.tripCosts.kind, 'Transport'))).orderBy(t.tripCosts.id).limit(1).for('update');
        if (!cost) return rowFail(x.s.id, `${x.s.ref}: record the agreed price first`);
        const paidSoFar = (await tx.select().from(t.tripPayments).where(eq(t.tripPayments.costId, cost.id))).reduce((a, y) => a + y.amount, 0);
        const balance = Math.round((cost.amount - deductionIn({ currency: cost.currency as Currency, fxRate: cost.fxRate }, deductedOn(deds, x.s.id)) - paidSoFar) * 100) / 100;
        if (balance <= 0.005) rowFail(x.s.id, `${x.s.ref}: already paid`, 409, 'state');
        if (x.amount > balance + 0.005) rowFail(x.s.id, `${x.s.ref}: that is more than the balance of ${cost.currency} ${balance.toFixed(2)}`);
        const fxRate = cost.fxRate || 1, amountUsd = Math.round((x.amount / fxRate) * 100) / 100;
        const status = amountUsd > threshold ? 'Pending approval' : 'Paid';
        rows.push({ id: uid('pay'), entityId: x.s.entityId, fxRate, amountUsd, shipmentId: x.s.id, costId: cost.id, amount: x.amount, at: iso(), reference, status, approvedById: null, receiptFileId: null, kind: info.kind ?? null, method: info.method ?? null, paidOn: info.paidOn ?? null, clearedOn: info.clearedOn ?? null });
        done.push({ provider: provName(x.providerId), currency: cost.currency as Currency, amount: x.amount });
      }
      await tx.insert(t.tripPayments).values(rows);
      const pending = rows.filter((r) => r.status === 'Pending approval');
      for (const e of [...new Set(pending.map((r) => r.entityId))]) {
        const mine = pending.filter((r) => r.entityId === e);
        await this.notify.notify(tx, 'Payment needs approval', `${mine.length} payment${mine.length === 1 ? '' : 's'} · ${reference}`, '#/trucks?tab=costs&by=trips', ['director'], { email: true, entityId: e });
      }
      const byProv = [...new Set(done.map((d) => d.provider))].map((pv) => { const ds = done.filter((d) => d.provider === pv); return `${pv}: ${ds.length} truck${ds.length === 1 ? '' : 's'}, ${moneyByCurrency(ds)}`; });
      auditNote({ recordType: 'payment', recordId: rows[0].id, entityId: rows.every((r) => r.entityId === rows[0].entityId) ? rows[0].entityId : null,
        summary: `Payments to ${byProv.join('; ')} · ${reference}${checks.length ? ` · ${checks.join(' · ')}` : ''}`,
        after: { reference, ...info, note, payments: rows.map((r, i) => ({ id: r.id, shipment: plan[i].s.ref, truck: plan[i].reg, amount: r.amount, currency: done[i].currency, status: r.status })) } });
      return { payments: rows.map((r) => map.payment(r as typeof t.tripPayments.$inferSelect)), pending: pending.length };
    });
  }
  /** V3-22: the day the bank cleared a payment (null takes it back). Does not change what is paid or owed. */
  async clear(p: Principal, paymentId: string, clearedOn: string | null) {
    if (!canRecordPayment(p)) forbidden('Only directors and the truck follow-up officer record transport payments');
    const [x] = await db.select().from(t.tripPayments).where(eq(t.tripPayments.id, paymentId));
    if (!x) return notFound('Payment');
    assertEntity(p, x.entityId);
    const cur = map.payment(x);
    if (clearedOn !== null) { const bad = typeof clearedOn === 'string' ? payInfoError({ paidOn: paidDay(cur), clearedOn }, iso().slice(0, 10)) : 'Enter the date it cleared'; if (bad) fail(bad, 422); }
    await db.update(t.tripPayments).set({ clearedOn }).where(eq(t.tripPayments.id, paymentId));
    auditNote({ recordType: 'payment', recordId: x.id, entityId: x.entityId, summary: `${x.reference}: ${clearedOn ? `cleared ${clearedOn}` : 'clearing date removed'}`, before: { clearedOn: x.clearedOn }, after: { clearedOn } });
    return map.payment({ ...x, clearedOn });
  }
  async approve(p: Principal, paymentId: string) {
    if (!has(p, 'director', 'admin')) forbidden('Only directors and the administrator approve payments above the threshold');
    const [x] = await db.select().from(t.tripPayments).where(eq(t.tripPayments.id, paymentId));
    if (!x) return notFound('Payment');
    assertEntity(p, x.entityId);
    if (x.status !== 'Pending approval') fail('This payment is not waiting for approval', 409, 'state');
    // V3-47: a second click at the same time finds it already approved
    const done = await db.update(t.tripPayments).set({ status: 'Paid', approvedById: p.id }).where(and(eq(t.tripPayments.id, paymentId), eq(t.tripPayments.status, 'Pending approval'))).returning({ id: t.tripPayments.id });
    if (!done.length) fail('This payment is not waiting for approval', 409, 'state');
    return map.payment({ ...x, status: 'Paid', approvedById: p.id });
  }
}
