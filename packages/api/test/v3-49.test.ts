// V3-49: web audit fixes of 8 Dec 2026. One shipment status on every screen (UI-A2), one "plan used" (UI-A7), one count
// of trips without an agreed price (UI-A9) and the minus in front of money (UI-A11). Run: npx tsx packages/api/test/v3-49.test.ts
import * as api from '../src/index';
import * as R from '../src/rules';
import { planUsedPct } from '../src/reports';
import { truckDesk } from '../src/trucks';
import { fmtUsd } from '../../ui/src/format';
import type { Leg, Shipment } from '../src/types';
let failed = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };

// ---- UI-A2: an arrived truck is "Arrived", not "Delayed", and stays on the board until it is signed for -------------
{
  const H = 3600e3, now = Date.parse('2026-12-08T12:00:00Z');
  const leg = { id: 'l1', routeId: 'r', truckId: 't', driverId: 'd', fromId: 'a', toId: 'b', status: 'Arrived', plannedArrival: new Date(now - 70 * 24 * H).toISOString(), departedAt: new Date(now - 75 * 24 * H).toISOString(),
    passes: [{ checkpointId: 'a', plannedAt: new Date(now - 75 * 24 * H).toISOString(), arrivedAt: new Date(now - 75 * 24 * H).toISOString(), departedAt: new Date(now - 75 * 24 * H).toISOString() }, { checkpointId: 'b', plannedAt: new Date(now - 72 * 24 * H).toISOString(), arrivedAt: new Date(now - 70 * 24 * H).toISOString() }],
    lines: [], issues: [] } as unknown as Leg;
  const sh = { id: 's', legs: [leg] } as unknown as Shipment;
  const stops = () => [{ checkpointId: 'a', hoursFromStart: 0 }, { checkpointId: 'b', hoursFromStart: 10 }] as never;
  ok(R.deriveShipmentStatus(sh, 'z', stops, now) === 'Arrived', 'UI-A2 rules: a truck that arrived late reads Arrived, not Delayed', R.deriveShipmentStatus(sh, 'z', stops, now));
}
await api.auth.login('u-daniel', '');
const ships = await api.shipments.list();
// The demo's unsigned arrival from the history (its own truck since the merge, so tests never meet it as a busy truck).
const s1059 = ships.find((s) => s.id.startsWith('h-shp') && s.legs.at(-1)!.status === 'Arrived' && !s.legs.at(-1)!.ackId);
ok(s1059?.status === 'Arrived', 'UI-A2 the unsigned arrival from the history shows Arrived on the shipment page and in the truck drawer', s1059?.status);
// The case from the audit: its truck (KBV 894T, t1) has since left on a new trip.
const shipsX = ships.map((s) => (s.id === s1059?.id ? { ...s, legs: s.legs.map((l) => ({ ...l, truckId: 't1' })) } : s));
const r = api.ref();
const rows = truckDesk({ trucks: r.trucks, providers: r.providers, drivers: r.drivers, waiting: await api.loading.waiting(), shipments: shipsX, checkpoints: r.checkpoints, suppliers: r.suppliers, stopsOf: (id) => r.routes.find((x) => x.id === id)?.stops ?? [] });
const arrived = rows.filter((x) => x.state === 'Arrived');
ok(arrived.some((x) => x.shipmentRef === s1059?.ref), 'UI-A2 Truck desk: the unsigned arrival is in the Arrived lane although KBV 894T left on a new trip', arrived.map((x) => x.shipmentRef));
const kbv = rows.filter((x) => x.truck.reg === 'KBV 894T');
ok(kbv[0]?.state !== 'Arrived' && kbv[0]?.shipmentRef !== s1059?.ref, 'UI-A2 the truck\'s own row stays on its current trip, first', kbv.map((x) => `${x.state} ${x.shipmentRef}`));
const unsigned = ships.filter((s) => s.legs.some((l) => l.status === 'Arrived'));
ok(arrived.length === unsigned.length, 'UI-A2 one Arrived card per shipment waiting for the receiver', [arrived.length, unsigned.length]);
await api.auth.login('u-testfie', '');
{
  const fb = (await api.dashboards.get(['fleet-board'])).results['fleet-board']!.data as { cards: { column: string; shipmentId?: string }[] };
  ok(fb.cards.some((c) => c.column === 'arrived' && c.shipmentId === s1059?.id), 'UI-A2 Testfie\'s Home: "Arrived, not signed for" counts the unsigned arrival', fb.cards.filter((c) => c.column === 'arrived'));
}

