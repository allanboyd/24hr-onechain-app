// V3-59 CN-1: cost names without the country or side. Lines saved with the old names ("Parking money Rwanda side") are
// renamed by drizzle/0031_cost_names.sql to the plain name; amounts and the totals per truck stay the same. The same cost
// can be on one truck twice. Run inside the masterdata group.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COST_PLACE_PATTERN, plainCostName } from '@btw/api/money';
import { client, ok, section, type Env } from './harness';

const OLD = ['Entry cards Uganda to Rwanda', 'Parking money Rwanda side', 'Clearing fees Rwanda side', 'Tax clearance Congo side · Primus 24 x 50 cl', 'O.C.C', 'Parking money Congo side',
  'Clearing fees Congo side', 'Manpower Congo side', 'Road user Rwanda to Congo', 'Entry cards Rwanda to Congo', 'Road user Congo to Rwanda', 'Entry cards Congo to Rwanda', 'Night guard'];

export async function costNamesSuite(env: Env) {
  const c = client(env.base);
  const dir = (await c.login('daniel')).accessToken, D = { token: dir, headers: { 'x-entity-id': 'e-btw' } };
  section('V3-59 · CN-1 cost names without the country');
  const trips = (await c.req('GET', '/finance/trips', D)).body as any[];
  const [a, b] = trips; ok(a && b, 'two trips to record costs on', trips.length);
  // an older client: the old names, saved before the migration
  const lines = OLD.map((item, i) => ({ item, qty: item.startsWith('Tax') ? 3200 : 1, unitPrice: [23, 4, 100, 2.5, 150, 50, 100, 100, 200, 20, 152, 23, 15][i] }));
  let r = await c.req('PUT', `/finance/trips/${a.shipment.id}/cost-sheet`, { ...D, body: { currency: 'USD', lines } });
  ok(r.status === 200 && r.body.costs.filter((x: any) => x.item).length === 13, 'a sheet with the old names is saved', [r.status, r.body]);
  // the same cost twice on one truck, plain name: two lines
  r = await c.req('PUT', `/finance/trips/${b.shipment.id}/cost-sheet`, { ...D, body: { currency: 'RWF', lines: [{ item: 'Parking money', qty: 1, unitPrice: 5000 }, { item: 'Parking money', qty: 1, unitPrice: 20000 }] } });
  const pm = (r.body.costs ?? []).filter((x: any) => x.item === 'Parking money');
  ok(r.status === 200 && pm.length === 2 && pm.map((x: any) => x.amount).sort((p: number, q: number) => p - q).join() === '5000,20000', 'two "Parking money" lines on one truck stay two lines', r.body);

  const sums = async () => (await env.sql`select shipment_id, count(*)::int n, round(sum(amount)::numeric, 2)::text amt, round(sum(coalesce(amount_usd, amount))::numeric, 2)::text usd, string_agg(kind, ',' order by id) kinds from trip_costs group by shipment_id order by shipment_id`).map((x) => JSON.stringify(x));
  const before = await sums();
  const exp0 = new Map(((await c.req('GET', '/finance/trips', D)).body as any[]).map((t) => [t.shipment.id, t.expenses]));
  // run the migration again on these lines (it already ran at boot on the seeded data)
  const mig = readFileSync(join(__dirname, '../../drizzle/0031_cost_names.sql'), 'utf8');
  ok(mig.split(`'${COST_PLACE_PATTERN}'`).length === 4, 'migration 0031 uses the pattern of plainCostName');
  await env.sql.unsafe(mig.replace(/--> statement-breakpoint/g, ''));
  const after = await sums();
  ok(before.length > 0 && before.join('\n') === after.join('\n'), 'migration 0031: per truck the number of lines, amounts, USD and groups are unchanged', before.filter((x, i) => x !== after[i]).slice(0, 3));
  const exp1 = ((await c.req('GET', '/finance/trips', D)).body as any[]); ok(exp1.every((t) => exp0.get(t.shipment.id) === t.expenses), 'the expenses of every truck are unchanged');
  const items = (await env.sql`select item from trip_costs where shipment_id = ${a.shipment.id} and item is not null order by id`).map((x) => x.item as string);
  const want = OLD.map(plainCostName);
  ok(items.slice().sort().join('|') === want.slice().sort().join('|') && items.filter((x) => x === 'Parking money').length === 2 && items.includes('Tax clearance · Primus 24 x 50 cl'), 'the old names are plain, the product of a per-case line kept', items);
  const left = (await env.sql`select item from trip_costs where item ~* ${String.raw`\m(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi)\M|\mside\M`}`).map((x) => x.item);
  ok(left.length === 0, 'no stored cost name has a country or side', left);
  // the migration and plainCostName use the same pattern
  const names = [...OLD, 'Parking (Kenya side)', 'Escort, South Sudan side', 'Fuel from DRC to Burundi', 'Rwanda side', 'Congo visa', 'parking money RWANDA SIDE'];
  const sqlOut = await env.sql`select btrim(regexp_replace(n, ${COST_PLACE_PATTERN}::text, '', 'i')) v from unnest(${names}::text[]) with ordinality as x(n, i) order by i`;
  const diff = names.filter((n, i) => (sqlOut[i].v || n) !== plainCostName(n));
  ok(diff.length === 0, 'Postgres and plainCostName give the same names', diff.map((n) => [n, plainCostName(n)]));
}
