<script lang="ts">
  // Destination warehouses (doc 08 §3): the owner adds a warehouse in any country/town, pins it on the map
  // (geofence for automatic check-ins) and can deactivate it. Shown everywhere as "Country – Town".
  import { ref, type User } from '@btw/api';
  import { Badge, fmtNum, say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import { DataTable, type Column } from './page';
  import { listWarehouses, saveWarehouse, serverBacked, warehouseLabel, type WarehouseInput, type WarehouseRow } from '../lib/warehouses';
  import LocationPicker from './LocationPicker.svelte';
  let { user }: { user: User } = $props();

  const r = ref();
  const canEdit = $derived(user.roles.some((x) => x === 'admin' || x === 'director'));
  let rows = $state<WarehouseRow[]>(listWarehouses());
  // V3-8 batch 2: the shared table (search, Company / Status filters, CSV, phone cards)
  let wq = $state(''), wf = $state({});
  const columns = $derived<Column<WarehouseRow>[]>([
    { key: 'dest', label: 'Destination', sticky: true, mobile: 'title', value: (w) => warehouseLabel(w), cell: destCell },
    { key: 'name', label: 'Warehouse', value: (w) => w.name, hidden: true },
    { key: 'rc', label: 'Received by', value: (w) => companyName(w.receivingCompanyId), filter: 'select' },
    { key: 'pin', label: 'Pin (lat, lng)', align: 'right', value: (w) => (w.lat != null && w.lng != null ? `${w.lat.toFixed(4)}, ${w.lng.toFixed(4)}` : '-'), class: 'small', hideBelow: 1000 },
    { key: 'fence', label: 'Geofence', align: 'right', sortValue: (w) => w.radiusM ?? 0, value: (w) => (w.radiusM ? `${fmtNum(w.radiusM)} m` : '-'), hideBelow: 1000 },
    { key: 'status', label: 'Status', value: (w) => (w.active === false ? 'Inactive' : 'Active'), cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(canEdit ? [{ key: 'edit', label: '', sortable: false, csv: false as const, cell: editCell, mobile: 'actions' as const }] : []),
  ]);
  let dialog = $state<HTMLDialogElement>();
  let editing = $state<string | null>(null);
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
    if (!form.country.trim() || !form.town.trim()) { error = 'Enter the country and the town.'; return; }
    if (!form.name.trim()) form.name = `${companyName(form.receivingCompanyId)} ${form.town.trim()}`;
    try {
      const { local } = await saveWarehouse(editing, { ...form, country: form.country.trim(), town: form.town.trim(), name: form.name.trim() });
      rows = listWarehouses(); dialog?.close();
      say(local ? 'Saved in this session, warehouse storage on the server comes with the next API release' : `Saved: ${form.country} – ${form.town}`);
    } catch (err) { error = (err as Error).message; }
  }
</script>

<div class="row between head">
  <span>{#if !serverBacked()}<Badge tone="warning">prototype: saved in this session</Badge>{/if}</span>
  {#if canEdit}<button class="btn btn-primary" onclick={() => open(null)}><Plus size={16} />Add warehouse</button>{/if}
</div>
<DataTable id="md-warehouses" label="Warehouses" noun="warehouses" {rows} {columns} rowKey={(w) => w.id} rowClass={(w) => (w.active === false ? 'off' : '')} initialSort={{ key: 'dest', dir: 'asc' }} filename="warehouses"
  searchable searchPlaceholder="Destination or who receives…" bind:search={wq} bind:filters={wf} />

{#snippet destCell(w: WarehouseRow)}<strong>{warehouseLabel(w)}</strong>{/snippet}
{#snippet statusCell(w: WarehouseRow)}{#if w.active === false}<Badge tone="neutral">Inactive</Badge>{:else}<Badge tone="success">Active</Badge>{/if}{/snippet}
{#snippet editCell(w: WarehouseRow)}<button class="btn btn-ghost btn-sm" onclick={() => open(w)} aria-label="Edit {warehouseLabel(w)}"><Pencil size={14} />Edit</button>{/snippet}

<dialog class="sheet wide" bind:this={dialog}>
  <form class="body stack" onsubmit={save}>
    <h3>{editing ? 'Edit warehouse' : 'Add warehouse'}</h3>
    <div class="form-grid">
      <label class="field"><span>Country</span><input class="input" bind:value={form.country} placeholder="e.g. Congo" list="wh-countries" /></label>
      <label class="field"><span>Town / city</span><input class="input" bind:value={form.town} placeholder="e.g. Bukavu" /></label>
      <label class="field"><span>Warehouse name</span><input class="input" bind:value={form.name} placeholder="e.g. Bukavu main" /></label>
      <label class="field"><span>Received by</span><select class="select" bind:value={form.receivingCompanyId}>{#each r.receivingCompanies as c}<option value={c.id}>{c.name}</option>{/each}</select></label>
      <label class="field"><span>Geofence radius (m)</span><input class="input num" type="number" min="100" step="50" bind:value={form.radiusM} /></label>
      <label class="field check"><input type="checkbox" bind:checked={form.active} /><span>Active (offered as a destination)</span></label>
    </div>
    <datalist id="wh-countries">{#each [...new Set(rows.map((w) => w.country).filter(Boolean))] as c}<option value={c}></option>{/each}</datalist>
    <div class="caption">The circle is the area where trucks check in automatically.</div>
    {#key key}<LocationPicker bind:lat={form.lat} bind:lng={form.lng} radiusM={Number(form.radiusM) || undefined} onplace={place} />{/key}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}>Cancel</button><button class="btn btn-primary">Save warehouse</button></div>
  </form>
</dialog>

<style>
  .head { margin-bottom: var(--space-3); align-items: flex-start; }
  :global(tr.off td) { color: var(--text-subtle); }
  dialog.wide { width: min(720px, calc(100vw - 32px)); }
  .check { flex-direction: row; align-items: center; gap: var(--space-2); align-self: end; }
</style>
