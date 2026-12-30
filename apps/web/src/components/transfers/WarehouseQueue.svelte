<script lang="ts">
  // V3-93: the queue at the warehouses a person loads at, for the warehouse managers (they have no Truck desk): the trucks
  // waiting in order and Add truck to queue (a truck arrives). The transport manager queues and reorders them on the Truck
  // desk; Load on a transfer picks #1 by default. Lazy chunk (Goods transfers screen).
  import { loading, lookup, type User, type WaitingEntry } from '@btw/api';
  import { canEditWarehouseQueue } from '@btw/api/access';
  import { waitLabel } from '@btw/api/trucks';
  import Plus from '@lucide/svelte/icons/plus';
  import Warehouse from '@lucide/svelte/icons/warehouse';
  let { user, whs, version = 0 }: { user: User; /** the warehouses this person loads at */ whs: string[]; /** reload when it changes */ version?: number } = $props();

  let waiting = $state<WaitingEntry[]>([]);
  let n = $state(0);
  $effect(() => { void version; void n; loading.waiting().then((x) => (waiting = x)).catch(() => {}); });
  const queueOf = (wh: string) => waiting.filter((x) => x.loadingPointId === wh && x.status === 'Waiting').sort((a, b) => a.position - b.position);
  const hours = (iso: string) => Math.max(0, (Date.now() - Date.parse(iso)) / 36e5);
  let adding = $state<string | null>(null);
  const AddTruckDialog = () => import('../trucks/AddTruckDialog.svelte');
</script>

<div class="wqs">
  {#each whs as wh (wh)}
    {@const q = queueOf(wh)}
    <section class="card wq" aria-label="Trucks waiting at {lookup.warehouse(wh)?.name}">
      <div class="head">
        <h3 class="row"><Warehouse size={18} aria-hidden="true" />Trucks waiting at {lookup.warehouse(wh)?.name}<span class="caption">{q.length}</span></h3>
        {#if canEditWarehouseQueue(user, wh)}<button class="btn btn-secondary btn-sm" onclick={() => (adding = wh)}><Plus size={16} aria-hidden="true" />Add truck to queue</button>{/if}
      </div>
      {#if q.length}
        <ol class="q">{#each q as x (x.id)}<li><span class="pos">{x.position}</span><span class="who"><b>{lookup.truck(x.truckId)?.reg ?? '-'}</b><small>{lookup.driver(x.driverId)?.name ?? '-'}</small></span><span class="wait">{waitLabel(hours(x.arrivedAt))}</span></li>{/each}</ol>
      {:else}<p class="caption none">No truck waiting</p>{/if}
    </section>
  {/each}
</div>

{#if adding}
  {#await AddTruckDialog() then m}<m.default lp={adding} {waiting} ships={[]} onclose={() => { adding = null; n++; }} />{/await}
{/if}

<style>
  .wqs { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-3); margin: var(--space-3) 0; }
  .wq { padding: var(--space-3) var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); }
  .head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); flex-wrap: wrap; }
  h3 { margin: 0; gap: var(--space-2); align-items: center; font-size: var(--fs-h4); line-height: var(--lh-h4); }
  h3 :global(svg) { color: var(--text-subtle); }
  .q { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .q li { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
  .q li:last-child { border-bottom: 0; }
  .pos { display: grid; place-items: center; flex: none; width: 28px; height: 28px; border-radius: var(--radius-full); background: var(--warning-subtle); color: var(--warning); font-weight: 700; font-size: 13px; font-variant-numeric: tabular-nums; }
  .who { display: flex; flex-direction: column; min-width: 0; flex: 1; } .who b { font-size: 14px; } .who small { font-size: 12.5px; color: var(--text-muted); }
  .wait { flex: none; font-size: 13px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .none { margin: 0; }
</style>
