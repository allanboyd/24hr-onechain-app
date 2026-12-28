// V3-90: fixes from the 28 Dec review. R-1 one short-month helper ("Sep", not "Sept"); R-2 an empty stock card balance;
// BUG-26 the demo NUD order between 1 Jan and 1 Mar on any date.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { dateText, MONTHS } from '../src/months';
import { fmtShortDate, dayMonYear } from '../../ui/src/format';
import { monthLabel as chartMonth } from '../../../apps/web/src/components/charts/scale';
import { monthLabel as cardMonth, cardSheetRows, balanceFigures } from '../src/stockcard';
import type { StockCardEntry } from '../src/types';
import { demoSnapshot } from '../src/mock/db';

let fails = 0;
const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)?.slice(0, 600)); } else console.log('ok  ', m); };

// ---- R-1: September reads "Sep" everywhere ------------------------------------------------------------------------------
const sep = '2026-09-15T10:00:00Z';
ok(MONTHS[8] === 'Sep' && MONTHS.length === 12, 'R-1: month names, Sep for September');
ok(dateText(sep, { month: 'short', year: '2-digit', timeZone: 'UTC' }) === 'Sep 26', 'R-1: chart month "Sep 26"', dateText(sep, { month: 'short', year: '2-digit', timeZone: 'UTC' }));
ok(dateText(sep, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) === 'Tuesday 15 Sep 2026', 'R-1: Home date line', dateText(sep, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
ok(dateText('2026-10-05T10:00:00Z', { day: 'numeric', month: 'short', timeZone: 'UTC' }) === '5 Oct', 'R-1: other months unchanged');
ok(dateText(sep, { month: 'long', timeZone: 'UTC' }) === 'September', 'R-1: long month unchanged');
ok(fmtShortDate(sep) === '15 Sep', 'R-1: fmtShortDate', fmtShortDate(sep));
ok(dayMonYear(sep) === '15 Sep 2026', 'R-1: dayMonYear');
ok(chartMonth('2026-09') === 'Sep 26', 'R-1: chart axis month label', chartMonth('2026-09'));
ok(cardMonth('2026-09') === 'Sep 2026', 'R-1: stock card month', cardMonth('2026-09'));

// No other place formats a short month with en-GB Intl directly: they all go through dateText.
const root = join(import.meta.dirname, '../../..');
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { if (f === 'node_modules' || f === 'test' || f.startsWith('.')) continue; const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|svelte)$/.test(f)) files.push(p); } };
for (const d of ['apps/web/src', 'apps/api/src', 'packages/api/src', 'packages/ui/src']) walk(join(root, d));
const direct = files.filter((f) => !f.endsWith('months.ts')).flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l, i) => [f.replace(root + '/', '') + ':' + (i + 1), l] as const))
  .filter(([, l]) => /month: *'short'/.test(l) && /toLocale(Date)?String\(|Intl\.DateTimeFormat\(/.test(l));
ok(direct.length === 0, 'R-1: no direct en-GB short-month formatting left', direct.map(([w]) => w));

// ---- R-2: a balance of 0 cases shows no average or value ----------------------------------------------------------------
ok(JSON.stringify(balanceFigures({ qty: 0, avg: 11.2, value: 0 })) === '{"avg":null,"value":null}', 'R-2: 0 cases, no average or value');
ok(JSON.stringify(balanceFigures({ qty: 5, avg: 11.2, value: 56 })) === '{"avg":11.2,"value":56}', 'R-2: cases on hand keep their figures');
const sold: StockCardEntry = { at: '2026-09-10T08:00:00Z', reason: 'Sales', ref: 'S1', inQty: null, inCost: null, inAmount: null, outQty: 5, outCost: 11.2, outAmount: 56, qty: 0, avg: 11.2, value: 0 } as StockCardEntry;
const sheet = cardSheetRows({ sku: '1', name: 'Tusker' }, '2026-09', { qty: 0, avg: 11.2, value: 0 }, [sold], { qty: 0, avg: 11.2, value: 0 });
ok(sheet.every((r) => r[11] === '' && r[12] === ''), 'R-2: export leaves average and value blank at 0 cases', sheet.map((r) => [r[10], r[11], r[12]]));

// ---- BUG-26: on any date, NUD has a planned order in the period plan's months, marked over plan with its note -------------
const RealDate = Date;
/** The clock on `t` (Date.now and new Date()), as the demo sees it when someone opens it that day. */
const clockAt = (t: number) => { class D extends RealDate { constructor(...a: []) { if (a.length) super(...(a as [])); else super(t); } static now() { return t; } } globalThis.Date = D as DateConstructor; };
const days: string[] = [];
for (let m = 0; m < 14; m++) for (const dd of ['01', '10', '20']) { const y = 2027 + Math.floor((m + 0) / 12); days.push(`${y}-${String((m % 12) + 1).padStart(2, '0')}-${dd}`); }
days.unshift('2026-12-28', '2027-02-28');
const missing: string[] = [];
for (const day of days) {
  const t = Date.parse(`${day}T08:00:00Z`);
  clockAt(t);
  try {
    const d = demoSnapshot();
    const pp = d.periodPlans!.find((x) => x.entityId === 'e-nud')!;
    const inPeriod = d.plans.filter((p) => p.entityId === 'e-nud' && p.supplierId !== 's-gbi' && p.date >= pp.from && p.date <= pp.to);
    const marked = d.plans.filter((p) => p.entityId === 'e-nud' && p.lines.some((l) => l.exception === 'over' && l.exceptionReason));
    if (!inPeriod.length || !pp.lines.length || !marked.length) missing.push(day);
  } finally { globalThis.Date = RealDate; }
}
ok(missing.length === 0, `BUG-26: NUD order in the period, marked over plan, on ${days.length} dates (1 Mar 2027 included)`, missing);

console.log(fails ? `\n${fails} failing` : '\nall ok');
process.exit(fails ? 1 : 0);
