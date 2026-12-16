// V3-70: "No extra costs" lets a truck be received (NX-1); the performance report shares truck costs as the landing cost
// (PF-1); missing (short) cases are charged to the transporter (MC-1, MC-2), damaged cases stay with the warehouse (MC-3).
import * as api from '../src/index';
import * as M from '../src/money';
import { feeOfTrip, transportOwed } from '../src/metrics';
import { landedCostV2 } from '../src/performance';
import type { Acknowledgement, Plan, PurchaseOrder, Shipment, TripCost, TripPayment } from '../src/types';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)?.slice(0, 500)); } else console.log('ok  ', m); };
const status = async (f: () => Promise<unknown>) => { try { await f(); return 200; } catch (e) { return (e as { status?: number }).status ?? 500; } };
const near = (a: number | null | undefined, b: number, eps = 0.011) => typeof a === 'number' && Math.abs(a - b) <= eps;

// ---- NX-1 the rule ----------------------------------------------------------------------------------------------------
ok(!M.tripCostsEntered([], 's1') && M.tripCostsEntered([], 's1', true), 'NX-1 no cost lines: not entered, unless marked "No extra costs"');
ok(!M.tripCostsEntered([{ shipmentId: 's1', kind: 'Transport', item: null }], 's1') && M.tripCostsEntered([{ shipmentId: 's1', kind: 'Other', item: 'Parking money' }], 's1'), 'NX-1 the agreed transport alone is not enough, a cost line is');
ok(M.noExtraCosts({ legs: [{}, { noExtraCosts: true }] }) && !M.noExtraCosts({ legs: [{}] }) && !M.noExtraCosts(null), 'NX-1 marked on any leg of the truck');
{ let code = 0; try { M.tripCostsGate([], 's1', (m, c) => { code = c; return new Error(m); }, true); } catch { /* not expected */ } ok(code === 0, 'NX-1 the demo gate lets a marked truck through'); }

// ---- MC-1 / MC-3 short cases to the transporter, damaged to the warehouse ----------------------------------------------
const per = (pid: string) => (pid === 'a' ? 12.5 : 20);
const name = (pid: string) => (pid === 'a' ? 'Primus' : 'Mutzig');
const lines = [{ productId: 'a', expected: 100, received: 97, damaged: 2 }, { productId: 'b', expected: 50, received: 49, damaged: 0 }];
{ const d = M.transportDeductionOf(lines, per, name);
  ok(d?.cases === 4 && d.amountUsd === 57.5, 'MC-1 3 short of Primus at 12.50 + 1 short of Mutzig at 20 = USD 57.50', d);
  ok(d?.note === 'Missing cases: Primus 3; Mutzig 1', 'MC-1 the note names the products and the cases', d?.note); }
{ const w = M.damageExpenseOf(lines, per, name);
  ok(w?.cases === 2 && w.amount === 25 && w.note === 'Primus: 2 damaged', 'MC-3 the warehouse expense: 2 damaged × 12.50, the note names damaged cases only', w); }
ok(M.transportDeductionOf([{ productId: 'a', expected: 10, received: 10, damaged: 3 }], per, name) === null, 'MC-1 nothing short: no charge (damaged only)');
ok(M.transportDeductionOf([{ productId: 'a', expected: 10, received: 12, damaged: 0 }], per, name) === null, 'MC-1 more received than expected: no charge');
ok(M.transportDeductionId('ack-1') === 'td-ack-1', 'MC-1 one fixed id per receipt');
ok(M.deductionIn({ currency: 'USD' }, 57.5) === 57.5 && M.deductionIn({ currency: 'KES', fxRate: 130 }, 10) === 1300, 'MC-2 a USD charge in the Transport line currency at its rate');

