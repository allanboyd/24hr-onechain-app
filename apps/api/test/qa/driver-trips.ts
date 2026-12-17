// V3-74: My trips on the driver's phone. GET /field/driver/trips lists every trip the signed-in driver drove, finished
// and cancelled ones too, in every company the driver drove for (also when the account is tied to one company or sends one
// company), with the stops and the receipt in cases (no prices). Never another driver's trips; other accounts get 403.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function driverTripsSuite(env: Env) {
  const c = client(env.base);
  const T = {
    mawazi: (await c.login('+254702750019', '1234')).accessToken, plan: (await c.login('kabonge')).accessToken,
    recv: (await c.login('asie')).accessToken, dir: (await c.login('daniel')).accessToken,
  };
  const req = (m: string, p: string, token: string, headers?: Record<string, string>) => c.req(m, p, { token, headers });
  const ids = async (name: string) => (await env.sql`select id from drivers where name = ${name}`)[0]?.id as string;

  section('V3-74 · My trips');
  const mawaziId = await ids('Mawazi K'), josephId = await ids('Joseph Mugisha');
  let r = await req('GET', '/field/driver/trips', T.mawazi);
  ok(r.status === 200 && r.body.driver?.id === mawaziId, 'a driver gets My trips', r.status);
  const mine = r.body.trips as any[];
  ok(mine.length >= 10 && mine.every((t) => t.leg.driverId === mawaziId), `only his own trips (${mine.length})`, mine.map((t) => t.leg.driverId));
  const legs = await env.sql`select count(*)::int n from legs where driver_id = ${mawaziId}`;
  ok(mine.length === legs[0].n, `every trip he drove, finished ones too (${legs[0].n} in the database)`, mine.length);
  ok(mine.some((t) => t.leg.status === 'Acknowledged'), 'finished (received) trips are listed');
  ok(!['Acknowledged', 'Cancelled'].includes(mine[0].leg.status), 'the trip on the go comes first', mine[0].leg.status);
  const done = mine.filter((t) => t.leg.status === 'Acknowledged');
  const start = (t: any) => Date.parse(t.leg.passes[0]?.departedAt ?? t.leg.departedAt ?? t.leg.plannedArrival);
  ok(done.every((t, i) => i === 0 || start(done[i - 1]) >= start(t)), 'finished trips newest first');
  ok(mine.every((t) => Array.isArray(t.leg.passes) && t.checkpoints.length === t.leg.passes.length), 'each trip has its stops and their places');
  const withSource = done.flatMap((t) => t.leg.passes).filter((p: any) => p.arrivedAt);
  ok(withSource.length > 0, 'stops carry their In times (who recorded each one is in source)');
  const rec = done.find((t) => t.receipt);
  ok(!!rec && typeof rec.receipt.received === 'number' && typeof rec.receipt.expected === 'number' && rec.receipt.receiverName !== undefined, 'a finished trip has its receipt in cases', rec?.receipt);
  ok(!JSON.stringify(rec?.receipt ?? {}).match(/signature|photos|price|amount/i), 'the receipt has no signature, photos or prices', rec?.receipt);

  section('V3-74 · Every company the driver drove for');
  // Joseph Mugisha drove for two companies. Tie his account to one: My trips still lists both.
  await env.sql`update users set entity_ids = '{e-nud}' where phone = '+256711000002'`;
  const joseph = (await c.login('+256711000002', '1234')).accessToken;
  r = await req('GET', '/field/driver/trips', joseph);
  const jt = r.body.trips as any[];
  const cos = new Set(jt.map((t) => t.shipment.entityId));
  ok(r.status === 200 && cos.size >= 2, `his trips of every company (${[...cos].join(', ')})`, [...cos]);
  ok(jt.every((t) => t.leg.driverId === josephId), 'still only his own trips');
  r = await req('GET', '/field/driver/trips', joseph, { 'x-entity-id': 'e-nud' });
  ok(r.status === 200 && new Set((r.body.trips as any[]).map((t) => t.shipment.entityId)).size >= 2, 'a company sent in the request does not hide his other trips', r.status);
  ok(!jt.some((t) => mine.some((m) => m.leg.id === t.leg.id)), "never another driver's trips (Joseph and Mawazi share none)");
  r = await req('GET', '/field/driver/trips', T.mawazi);
  ok(!(r.body.trips as any[]).some((t) => t.leg.driverId === josephId), 'Mawazi never sees Joseph\'s trips');
  await env.sql`update users set entity_ids = '{}' where phone = '+256711000002'`;

  section('V3-74 · Notices');
  r = await req('GET', '/notifications', T.mawazi);
  ok(r.status === 200 && Array.isArray(r.body), 'a driver reads his notices (Profile → Notices)', r.status);
  ok((r.body as any[]).every((n) => !n.forRoles?.length || n.forRoles.includes('driver')), 'no office notices in the driver\'s list', r.body);

  section('V3-74 · Other accounts');
  expectStatus(await req('GET', '/field/driver/trips', T.plan), 403, 'a planner gets 403');
  expectStatus(await req('GET', '/field/driver/trips', T.recv), 403, 'a receiver gets 403');
  expectStatus(await req('GET', '/field/driver/trips', T.dir), 403, 'a director gets 403 (the office sees trips on Shipments)');
  expectStatus(await c.req('GET', '/field/driver/trips'), 401, 'signed out: 401');
}
