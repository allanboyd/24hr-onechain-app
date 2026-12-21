// V3-47: business rules on the server too (the mock runs the same rules): receipts, money, busy trucks, part loads.
import * as api from '../src/index';
import * as R from '../src/rules';
import type { FxRate } from '../src/types';
import { loadingCheck, toUsdSoft } from '../src/rules';
import { partLoadReasonOk, PART_LOAD_REASONS, NOT_COUNTED, discrepancyText, ackInputError, eventDateError, onTripError, saleCurrencyError, salePaidError, withMissingLines } from '../src/checks';
let failed = 0; const ok = (c: unknown, m: string) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };
const status = async (f: () => Promise<unknown>) => { try { await f(); return 200; } catch (e) { return (e as { status?: number }).status ?? 500; } };
const NOW = Date.parse('2026-12-08T10:00:00Z');

// ---- QA-2..QA-6: the receipt as sent -----------------------------------------------------------------------------------
const truck = [{ productId: 'a', loadedQty: 100 }, { productId: 'b', loadedQty: 50 }];
const ln = (productId: string, received: number, damaged = 0, extra = {}) => ({ productId, received, damaged, ...extra });
ok(ackInputError(truck, { receiverName: 'Asie', lines: [ln('a', 100), ln('b', 50)] }, NOW) === undefined, 'a full receipt passes');
ok(ackInputError(truck, { receiverName: 'Asie', lines: [ln('a', 95, 2)] }, NOW) === 'Pick the reason and say what happened for each line', 'QA-2 a short line without a reason is refused');
ok(ackInputError(truck, { receiverName: 'Asie', lines: [ln('a', 95, 2, { reason: 'Poor stacking' })] }, NOW) === 'Pick the reason and say what happened for each line', 'QA-2 a reason without what happened is refused');
ok(ackInputError(truck, { receiverName: 'Asie', lines: [ln('a', 95, 2, { reason: 'Poor stacking', remarks: '5 short, 2 crushed' })] }, NOW) === undefined, 'QA-2 with the reason and what happened it goes');
ok(ackInputError(truck, { receiverName: 'Asie', lines: [ln('a', 50), ln('a', 50)] }, NOW) === 'Count each product once', 'QA-4 a product counted twice is refused');
ok(ackInputError(truck, { receiverName: 'Asie', lines: [ln('a', 5000, 0, { reason: 'Other', remarks: 'x' })] }, NOW) === 'More received than loaded. Count again', 'QA-5 more received than loaded is refused');
ok(ackInputError(truck, { receiverName: 'Asie', at: 'not-a-date', lines: [ln('a', 100)] }, NOW) === 'The receipt date is not a valid date', 'QA-6 a bad date is refused (no 500)');
ok(ackInputError(truck, { receiverName: 'Asie', at: '2030-01-01T00:00:00Z', lines: [ln('a', 100)] }, NOW) === 'The receipt date cannot be in the future', 'QA-6 a future date is refused');
ok(ackInputError(truck, { receiverName: 'Asie', at: '2026-12-08T10:03:00Z', lines: [ln('a', 100)] }, NOW) === undefined, 'QA-6 a few minutes of clock difference is fine');
ok(R.ackProblems([{ productId: 'a', expected: 10, received: 11, damaged: 0, reason: 'Other', remarks: 'x' }])[0] === 'More received than loaded. Count again', 'QA-5 the forms say it before sending (ackProblems)');
{ const all = withMissingLines(truck, [ln('a', 100)]);
  ok(all.length === 2 && all[1].productId === 'b' && all[1].received === 0 && all[1].remarks === NOT_COUNTED, 'QA-3 a product left off the receipt is short: 0 received, marked');
  const text = discrepancyText(all.map((l) => ({ ...l, expected: l.productId === 'a' ? 100 : 50 })), (p) => p.toUpperCase());
  ok(text === 'B not counted (50 cases)', 'QA-3 the planner notice names the product not counted', text); }
ok(eventDateError(undefined) === undefined && eventDateError('') === undefined, 'QA-6 no date = now');

// ---- QA-11 / QA-12: sales money ----------------------------------------------------------------------------------------
const rates: FxRate[] = [{ currency: 'KES', month: '2026-11', avg: 129, closing: 129 }];
ok(saleCurrencyError(undefined, rates, NOW) === undefined && saleCurrencyError('USD', rates, NOW) === undefined && saleCurrencyError('KES', rates, NOW) === undefined, 'QA-11 USD, or a currency with an approved rate');
ok(saleCurrencyError('XYZ', rates, NOW) === 'No approved exchange rate for XYZ. A director adds it under Settings, Exchange rates', 'QA-11 an unknown currency is refused with a clear message');
ok(saleCurrencyError('usd!', rates, NOW) === 'Pick the currency from the list', 'QA-11 a currency that is not a code is refused');
ok(toUsdSoft(100, 'XYZ', rates, NOW) === 0 && toUsdSoft(129, 'KES', rates, NOW) === 1, 'QA-11 totals fail soft on a row with no rate');
ok(salePaidError([{ qty: 1, price: 10 }], 500) === 'Paid is more than the sale total of 10.00', 'QA-12 paid above the total is refused');
ok(salePaidError([{ qty: 1, price: 10 }], 10) === undefined && salePaidError([{ qty: 1, price: 10 }], undefined) === undefined, 'QA-12 paid in full or nothing is fine');

