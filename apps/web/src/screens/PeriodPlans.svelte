<script lang="ts">
  // Period plans (V3-34): the year, one line per company. A plan is a suggestion for a stretch of months (docs 09 §1);
  // press it for planned, ordered, expected and left; press "+" in a month that has no plan yet. Plan vs actual is a tab.
  import { type User } from '@btw/api';
  import { listWords, monthWords, openGroups, planYear } from '@btw/api/plan-year';
  import { Badge, fmtNum, router } from '@btw/ui';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ErrorState from '../components/ErrorState.svelte';
  import PlanCreateDialog from '../components/PlanCreateDialog.svelte';
  import PlanYear from '../components/PlanYear.svelte';
  import { watch } from '../lib/load.svelte';
  import { PageHeader, Tabs, readQuery, writeQuery } from '../components/page';
  import { allCompanies, companyBrand, companyLabel } from '../lib/companies';
  import { GROUP, allowedIds, company } from '../lib/company.svelte';
  import { can } from '../lib/features';
  import { canEditPeriodPlans, flagTone, onPlanningChange, periodLabel, periodPlans, plannedVsActual, planTotals, type PeriodPlan, type PlannedVsActual, type PvFlag } from '../lib/planning';
  let { user }: { user: User } = $props();
  const today = new Date().toISOString().slice(0, 10);
  const thisYear = +today.slice(0, 4);
  let year = $state(thisYear);
  let list = $state<PeriodPlan[] | null>(null);
  let pv = $state<PlannedVsActual | null>(null);
  const seesActual = $derived(can(user, 'planned-vs-actual'));
  const w = watch(async () => {
    const ps = await periodPlans.list();
    const inYear = ps.filter((p) => p.status === 'Active' && p.from <= `${year}-12-31` && p.to >= `${year}-01-01`);
    // the whole of every plan shown, so the figures are the plan's, not the year's part of it
    pv = seesActual && inYear.length ? await plannedVsActual({ from: inYear.map((p) => p.from).sort()[0], to: inYear.map((p) => p.to).sort().at(-1)! }).catch(() => null) : null;
    list = ps;
  }, () => [year]);
  $effect(() => onPlanningChange(() => w.retry()));

  let tab = $state<'year' | 'actual'>(readQuery('tab') === 'actual' ? 'actual' : 'year');
  function setTab(k: 'year' | 'actual') { tab = k; writeQuery({ tab: k === 'actual' ? k : null }); }
  const tabs = $derived([{ key: 'year' as const, label: 'The year' }, ...(seesActual ? [{ key: 'actual' as const, label: 'Plan vs actual' }] : [])]);
  let creating = $state(false), start = $state<{ ym: string; entityId?: string } | null>(null);
  const canCreate = $derived(canEditPeriodPlans(user));
  const ids = $derived(allCompanies().filter((c) => allowedIds(user).includes(c.id) && (company.active === GROUP || c.id === company.active)).map((c) => c.id));
  const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const rows = $derived(planYear(list ?? [], ids, year, today));
  const next = $derived(openGroups(rows));
  const anyPlan = $derived(rows.some((r) => r.bars.length));

  type Fig = { planned: number; ordered: number; expected: number };
  const figures = $derived.by(() => {
    const m = new Map<string, Fig>();
    for (const l of pv?.lines ?? []) { if (!l.planId) continue; const f = m.get(l.planId) ?? { planned: 0, ordered: 0, expected: 0 }; f.planned += l.planned; f.ordered += l.ordered; f.expected += l.expectedToDate; m.set(l.planId, f); }
    return m;
  });
  // the chosen plan; first the one running now
  let picked = $state<string | null>(null);
  const bars = $derived(rows.flatMap((r) => r.bars));
  const sel = $derived(bars.find((b) => b.plan.id === picked) ?? bars.find((b) => b.state === 'now') ?? bars.find((b) => b.state === 'next') ?? bars.at(-1) ?? null);
  const fig = $derived(sel ? figures.get(sel.plan.id) ?? null : null);
  const flag = $derived<PvFlag | null>(!fig || !pv ? null : fig.ordered > fig.planned * pv.thresholds.over ? 'Over plan' : fig.ordered < fig.expected * pv.thresholds.behind ? 'Behind plan' : 'On track');
  function add(ym: string, entityId: string) { start = { ym, entityId }; creating = true; }
</script>

