// BUG-2 on a real API: a sale between companies in view is not customer demand. Run: cd apps/api && node -r @swc-node/register test/sister-stock.e2e.ts
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
(async () => {
  const e = await boot('btw_sister', 3193); const { req } = client(e.base) as any;
  const token = (await req('POST', '/auth/login', { body: { username: 'daniel', password: 'demo1234' } })).body.accessToken;
  const pace = async (h: Record<string, string> = {}) => ((await req('GET', '/analytics/velocity', { token, headers: h })).body as any[]).find((r) => r.entityId === 'e-nud' && r.warehouseId === 'w-kgl' && r.productId === 'p-c200');
  const ic = (await e.sql`select ref, lines from sales where counterparty_entity_id is not null`);
  ok(ic.length === 1, `one sale between companies in the demo (${ic.length})`);
  const group = await pace(), one = await pace({ 'x-entity-id': 'e-nud' });
  ok(group && one && one.sold30 - group.sold30 === 300, `Group view leaves the 300 cases out of demand, the company's own view keeps them (${group?.sold30} / ${one?.sold30})`);
  const inv = (await req('GET', '/reports/inventory', { token })).body.rows.filter((r: any) => r.warehouseId === 'w-kgl' && r.productId === 'p-c200').map((r: any) => r.closing);
  ok(inv.includes(300) && !inv.includes(0), `the stock report keeps 300 with the company that holds them (${inv})`);
  await e.stop(); process.exit(fails ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