// ---- MC-2 payables lowered ----------------------------------------------------------------------------------------------
const trip = (deductedUsd?: number, cur: 'USD' | 'KES' = 'USD') => ({ shipmentId: 's1', ref: 'SHP-1', entityId: 'e', truckId: 't', providerId: 'p', routeId: 'r', loadedAt: '2026-12-01',
  costs: [{ id: 'c1', kind: 'Transport' as const, amount: cur === 'USD' ? 1000 : 130000, currency: cur, fxRate: cur === 'USD' ? 1 : 130 }], paidOf: () => (cur === 'USD' ? 200 : 26000), deductedUsd });
{ const [p] = M.payableTrips([trip(57.5)]); ok(p.balance === 742.5 && p.deducted === 57.5 && p.fee === 1000 && p.paid === 200, 'MC-2 pay many: balance = 1,000 − 57.50 missing − 200 paid = 742.50', p); }
{ const [p] = M.payableTrips([trip(10, 'KES')]); ok(p.balance === 130000 - 1300 - 26000 && p.deducted === 1300, 'MC-2 pay many in KES: the charge at the line rate', p); }
ok(M.payableTrips([trip(800)]).length === 0, 'MC-2 a charge above the balance: nothing to pay');
{ const sp = M.spreadOldestFirst(M.payableTrips([trip(57.5)]), 1000); ok(sp.shares.s1 === 742.5 && sp.left === 257.5, 'MC-2 oldest first stops at the lowered balance', sp); }
const sh = { id: 's1', ref: 'SHP-1', entityId: 'e', warehouseId: 'w', status: 'Acknowledged', legs: [{ id: 'g', seq: 1, truckId: 't', routeId: 'r', status: 'Acknowledged' }] } as unknown as Shipment;
const tc: TripCost[] = [{ id: 'c1', entityId: 'e', shipmentId: 's1', kind: 'Transport', amount: 1000, currency: 'USD', amountUsd: 1000 }];
const pays: TripPayment[] = [{ id: 'p1', entityId: 'e', shipmentId: 's1', costId: 'c1', amount: 200, amountUsd: 200, at: '2026-12-02T00:00:00Z', reference: 'R1', status: 'Paid' }];
{ const [r] = M.feeRows({ shipments: [sh], costs: tc, payments: pays, loadedAt: () => '2026-12-01', providerOf: () => 'p', now: Date.now(), deductions: [{ shipmentId: 's1', amountUsd: 57.5 }] });
  ok(r.balanceUsd === 742.5 && r.deductedUsd === 57.5 && r.status === 'Part paid' && r.agreedUsd === 1000, 'MC-2 fee row: agreed 1,000, balance 742.50, part paid', r); }
{ const [r] = M.feeRows({ shipments: [sh], costs: tc, payments: [{ ...pays[0], amount: 942.5, amountUsd: 942.5 }], loadedAt: () => '2026-12-01', providerOf: () => 'p', now: Date.now(), deductions: [{ shipmentId: 's1', amountUsd: 57.5 }] });
  ok(r.balanceUsd === 0 && r.status === 'Paid', 'MC-2 fee row: paid in full once agreed − missing is paid', r); }
{ const s = M.tripStatement(tc, pays, [{ amountUsd: 57.5, cases: 4 }]);
  ok(s.deducted === 57.5 && s.missingCases === 4 && s.balance === 742.5 && s.lines[0].balance === 742.5 && s.agreed === 1000, 'MC-2 trip statement: agreed 1,000, missing cases −57.50, payment, balance 742.50', s);
  ok(s.totalUsd === 1000, 'MC-2 the trip costs (landing) stay the full price', s.totalUsd); }
{ const f = feeOfTrip({ costs: tc, payments: pays, deductedUsd: 57.5 }); ok(transportOwed([f]) === 742.5, 'MC-2 transport owed (dashboards) less the charge', f); }

