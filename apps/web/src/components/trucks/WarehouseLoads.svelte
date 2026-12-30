<script lang="ts">
  // V3-93: the To load and Recently loaded lists of the Queues tab at a warehouse (a loading point for goods transfers):
  // the open transfers leaving it, with Assign truck (the people who raise it: transport manager, directors, the warehouse's
  // managers) and Load (also the warehouse's loaders); the transfers loaded there. The truck comes from the warehouse queue
  // (the dialogs list it first). Lazy chunk. Same rules as the server (money.ts, access.ts).
  import { lookup, type ReexportOrder, type User, type WaitingEntry } from '@btw/api';
  import { canLoadReexport, canRaiseReexport } from '@btw/api/money';
  import { fmtDate, fmtDateTime, fmtNum } from '@btw/ui';
  import { DataTable, readQuery, writeQuery, type Column } from '../page';
  import { StatusBadge } from '../dashboard';
  import { STAGE_LABEL, STAGE_TONE } from '../transfers/stage';
  import { company, GROUP, setCompany } from '../../lib/company.svelte';
  import Truck from '@lucide/svelte/icons/truck';
  let { user, wh, orders, waiting, view, onchanged }: {
    user: User; /** the warehouse */ wh: string; orders: ReexportOrder[] | null; /** its queue */ waiting: WaitingEntry[];
    view: 'load' | 'done'; onchanged: () => void;
  } = $props();

  const toLoad = $derived((orders ?? []).filter((o) => o.fromWarehouseId === wh && o.status === 'Open').sort((a, b) => Number(!!b.truckId) - Number(!!a.truckId) || a.createdAt.localeCompare(b.createdAt)));
  const done = $derived((orders ?? []).filter((o) => o.fromWarehouseId === wh && !!o.loadedAt && o.status !== 'Cancelled').sort((a, b) => (b.loadedAt ?? '').localeCompare(a.loadedAt ?? '')).slice(0, 10));
  const cases = (o: ReexportOrder) => o.lines.reduce((a, l) => a + (l.loadedQty ?? l.qty), 0);
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const queued = $derived(waiting.filter((x) => x.loadingPointId === wh && x.status === 'Waiting').length);

  let truckMod = $state<typeof import('../transfers/AssignTruckDialog.svelte') | null>(null); let assigning = $state<ReexportOrder | null>(null);
  /** A transfer of another company than the one open: switch to it first (writes go to the record's company); the screen
   *  opens again in that company and the dialog follows (?do=assign:<id> / load:<id>). */
  const elsewhere = (o: ReexportOrder, act: 'assign' | 'load') => { if (company.active === GROUP || o.entityId === company.active) return false; writeQuery({ do: `${act}:${o.id}` }); setCompany(user, o.entityId); return true; };
  let intentDone = false;
  $effect(() => {
    if (intentDone || !orders) return; intentDone = true;
    const m = /^(assign|load):(.+)$/.exec(readQuery('do') ?? ''); if (!m) return;
    writeQuery({ do: null }); const o = toLoad.find((x) => x.id === m[2]); if (o) void (m[1] === 'assign' ? assign(o) : load(o));
  });
  async function assign(o: ReexportOrder) { if (elsewhere(o, 'assign')) return; truckMod ??= await import('../transfers/AssignTruckDialog.svelte'); assigning = o; }
  let loadMod = $state<typeof import('../transfers/LoadDialog.svelte') | null>(null); let loadingOrder = $state<ReexportOrder | null>(null);
  async function load(o: ReexportOrder) { if (elsewhere(o, 'load')) return; loadMod ??= await import('../transfers/LoadDialog.svelte'); loadingOrder = o; }

  const refCol: Column<ReexportOrder> = { key: 'ref', label: 'Transfer', sticky: true, mobile: 'title', value: (o) => o.ref, cell: refCell };
  const toCol: Column<ReexportOrder> = { key: 'to', label: 'To', value: (o) => whName(o.toWarehouseId), class: 'small' };
  const casesCol: Column<ReexportOrder> = { key: 'cases', label: 'Cases', align: 'right', sortValue: cases, value: (o) => fmtNum(cases(o)), csv: cases };
  const truckCol: Column<ReexportOrder> = { key: 'truck', label: 'Truck · driver', value: (o) => (o.truckId ? lookup.truck(o.truckId)?.reg ?? null : null), cell: truckCell, class: 'small' };
  const loadCols: Column<ReexportOrder>[] = [refCol, toCol, casesCol, truckCol,
    { key: 'raised', label: 'Raised', sortValue: (o) => o.createdAt, value: (o) => fmtDate(o.createdAt), class: 'small nowrap', hideBelow: 900 },
    { key: 'act', label: '', sortable: false, csv: false, hideable: false, stickyEnd: true, cell: actCell, mobile: 'actions' }];
  const doneCols: Column<ReexportOrder>[] = [refCol, toCol, casesCol, truckCol,
    { key: 'status', label: 'Status', value: (o) => STAGE_LABEL[o.status], cell: stageCell, mobile: 'aside' },
    { key: 'at', label: 'Loaded at', sortValue: (o) => o.loadedAt ?? '', value: (o) => (o.loadedAt ? fmtDateTime(o.loadedAt) : '-'), class: 'small nowrap' }];
