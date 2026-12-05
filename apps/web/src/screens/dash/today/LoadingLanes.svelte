<script lang="ts">
  // V3-40/41: "Loading, order by order": in line to load (amber), loading now (blue), loaded (green), from the PO pipeline.
  type PoItem = { id: string; ref: string; href: string; cases: number; pair: string; date: string };
  let { stages }: { stages: { label: string; items?: PoItem[] }[] } = $props();
  const LANES = [
    { key: 'line', label: 'In line to load', tone: 'warning', stages: ['Created', 'Sent to supplier'] },
    { key: 'now', label: 'Loading now', tone: 'info', stages: ['Loading'] },
    { key: 'done', label: 'Loaded', tone: 'success', stages: ['On the road'] },
  ] as const;
  const itemsOf = (names: readonly string[]) => stages.filter((x) => names.includes(x.label)).flatMap((x) => x.items ?? []).sort((a, b) => (a.date < b.date ? 1 : -1));
  const count = (n: number) => Math.round(n).toLocaleString('en-US');
</script>

<section class="card lanes" aria-labelledby="lanes-h">
  <header><h3 id="lanes-h">Loading, order by order</h3><a href="#/shipments">Open shipments</a></header>
  {#each LANES as l (l.key)}{@const xs = itemsOf(l.stages)}
    <div class="lane tone-{l.tone}">
      <div class="lh"><b>{l.label}</b><span class="n">{xs.length}</span></div>
      {#each xs.slice(0, 3) as x (x.id)}<a class="po" href={x.href}><b>{x.ref}</b><span>{x.pair.split('\u2013').at(-1)?.trim()} · {count(x.cases)} cases</span></a>
      {:else}<p class="none">None</p>{/each}
      {#if xs.length > 3}<a class="more" href="#/pos">{xs.length - 3} more</a>{/if}
    </div>
  {/each}
</section>

<style>
  .lanes header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); }
  .lanes { display: flex; flex-direction: column; gap: var(--space-3); width: 100%; padding: var(--space-5); }
  .lanes header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); } .lanes h3 { margin: 0; font-size: 17px; } .lanes header a { font-size: 13px; font-weight: 600; color: var(--link); }
  .lane { --t: var(--info); --ts: var(--info-subtle); display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border: 1px solid color-mix(in srgb, var(--t) 28%, transparent); border-radius: var(--radius-lg); background: linear-gradient(135deg, color-mix(in srgb, var(--ts) 45%, var(--surface)), var(--ts)); }
  .lane .lh { display: flex; justify-content: space-between; align-items: center; } .lane .lh b { color: var(--t); font-size: 14px; } .lane .n { min-width: 24px; padding: 1px 8px; border-radius: var(--radius-full); background: var(--surface); color: var(--t); font: 700 12px/18px var(--ff-body); text-align: center; }
  .po { display: flex; flex-direction: column; padding: 8px var(--space-3); border-radius: var(--radius-md); background: color-mix(in srgb, var(--surface) 82%, transparent); color: var(--text); text-decoration: none; } .po:hover { background: var(--surface); }
  .po b { font-size: 13px; font-weight: 700; } .po span { font-size: 12.5px; color: var(--text-muted); }
  .lane .none { margin: 0; font-size: 13px; color: var(--text-muted); } .lane .more { font-size: 12.5px; font-weight: 600; color: var(--t); }
  .lane.tone-warning { --t: var(--warning); --ts: var(--warning-subtle); } .lane.tone-success { --t: var(--success); --ts: var(--success-subtle); }
</style>
