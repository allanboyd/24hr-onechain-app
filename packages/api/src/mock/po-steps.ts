// Demo backend: the steps of a purchase order (V3-23) and bank accounts (V3-22). Its own chunk, so the phone entry stays small.
import * as A from '../access';
import * as M from '../money';
import { fullAccess } from '../rules';
import type { BankAccount, BankAccountInput, ID, PoConfirmationInput, PoStepsView, PurchaseOrder, User } from '../types';
import * as m from './db';
import * as PO from './po';
import * as seed from './seed';
interface Ctx {
  current: User; me: () => A.Subject; inScope: (e: any) => boolean; planAccess: (po: PurchaseOrder) => boolean; poPlan: (po: any) => any;
  log: (method: string, path: string, o: any) => void; commit: <T>(v: T) => any; wait: <T>(v: T) => Promise<T>; httpErr: (msg: string, code: number) => Error; forbid: (msg: string) => Error;
}
export async function steps(x: Ctx, id: ID): Promise<PoStepsView> {
    const { current, me, inScope, planAccess, poPlan, httpErr, wait } = x;
    const c = PO.chainOf(m.db, id); if (!c || !inScope(c.effective.entityId) || !planAccess(c.effective)) throw httpErr('Purchase order not found', 404);
    const base = c.chain.find((y) => !y.revisionOf) ?? c.chain[0], money = M.poMoney(m.db.supplierEntries ?? [], base.id), ids = c.chain.map((x) => x.id);
    const lds = m.db.loadings.filter((l) => ids.includes(l.poId)), loaded = lds.filter((l) => l.status === 'Loaded').length;
    const open = c.effective.status === 'Issued' || !c.effective.status, block = M.loadBlock(base, money), full = fullAccess(current!.roles);
    const tr = (await import('../po-cover')).stepsTrucks(base, money, poPlan(c.effective)?.lines ?? [], lds.map((l) => ({ truckNo: l.truckNo, loaded: l.status === 'Loaded' }))); // V3-62
    const dates = M.expectedDates(base.date, M.expectedFor(m.db.expectedDays, base.supplierId, poPlan(c.effective)?.lines[0]?.routeId));
    return wait({ applies: M.hasSteps(base), block: open && loaded < lds.length ? tr.block : null, cover: open ? tr.cover : null, confirmed: base.confirmed ?? null, override: base.loadOverride ?? null,
      steps: M.poSteps({ base, revised: c.chain.some((x) => x.revisionKind === 'updated'), sent: c.chain.some((x) => !!x.sentAt), money, loadedTrucks: loaded, trucks: lds.length }),
      canConfirm: open && M.hasSteps(base) && (full || (current!.roles.includes('planner') && A.seesPair(me(), base.entityId, base.supplierId))), canOverride: open && M.hasSteps(base) && !!block && full,
      expectedLoad: loaded && loaded === lds.length ? null : dates.load, expectedArrive: dates.arrive });
}
export async function confirmSupplier(x: Ctx, id: ID, input: PoConfirmationInput): Promise<PoStepsView> {
    const { current, httpErr, forbid, log, commit } = x;
    const v = await steps(x, id); if (!v.canConfirm) throw forbid('The supplier\'s confirmation is recorded by the planner of this supplier, the directors and the administrator');
    const err = M.confirmationError(input, new Date().toISOString().slice(0, 10)); if (err) throw httpErr(err, 422);
    const base = PO.chainOf(m.db, id)!.chain.find((y) => !y.revisionOf)!;
    base.confirmed = { at: new Date().toISOString(), byUserId: current!.id, date: input.date, ...(input.changes?.trim() ? { changes: input.changes.trim() } : {}), document: input.documentFileId ? { id: input.documentFileId, kind: 'invoice', name: input.documentName ?? 'Document', url: input.documentUrl ?? undefined } : base.confirmed?.document ?? null };
    log('POST', `/pos/${id}/confirm`, { recordType: 'po', recordId: base.id, entityId: base.entityId, summary: `${base.ref}: supplier confirmed ${input.date}` });
    await commit(base); return steps(x, id);
}
export async function allowEarly(x: Ctx, id: ID, reason: string): Promise<PoStepsView> {
    const { current, httpErr, forbid, log, commit } = x;
    const v = await steps(x, id); if (!fullAccess(current!.roles)) throw forbid('Only the directors and the administrator allow loading before payment');
    if (typeof reason !== 'string' || reason.trim().length < 5) throw httpErr('Give the reason (5 to 300 characters)', 422);
    if (!v.canOverride) throw httpErr('This order can already be loaded', 409);
    const base = PO.chainOf(m.db, id)!.chain.find((y) => !y.revisionOf)!;
    base.loadOverride = { at: new Date().toISOString(), byUserId: current!.id, reason: reason.trim() };
    log('POST', `/pos/${id}/load-early`, { recordType: 'po', recordId: base.id, entityId: base.entityId, summary: `${base.ref}: loading allowed before payment · ${reason.trim()}` });
    await commit(base); return steps(x, id);
  }
export async function bankList(x: Ctx): Promise<BankAccount[]> {
  if (!fullAccess(x.current.roles)) throw x.forbid('Bank accounts are kept by the directors and the administrator');
  return x.wait([...(m.db.bankAccounts ?? [])]);
}
export async function bankSave(x: Ctx, id: ID | null, input: Partial<BankAccountInput>): Promise<BankAccount> {
  if (!fullAccess(x.current.roles)) throw x.forbid('Bank accounts are kept by the directors and the administrator');
  const all = (m.db.bankAccounts ??= []); const cur = all.find((y) => y.id === id);
  const v = { active: true, ...cur, ...input } as BankAccountInput;
  const err = M.bankAccountError(v, [...seed.entities, ...seed.receivingCompanies].map((y) => y.id)); if (err) throw x.httpErr(err, 422);
  const key = (n: string) => n.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (all.some((y) => y.id !== id && y.bank.toLowerCase() === v.bank.trim().toLowerCase() && key(y.number!) === key(v.number))) throw x.httpErr('That account is already listed', 409);
  const row: BankAccount = { id: cur?.id ?? m.uid('ba'), companyId: v.companyId, bank: v.bank.trim(), branch: v.branch?.trim() || undefined, accountName: v.accountName.trim(), number: v.number.trim(), last4: M.last4(v.number), currency: v.currency, active: v.active !== false };
  if (cur) Object.assign(cur, row); else all.push(row);
  x.log('POST', '/warehouse/bank-accounts', { recordType: 'bank-account', recordId: row.id, summary: M.bankLabel(row) });
  return x.commit(row);
}
