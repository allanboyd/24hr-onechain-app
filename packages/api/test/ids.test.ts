// QA-1: ids made in the demo must never clash with the seeded ids (sale-1 … sale-5886 and the rest), whatever the clock.
import * as M from '../src/mock/db';
import * as seed from '../src/mock/seed';
const { uid } = M;
M.load();

let fails = 0;
const ok = (c: unknown, m: string, detail?: unknown) => { if (!c) { fails++; console.log('FAIL', m, detail === undefined ? '' : JSON.stringify(detail)); } else console.log('ok  ', m); };

const seeded = new Set<string>();
const walk = (v: unknown, depth = 0): void => {
  if (depth > 6 || v === null || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
  const o = v as Record<string, unknown>;
  if (typeof o.id === 'string') seeded.add(o.id);
  for (const k in o) walk(o[k], depth + 1);
};
walk(M.db); walk({ ...seed });
ok(seeded.size > 5000, `seeded ids collected (${seeded.size})`);
const prefixes = [...new Set([...seeded].map((id) => id.slice(0, id.lastIndexOf('-'))).filter(Boolean))];

// Walk the shared counter forward a long way and check every id it could hand out, for every prefix in use.
let clash: string | null = null;
for (let i = 0; i < 300_000 && !clash; i++) {
  const tail = uid('').slice(1);
  for (const p of prefixes) if (seeded.has(`${p}-${tail}`)) { clash = `${p}-${tail}`; break; }
}
ok(!clash, 'no new id equals a seeded id', clash);
const a = uid('sale'), b = uid('sale');
ok(a !== b && !seeded.has(a) && !seeded.has(b), 'two new sale ids differ and are new');

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log('\nids: all passed');