// ---- UI-A7: plan used = ordered against a plan line ÷ planned, on every screen ------------------------------------------
await api.auth.login('u-daniel', '');
{
  const y = new Date().getUTCFullYear();
  const pv = await api.reports.plannedVsActual({ from: `${y}-01-01`, to: `${y}-12-31` });
  const onPlan = pv.lines.filter((l) => l.planId).reduce((a, l) => a + l.ordered, 0);
  const off = pv.lines.filter((l) => !l.planId).reduce((a, l) => a + l.ordered, 0);
  ok(pv.measures.ordered === onPlan && pv.measures.unplanned === off, 'UI-A7 ordered counts the plan lines only; orders outside a plan are apart', [pv.measures.ordered, onPlan, pv.measures.unplanned, off]);
  ok(pv.measures.usedPct === planUsedPct(pv.measures.planned, pv.measures.ordered) && pv.measures.remaining === pv.measures.planned - pv.measures.ordered, 'UI-A7 used % and still to order come from the same two numbers', pv.measures);
  // the Period plans screen: figures per plan from the plan lines; the companies' rows (Reports > Companies) are the same sums
  const byPlan = new Map<string, { planned: number; ordered: number; entityId: string }>();
  for (const l of pv.lines) if (l.planId) { const f = byPlan.get(l.planId) ?? { planned: 0, ordered: 0, entityId: l.entityId }; f.planned += l.planned; f.ordered += l.ordered; byPlan.set(l.planId, f); }
  for (const [e, m] of Object.entries(pv.byEntity ?? {})) {
    const ps = [...byPlan.values()].filter((f) => f.entityId === e);
    const planned = ps.reduce((a, f) => a + f.planned, 0), ordered = ps.reduce((a, f) => a + f.ordered, 0);
    ok(Math.abs(m.planned - planned) <= ps.length && m.ordered === ordered && Math.abs(m.usedPct - planUsedPct(planned, ordered)) < 0.6, `UI-A7 ${e}: the company row and its plans agree (${m.usedPct}%)`, [m, planned, ordered]);
  }
  const ex = (await api.dashboards.get(['mgmt-exec'], { from: `${y}-01-01T00:00:00Z`, to: new Date(Date.now() + 864e5).toISOString() })).results['mgmt-exec']!.data as { good: { key: string; text: string }[]; decisions: { key: string; text: string }[] };
  const line = [...ex.good, ...ex.decisions].find((x) => x.key.startsWith('plans-'));
  ok(!line || /of the cases planned for this period are ordered/.test(line.text), 'UI-A7 Executive report names what the percentage is of', line?.text);
}

// ---- UI-A9: one count of trips without an agreed price -------------------------------------------------------------------
{
  const res = (await api.dashboards.get(['agreed-vs-actual', 'truck-expenses'], { from: '2026-01-01T00:00:00Z', to: new Date(Date.now() + 864e5).toISOString() })).results;
  const a = (res['agreed-vs-actual']!.data as { noAgreed?: number }).noAgreed, b = (res['truck-expenses']!.data as { noAgreed?: number }).noAgreed;
  ok(typeof a === 'number' && a === b, 'UI-A9 the Fees KPI and the footnote under the trip expenses count the same trips', [a, b]);
}

// ---- UI-A11: the minus in front of the dollar sign --------------------------------------------------------------------------
ok(fmtUsd(-8972) === '-$8,972' && fmtUsd(-2.58, 2) === '-$2.58', 'UI-A11 negative money reads -$8,972 and -$2.58', [fmtUsd(-8972), fmtUsd(-2.58, 2)]);
ok(fmtUsd(1250.5, 2) === '$1,250.50' && fmtUsd(null) === '-' && fmtUsd(-0.4) === '$0', 'UI-A11 positive, unknown and rounding to zero', [fmtUsd(1250.5, 2), fmtUsd(null), fmtUsd(-0.4)]);

console.log(failed ? `\n${failed} FAILED` : '\nall V3-49 checks passed');
if (failed) process.exit(1);
