<script lang="ts">
  // V3-65 (UM-1, UM-2) Settings → Units of measure: the units goods sizes are entered in. The directors and the
  // administrator add, disable, enable and delete them; a unit goods use is disabled, not deleted.
  import { masterdata, onChange, ref, type SizeUnitDef, type User } from '@btw/api';
  import { sizeUnitsOf } from '@btw/api/rules';
  import { sizeUnitError } from '@btw/api/static-data';
  import { Badge, say } from '@btw/ui';
  import { DataTable, type Column } from '../../components/page';
  import { ask, tell } from '../../lib/ask.svelte';
  import { describe } from '../../lib/errors';
  import Plus from '@lucide/svelte/icons/plus';
  let { user: _user }: { user: User; params?: unknown; section?: boolean } = $props();
  let v = $state(0);
  $effect(() => onChange(() => v++));
  const r = $derived.by(() => { void v; return ref(); });
  type Row = SizeUnitDef & { goods: number; order: number };
  const rows = $derived<Row[]>(sizeUnitsOf(r.sizeUnits).map((u, i) => ({ ...u, order: i, goods: r.products.filter((p) => p.sizeUnit === u.code).length })));
  let q = $state(''), fl = $state({});
  const cols: Column<Row>[] = [
    { key: 'code', label: 'Unit', value: (x) => x.code, sortValue: (x) => x.order, sticky: true, mobile: 'title', class: 'strong' },
    { key: 'factor', label: 'Base units', value: (x) => x.factor.toLocaleString('en-US'), sortValue: (x) => x.factor, align: 'right' },
    { key: 'goods', label: 'Goods', value: (x) => (x.goods ? x.goods.toLocaleString('en-US') : '-'), sortValue: (x) => x.goods, align: 'right' },
    { key: 'status', label: 'Status', value: (x) => (x.active ? 'Active' : 'Disabled'), cell: statusCell, filter: 'select', mobile: 'aside' },
    { key: 'acts', label: '', sortable: false, csv: false, cell: actsCell, mobile: 'actions' },
  ];
  let busy = $state('');
  async function setActive(x: Row, active: boolean) {
    busy = x.code;
    try { await masterdata.setSizeUnitActive(x.code, active); say(`${x.code} ${active ? 'enabled' : 'disabled'}`); } catch (e) { say(describe(e).message); } finally { busy = ''; }
  }
  async function remove(x: Row) {
    if (x.goods) { await tell({ tone: 'error', title: `Delete ${x.code}`, message: `${x.goods.toLocaleString('en-US')} ${x.goods === 1 ? 'good uses' : 'goods use'} ${x.code}. Disable it instead.` }); return; }
    if (!(await ask({ title: `Delete ${x.code}`, message: `${x.code} is removed from the list.`, ok: 'Delete', danger: true }))) return;
    busy = x.code;
    try { await masterdata.deleteSizeUnit(x.code); say(`${x.code} deleted`); } catch (e) { await tell({ tone: 'error', title: `Delete ${x.code}`, message: describe(e).message }); } finally { busy = ''; }
  }
  let dlg = $state<HTMLDialogElement>();
  let code = $state(''), factor = $state<number | ''>(1), error = $state(''), saving = $state(false);
  function open() { code = ''; factor = 1; error = ''; dlg?.showModal(); }
  async function save(e: Event) {
    e.preventDefault(); error = '';
    const input = { code: code.trim(), factor: factor === '' ? 1 : Number(factor) };
    const bad = sizeUnitError(input, sizeUnitsOf(r.sizeUnits)); if (bad) { error = bad; return; }
    saving = true;
    try { const x = await masterdata.saveSizeUnit(input); dlg?.close(); say(`${x.code} added`); } catch (x) { error = describe(x).message; } finally { saving = false; }
  }
</script>

<div class="page-head">
  <h1>Units of measure</h1>
  <button class="btn btn-primary" onclick={open}><Plus size={18} aria-hidden="true" />Add unit</button>
</div>
<DataTable id="size-units" label="Units of measure" noun="units" {rows} columns={cols} rowKey={(x) => x.code} initialSort={{ key: 'code', dir: 'asc' }} filename="units-of-measure"
  searchable searchPlaceholder="Unit…" bind:search={q} bind:filters={fl} emptyTitle="No units yet" rowClass={(x) => (x.active ? '' : 'off')} />

{#snippet statusCell(x: Row)}<Badge tone={x.active ? 'success' : 'neutral'}>{x.active ? 'Active' : 'Disabled'}</Badge>{/snippet}
{#snippet actsCell(x: Row)}<div class="acts">
  <button class="btn btn-ghost btn-sm" disabled={busy === x.code} onclick={(e) => { e.stopPropagation(); setActive(x, !x.active); }}>{x.active ? 'Disable' : 'Enable'}</button>
  <button class="btn btn-ghost btn-sm danger" disabled={busy === x.code} onclick={(e) => { e.stopPropagation(); remove(x); }}>Delete</button>
</div>{/snippet}

<dialog class="sheet" bind:this={dlg} style="width:min(420px,calc(100vw - 32px))" aria-labelledby="su-h">
  <form class="body stack" onsubmit={save} novalidate>
    <h3 id="su-h">Add unit</h3>
    <div class="form-grid">
      <label class="field"><span>Unit</span><input class="input" bind:value={code} maxlength="10" required autocomplete="off" placeholder="kg" /></label>
      <label class="field"><span>Base units in one</span><input class="input num" type="number" min="0" step="any" inputmode="decimal" bind:value={factor} /></label>
    </div>
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={saving}>Add unit</button></div>
  </form>
</dialog>

<style>
  .acts { display: flex; flex-wrap: nowrap; gap: 2px; justify-content: flex-end; align-items: center; }
  .danger { color: var(--danger); }
  :global(tr.off) { opacity: .55; }
</style>