// ---- QA-9: busy trucks ---------------------------------------------------------------------------------------------------
ok(onTripError({ id: 't1', reg: 'KBV 894T' }, [{ truckId: 't1', status: 'Arrived' }]) === 'KBV 894T is on a trip. It can load again once its goods are received', 'QA-9 a truck whose goods are not received is on a trip');
ok(onTripError({ id: 't1', reg: 'KBV 894T' }, [{ truckId: 't1', status: 'Acknowledged' }, { truckId: 't2', status: 'In transit' }]) === undefined, 'QA-9 received, or another truck: free');

// ---- QA-14: part loads below the truck minimum -----------------------------------------------------------------------------
const cfg = { ...R.defaultConfig.loading, allowancePct: 10 };
const small = [{ planLineId: 'a', productId: 'p', orderedQty: 2000 }]; // an older order under the 2,500 minimum
{ const c = loadingCheck(small, { a: 2000 }, [], 0, cfg, { minCases: 2500, maxCases: 4000 });
  ok(c.underMin && c.needsReason && c.error === 'Below the 2,500-case minimum for this truck. Pick why it loads less, or fill the truck', 'QA-14 below the minimum asks why'); }
{ const c = loadingCheck(small, { a: 2000 }, [], 0, cfg, { minCases: 2500, maxCases: 4000, partLoadReason: 'Order is less than a full truck' });
  ok(!c.error && c.underMin && c.partLoadReason === 'Order is less than a full truck', 'QA-14 with a reason from the list it loads'); }
ok(!partLoadReasonOk('Because'), 'QA-14 a reason not on the list does not count (server and demo refuse it)');
ok(/allowance/.test(loadingCheck(small, { a: 1000 }, [], 0, cfg, { minCases: 2500, maxCases: 4000, partLoadReason: 'Other' }).error ?? ''), 'QA-14 the order allowance still applies');
ok(!loadingCheck([{ planLineId: 'a', productId: 'p', orderedQty: 3000 }], { a: 3000 }, [], 0, cfg, { minCases: 2500, maxCases: 4000 }).underMin, 'QA-14 a full truck is not a part load');
ok(PART_LOAD_REASONS.every(partLoadReasonOk) && !partLoadReasonOk(''), 'QA-14 the reasons list');
ok(R.truckCasesError([{ truckNo: 1, qty: 2000 }], 4000, [], 2500) !== undefined, 'QA-14 the minimum still applies when the order is planned');

// ---- the demo (mock client) behaves like the API -------------------------------------------------------------------------
await api.auth.login('u-testfie', '');
{ const busy = await api.loading.busyTrucks();
  ok(busy.some((b) => b.truckId === 't5' && b.why === 'trip') && busy.some((b) => b.truckId === 't6' && b.why === 'queued'), 'UI-A1 busy trucks: on a trip and in a queue');
  ok(busy.every((b) => !/SHP-|PO-/.test(b.place)), 'UI-A1 only where the truck is, no other company refs'); }
await api.auth.login('u-joel', '');
{ const busy = await api.loading.busyTrucks(); ok(busy.some((b) => b.truckId === 't10'), 'FA-2 a loader sees trucks busy in any company too (Kivu truck T 733 DKL)'); }
await api.auth.login('u-asie', '');
ok((await api.loading.busyTrucks()).every((b) => !/SHP-|PO-/.test(b.place)), 'busy trucks: V3-85 also for the goods transfer truck pickers (no refs)');
await api.auth.login('u-drv1', '');
ok((await api.loading.busyTrucks()).length === 0, 'busy trucks: not for drivers');

await api.auth.login('u-daniel', '');
{ const st = (await api.inventory.stock()).find((r) => r.closing > 5)!;
  const sale = (x: Record<string, unknown>) => api.sales.create({ warehouseId: st.warehouseId, entityId: st.entityId, kind: 'Cash', customer: 'QA buyer', lines: [{ productId: st.productId, qty: 1, price: 10 }], paid: 0, at: new Date().toISOString(), ...x } as never);
  ok(await status(() => sale({ currency: 'XYZ' })) === 422, 'QA-11 demo: a sale in an unknown currency is refused');
  ok(await status(() => sale({ currency: 'USD', paid: 500 })) === 422, 'QA-12 demo: paid above the total is refused');
  ok(await status(() => sale({ currency: 'USD', at: '2030-01-01T00:00:00Z' })) === 422, 'QA-6 demo: a sale in the future is refused');
  ok(await status(() => sale({ currency: 'USD', paid: 10 })) === 200, 'demo: a normal sale goes'); }

