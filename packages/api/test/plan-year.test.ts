// V3-34: the year line of period plans.
import { listWords, monthWords, openGroups, planYear } from '../src/plan-year';
let failed = 0; const ok = (c: unknown, m: string) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };
const N = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const p = (entityId: string, from: string, to: string, status = 'Active') => ({ id: `${entityId}${from}`, entityId, from, to, status, lines: [] }) as never;
const rows = planYear([p('b', '2026-08-01', '2026-10-31'), p('b', '2026-11-01', '2026-12-31'), p('n', '2026-08-01', '2026-10-31'), p('n', '2026-01-01', '2026-12-31', 'Replaced')], ['b', 'n', 'k'], 2026, '2026-11-29');
ok(rows[0].bars.length === 2 && rows[0].bars[0].left === 7 && rows[0].bars[0].width === 3 && rows[0].bars[0].state === 'past' && rows[0].bars[1].state === 'now', 'a 3 month plan is one bar of 3 months');
ok(rows[0].open.length === 0 && rows[1].open.join() === '10,11' && rows[2].open.join() === '10,11' && rows[2].missed.length === 10 && rows[1].bars.length === 1, 'only this month and later can be open; replaced plans do not count');
ok(openGroups(rows).length === 1 && openGroups(rows)[0].entityIds.join() === 'n,k' && openGroups(planYear([], ['b'], 2025, '2026-11-29')).length === 0, 'companies with the same open months together; nothing for a past year');
const half = planYear([p('b', '2026-06-16', '2026-07-15')], ['b'], 2026, '2026-11-29')[0].bars[0]; ok(Math.abs(half.left - 5.5) < .01 && Math.abs(half.width - (1 + 15 / 31 - .5)) < .01, 'part months');
const over = planYear([p('b', '2025-11-01', '2026-02-28')], ['b'], 2026, '2026-01-10')[0]; ok(over.bars[0].left === 0 && over.bars[0].width === 2 && over.bars[0].fromBefore && !over.bars[0].toAfter && over.bars[0].state === 'now' && over.open.length === 10, 'a plan that started last year');
ok(planYear([], ['b'], 2027, '2026-11-29')[0].open.length === 12 && planYear([], ['b'], 2026, '2026-11-30')[0].open[0] === 10, 'a coming year is all open; this month still counts');
ok(monthWords([10, 11], N) === 'November and December' && monthWords([0, 1, 2, 5], N) === 'January to March and June' && monthWords([4], N) === 'May' && listWords(['a', 'b', 'c']) === 'a, b and c', 'months in words');
console.log(failed ? `${failed} failed` : 'plan year ok'); process.exit(failed ? 1 : 0);