// ---- PF-1 performance report with the landing split -------------------------------------------------------------------------
{
  const plan = { id: 'pl', lines: [{ productId: 'A', price: 10 }, { productId: 'B', price: 20 }] } as unknown as Plan;
  const at = '2026-12-05T10:00:00.000Z';
  const s1 = { id: 'x1', entityId: 'e', ref: 'X-1', poId: 'po', warehouseId: 'W', status: 'Acknowledged', legs: [{ id: 'g1', seq: 1, truckId: 't', ackId: 'k1', lines: [{ productId: 'A', loadedQty: 100 }, { productId: 'B', loadedQty: 300 }] }] } as unknown as Shipment;
  const ack = { id: 'k1', shipmentId: 'x1', warehouseId: 'W', at, lines: [{ productId: 'A', expected: 100, received: 100, damaged: 0 }, { productId: 'B', expected: 300, received: 300, damaged: 0 }] } as unknown as Acknowledgement;
  const costs = [{ shipmentId: 'x1', kind: 'Other', amount: 100, amountUsd: 100 }, { shipmentId: 'x1', kind: 'Taxes & duties', amount: 20, amountUsd: 20, productId: 'A' }] as TripCost[];
  const base = { shipments: [s1], acks: [ack], costs, plans: [plan], pos: [{ id: 'po', planId: 'pl' } as PurchaseOrder], priceList: [], expenses: [] };
  const by = (split?: 'full' | 'cases') => { const r = landedCostV2({ ...base, split }); return Object.fromEntries(r.lines.map((l) => [l.productId, l.truck])); };
  const full = by('full'), cases = by('cases'), old = by();
  ok(full.A === 120 && full.B === 100, 'PF-1 full on each product: A 100 common + 20 own = 120, B 100', full);
  ok(cases.A === 45 && cases.B === 75, 'PF-1 by cases: A 25 + 20 = 45, B 75 (100 : 300)', cases);
  ok(old.A === 30 && old.B === 90, 'PF-1 no split (old callers): all 120 by cases, config.toml allocation', old);
  ok(landedCostV2({ ...base, split: 'full' }).commonSplit === 'full' && landedCostV2(base).commonSplit === undefined, 'PF-1 the report says which split it used');
}

