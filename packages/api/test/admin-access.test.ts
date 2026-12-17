// V3-31: the system administrator can do everything a director can. Run: npx tsx packages/api/test/admin-access.test.ts
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import * as R from '../src/rules';
import { canRecordPayment } from '../src/access';
let fails = 0, n = 0; const ok = (c: unknown, m: string, d?: unknown) => { n++; if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 700)); } else console.log('ok  ', m); };
const d = [...R.featuresFor(['director'])].sort(), a = [...R.featuresFor(['admin'])].sort();
ok(JSON.stringify(d) === JSON.stringify(a), 'the same features', d.filter((x) => !a.includes(x)));
ok(R.fullAccess(['admin']) && R.fullAccess(['director']) && !R.fullAccess(['planner']) && !R.fullAccess(['accounts']) && !R.fullAccess([]), 'full access: director or admin, nobody else');
ok(canRecordPayment({ roles: ['admin'] } as never) && !canRecordPayment({ roles: ['planner'] } as never), 'records payments');
ok(['director', 'admin', 'accounts', 'truck_planner'].every((r) => canRecordPayment({ roles: [r] } as never)), 'V3-80: directors, admin, accounts and the truck follow-up officer record transport payments');
ok(!['planner', 'loader', 'receiver', 'reexport', 'driver', 'sales', 'fleet', 'operations'].some((r) => canRecordPayment({ roles: [r] } as never)), 'V3-80: nobody else does');
ok(R.FEATURES['finance.approve'].join() === 'director,admin', 'V3-80: approving one over the limit stays with the directors and the administrator');
// no check in the source lets a director through and not an admin
const root = path.resolve(import.meta.dirname, '../../..');
const files = (dir: string): string[] => readdirSync(path.join(root, dir)).flatMap((f) => { const p = path.join(dir, f); return statSync(path.join(root, p)).isDirectory() ? (/node_modules|dist/.test(f) ? [] : files(p)) : /\.(ts|svelte)$/.test(f) ? [p] : []; });
const bad: string[] = [];
for (const f of ['packages/api/src', 'apps/api/src', 'apps/web/src'].flatMap(files)) readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => {
  if (/includes\('director'\)|has\([^)]*'director'|hasRole\([^)]*'director'|=== 'director'/.test(l) && !/admin|approval === 'director'|kind === 'director'|who may be emailed/.test(l)) bad.push(`${f}:${i + 1}`);
});
ok(!bad.length, 'no director-only check left', bad);
console.log(`${n - fails} / ${n}`); if (fails) process.exit(1);
