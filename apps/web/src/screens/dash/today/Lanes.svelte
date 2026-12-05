<script lang="ts" module>
  export type LaneItem = { id: string; title: string; sub: string; href: string };
  export type Lane = { key: string; label: string; tone: 'info' | 'warning' | 'success' | 'danger'; items: LaneItem[]; more?: string };
</script>
<script lang="ts">
  // V3-42: the lanes of a Home (loading order by order, trucks by stage, arrivals): a title, a link, and per lane
  // its first three items and how many more. Colours: amber waiting, blue moving, green done, red late.
  let { title, link, lanes }: { title: string; link: { label: string; href: string }; lanes: Lane[] } = $props();
  const id = `lanes-${Math.random().toString(36).slice(2, 7)}`;
</script>

<section class="card lanes" aria-labelledby={id}>
  <header><h3 {id}>{title}</h3><a href={link.href}>{link.label}</a></header>
  {#each lanes as l (l.key)}
    <div class="lane tone-{l.tone}">
      <div class="lh"><b>{l.label}</b><span class="n">{l.items.length}</span></div>
      {#each l.items.slice(0, 3) as x (x.id)}<a class="po" href={x.href}><b>{x.title}</b><span>{x.sub}</span></a>
      {:else}<p class="none">None</p>{/each}
      {#if l.items.length > 3}<a class="more" href={l.more ?? link.href}>{l.items.length - 3} more</a>{/if}
    </div>
  {/each}
</section>

<style>
  .lanes { display: flex; flex-direction: column; gap: var(--space-3); width: 100%; padding: var(--space-5); }
  .lanes header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); } .lanes h3 { margin: 0; font-size: 17px; } .lanes header a { flex: none; font-size: 13px; font-weight: 600; color: var(--link); white-space: nowrap; }
  .lane { --t: var(--info); --ts: var(--info-subtle); display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border: 1px solid color-mix(in srgb, var(--t) 28%, transparent); border-radius: var(--radius-lg); background: linear-gradient(135deg, color-mix(in srgb, var(--ts) 45%, var(--surface)), var(--ts)); }
  .lane .lh { display: flex; justify-content: space-between; align-items: center; } .lane .lh b { color: var(--t); font-size: 14px; } .lane .n { min-width: 24px; padding: 1px 8px; border-radius: var(--radius-full); background: var(--surface); color: var(--t); font-weight: 700; font-size: 12.5px; text-align: center; }
  .po { display: flex; flex-direction: column; padding: 8px var(--space-3); border-radius: var(--radius-md); background: color-mix(in srgb, var(--surface) 82%, transparent); color: var(--text); text-decoration: none; } .po:hover { background: var(--surface); }
  .po b { font-size: 13px; font-weight: 700; } .po span { font-size: 12.5px; color: var(--text-muted); }
  .lane .none { margin: 0; font-size: 13px; color: var(--text-muted); } .lane .more { font-size: 12.5px; font-weight: 600; color: var(--t); }
  .lane.tone-warning { --t: var(--warning); --ts: var(--warning-subtle); } .lane.tone-success { --t: var(--success); --ts: var(--success-subtle); } .lane.tone-danger { --t: var(--danger); --ts: var(--danger-subtle); }
</style>