</script>

{#snippet refCell(o: ReexportOrder)}<a class="ref" href="#/re-exports/{o.id}">{o.ref}</a>{/snippet}
{#snippet truckCell(o: ReexportOrder)}
  {#if o.truckId}{lookup.truck(o.truckId)?.reg ?? '-'}<div class="caption">{lookup.driver(o.driverId ?? '')?.name ?? '-'}</div>{:else}<StatusBadge status="warn" label="Needs a truck" size={12} />{/if}
{/snippet}
{#snippet stageCell(o: ReexportOrder)}<StatusBadge status={STAGE_TONE[o.status]} label={STAGE_LABEL[o.status]} size={12} />{/snippet}
{#snippet actCell(o: ReexportOrder)}
  <span class="acts">
    {#if canRaiseReexport(user, o.fromWarehouseId)}<button class="btn btn-sm {o.truckId ? 'btn-ghost' : 'btn-secondary'}" aria-label="{o.truckId ? 'Change truck' : 'Assign truck'} for {o.ref}" onclick={() => assign(o)}><Truck size={16} aria-hidden="true" />{o.truckId ? 'Change truck' : queued ? 'Assign from queue' : 'Assign truck'}</button>{/if}
    {#if canLoadReexport(user, o.fromWarehouseId)}<button class="btn btn-sm btn-accent" aria-label="Load {o.ref} on a truck" onclick={() => load(o)}>Load</button>{/if}
  </span>
{/snippet}

<section class="card flush">
  {#if view === 'load'}
    <DataTable plain label="Goods transfers to load at {whName(wh)}" noun="transfers" rows={orders ? toLoad : null} columns={loadCols} rowKey={(o) => o.id}>
      {#snippet empty()}<div class="empty">No goods transfer to load here</div>{/snippet}
    </DataTable>
  {:else}
    <DataTable plain label="Loaded at {whName(wh)}" noun="transfers" rows={orders ? done : null} columns={doneCols} rowKey={(o) => o.id} emptyTitle="No goods transfer loaded here yet" />
  {/if}
</section>

{#if assigning && truckMod}<truckMod.default order={assigning} onclose={() => (assigning = null)} ondone={onchanged} />{/if}
{#if loadingOrder && loadMod}<loadMod.default order={loadingOrder} onclose={() => (loadingOrder = null)} ondone={onchanged} />{/if}

<style>
  .ref { font-weight: 700; color: var(--link); text-decoration: none; white-space: nowrap; }
  .ref:hover { text-decoration: underline; text-underline-offset: 3px; }
  .acts { display: inline-flex; flex-wrap: wrap; gap: var(--space-1); justify-content: flex-end; }
</style>
