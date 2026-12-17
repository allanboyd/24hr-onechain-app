// V3-71: the driver side on the web. Settings → Office phone (directors and the administrator, checked and cleaned), the
// driver's trip carries it; a position sent from My trip through /sync/batch moves the truck and a check-in by location is
// kept with its source; the old phone app address /app/ goes to the web app and its worker retires itself.
import { client, expectStatus, ok, section, type Env } from './harness';

export async function driverWebSuite(env: Env) {
  const c = client(env.base);
  const T = {
    dir: (await c.login('daniel')).accessToken, plan: (await c.login('kabonge')).accessToken,
    drv: (await c.login('+254702750019', '1234')).accessToken,
  };
  const req = (m: string, p: string, token: string, body?: unknown) => c.req(m, p, { token, body });

  section('V3-71 · Office phone');
  let r = await req('GET', '/field/driver', T.drv);
  ok(r.status === 200 && r.body.officePhone === '', 'no office phone yet: the trip says none', r.body.officePhone);
  expectStatus(await req('PUT', '/settings/money', T.plan, { officePhone: '+254700123456' }), 403, 'a planner cannot set it');
  expectStatus(await req('PUT', '/settings/money', T.dir, { officePhone: '07' }), 422, 'too short is refused');
  expectStatus(await req('PUT', '/settings/money', T.dir, { officePhone: 'call me' }), 422, 'words are refused');
  expectStatus(await req('PUT', '/settings/money', T.dir, { officePhone: 254 }), 422, 'a number type is refused');
  r = await req('PUT', '/settings/money', T.dir, { officePhone: '+254 (700) 123-456' });
  ok(r.status === 200 && r.body.officePhone === '+254700123456', 'a director saves it, spaces and brackets dropped', r.body);
  ok(r.body.maxTruckCases !== undefined && r.body.advanceApproval !== undefined, 'the other settings are kept', r.body);
  r = await req('GET', '/field/driver', T.drv);
  ok(r.body.officePhone === '+254700123456', "the driver's trip carries the office phone", r.body.officePhone);
  const audit = await env.sql`select summary from audit_log where record_type = 'settings' and record_id = 'money' order by at desc limit 1`;
  ok(audit[0]?.summary === 'Office phone: +254700123456', 'audited', audit[0]);
  r = await req('PUT', '/settings/money', T.dir, { officePhone: '' });
  ok(r.status === 200 && r.body.officePhone === '' && (await req('GET', '/field/driver', T.drv)).body.officePhone === '', 'cleared: no call button', r.body);

  section('V3-71 · Location from My trip');
  const work = (await req('GET', '/field/driver', T.drv)).body;
  const trip = work.trips.find((t: any) => !['Planned', 'Loaded'].includes(t.leg.status));
  ok(!!trip, 'seed: the driver has a trip on the road', work.trips.map((t: any) => t.leg.status));
  if (!trip) return;
  const leg = trip.leg;
  const at = new Date().toISOString();
  const batch = (items: unknown[]) => req('POST', '/sync/batch', T.drv, items.map((x: any, i) => ({ idempotencyKey: `qa-v371-${Date.now()}-${i}`, ...x })));
  // a ping on the road (far from every stop): the truck's last position moves, nothing is checked in
  r = await batch([{ op: 'positions', payload: { items: [{ legId: leg.id, lat: -4.5, lng: 39.5, at, accuracyM: 25 }] } }]);
  ok(r.status === 200 && r.body[0].status === 'applied' && r.body[0].result.events.length === 0, 'a position far from the stops: kept, no check-in', r.body[0]);
  let now = (await req('GET', '/field/driver', T.drv)).body.trips.find((t: any) => t.leg.id === leg.id).leg;
  ok(now.lastPing && now.lastPing.lat === -4.5 && now.lastPing.at === at, "the truck's last position is the phone's", now.lastPing);
  ok((await env.sql`select count(*)::int n from positions where leg_id = ${leg.id} and accuracy_m = 25`)[0].n === 1, 'stored with its accuracy');
  // a check-in by location (sent after the Undo time on the phone): source Location
  const next = now.passes.find((p: any) => !p.arrivedAt);
  r = await batch([{ op: 'leg.pass', payload: { legId: leg.id, checkpointId: next.checkpointId, kind: 'arrived', source: 'geofence' } }]);
  ok(r.body[0].status === 'applied', 'check-in by location applied', r.body[0]);
  now = (await req('GET', '/field/driver', T.drv)).body.trips.find((t: any) => t.leg.id === leg.id).leg;
  const p = now.passes.find((x: any) => x.checkpointId === next.checkpointId);
  ok(!!p.arrivedAt && p.source === 'geofence', 'the stop says it was recorded by location', p);

  section('V3-71 · Old phone app address');
  const root = env.base.replace(/\/v1\/?$/, '');
  const res = await fetch(`${root}/app/`, { redirect: 'manual' });
  ok(res.status === 302 && res.headers.get('location') === '/', '/app/ redirects to the web app', res.status);
  const deep = await fetch(`${root}/app/index.html?phone=1`, { redirect: 'manual' });
  ok(deep.status === 302 && deep.headers.get('location') === '/', 'any /app/ address redirects', deep.status);
  const sw = await fetch(`${root}/app/sw.js`);
  const js = await sw.text();
  ok(sw.status === 200 && /javascript/.test(sw.headers.get('content-type') ?? '') && /unregister\(\)/.test(js), 'the old worker is replaced by one that removes itself', sw.status);
}
