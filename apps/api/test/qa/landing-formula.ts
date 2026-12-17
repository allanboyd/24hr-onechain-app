// V3-72: the landing formula is the default (by cases) and stored "full on each product" rows switch unless a director
// chose it (migration 0038); Edit shipment picks trucks by the cases limit of Settings, as at loading, not by capacity.
import fs from 'node:fs';
import path from 'node:path';
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function landingFormulaSuite(env: Env) {
  const c = client(env.base);
  const T = { dir: (await c.login('daniel')).accessToken, tf: (await c.login('testfie')).accessToken };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });

  section('V3-72 · LF-2 stored "full" switches to by cases unless a director chose it');
  const migration = fs.readFileSync(path.resolve(__dirname, '../../drizzle/0038_landing_by_cases.sql'), 'utf8');
  const split = async () => (await env.sql`select value->>'commonSplit' as s from settings where key = 'money'`)[0]?.s ?? null;
  const store = async (s: string) => { const value = { advanceApproval: false, maxTruckCases: 5000, minTruckCases: 0, commonSplit: s };
    await env.sql`insert into settings (key, value) values ('money', ${env.sql.json(value)}) on conflict (key) do update set value = ${env.sql.json(value)}`; };
  const CHOSE = 'Common trip costs on each product: full on each product';
  await env.sql`delete from audit_log where record_type = 'settings' and record_id = 'money' and summary = ${CHOSE}`;
  let r = await req('GET', '/settings/money', T.dir);
  ok(r.status === 200 && (r.body.commonSplit ?? 'cases') === 'cases', 'nothing stored: by cases', r.body);
  await store('full'); await env.sql.unsafe(migration);
  ok(await split() === 'cases', 'the old default "full" (never chosen) becomes by cases');
  r = await req('GET', '/settings/money', T.dir);
  ok(r.body.maxTruckCases === 5000 && r.body.commonSplit === 'cases', 'the other settings are kept', r.body);
  await store('value'); await env.sql.unsafe(migration);
  ok(await split() === 'value', '"by value" is a choice and stays');
  r = await req('PUT', '/settings/money', T.dir, { commonSplit: 'full' });
  const audited = await waitFor(async () => (await env.sql`select 1 from audit_log where record_type = 'settings' and record_id = 'money' and summary = ${CHOSE}`).length === 1);
  ok(r.status === 200 && audited, 'a director chooses full on each product (audited)', r.body);
  await env.sql.unsafe(migration);
  ok(await split() === 'full', 'a director\'s "full" stays');
  await req('PUT', '/settings/money', T.dir, { commonSplit: 'cases' });

  section('V3-72 · ES-1 Edit shipment: the cases limit of Settings, not the truck capacity');
  const ref = (await req('GET', '/ref', T.tf)).body;
  const list = (await req('GET', '/shipments', T.tf)).body as any[];
  const legs = await env.sql`select truck_id, driver_id, status from legs`;
  const busy = new Set(legs.filter((l) => !['Acknowledged', 'Cancelled'].includes(l.status)).map((l) => l.truck_id));
  const queued = new Set((await env.sql`select truck_id from waiting_entries where status in ('Waiting', 'Assigned')`).map((x) => x.truck_id));
  const sh = list.find((s) => s.legs.some((l: any) => !['Acknowledged', 'Cancelled', 'Arrived', 'Planned'].includes(l.status)) && s.status !== 'Acknowledged');
  const leg = sh?.legs.find((l: any) => !['Acknowledged', 'Cancelled'].includes(l.status));
  const cases = leg ? leg.lines.reduce((a: number, l: any) => a + l.loadedQty, 0) : 0;
  // a free truck whose usual capacity is below the load
  const free = ref.trucks.find((t: any) => !busy.has(t.id) && !queued.has(t.id) && t.active !== false && t.maxCases == null && t.capacityCases < cases);
  ok(!!sh && !!free && cases > 1, 'seed: a shipment on its way and a free truck smaller than its load', { sh: sh?.ref, free: free && [free.id, free.capacityCases], cases });
  if (!sh || !free) return;
  await req('PUT', '/settings/money', T.dir, { maxTruckCases: cases - 1 });
  r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { truckId: free.id });
  ok(r.status === 422 && new RegExp(`carries at most ${(cases - 1).toLocaleString('en-US')} cases; this shipment carries ${cases.toLocaleString('en-US')}\\. Pick another truck`).test(r.body?.detail), 'above the Settings limit: refused with the limit', r.body);
  await req('PUT', '/settings/money', T.dir, { maxTruckCases: Math.max(5000, cases) });
  r = await req('PATCH', `/shipments/${sh.id}`, T.tf, { truckId: free.id });
  ok(r.status === 200 && r.body.legs.find((l: any) => l.id === leg.id)?.truckId === free.id, 'within the limit: a truck of a smaller usual capacity takes the shipment', r.body?.legs);
  expectStatus(await req('PUT', '/settings/money', T.dir, { maxTruckCases: 5000 }), 200, 'limit back to 5,000');
}
