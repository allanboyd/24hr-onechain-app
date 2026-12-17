<script lang="ts">
  // V3-74: the stops of a trip with In / Out times and who recorded each one (Trip tab and a past trip in My trips).
  import type { Checkpoint, Leg } from '@btw/api';
  import { hasPin } from '@btw/api/rules';
  import Check from '@lucide/svelte/icons/check';
  import { stopState, sourceOf } from './trip';
  let { leg, cps, name, at, live = true }: { leg: Leg; cps: Map<string, Checkpoint>; name: (id: string) => string; at: (iso?: string) => string; live?: boolean } = $props();
  const done = $derived(leg.passes.filter((p) => p.departedAt || (!live && p.arrivedAt)).length);
</script>

<section class="card stops" aria-label="Stops">
  <div class="head"><h2>Stops</h2><span class="caption">{done} of {leg.passes.length} {live ? 'done' : 'reached'}</span></div>
  <ol>
    {#each leg.passes as p, i (p.checkpointId)}
      {@const st = live ? stopState(leg, i) : p.arrivedAt || p.departedAt ? 'done' : 'later'}
      {@const c = cps.get(p.checkpointId)}
      <li class={st} data-cp={p.checkpointId} data-lat={hasPin(c) ? c.lat : undefined} data-lng={hasPin(c) ? c.lng : undefined}>
        <span class="mark" aria-hidden="true">{#if st === 'done'}<Check size={14} strokeWidth={3} />{/if}</span>
        <div class="grow">
          <div class="nm">{name(p.checkpointId)}{#if st === 'next'}<span class="tag">Next</span>{:else if st === 'here'}<span class="tag here">Here</span>{/if}</div>
          <div class="caption">
            {#if p.arrivedAt}In {at(p.arrivedAt)}{#if p.departedAt}{' · '}Out {at(p.departedAt)}{/if}{' · '}<span class="by">{sourceOf(p)}</span>
            {:else if p.departedAt}Out {at(p.departedAt)}{' · '}<span class="by">{sourceOf(p)}</span>
            {:else if live}Expected {at(p.plannedAt)}{:else}Not recorded{/if}
          </div>
        </div>
      </li>
    {/each}
  </ol>
</section>

<style>
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); }
  .head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: var(--space-2); }
  h2 { font-size: var(--fs-h4); margin: 0; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { position: relative; display: flex; gap: var(--space-3); padding: 8px 0; }
  li:not(:last-child)::before { content: ''; position: absolute; left: 11px; top: 32px; bottom: -6px; width: 2px; background: var(--border); }
  li.done:not(:last-child)::before { background: var(--success); }
  .mark { flex: none; width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--border-strong, var(--border)); background: var(--surface); display: grid; place-items: center; color: var(--text-on-primary); }
  li.done .mark { background: var(--success); border-color: var(--success); }
  li.here .mark { border-color: var(--accent); background: var(--accent); box-shadow: 0 0 0 4px var(--accent-subtle); }
  li.next .mark { border-color: var(--accent); }
  .nm { font-weight: 600; display: flex; align-items: center; gap: var(--space-2); }
  li.later .nm { color: var(--text-muted); font-weight: 500; }
  .tag { font-size: var(--fs-caption); font-weight: 700; color: var(--accent-text, var(--accent)); background: var(--accent-subtle); border-radius: var(--radius-full); padding: 1px 8px; }
  .by { font-weight: 600; color: var(--text); }
  .grow { flex: 1; min-width: 0; }
</style>