<PageHeader overline="Procurement" title="Period plans" description="What each company plans to buy, and how far the orders are."
  info="A plan is a suggestion: orders can always be made. Each company has one plan at a time. Ordered counts the orders linked to the plan's products.">
  {#snippet primary()}{#if canCreate}<button class="btn btn-primary" type="button" onclick={() => { start = null; creating = true; }}>New period plan</button>{/if}{/snippet}
</PageHeader>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if tabs.length > 1}<Tabs label="Period plans" {tabs} value={tab} onselect={setTab} />{/if}

{#if tab === 'actual' && seesActual}
  <div class="card actual" aria-label="Plan vs actual">
    {#await import('../components/reports/PlannedVsActualTab.svelte') then M}<M.default {user} />{/await}
  </div>
{:else}
  <div class="bar">
    <div class="yr" role="group" aria-label="Year">
      <button type="button" class="btn btn-ghost btn-sm" aria-label="Year before" disabled={year <= thisYear - 2} onclick={() => (year -= 1)}><ChevronLeft size={18} /></button>
      <strong aria-live="polite">{year}</strong>
      <button type="button" class="btn btn-ghost btn-sm" aria-label="Year after" disabled={year >= thisYear + 2} onclick={() => (year += 1)}><ChevronRight size={18} /></button>
    </div>
    <p class="next" role="status">
      {#if list === null}Loading the plans.
      {:else if year < thisYear}{anyPlan ? `Plans of ${year}.` : `No plans in ${year}.`}
      {:else if !anyPlan}Nothing is planned in {year} yet.
      {:else if !next.length}Every company has a plan for the rest of {year}.
      {:else}<strong>To plan next:</strong> {next.map((g) => `${listWords(g.entityIds.map((e) => companyLabel(e)))} ${g.entityIds.length > 1 ? 'have' : 'has'} no plan for ${monthWords(g.months, NAMES)}`).join('; ')}.{/if}
    </p>
  </div>
  {#if list === null}<div class="card"><div class="skeleton" style="height:220px"></div></div>
  {:else}<PlanYear plans={list} entityIds={ids} {year} {today} {figures} selected={sel?.plan.id ?? null} canAdd={canCreate} onpick={(p) => (picked = p.id)} onadd={add} />{/if}

  {#if sel}
    <section class="card one" aria-label="Chosen plan">
      <header>
        <div><h2><span class="dot" style:background={companyBrand(sel.plan.entityId).colors.accent}></span>{companyLabel(sel.plan.entityId)} · {periodLabel(sel.plan)}</h2><span class="caption">{sel.plan.ref}{sel.plan.title ? ` · ${sel.plan.title}` : ''}</span></div>
        <div class="acts">{#if flag && sel.state !== 'next'}<Badge tone={flagTone(flag)}>{flag}</Badge>{:else if sel.state === 'next'}<Badge tone="neutral">Coming</Badge>{/if}
          <button type="button" class="btn btn-secondary btn-sm" onclick={() => router.go(`/period-plans/${sel!.plan.id}`)}>Open plan</button></div>
      </header>
      <dl>
        <div><dt>Planned</dt><dd>{fmtNum(fig?.planned ?? planTotals(sel.plan).cases)}</dd></div>
        {#if fig}
          <div><dt>Ordered</dt><dd>{fmtNum(fig.ordered)} <span class="caption">{fig.planned ? `${Math.round((fig.ordered / fig.planned) * 100)}%` : '-'}</span></dd></div>
          <div><dt>Expected by today</dt><dd>{fmtNum(fig.expected)}</dd></div>
          <div><dt>{fig.ordered > fig.planned ? 'Over the plan' : 'Left to order'}</dt><dd>{fmtNum(Math.abs(fig.planned - fig.ordered))}</dd></div>
        {/if}
      </dl>
      <p class="caption">Cases.</p>
    </section>
  {/if}
{/if}

<PlanCreateDialog {user} {start} bind:open={creating} />

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-4); margin: var(--space-3) 0; }
  .yr { display: flex; align-items: center; gap: 4px; } .yr strong { font: 700 17px/1 var(--ff-display); min-width: 52px; text-align: center; }
  .next { margin: 0; font-size: 14px; }
  .one { margin-top: var(--space-4); padding: var(--space-4) var(--space-5); }
  .one header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--space-3); }
  .one h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 18px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .acts { display: flex; align-items: center; gap: var(--space-3); }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: var(--space-3); margin: var(--space-4) 0 var(--space-2); }
  dl > div { background: var(--surface-sunken); border-radius: var(--radius-md); padding: 12px 14px; }
  dt { font-size: 12px; color: var(--text-muted); } dd { margin: 2px 0 0; font: 700 18px/1.3 var(--ff-display); }
  .one p { margin: 0; }
  .actual { padding: var(--space-4) var(--space-5); margin-top: var(--space-3); }
</style>
