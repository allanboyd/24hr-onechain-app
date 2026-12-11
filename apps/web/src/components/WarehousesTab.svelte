<script lang="ts">
  // Destination warehouses (doc 08 §3): the owner adds a warehouse in any country/town, pins it on the map
  // (geofence for automatic check-ins) and can deactivate it. Shown everywhere as "Country – Town".
  // WH-1 (V3-54): static master data (Kabonge), the directors and the administrator edit (rules.canEditWarehouses).
  import { lookup, onChange, ref, type Route, type User } from '@btw/api';
  import { Badge, fmtNum, say } from '@btw/ui';
  import { tick } from 'svelte';
  import { canEditWarehouses } from '@btw/api/rules';
  import { ask } from '../lib/ask.svelte';
  import { describe } from '../lib/errors';
  import Plus from '@lucide/svelte/icons/plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import History from '@lucide/svelte/icons/history';
  import { DataTable, type Column } from './page';
  import { listWarehouses, saveWarehouse, warehouseLabel, type WarehouseInput, type WarehouseRow } from '../lib/warehouses';
  import LocationPicker from './LocationPicker.svelte';
  import { can } from '../lib/features';
  import { routesEndingAt, tripHours, tripText } from './routes/route-logic';
  import type RouteDialogT from './routes/RouteDialog.svelte';
  let { user }: { user: User } = $props();

  // MD-9: the receivers and routes follow a change made elsewhere
  let rv = $state(0);
  const r = $derived.by(() => { void rv; return ref(); });
  const canEdit = $derived(canEditWarehouses(user.roles));
  let rows = $state<WarehouseRow[]>(listWarehouses());
  // V3-52 (MD-7): the routes that end at each warehouse, and a route added from here ends at this warehouse.
  // The route form loads when first opened (it brings the map).
  const canRoutes = $derived(can(user, 'master-data.transport'));
  const audit = $derived(can(user, 'audit')); // MD-9: History, like the other tabs
  $effect(() => onChange(() => { rv++; rows = listWarehouses(); }));
  const routesOf = (w: WarehouseRow | null | undefined) => { void rv; return routesEndingAt(ref().routes, w?.checkpointId); };
  let RouteDialog = $state<typeof RouteDialogT | null>(null), rd = $state<RouteDialogT>();
  async function routeForm(route: Route | null, w: WarehouseRow) {
    if (!RouteDialog) { RouteDialog = (await import('./routes/RouteDialog.svelte')).default; await tick(); }
    rd?.open(route, { toId: w.checkpointId });
  }
  let listDialog = $state<HTMLDialogElement>(), listed = $state<WarehouseRow | null>(null);
  function showRoutes(w: WarehouseRow) { listed = w; listDialog?.showModal(); }
  const startName = (x: Route) => lookup.checkpoint(x.stops[0]?.checkpointId)?.name.replace(/\s*\(.*?\)/g, '') ?? '-';
  // V3-8 batch 2: the shared table (search, Company / Status filters, CSV, phone cards)
  let wq = $state(''), wf = $state({});
  const columns = $derived<Column<WarehouseRow>[]>([
    { key: 'dest', label: 'Destination', sticky: true, mobile: 'title', value: (w) => warehouseLabel(w), cell: destCell },
    { key: 'name', label: 'Warehouse', value: (w) => w.name, hidden: true },
    { key: 'rc', label: 'Received by', value: (w) => companyName(w.receivingCompanyId), filter: 'select' },
    { key: 'routes', label: 'Routes', align: 'right', sortValue: (w) => routesOf(w).length, value: (w) => String(routesOf(w).length), cell: routesCell },
    { key: 'pin', label: 'Location', value: (w) => (w.lat != null && w.lng != null ? 'On the map' : '-'), class: 'small', hideBelow: 1000 },
    { key: 'fence', label: 'Radius', align: 'right', sortValue: (w) => w.radiusM ?? 0, value: (w) => (w.radiusM ? `${fmtNum(w.radiusM)} m` : '-'), hideBelow: 1000 },
    { key: 'status', label: 'Status', value: (w) => (w.active === false ? 'Deactivated' : 'Active'), cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(canEdit || canRoutes || audit ? [{ key: 'edit', label: '', sortable: false, csv: false as const, cell: editCell, mobile: 'actions' as const }] : []),
  ]);
  let dialog = $state<HTMLDialogElement>();
  let editing = $state<string | null>(null);
  const editingRow = $derived(editing ? rows.find((w) => w.id === editing) ?? null : null);
  let form = $state<WarehouseInput>(blank());
  let error = $state('');
  let key = $state(0);

  function blank(): WarehouseInput { return { name: '', country: '', town: '', receivingCompanyId: r.receivingCompanies[0]?.id ?? '', lat: null, lng: null, radiusM: 500, active: true }; }
  const companyName = (id: string) => r.receivingCompanies.find((c) => c.id === id)?.name ?? '-';

  // V3-51 (LP-1): the shared location picker; the pin is optional
  function open(w: WarehouseRow | null) {
    editing = w?.id ?? null; error = ''; key++;
    form = w ? { name: w.name, country: w.country, town: w.town, receivingCompanyId: w.receivingCompanyId, lat: w.lat ?? null, lng: w.lng ?? null, radiusM: w.radiusM ?? 500, active: w.active ?? true } : blank();
    dialog?.showModal();
  }
  function place(p: { name?: string; country?: string }) { if (!form.country.trim() && p.country) form.country = p.country; if (!form.town.trim() && p.name) form.town = p.name; }
  async function save(e: Event) {
    e.preventDefault();
    if (!form.country.trim() || !form.town.trim()) { error = 'Enter the country and the town'; return; }
    if (!form.name.trim()) form.name = `${companyName(form.receivingCompanyId)} ${form.town.trim()}`;
    try {
      await saveWarehouse(editing, { ...form, country: form.country.trim(), town: form.town.trim(), name: form.name.trim() });
      rows = listWarehouses(); dialog?.close();
      say(`Saved: ${form.country} – ${form.town}`);
    } catch (err) { error = describe(err).message; }
  }
  // WH-1: Deactivate / Reactivate on the row, like the other tabs (kept for history, no longer offered as a destination)
  async function toggle(w: WarehouseRow) {
    const off = w.active !== false, name = warehouseLabel(w);
    if (off && !(await ask({ title: `Deactivate ${name}`, message: 'It is no longer offered as a destination. Its trips and stock are kept.', ok: 'Deactivate', danger: true }))) return;
    try { await saveWarehouse(w.id, { active: !off }); rows = listWarehouses(); say(`${name} ${off ? 'deactivated' : 'reactivated'}`); } catch (err) { say(describe(err).message); }
  }
</script>

{#if canEdit}<div class="row head"><button class="btn btn-primary" onclick={() => open(null)}><Plus size={16} />Add warehouse</button></div>{/if}
<DataTable id="md-warehouses" label="Warehouses" noun="warehouses" {rows} {columns} rowKey={(w) => w.id} rowClass={(w) => (w.active === false ? 'off' : '')} initialSort={{ key: 'dest', dir: 'asc' }} filename="warehouses"
  searchable searchPlaceholder="Destination or who receives…" bind:search={wq} bind:filters={wf} />

{#snippet destCell(w: WarehouseRow)}<strong>{warehouseLabel(w)}</strong>{/snippet}
{#snippet statusCell(w: WarehouseRow)}{#if w.active === false}<Badge tone="neutral">Deactivated</Badge>{:else}<Badge tone="success">Active</Badge>{/if}{/snippet}
{#snippet routesCell(w: WarehouseRow)}{@const n = routesOf(w).length}<button class="count num" onclick={(e) => { e.stopPropagation(); showRoutes(w); }} aria-label="Routes to {warehouseLabel(w)}: {n}">{n}</button>{/snippet}
{#snippet editCell(w: WarehouseRow)}<div class="acts">{#if canRoutes && w.checkpointId}<button class="btn btn-ghost btn-sm" onclick={() => routeForm(null, w)} aria-label="Add route to {warehouseLabel(w)}"><Plus size={14} />Add route</button>{/if}{#if canEdit}<button class="btn btn-ghost btn-sm" onclick={() => open(w)} aria-label="Edit {warehouseLabel(w)}"><Pencil size={14} />Edit</button><button class="btn btn-ghost btn-sm" onclick={() => toggle(w)} aria-label="{w.active === false ? 'Reactivate' : 'Deactivate'} {warehouseLabel(w)}">{w.active === false ? 'Reactivate' : 'Deactivate'}</button>{/if}{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={w.id}" aria-label="History of {warehouseLabel(w)}"><History size={14} /></a>{/if}</div>{/snippet}

{#snippet routeList(w: WarehouseRow)}
  {@const list = routesOf(w)}
  {#if list.length}
    <ul class="rlist">
      {#each list as x (x.id)}
        <li><span class="rn"><strong>{x.name}</strong><span class="caption">{x.code} · from {startName(x)} · {tripText(tripHours(x.stops))}{x.distanceKm ? ` · ${fmtNum(x.distanceKm)} km` : ''}</span></span>
          {#if canRoutes}<button type="button" class="btn btn-ghost btn-sm" onclick={() => routeForm(x, w)} aria-label="Edit {x.name}"><Pencil size={14} />Edit</button>{/if}</li>
      {/each}
    </ul>
  {:else}<p class="caption none">No routes yet</p>{/if}
{/snippet}

<dialog class="sheet" bind:this={listDialog} aria-labelledby="wh-routes-title">
  {#if listed}
    <div class="body stack">
      <h3 id="wh-routes-title">Routes to {warehouseLabel(listed)}</h3>
      {@render routeList(listed)}
      <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => listDialog?.close()}>Close</button>{#if canRoutes && listed.checkpointId}<button type="button" class="btn btn-primary" onclick={() => routeForm(null, listed!)}><Plus size={16} />Add route</button>{/if}</div>
    </div>
  {/if}
</dialog>

<dialog class="sheet form-wide" bind:this={dialog} aria-labelledby="wh-form-title">
  <form onsubmit={save}>
    <div class="fw-head"><h3 id="wh-form-title">{editing ? 'Edit warehouse' : 'Add warehouse'}</h3></div>
    <div class="fw-body">
      <div class="fw-cols">
        <div class="fw-col">
          <section class="fw-sec" aria-label="Warehouse">
            <h4>Warehouse</h4>
            <label class="field"><span>Country</span><input class="input" bind:value={form.country} placeholder="e.g. Congo" list="wh-countries" /></label>
            <label class="field"><span>Town / city</span><input class="input" bind:value={form.town} placeholder="e.g. Bukavu" /></label>
            <label class="field full"><span>Warehouse name</span><input class="input" bind:value={form.name} placeholder="e.g. Bukavu main" /></label>
            <label class="field"><span>Received by</span><select class="select" bind:value={form.receivingCompanyId}>{#each r.receivingCompanies as c}<option value={c.id}>{c.name}</option>{/each}</select></label>
            <label class="field"><span>Radius (m)</span><input class="input num" type="number" min="100" step="50" bind:value={form.radiusM} /></label>
            {#if editing}<label class="field check full"><input type="checkbox" bind:checked={form.active} /><span>Active</span></label>{/if}
          </section>
          {#if editingRow}
            <section class="stack-sm" aria-labelledby="wh-routes-h">
              <div class="row between rhead"><h4 id="wh-routes-h">Routes</h4>{#if canRoutes && editingRow.checkpointId}<button type="button" class="btn btn-secondary btn-sm" onclick={() => routeForm(null, editingRow!)}><Plus size={14} />Add route</button>{/if}</div>
              {@render routeList(editingRow)}
            </section>
          {/if}
        </div>
        <div class="fw-col">
          <section class="fw-sec" aria-label="Location">
            <h4>Location</h4>
            <div class="full">{#key key}<LocationPicker bind:lat={form.lat} bind:lng={form.lng} radiusM={Number(form.radiusM) || undefined} onplace={place} />{/key}</div>
          </section>
        </div>
      </div>
      <datalist id="wh-countries">{#each [...new Set(rows.map((w) => w.country).filter(Boolean))] as c}<option value={c}></option>{/each}</datalist>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </div>
    <div class="fw-foot"><button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}>Cancel</button><button class="btn btn-primary">{editing ? 'Save changes' : 'Add warehouse'}</button></div>
  </form>
</dialog>
{#if RouteDialog}<RouteDialog bind:this={rd} onsaved={() => rv++} />{/if}

<style>
  .head { margin-bottom: var(--space-3); justify-content: flex-end; }
  :global(tr.off td) { color: var(--text-subtle); }
  .check { flex-direction: row; align-items: center; gap: var(--space-2); }
  .full { grid-column: 1 / -1; }
  .rhead { padding-bottom: var(--space-2); border-bottom: 1px solid var(--border); } .rhead h4 { font-size: var(--fs-body); }
  .acts { display: flex; gap: var(--space-1); justify-content: flex-end; }
  .count { min-width: 32px; height: 26px; padding: 0 var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface); color: var(--link); font: inherit; font-weight: 600; cursor: pointer; }
  .count:hover { background: var(--primary-subtle); }
  .rlist { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-md); }
  .rlist li { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-3); }
  .rlist li + li { border-top: 1px solid var(--border); }
  .rn { display: flex; flex-direction: column; min-width: 0; }
  .none { margin: 0; }
  h4 { margin: 0; }
  /* MD-9: the buttons stay in view while the form scrolls */
  .foot { position: sticky; bottom: calc(-1 * var(--fp, var(--space-6))); z-index: 1100; justify-content: flex-end; margin: 0 calc(-1 * var(--fp, var(--space-6))) calc(-1 * var(--fp, var(--space-6))); padding: var(--space-3) var(--fp, var(--space-6)) var(--fp, var(--space-6)); background: var(--surface-raised); border-top: 1px solid var(--border); }
</style>
