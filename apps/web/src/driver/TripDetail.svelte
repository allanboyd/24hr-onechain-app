<script lang="ts">
  // V3-74: one trip from My trips, read-only: where it went, the stops with In / Out times and who recorded each one,
  // problems on the way, time on the road and what the receiver signed for.
  import type { Checkpoint } from '@btw/api';
  import { Badge, fmtDateTime, fmtTime } from '@btw/ui';
  import CompanyMark from '../components/CompanyMark.svelte';
  import Stops from './Stops.svelte';
  import { when } from './trip';
  import { tripStatus, casesOf, endOf, roadHours, durationLabel, live, type DriverTrip } from './trips';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Triangle from '@lucide/svelte/icons/triangle-alert';
  import Check from '@lucide/svelte/icons/check';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  let { trip, namer }: { trip: DriverTrip; namer: (cps: Map<string, Checkpoint>) => (id?: string) => string } = $props();

  const leg = $derived(trip.leg);
  const cps = $derived(new Map(trip.checkpoints.map((c) => [c.id, c])));
  const name = $derived(namer(cps));
  const at = (iso?: string) => when(iso, fmtTime, fmtDateTime);
  const st = $derived(tripStatus(leg));
  const cases = $derived(casesOf(leg));
  const started = $derived(leg.passes[0]?.departedAt);
  const end = $derived(endOf(leg));
  const road = $derived(roadHours(leg));
  const reached = $derived(leg.passes.filter((p) => p.arrivedAt || p.departedAt).length);
  const r = $derived(trip.receipt ?? null);
  const short = $derived(r ? Math.max(0, r.expected - r.received) : 0);
  const going = $derived(live(leg.status));
</script>

<section class="card head" aria-label="Trip">
  <div class="meta"><CompanyMark entityId={trip.shipment.entityId} size={22} /><span class="ref mono">{trip.shipment.ref}</span><span class="grow"></span><Badge tone={st.tone}>{st.label}</Badge></div>
  <p class="route"><span>{name(leg.fromId)}</span><ArrowRight size={20} aria-hidden="true" /><span>{name(leg.toId)}</span></p>
  <div class="caption">{#if trip.truck}<span class="mono">{trip.truck.reg}</span>{/if}{#if cases}{trip.truck ? ' · ' : ''}{cases.toLocaleString('en-US')} cases{/if}</div>
  {#if going}<a class="btn btn-primary btn-block" href="#/trip">Open the trip</a>{/if}
</section>

<dl class="facts">
  <div><dt>Left</dt><dd>{started ? at(started) : going ? 'Not yet' : '-'}</dd></div>
  <div><dt>Arrived</dt><dd>{at(end)}</dd></div>
  <div><dt>On the road</dt><dd>{durationLabel(road)}</dd></div>
  <div><dt>Stops</dt><dd>{reached} of {leg.passes.length}</dd></div>
</dl>

{#if r}
  <section class="card receipt" aria-label="Receipt">
    <h2><PackageCheck size={18} />Received</h2>
    <div class="nums">
      <div><strong>{r.received.toLocaleString('en-US')}</strong><span class="caption">Received</span></div>
      <div class:bad={r.damaged > 0}><strong>{r.damaged.toLocaleString('en-US')}</strong><span class="caption">Damaged</span></div>
      <div class:bad={short > 0}><strong>{short.toLocaleString('en-US')}</strong><span class="caption">Short</span></div>
    </div>
    <p class="caption">Signed by {r.receiverName || '-'} · {at(r.at)}</p>
  </section>
{/if}

{#if leg.issues.length}
  <section class="card" aria-label="Problems">
    <h2>Problems</h2>
    <ul class="issues">
      {#each leg.issues as i (i.id)}
        <li class:open={!i.fixedAt}>
          {#if i.fixedAt}<Check size={16} />{:else}<Triangle size={16} />{/if}
          <div><strong>{i.reason}</strong><div class="caption">{i.place || '-'} · {at(i.at)}{#if i.fixedAt}{' · '}Fixed {at(i.fixedAt)}{:else}{' · '}Not fixed{/if}</div></div>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<Stops {leg} {cps} {name} {at} live={going} />

<style>
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); }
  .meta { display: flex; align-items: center; gap: var(--space-2); }
  .ref { font-weight: 600; font-size: var(--fs-body-sm); }
  .grow { flex: 1; }
  .route { display: flex; align-items: center; flex-wrap: wrap; gap: 6px var(--space-2); margin: 0; font: 700 22px/1.2 var(--ff-display); }
  .route :global(svg) { color: var(--text-muted); flex: none; }
  h2 { display: flex; align-items: center; gap: 6px; font-size: var(--fs-h4); margin: 0; }
  h2 :global(svg) { color: var(--success); }
  .facts { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); margin: 0; }
  .facts div { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-md); padding: 10px 12px; }
  dt { font-size: var(--fs-caption); color: var(--text-muted); font-weight: 600; }
  dd { margin: 2px 0 0; font-weight: 700; }
  .receipt { background: color-mix(in srgb, var(--success) 8%, var(--surface)); }
  .nums { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); }
  .nums div { display: flex; flex-direction: column; }
  .nums strong { font: 700 22px/1.2 var(--ff-display); }
  .nums .bad strong { color: var(--danger); }
  .receipt p { margin: 0; }
  .issues { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2); }
  .issues li { display: flex; gap: var(--space-2); align-items: flex-start; }
  .issues li :global(svg) { flex: none; margin-top: 3px; color: var(--success); }
  .issues li.open :global(svg) { color: var(--warning); }
</style>
