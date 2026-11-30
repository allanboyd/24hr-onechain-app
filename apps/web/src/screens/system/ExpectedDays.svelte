<script lang="ts">
  // V3-23 (WA-32): days from the order to loading and from loading to arrival, per supplier and route. Orders show the
  // expected dates; the late alerts follow them.
  import { supplierChoices, supplierName } from '../../lib/planning';
  import { lookup, ref, settings, type ExpectedDays, type User } from '@btw/api';
  import { fullAccess } from '@btw/api/rules';
  import { say } from '@btw/ui';
  import { watch } from '../../lib/load.svelte';
  import { describe } from '../../lib/errors';
  import ErrorState from '../../components/ErrorState.svelte';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash from '@lucide/svelte/icons/trash-2';
  let { user }: { user: User } = $props();
  const canEdit = $derived(fullAccess(user.roles) || user.roles.includes('planner'));
  type Row = { supplierId: string; routeId: string; loadDays: number | null; arriveDays: number | null };
  let saved = $state<string>(''), rows = $state<Row[]>([]), err = $state(''), busy = $state(false);
  const toRows = (x: ExpectedDays): Row[] => x.rows.map((r) => ({ ...r, routeId: r.routeId ?? '' }));
  const w = watch(async () => { const x = await settings.expectedDays(); rows = toRows(x); saved = JSON.stringify(rows); });
  const dirty = $derived(JSON.stringify(rows) !== saved);
  const r = $derived(ref());
  const num = (v: number | null | '') => (v === null || v === '' || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  async function save() {
    busy = true; err = '';
    try { const x = await settings.setExpectedDays({ rows: rows.map((y) => ({ supplierId: y.supplierId, routeId: y.routeId || null, loadDays: num(y.loadDays), arriveDays: num(y.arriveDays) })) }); rows = toRows(x); saved = JSON.stringify(rows); say('Expected days saved'); }
    catch (x) { err = describe(x).message; } finally { busy = false; }
  }
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<section class="card blk" aria-labelledby="ed-h">
  <header><h3 id="ed-h">Expected days</h3><p class="caption">Days from the order to loading, and from loading to arrival. New trips and the late alerts use them; without a row, the route's usual hours are used.</p></header>
  {#each rows as y, i}
    <div class="ln">
      <label class="field"><span>Supplier</span><select class="select" bind:value={y.supplierId} disabled={!canEdit}>{#each supplierChoices(y.supplierId) as s (s.id)}<option value={s.id}>{supplierName(s.id)}</option>{/each}</select></label>
      <label class="field"><span>Route</span><select class="select" bind:value={y.routeId} disabled={!canEdit}><option value="">Every route</option>{#each r.routes as x (x.id)}<option value={x.id}>{lookup.route(x.id)?.name}</option>{/each}</select></label>
      <label class="field n"><span>Days to load</span><input class="input num" type="number" min="1" max="180" step="1" bind:value={y.loadDays} disabled={!canEdit} /></label>
      <label class="field n"><span>Days to arrive</span><input class="input num" type="number" min="1" max="180" step="1" bind:value={y.arriveDays} disabled={!canEdit} /></label>
      {#if canEdit}<button class="btn btn-ghost btn-sm" aria-label="Remove row {i + 1}" onclick={() => (rows = rows.filter((_, k) => k !== i))}><Trash size={16} /></button>{/if}
    </div>
  {:else}<p class="caption">Nothing set yet.</p>{/each}
  {#if err}<p class="error" role="alert">{err}</p>{/if}
  {#if canEdit}<div class="acts">
    <button class="btn btn-secondary btn-sm" onclick={() => (rows = [...rows, { supplierId: supplierChoices()[0]?.id ?? '', routeId: '', loadDays: null, arriveDays: null }])}><Plus size={16} />Add</button><span class="grow"></span>
    <button class="btn btn-ghost btn-sm" disabled={!dirty} onclick={() => (rows = JSON.parse(saved))}>Cancel</button>
    <button class="btn btn-primary btn-sm" disabled={!dirty || busy} onclick={save}>Save</button></div>{/if}
</section>

<style>
  .blk { padding: var(--space-4); margin-top: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
  header { display: flex; justify-content: space-between; gap: var(--space-4); align-items: baseline; } h3 { font-size: 15px; white-space: nowrap; } header p { margin: 0; }
  .ln { display: grid; grid-template-columns: 1fr 1.6fr 120px 120px auto; gap: var(--space-3); align-items: end; }
  .acts { display: flex; gap: var(--space-2); } .grow { flex: 1; }
  @media (max-width: 760px) { header { flex-direction: column; gap: 4px; } .ln { grid-template-columns: 1fr 1fr; padding-bottom: var(--space-3); border-bottom: 1px solid var(--border); } }
</style>
