<script lang="ts">
  // V3-74: notices for the driver (trip given, and the like), newest first. Opening the list marks them read.
  import { notifications, type Notification } from '@btw/api';
  import { ago } from '@btw/ui';
  import Bell from '@lucide/svelte/icons/bell';
  let { list, onread }: { list: Notification[]; onread: () => void } = $props();
  const items = $derived([...list].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
  $effect(() => { if (list.some((n) => !n.read)) notifications.readAll().then(onread, () => {}); });
  const href = (l?: string) => (l && /^#\/(trip|trips|map|profile)\b/.test(l) ? l : '#/trip');
</script>

{#if !items.length}
  <div class="card empty"><Bell size={28} /><h2>No notices</h2></div>
{:else}
  <ul class="card list">
    {#each items as n (n.id)}
      <li class:new={!n.read}><a href={href(n.link)}><strong>{n.title}</strong><span class="body">{n.body}</span><span class="caption">{ago(n.at)}</span></a></li>
    {/each}
  </ul>
{/if}

<style>
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); }
  .empty { display: flex; flex-direction: column; align-items: center; gap: var(--space-2); padding: var(--space-8) var(--space-4); color: var(--text-muted); }
  .empty h2 { color: var(--text); font-size: var(--fs-h3); margin: 0; }
  .list { list-style: none; margin: 0; padding: 0; overflow: hidden; }
  li + li { border-top: 1px solid var(--border); }
  a { display: flex; flex-direction: column; gap: 2px; padding: 12px var(--space-4); color: var(--text); text-decoration: none; }
  li.new a { background: color-mix(in srgb, var(--info, var(--primary)) 8%, var(--surface)); }
  .body { font-size: var(--fs-body-sm); }
</style>
