<script lang="ts">
  // Period plans (V3-34): the year, one line per company. A plan is a suggestion for a stretch of months (docs 09 §1);
  // press it for planned, ordered, expected and left; press "+" in a month that has no plan yet. Plan vs actual is a tab.
  import { type User } from '@btw/api';
  import { listWords, monthWords, openGroups, planYear } from '@btw/api/plan-year';
  import { Badge, fmtNum, router } from '@btw/ui';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Plus from '@lucide/svelte/icons/plus';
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
  const bars = $derived(rows.flatMap((r) => r.bars));
  function add(ym: string, entityId: string) { start = { ym, entityId }; creating = true; }
</script>

<PageHeader overline="Procurement" title="Period plans" description="What each company plans to order, month by month, and how much is ordered.">
  {#snippet primary()}{#if canCreate}<button class="btn btn-primary" type="button" onclick={() => { start = null; creating = true; }}><Plus size={18} aria-hidden="true" />New period plan</button>{/if}{/snippet}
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
      {:else if !next.length}{''}
      {:else}<strong>To plan next:</strong> {next.map((g) => `${listWords(g.entityIds.map((e) => companyLabel(e)))} ${g.entityIds.length > 1 ? 'have' : 'has'} no plan for ${monthWords(g.months, NAMES)}`).join('; ')}.{/if}
    </p>
  </div>
  {#if list === null}<div class="card"><div class="skeleton" style="height:220px"></div></div>
  {:else}<PlanYear plans={list} entityIds={ids} {year} {today} {figures} selected={null} canAdd={canCreate} onpick={(p) => router.go(`/period-plans/${p.id}`)} onadd={add} />{/if}

{/if}

<PlanCreateDialog {user} {start} bind:open={creating} />

<style>
  .actual { padding: var(--space-4) var(--space-5); margin-top: var(--space-3); }
</style>