// ---- the demo ------------------------------------------------------------------------------------------------------------------
await api.auth.login('u-daniel', '');
{
  const open = (await api.shipments.list()).flatMap((s) => s.legs.map((l) => ({ s, l }))).filter((x) => x.l.status !== 'Acknowledged' && x.l.status !== 'Cancelled' && x.l.status !== 'Planned' && x.l.lines.some((y) => y.loadedQty > 5));
  const costs0 = await api.finance.trips();
  const bare = open.find((x) => !M.tripCostsEntered(costs0.find((t) => t.shipment.id === x.s.id)?.costs ?? [], x.s.id))!;
  ok(!!bare, 'demo: a truck on its way with no trip costs', open.length);
  const l = bare.l, full = l.lines.map((y) => ({ productId: y.productId, expected: y.loadedQty, received: y.loadedQty, damaged: 0 }));
  ok((await api.finance.costsEntered(l.id)).entered === false, 'NX-1 demo: costs not entered');
  ok(await status(() => api.shipments.acknowledge(l.id, { receiverName: 'QA', lines: full })) === 409, 'NX-1 demo: no receipt (409)');
  await api.auth.login('u-asie', '');
  ok(await status(() => api.finance.setNoExtraCosts(bare.s.id, true)) === 403, 'NX-1 demo: a receiver cannot mark it');
  await api.auth.login('u-daniel', '');
  ok(await status(() => api.finance.setNoExtraCosts(bare.s.id, 'yes' as never)) === 422, 'NX-1 demo: on must be true or false');
  const r = await api.finance.setNoExtraCosts(bare.s.id, true);
  ok(r.noExtraCosts === true && (await api.finance.costsEntered(l.id)).entered === true, 'NX-1 demo: marked "No extra costs" = costs entered', r);
  await api.finance.setNoExtraCosts(bare.s.id, false);
  ok((await api.finance.costsEntered(l.id)).entered === false, 'NX-1 demo: unmarked by hand');
  await api.finance.setNoExtraCosts(bare.s.id, true);
  await api.finance.saveCostSheet(bare.s.id, { currency: 'USD', lines: [{ item: 'Parking money', qty: 1, unitPrice: 15 }] });
  const after = await api.finance.costsEntered(l.id);
  ok(after.entered === true && after.noExtraCosts === false, 'NX-1 demo: a cost line undoes the mark (the costs are entered by the line)', after);
  ok(await status(() => api.finance.setNoExtraCosts(bare.s.id, true)) === 409, 'NX-1 demo: a truck with cost lines cannot be marked');
  // MC-1: received with short and damaged cases
  const first = l.lines.find((y) => y.loadedQty > 5)!;
  const mixed = l.lines.map((y) => (y === first ? { productId: y.productId, expected: y.loadedQty, received: y.loadedQty - 3, damaged: 2, reason: 'Theft/pilferage', remarks: '3 missing, 2 broken' } : { productId: y.productId, expected: y.loadedQty, received: y.loadedQty, damaged: 0 }));
  const ack = await api.shipments.acknowledge(l.id, { receiverName: 'QA', lines: mixed });
  const each = M.landingPerCase((await import('../src/mock/db')).landingData(), bare.s.id)(first.productId);
  const t = (await api.finance.trips()).find((x) => x.shipment.id === bare.s.id)!;
  ok(t.deductions?.length === 1 && t.deductions[0].cases === 3 && near(t.deductions[0].amountUsd, 3 * each) && t.deductions[0].ackId === ack.id, 'MC-1 demo: 3 short × landing per case charged to the provider', [t.deductions, each]);
  ok(near(t.balance, t.transport - 3 * each - t.paid), 'MC-2 demo: the trip balance is lower', [t.balance, t.transport, t.paid]);
  ok(near(t.landingLines?.find((x) => x.productId === first.productId)?.perCase ?? 0, each), 'MC-1 demo: the landing per case is unchanged by the charge');
  const exp = (await api.warehouse.expenses({ warehouseId: ack.warehouseId })).filter((e) => e.ackId === ack.id);
  ok(exp.length === 1 && near(exp[0].amount, 2 * each) && /2 damaged$/.test(exp[0].note ?? ''), 'MC-3 demo: the warehouse expense is the 2 damaged cases only', exp);
  const mm = await import('../src/mock/money');
  mm.recordShort(ack, 'u-daniel');
  ok((await api.finance.trips()).find((x) => x.shipment.id === bare.s.id)!.deductions?.length === 1, 'MC-1 demo: run again = still one charge');
  const fee = (await api.finance.fees()).find((x) => x.shipmentId === bare.s.id);
  if (fee?.agreedUsd != null) ok(near(fee.deductedUsd ?? 0, 3 * each) && near(fee.balanceUsd ?? 0, fee.agreedUsd - 3 * each - fee.paidUsd), 'MC-2 demo: fee row balance lowered', fee);
  // MC-2: a payment above the lowered balance is refused
  const tr = t.costs.find((c) => c.kind === 'Transport');
  if (tr) {
    const left = Math.round((tr.amount - M.deductionIn(tr, 3 * each) - t.payments.filter((p) => p.costId === tr.id).reduce((a, p) => a + p.amount, 0)) * 100) / 100;
    const truck = api.ref().trucks.find((x) => x.id === l.truckId);
    if (left > 1 && truck) {
      const body = (amount: number) => ({ reference: 'QA-V370', kind: 'Payment' as const, method: 'Cash' as const, groups: [{ providerId: truck.providerId, lines: [{ shipmentId: bare.s.id, amount }] }] });
      ok(await status(() => api.finance.payMany(body(left + 1))) === 422, 'MC-2 demo: pay many above the lowered balance is refused', left);
      ok(await status(() => api.finance.pay(bare.s.id, tr.id, left + 1, 'QA-1')) === 422, 'MC-2 demo: a single payment too');
      const done = await api.finance.payMany(body(left));
      ok(done.payments.length === 1 && done.payments[0].amount === left, 'MC-2 demo: the lowered balance is paid in full', done);
    } else ok(true, 'MC-2 demo: (no balance left to try a payment)');
  }
}

console.log(failed ? `${failed} failed` : 'v3-70 ok'); process.exit(failed ? 1 : 0);
