<script lang="ts">
  // V3-34: the year of period plans, one line per company. A plan is one bar over its months with ordered of planned; a
  // month that can still be planned is a "+". On a phone each company is a short list.
  import { planYear, type PlanBar } from '@btw/api/plan-year';
  import { fmtNum } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import { companyBrand, companyLabel } from '../lib/companies';
  import { periodLabel, planTotals, type PeriodPlan } from '../lib/planning';
  let { plans, entityIds, year, today, figures, selected, canAdd, onpick, onadd }: {
    plans: PeriodPlan[]; entityIds: string[]; year: number; today: string;
    /** planned / ordered of a plan (absent = not for this person, or still loading) */ figures: Map<string, { planned: number; ordered: number }>;
    selected: string | null; canAdd: boolean; onpick: (p: PeriodPlan) => void; onadd: (ym: string, entityId: string) => void;
  } = $props();
  const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const rows = $derived(planYear(plans, entityIds, year, today));
  const cur = $derived(+today.slice(0, 4) === year ? +today.slice(5, 7) - 1 : -1);
  const ym = (m: number) => `${year}-${String(m + 1).padStart(2, '0')}`;
  const ink = (id: string) => companyBrand(id).colors.accent;
  // V3-41: the bar shows the plan's cases; a click opens the plan
  const planned = (p: PeriodPlan) => figures.get(p.id)?.planned ?? planTotals(p).cases;
  const pct = (p: PeriodPlan) => { const f = figures.get(p.id); return f && f.planned ? Math.round((f.ordered / f.planned) * 100) : null; };
  const words = (p: PeriodPlan) => { const f = figures.get(p.id); return f ? `${fmtNum(f.ordered)} of ${fmtNum(f.planned)} cases ordered` : `${fmtNum(planTotals(p).cases)} cases planned`; };
  // the year and the line say the rest
  const short = (p: PeriodPlan) => { const a = SHORT[+p.from.slice(5, 7) - 1], z = SHORT[+p.to.slice(5, 7) - 1]; return a === z && p.from.slice(0, 4) === p.to.slice(0, 4) ? [a, ''] : [a, ` to ${z}`]; };
  const STATE = { past: 'Ended', now: 'Now', next: 'Coming' } as const;
  const name = (b: PlanBar) => `${companyLabel(b.plan.entityId)} plan, ${periodLabel(b.plan)}: ${words(b.plan)}`;
</script>