// receipts in the demo: a truck still on its way, counted by a director (RC-1)
{ const legs = (await api.shipments.list()).flatMap((s) => s.legs.map((l) => ({ s, l }))).filter((x) => x.l.status !== 'Acknowledged' && x.l.status !== 'Cancelled' && x.l.lines.length >= 2);
  const { l, s } = legs[0];
  await api.finance.saveCostSheet(s.id, { currency: 'USD', lines: [{ item: 'Entry cards', qty: 1, unitPrice: 20 }] }); // V3-67: costs before receiving
  const all = l.lines.map((x) => ({ productId: x.productId, expected: x.loadedQty, received: x.loadedQty, damaged: 0 }));
  ok(await status(() => api.shipments.acknowledge(l.id, { receiverName: 'QA', lines: [all[0], all[0]] })) === 422, 'QA-4 demo: duplicate lines refused');
  ok(await status(() => api.shipments.acknowledge(l.id, { receiverName: 'QA', lines: [{ ...all[0], received: all[0].expected + 1, reason: 'Other', remarks: 'x' }] })) === 422, 'QA-5 demo: over-receipt refused');
  ok(await status(() => api.shipments.acknowledge(l.id, { receiverName: 'QA', lines: [{ ...all[0], received: all[0].expected - 1 }] })) === 422, 'QA-2 demo: short without a reason refused');
  const ack = await api.shipments.acknowledge(l.id, { receiverName: 'QA', lines: [all[0]] });
  ok(ack.lines.length === l.lines.length && ack.lines.some((x) => x.remarks === NOT_COUNTED && x.received === 0) && ack.hasDiscrepancy, 'QA-3 demo: a product left off is short and flagged'); }

// QA-14 in the demo: an older order under the new 2,500 minimum loads once the loader says why; the planner is told
await api.auth.login('u-daniel', '');
await api.settings.setMoney({ minTruckCases: 2500, maxTruckCases: 4000 });
await api.auth.login('u-joel', '');
{ const ld = (await api.loading.list('s-kbl')).find((l) => l.status === 'Pending' && !l.blocked && l.lines.reduce((a, x) => a + x.orderedQty, 0) < 2500)!;
  const busy = new Set((await api.loading.busyTrucks()).filter((b) => b.why === 'trip').map((b) => b.truckId));
  const truck = api.ref().trucks.find((t) => !busy.has(t.id) && !t.minCases && t.active !== false)!;
  const go = (x: Record<string, unknown> = {}) => api.loading.confirm(ld.id, { truckId: truck.id, driverId: truck.defaultDriverId ?? 'd3', loadedQty: {}, documents: [], ...x });
  let msg = ''; try { await go(); } catch (e) { msg = (e as Error).message; }
  ok(/Pick why it loads less/.test(msg), 'QA-14 demo: below the minimum the loader is asked why', msg);
  let onTrip = ''; try { await api.loading.confirm(ld.id, { truckId: [...busy][0], driverId: 'd3', loadedQty: {}, documents: [], partLoadReason: 'Other' }); } catch (e) { onTrip = (e as Error).message; }
  ok(/is on a trip/.test(onTrip), 'QA-9 demo: a truck on a trip is not loaded', onTrip);
  const sh = await go({ partLoadReason: 'Order is less than a full truck' });
  ok(!!sh.ref, 'QA-14 demo: with a reason it loads');
  await api.auth.login('u-kabonge', '');
  ok((await api.notifications.list()).some((n) => n.title === 'Part load' && n.body.includes('Order is less than a full truck')), 'QA-14 demo: the planner is told'); }
await api.auth.login('u-daniel', '');
await api.settings.setMoney({ minTruckCases: 0, maxTruckCases: 5000 });

// QA-10 / QA-9 in the demo: a goods transfer that empties a product raises Low stock; a busy truck is refused
await api.auth.login('u-testfie', '');
const tripTruck = (await api.loading.busyTrucks()).find((b) => b.why === 'trip')!.truckId;
await api.auth.login('u-asie', '');
{ const st = (await api.inventory.stock()).filter((r) => r.warehouseId === 'w-kgl' && r.closing > 0).sort((a, b) => b.closing - a.closing)[0];
  const raise = (qty: number) => api.reexports.create({ fromWarehouseId: 'w-kgl', entityId: st.entityId, lines: [{ productId: st.productId, qty, price: 30 }] });
  const o = await raise(st.closing).catch((e) => raise(Number(/Only (\d+)/.exec((e as Error).message)?.[1] ?? 1))); // all that is held
  const before = (await api.notifications.list()).filter((n) => n.title === 'Low stock').length;
  ok(await status(() => api.reexports.load(o.id, { truckId: tripTruck, driverId: 'd5' })) === 409, 'QA-9 demo: a goods transfer on a truck still on a trip is refused');
  await api.reexports.load(o.id, { market: { company: 'QA movers', reg: 'RAC 101Q', driverName: 'QA driver' } });
  const after = (await api.notifications.list()).filter((n) => n.title === 'Low stock').length;
  ok(after > before, 'QA-10 demo: moving the stock out raises Low stock', [before, after]); }

console.log(failed ? `${failed} failed` : 'v3-47 ok'); process.exit(failed ? 1 : 0);
