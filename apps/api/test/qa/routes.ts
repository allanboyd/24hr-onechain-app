// V3-51: routes and checkpoints added and edited (Kabonge, directors); a stop list change refused while a truck is on
// the route (timings still allowed); places without a pin (checkpoints, suppliers, warehouses) and the GPS path past them.
import { client, expectStatus, ok, section, waitFor, type Env } from './harness';

export async function routesSuite(env: Env) {
  const c = client(env.base);
  const T = {
    dir: (await c.login('daniel')).accessToken, kab: (await c.login('kabonge')).accessToken, joel: (await c.login('joel')).accessToken,
    asie: (await c.login('asie')).accessToken, drv1: (await c.login('+254702750019', '1234')).accessToken,
  };
  const app = { 'x-channel': 'app', 'x-app-version': '1.0.0' };
  const req = (m: string, p: string, token: string, body?: unknown, headers: Record<string, string> = {}) => c.req(m, p, { token, body, headers });
  const refRes = await req('GET', '/ref', T.kab);
  const ref = refRes.body; const etag0 = refRes.headers.get('etag');
  const audit = (type: string, id: string, min = 1) => waitFor(async () => { const rows = await env.sql`select summary, before, after from audit_log where record_type = ${type} and record_id = ${id} order by at, id`; return rows.length >= min ? rows : null; });

  section('V3-51 · RC-1 checkpoints');
  let r = await req('POST', '/masterdata/checkpoints', T.kab, { name: 'QA Busia border', kind: 'border', country: 'Kenya', lat: 0.4608, lng: 34.0921, radiusM: 600 });
  expectStatus(r, 201, 'Kabonge adds a border checkpoint');
  const busia = r.body;
  ok(busia.code === 'QA' && busia.aliases.includes('BUSIA') && busia.country === 'KE', 'SMS codes made from the name, country as a code', busia);
  const [g] = await env.sql`select ST_Y(geog::geometry) lat, ST_X(geog::geometry) lng from checkpoints where id = ${busia.id}`;
  ok(Math.abs(g.lat - 0.4608) < 1e-6 && Math.abs(g.lng - 34.0921) < 1e-6, 'the geofence point (geog) is set', g);
  expectStatus(await req('POST', '/masterdata/checkpoints', T.kab, { name: 'qa busia BORDER', kind: 'border', country: 'KE' }), 409, 'the same name in the same country is refused');
  for (const [body, why] of [
    [{ name: 'QA x', kind: 'town', country: 'Kenya', lat: 95, lng: 30 }, 'latitude out of range'],
    [{ name: 'QA x', kind: 'town', country: 'Kenya', lat: 1 }, 'latitude without longitude'],
    [{ name: 'QA x', kind: 'town', country: 'Kenya', radiusM: 10 }, 'radius below 50 m'],
    [{ name: 'QA x', kind: 'town', country: 'Kenya', radiusM: 9000 }, 'radius above 5,000 m'],
    [{ name: 'QA x', kind: 'warehouse', country: 'Kenya' }, 'a warehouse checkpoint (the warehouse form keeps those)'],
    [{ name: ' ', kind: 'town', country: 'Kenya' }, 'no name'],
  ] as const) expectStatus(await req('POST', '/masterdata/checkpoints', T.kab, body), 422, `refused: ${why}`);
  r = await req('POST', '/masterdata/checkpoints', T.kab, { name: 'QA Busia town', kind: 'town', country: 'Kenya' });
  expectStatus(r, 201, 'a checkpoint without a location is saved');
  const town = r.body;
  ok(town.lat === null && town.lng === null && town.code === 'QA2', 'no pin; the code QA is taken so it gets QA2', town);
  ok((await env.sql`select geog is null n from checkpoints where id = ${town.id}`)[0].n === true, 'no geofence point in the database');
  r = await req('PATCH', `/masterdata/checkpoints/${town.id}`, T.kab, { lat: 0.47, lng: 34.1 });
  ok(r.status === 200 && r.body.lat === 0.47 && (await env.sql`select geog is not null n from checkpoints where id = ${town.id}`)[0].n === true, 'a pin added later sets the geofence', r.body);
  r = await req('PATCH', `/masterdata/checkpoints/${town.id}`, T.kab, { lat: null, lng: null });
  ok(r.status === 200 && r.body.lat === null && (await env.sql`select geog is null n from checkpoints where id = ${town.id}`)[0].n === true, 'the pin can be removed again', r.body);
  const whCp = ref.warehouses[0].checkpointId;
  expectStatus(await req('PATCH', `/masterdata/checkpoints/${whCp}`, T.kab, { name: 'QA renamed' }), 422, 'a warehouse checkpoint is edited in Warehouses');
  expectStatus(await req('POST', '/masterdata/checkpoints', T.joel, { name: 'QA loader', kind: 'town', country: 'Kenya' }), 403, 'a loader cannot add a checkpoint');
  expectStatus(await req('POST', '/masterdata/checkpoints', T.asie, { name: 'QA receiver', kind: 'town', country: 'Kenya' }), 403, 'a warehouse user cannot add a checkpoint');
  expectStatus(await req('PATCH', `/masterdata/checkpoints/${busia.id}`, T.asie, { radiusM: 700 }), 403, 'a warehouse user cannot edit a checkpoint');
  const a1 = await audit('checkpoint', busia.id);
  ok(a1 && /Checkpoint QA Busia border \(QA\): added/.test(a1[0].summary) && (a1[0].after as any)?.name === 'QA Busia border', 'audit row: plain summary and the values after', a1?.[0]);
  const a2 = await audit('checkpoint', town.id, 3);
  ok(a2 && a2.length === 3 && /no location yet/.test(a2[0].summary) && (a2[1].before as any)?.lat === null && (a2[1].after as any)?.lat === 0.47, 'audit rows for the edits: before and after', a2);
  const r2 = await req('GET', '/ref', T.kab, undefined, etag0 ? { 'if-none-match': etag0 } : {});
  ok(r2.status === 200 && r2.headers.get('etag') !== etag0 && r2.body.checkpoints.some((x: any) => x.id === busia.id), 'the ref bundle changes (new ETag) and carries the new checkpoint', { status: r2.status });

  section('V3-51 · RC-2 routes');
  const kbl = ref.suppliers.find((s: any) => s.id === 's-kbl');
  const goma = ref.warehouses.find((w: any) => /goma/i.test(`${w.town} ${w.name}`)) ?? ref.warehouses[0];
  const stops = [
    { checkpointId: kbl.checkpointId, plannedHours: 0, plannedDwellHours: 2 },
    { checkpointId: town.id, plannedHours: 10, plannedDwellHours: 1 },
    { checkpointId: busia.id, plannedHours: 12, plannedDwellHours: 6 },
    { checkpointId: goma.checkpointId, plannedHours: 60, plannedDwellHours: 0 },
  ];
  r = await req('POST', '/masterdata/routes', T.kab, { name: 'QA Nairobi to Goma by Busia', distanceKm: 1650, stops });
  expectStatus(r, 201, 'Kabonge adds a route through a checkpoint without a pin');
  const rt = r.body;
  ok(/^[A-Z0-9]{2,3}-[A-Z0-9]{2,3}(-\d+)?$/.test(rt.code) && rt.stops.length === 4, 'a code is suggested from the first and last stops', rt.code);
  expectStatus(await req('POST', '/masterdata/routes', T.kab, { name: 'QA copy', code: rt.code, stops }), 409, 'a route code is unique');
  expectStatus(await req('POST', '/masterdata/routes', T.kab, { name: 'QA one stop', stops: stops.slice(0, 1) }), 422, 'a route needs two checkpoints');
  expectStatus(await req('POST', '/masterdata/routes', T.kab, { name: 'QA twice', stops: [stops[0], stops[2], { ...stops[2], plannedHours: 30 }] }), 422, 'a checkpoint only once');
  expectStatus(await req('POST', '/masterdata/routes', T.kab, { name: 'QA hours', stops: [stops[0], { ...stops[1], plannedHours: 1 }] }), 422, 'hours must increase including the stay');
  expectStatus(await req('POST', '/masterdata/routes', T.kab, { name: 'QA unknown', stops: [stops[0], { checkpointId: 'cp-nope', plannedHours: 3, plannedDwellHours: 0 }] }), 422, 'an unknown checkpoint is refused');
  expectStatus(await req('POST', '/masterdata/routes', T.joel, { name: 'QA loader', stops }), 403, 'a loader cannot add a route');
  expectStatus(await req('PATCH', `/masterdata/routes/${rt.id}`, T.asie, { name: 'QA x' }), 403, 'a warehouse user cannot edit a route');
  r = await req('PATCH', `/masterdata/routes/${rt.id}`, T.kab, { name: 'QA Nairobi to Goma', code: 'QA-NBO-GOM', distanceKm: 1600, stops: [stops[0], stops[2], stops[3]] });
  ok(r.status === 200 && r.body.code === 'QA-NBO-GOM' && r.body.stops.length === 3 && r.body.distanceKm === 1600, 'a route nobody is on: name, code, distance and stops change', r.body);
  const ar = await audit('route', rt.id, 2);
  ok(ar && /added/.test(ar[0].summary) && /checkpoints changed/.test(ar[1].summary) && (ar[1].before as any).stops.length === 4 && (ar[1].after as any).stops.length === 3, 'audit rows for the route: added, then checkpoints changed with before and after', ar?.map((x) => x.summary));
  // a PO line can use the new route (it starts at the supplier's loading point)
  r = await req('POST', '/pos', T.kab, { entityId: 'e-btw', supplierId: 's-kbl', title: 'QA new route', lines: [{ truckNo: 1, productId: 'p-a300', qty: 3000, price: 999, routeId: rt.id, deliveredToId: goma.receivingCompanyId }] });
  expectStatus(r, 201, 'a purchase order line on the new route');

  // a route with trucks on it
  const busy = await env.sql`select route_id, count(distinct truck_id)::int n from legs where status not in ('Arrived', 'Acknowledged', 'Cancelled') group by route_id order by n desc limit 1`;
  ok(busy.length === 1, 'the demo has a route with a truck on it', busy);
  if (busy.length) {
    const b = ref.routes.find((x: any) => x.id === busy[0].route_id);
    const fewer = [b.stops[0], ...b.stops.slice(2)].map((s: any, i: number) => (i === 0 ? s : s));
    r = await req('PATCH', `/masterdata/routes/${b.id}`, T.kab, { stops: fewer });
    const n = busy[0].n;
    ok(r.status === 409 && r.body.title.startsWith(`${n} truck${n === 1 ? ' is' : 's are'} on this route now`), 'a stop change is refused while trucks are on the route, naming how many', r.body);
    const later = b.stops.map((s: any, i: number) => (i === b.stops.length - 1 ? { ...s, plannedHours: s.plannedHours + 2 } : s));
    r = await req('PATCH', `/masterdata/routes/${b.id}`, T.kab, { stops: later });
    ok(r.status === 200 && r.body.stops.at(-1).plannedHours === b.stops.at(-1).plannedHours + 2, 'the timings still change', r.body);
    r = await req('PATCH', `/masterdata/routes/${b.id}`, T.dir, { name: `${b.name} (QA)` });
    ok(r.status === 200 && r.body.name === `${b.name} (QA)`, 'a director renames the route', r.body);
    const at = await audit('route', b.id, 2);
    ok(at && at.some((x) => /timings changed/.test(x.summary)), 'audit row for the timings', at?.map((x) => x.summary));
  }

  section('V3-51 · PIN-1 places without a location');
  r = await req('POST', '/masterdata/suppliers', T.kab, { code: 'QAN', name: 'QA no pin', city: 'Kisumu', country: 'Kenya' });
  expectStatus(r, 201, 'a supplier without a location is saved');
  const sCp = (await env.sql`select lat, geog is null nogeog, kind from checkpoints where id = ${r.body.checkpointId}`)[0];
  ok(r.body.checkpointId && sCp?.lat === null && sCp.nogeog && sCp.kind === 'loading', 'it still has its loading point (routes start there), without a pin', sCp);
  r = await req('POST', '/masterdata/warehouses', T.dir, { name: 'QA Bunia', country: 'DR Congo', town: 'Bunia', receivingCompanyId: ref.receivingCompanies[0].id });
  expectStatus(r, 201, 'a warehouse without a location is saved');
  expectStatus(await req('POST', '/masterdata/warehouses', T.dir, { name: 'QA half', country: 'DR Congo', town: 'Beni', receivingCompanyId: ref.receivingCompanies[0].id, lng: 29.4 }), 422, 'half a warehouse location is refused');

  // the GPS path past a checkpoint without a pin, and a driver's check-in there
  const work = (await req('GET', '/field/driver', T.drv1, undefined, app)).body;
  const leg = work.trips?.[0]?.leg;
  ok(!!leg, 'the demo driver has a trip', work);
  if (leg) {
    const cps = new Map((ref.checkpoints as any[]).map((x) => [x.id, x]));
    const i = leg.passes.findIndex((p: any, k: number) => !p.arrivedAt && k < leg.passes.length - 1 && cps.get(p.checkpointId)?.kind !== 'warehouse');
    const target = leg.passes[i]?.checkpointId; const was = cps.get(target);
    r = await req('PATCH', `/masterdata/checkpoints/${target}`, T.kab, { lat: null, lng: null });
    expectStatus(r, 200, `${was?.name}: its pin removed while a truck is heading there`);
    r = await req('POST', '/positions', T.drv1, [{ legId: leg.id, lat: was.lat, lng: was.lng }, { legId: leg.id, lat: was.lat + 0.001, lng: was.lng }], app);
    ok(r.status === 202 && !r.body.events.some((e: any) => e.checkpointId === target), 'GPS at the old spot: no error, no automatic check-in (no geofence)', r.body);
    r = await req('POST', `/legs/${leg.id}/passes`, T.drv1, { checkpointId: target, kind: 'arrived' }, app);
    expectStatus(r, 200, 'the driver checks in there by hand');
    const after = (await req('GET', '/field/driver', T.drv1, undefined, app)).body.trips[0].leg;
    ok(after.passes.find((p: any) => p.checkpointId === target)?.arrivedAt, 'the check-in is on the trip', after.passes);
    r = await req('POST', '/positions', T.drv1, [{ legId: leg.id, lat: was.lat + 1, lng: was.lng + 1 }], app);
    ok(r.status === 202, 'GPS far away while at a place without a pin: no error', r.body);
    const tr = await req('GET', '/shipments', T.kab);
    ok(tr.status === 200 && tr.body.some((s: any) => s.legs.some((l: any) => l.id === leg.id)), 'the shipments list still answers with a place without a pin on a trip', tr.status);
  }


  section('V3-51 · EM-1 supplier emails, a PO to several addresses');
  const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const three = ['orders@kbl.example', 'export@kbl.example', 'logistics@kbl.example'];
  r = await req('PATCH', '/masterdata/suppliers/s-kbl', T.kab, { emails: three });
  ok(r.status === 200 && r.body.emails.join() === three.join() && r.body.email === three[0], 'three addresses saved, the first is the main one', r.body);
  ok((await env.sql`select email, emails from suppliers where id = 's-kbl'`)[0].emails.length === 3, 'stored as a list');
  expectStatus(await req('PATCH', '/masterdata/suppliers/s-kbl', T.kab, { emails: ['ok@kbl.example', 'not an email'] }), 422, 'an address that is not one is refused');
  expectStatus(await req('PATCH', '/masterdata/suppliers/s-kbl', T.kab, { emails: ['a@kbl.example', 'A@kbl.example'] }), 422, 'the same address twice is refused');
  expectStatus(await req('PATCH', '/masterdata/suppliers/s-kbl', T.kab, { emails: Array.from({ length: 11 }, (_, i) => `x${i}@kbl.example`) }), 422, 'at most 10 addresses');
  r = await req('PATCH', '/masterdata/suppliers/s-sbl', T.kab, { email: 'new-main@sbl.example' });
  ok(r.status === 200 && r.body.emails[0] === 'new-main@sbl.example' && r.body.email === 'new-main@sbl.example', 'an older client sending one email changes the main address', r.body);
  const joelRef = (await req('GET', '/ref', T.joel)).body;
  ok(joelRef.suppliers.every((x: any) => !x.email && !x.emails?.length), 'SEC-2: a loader does not get supplier addresses');
  ok((await req('GET', '/ref', T.kab)).body.suppliers.find((x: any) => x.id === 's-kbl').emails.length === 3, 'the planner does');
  const issued = async (title: string) => {
    const x = await req('POST', '/pos', T.kab, { entityId: 'e-btw', supplierId: 's-kbl', title, lines: [{ truckNo: 1, productId: 'p-a300', qty: 3000, price: 999, routeId: 'r-nbo-goma', deliveredToId: 'rc-asie' }] });
    if (x.status !== 201) throw new Error(`PO ${title}: ${x.status} ${JSON.stringify(x.body)}`);
    if (x.body.status === 'Awaiting approval') expectStatus(await req('POST', `/pos/${x.body.id}/decision`, T.dir, { action: 'approved', signature: SIG }), 200, `${title} approved`);
    return x.body;
  };
  const po1 = await issued('QA several addresses');
  expectStatus(await req('POST', `/pos/${po1.id}/send`, T.kab, { to: [] }), 422, 'no address to send to is refused');
  expectStatus(await req('POST', `/pos/${po1.id}/send`, T.kab, { to: ['bad@'] }), 422, 'a wrong address is refused');
  expectStatus(await req('POST', `/pos/${po1.id}/send`, T.kab, { to: [three[0]], cc: [three[0]] }), 422, 'the same address in To and CC is refused');
  ok((await env.sql`select sent_at from pos where id = ${po1.id}`)[0].sent_at === null, 'refused sends leave the PO unsent');
  const to = [three[0], three[2], 'buyer@partner.example'], cc = ['daniel@btw.example'];
  r = await req('POST', `/pos/${po1.id}/send`, T.kab, { to, cc });
  ok(r.status === 200 && r.body.sentAt && r.body.sentTo.join() === to.join() && r.body.sentCc.join() === cc.join(), 'sent to two of the supplier addresses, one more, and a copy', r.body);
  const mail = (await req('GET', '/dev/mail', T.dir)).body as any[];
  const m1 = mail.find((x) => x.subject.includes(po1.ref));
  ok(m1 && m1.to.join() === to.join() && m1.cc.join() === cc.join() && m1.attachments.includes(`${po1.ref}.pdf`), 'one email to all of them, the copy in CC, the letter attached', m1);
  const ap = await audit('po', po1.id, 1);
  const sentRow = (await waitFor(async () => (await env.sql`select summary, after from audit_log where record_type = 'po' and record_id = ${po1.id} and summary like '%emailed to%'`)[0]));
  ok(sentRow && sentRow.summary.includes('buyer@partner.example') && sentRow.summary.includes('copy to daniel@btw.example') && (sentRow.after as any).to.length === 3, 'the audit row names who it went to', sentRow ?? ap);
  const po2 = await issued('QA default addresses');
  r = await req('POST', `/pos/${po2.id}/send`, T.kab);
  ok(r.status === 200 && r.body.sentTo.join() === three.join(), 'an older client (no list) sends to every supplier address', r.body);
}