<div class="year card" role="group" aria-label="Plans in {year}">
  <div class="hd" aria-hidden="true"><span></span><div class="mths">{#each SHORT as s, m}<span class:cur={m === cur}>{s}</span>{/each}</div></div>
  {#each rows as r (r.entityId)}
    <div class="ln" style:--co={ink(r.entityId)}>
      <div class="who"><span class="dot"></span><strong>{companyLabel(r.entityId)}</strong></div>
      <div class="track">
        <div class="cells">
          {#each SHORT as s, m}
            {#if r.open.includes(m) && canAdd}<button type="button" class="add" class:cur={m === cur} aria-label="Add a plan for {companyLabel(r.entityId)} in {s} {year}" title="Add a plan" onclick={() => onadd(ym(m), r.entityId)}><Plus size={16} /></button>
            {:else}<span class="cell" class:cur={m === cur} class:open={r.open.includes(m)}></span>{/if}
          {/each}
        </div>
        {#each r.bars as b (b.plan.id)}
          <button type="button" class="bar {b.state}" class:on={selected === b.plan.id} class:cutl={b.fromBefore} class:cutr={b.toAfter} style:left="{(b.left / 12) * 100}%" style:width="{(b.width / 12) * 100}%" aria-label={name(b)} aria-pressed={selected === b.plan.id} title={name(b)} onclick={() => onpick(b.plan)}>
            <span class="in"><span class="t">{short(b.plan)[0]}<span class="to">{short(b.plan)[1]}</span></span><span class="c">{fmtNum(planned(b.plan))}<span class="wd">&nbsp;cases</span></span></span>
            {#if pct(b.plan) !== null}<span class="prog"><span class="pg"><i style:width="{Math.min(100, pct(b.plan)!)}%"></i></span><span class="s">{pct(b.plan)}%<span class="wd">&nbsp;ordered</span></span></span>{/if}
          </button>
        {/each}
      </div>
    </div>
  {/each}
</div>

<div class="phone">
  {#each rows as r (r.entityId)}
    <section class="card pc" style:--co={ink(r.entityId)} aria-label="{companyLabel(r.entityId)} plans in {year}">
      <h3><span class="dot"></span>{companyLabel(r.entityId)}</h3>
      {#each [...r.bars].sort((a, b) => ['now', 'next', 'past'].indexOf(a.state) - ['now', 'next', 'past'].indexOf(b.state)) as b (b.plan.id)}
        <button type="button" class="pl" class:on={selected === b.plan.id} aria-pressed={selected === b.plan.id} onclick={() => onpick(b.plan)}>
          <span class="r1"><strong>{periodLabel(b.plan)}</strong><span class="caption">{STATE[b.state]}</span></span><span class="caption">{words(b.plan)}</span>
          {#if pct(b.plan) !== null}<span class="pg"><i style:width="{Math.min(100, pct(b.plan)!)}%"></i></span>{/if}
        </button>
      {:else}<p class="caption">No plan in {year}.</p>{/each}
      {#if canAdd && r.open.length}<div class="chips"><span class="caption">Add a plan:</span>{#each r.open as m}<button type="button" class="btn btn-secondary btn-sm" aria-label="Add a plan for {companyLabel(r.entityId)} in {SHORT[m]} {year}" onclick={() => onadd(ym(m), r.entityId)}><Plus size={14} />{SHORT[m]}</button>{/each}</div>{/if}
    </section>
  {/each}
</div>

<style>
  .year { padding: var(--space-4); overflow: hidden; }
  .hd, .ln { display: grid; grid-template-columns: 110px minmax(0, 1fr); align-items: center; }
  .mths, .cells { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .mths span { text-align: center; font-size: 12px; font-weight: 600; color: var(--text-muted); padding: 4px 0 8px; }
  .mths .cur { color: var(--text); text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 5px; text-decoration-color: var(--accent); }
  .ln { border-top: 1px solid var(--border); padding: 10px 0; }
  .who { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--co); flex: none; }
  .track { position: relative; height: 60px; }
  .cells { position: absolute; inset: 0; }
  .cell, .add { border-radius: var(--radius-md); margin: 0 3px; }
  .cell::after { content: ''; display: block; width: 5px; height: 5px; border-radius: 50%; background: var(--border-strong); margin: 27px auto 0; }
  .cell.open::after { background: var(--warning); width: 7px; height: 7px; margin-top: 26px; }
  .add { display: grid; place-items: center; border: 1.5px dashed var(--border-strong); background: transparent; color: var(--text-muted); cursor: pointer; min-width: 0; padding: 0; }
  .add:hover, .add:focus-visible { border-color: var(--primary); color: var(--primary); background: color-mix(in srgb, var(--primary) 6%, transparent); }
  .bar { position: absolute; top: 0; bottom: 0; display: flex; flex-direction: column; justify-content: center; gap: 6px; padding: 0 clamp(5px, 1vw, 12px); margin: 0; border: 1px solid color-mix(in srgb, var(--co) 45%, var(--border-strong)); border-radius: var(--radius-lg); background: color-mix(in srgb, var(--co) 5%, var(--surface)); color: var(--text); font: inherit; text-align: left; cursor: pointer; overflow: hidden; container-type: inline-size; background-clip: padding-box; }
  .bar.past { background: var(--surface-sunken); border-color: var(--border); }
  .bar.next { border-style: dashed; }
  .bar.cutl { border-top-left-radius: 0; border-bottom-left-radius: 0; } .bar.cutr { border-top-right-radius: 0; border-bottom-right-radius: 0; }
  .bar:hover { border-color: var(--co); } .bar.on { box-shadow: inset 0 0 0 2px var(--primary); }
  .in { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
  .t { font: 600 13px/1.2 var(--ff-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .s { font-size: 11.5px; white-space: nowrap; flex: none; color: var(--text-muted); }
  .c { font: 800 14px/1.2 var(--ff-display); white-space: nowrap; flex: none; font-variant-numeric: tabular-nums; } .c .wd { font: 600 11px var(--ff-body); color: var(--text-muted); }
  .prog { display: flex; align-items: center; gap: 8px; min-width: 0; } .prog .pg { flex: 1; }
  .to { white-space: pre; }
  .pg { display: block; height: 5px; border-radius: 99px; background: color-mix(in srgb, var(--text) 12%, transparent); overflow: hidden; }
  .pg i { display: block; height: 100%; border-radius: 99px; background: var(--primary); }
  @container (max-width: 170px) { .wd { display: none; } }
  @container (max-width: 100px) { .in { flex-direction: column; gap: 1px; align-items: flex-start; } .t { font-size: 11px; max-width: 100%; } .to { display: none; } .s { display: none; } .c { font-size: 12px; } }
  .phone { display: none; }
  .pc { padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); }
  .pc h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; }
  .pl { display: flex; flex-direction: column; gap: 5px; padding: 12px; min-height: 48px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); text-align: left; font: inherit; cursor: pointer; }
  .pl.on { border-color: var(--primary); box-shadow: inset 0 0 0 1px var(--primary); }
  .r1 { display: flex; justify-content: space-between; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; } .chips .btn { min-height: 40px; }
  @media (max-width: 760px) { .year { display: none; } .phone { display: flex; flex-direction: column; gap: var(--space-3); } }
</style>
