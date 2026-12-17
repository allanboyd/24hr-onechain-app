<script lang="ts">
  // V3-74: My trips. The trip on the go first, then every trip the driver drove, newest first, by month. Read-only.
  import type { Checkpoint } from '@btw/api';
  import { Badge, fmtShortDate } from '@btw/ui';
  import { tripStartOf } from '@btw/api/rules';
  import CompanyMark from '../components/CompanyMark.svelte';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import History from '@lucide/svelte/icons/history';
  import { FILTERS, filterTrips, tripStatus, casesOf, endOf, live, monthIn, type DriverTrip, type TripFilter } from './trips';
  let { trips, namer }: { trips: DriverTrip[]; namer: (cps: Map<string, Checkpoint>) => (id?: string) => string } = $props();

  let f = $state<TripFilter>('all');
  const shown = $derived(filterTrips(trips, f));
  const now = $derived(shown.filter((t) => live(t.leg.status)));
  const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const months = $derived.by(() => {
    const g: { month: string; trips: DriverTrip[] }[] = [];
    for (const t of shown.filter((x) => !live(x.leg.status))) {
      const m = monthIn(tripStartOf(t.leg));
      if (g.at(-1)?.month !== m) g.push({ month: m, trips: [] });
      g.at(-1)!.trips.push(t);
    }
    return g;
  });
  const dates = (t: DriverTrip) => {
    const a = tripStartOf(t.leg), b = endOf(t.leg);
    const from = fmtShortDate(a), to = b ? fmtShortDate(b) : '';
    return !to || to === from ? from : `${from} to ${to}`;
  };
</script>

<div class="filters" role="radiogroup" aria-label="Show">
  {#each FILTERS as x (x.v)}<button role="radio" aria-checked={f === x.v} onclick={() => (f = x.v)}>{x.label}</button>{/each}
</div>

{#snippet row(t: DriverTrip)}
  {@const name = namer(new Map(t.checkpoints.map((c) => [c.id, c])))}
  {@const st = tripStatus(t.leg)}
  {@const cases = casesOf(t.leg)}
  <li>
    <a class="trip" class:now={live(t.leg.status)} href="#/trips/{encodeURIComponent(t.leg.id)}" data-leg={t.leg.id}>
      <div class="line1"><CompanyMark entityId={t.shipment.entityId} size={18} /><span class="ref mono">{t.shipment.ref}</span><span class="grow"></span><Badge tone={st.tone}>{st.label}</Badge></div>
      <div class="route"><span>{name(t.leg.fromId)}</span><ArrowRight size={16} aria-hidden="true" /><span>{name(t.leg.toId)}</span></div>
      <div class="caption">{#if t.truck}<span class="mono">{t.truck.reg}</span>{' · '}{/if}{dates(t)}{#if cases}{' · '}{cases.toLocaleString('en-US')} cases{/if}</div>
      <ChevronRight class="go" size={18} aria-hidden="true" />
    </a>
  </li>
{/snippet}

{#if !shown.length}
  <div class="card empty"><History size={28} /><h2>No trips</h2></div>
{:else}
  {#if now.length}
    <section aria-label="Now"><h2 class="sec">Now</h2><ul>{#each now as t (t.leg.id)}{@render row(t)}{/each}</ul></section>
  {/if}
  {#each months as g (g.month)}
    <section aria-label={monthName(g.month)}><h2 class="sec">{monthName(g.month)}<span class="caption">{g.trips.length}</span></h2><ul>{#each g.trips as t (t.leg.id)}{@render row(t)}{/each}</ul></section>
  {/each}
{/if}

<style>
  .filters { display: flex; gap: var(--space-2); overflow-x: auto; margin: 0 calc(-1 * var(--space-4)); padding: 0 var(--space-4) 2px; scrollbar-width: none; }
  .filters button { flex: none; border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: var(--radius-full); padding: 6px 14px; font: 600 var(--fs-body-sm) var(--ff-body); cursor: pointer; }
  .filters button[aria-checked='true'] { background: var(--primary); color: var(--text-on-primary); border-color: var(--primary); }
  section { display: flex; flex-direction: column; gap: var(--space-2); }
  .sec { display: flex; align-items: baseline; justify-content: space-between; margin: var(--space-2) 0 0; font-size: var(--fs-body-sm); font-weight: 700; color: var(--text-muted); }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2); }
  .trip { position: relative; display: flex; flex-direction: column; gap: 4px; padding: 12px 40px 12px 14px; background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); color: var(--text); text-decoration: none; }
  .trip.now { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
  .trip:active { background: var(--surface-sunken); }
  .line1 { display: flex; align-items: center; gap: var(--space-2); }
  .ref { font-weight: 600; font-size: var(--fs-body-sm); }
  .grow { flex: 1; }
  .route { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; font: 700 17px/1.25 var(--ff-display); }
  .route :global(svg) { color: var(--text-muted); flex: none; }
  .trip :global(.go) { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); color: var(--text-muted); }
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); }
  .empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: var(--space-2); padding: var(--space-8) var(--space-4); color: var(--text-muted); }
  .empty h2 { color: var(--text); font-size: var(--fs-h3); margin: 0; }
</style>
