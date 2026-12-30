<script lang="ts">
  // Truck desk · Queues (was "Loading & waiting list"): per loading point, the truck waiting list (first in, first
  // loaded — reorder, remove with a reason, add a regular or market truck) and the PO truck lines waiting to be loaded.
  // Access as the API: queues — truck planners anywhere, planners on their pairs' points, loaders at their own points;
  // loadings are recorded by the loaders of that point (and the transport manager at GBI); directors view.
  // V3-93: warehouses are loading points for goods transfers: listed after the supplier points (for people with goods
  // transfers), the same queue, and their To load / Recently loaded lists are the transfers leaving them (WarehouseLoads).
  import { loading, lookup, pos, queue as q, ref, reexports, shipments, type Loading, type PurchaseOrder, type ReexportOrder, type Shipment, type User, type WaitingEntry } from '@btw/api';
  import { QUEUE_REMOVE_REASONS, seesLoadingPoint } from '@btw/api/rules';
  import { canEditQueueAt, canRecordLoading, loadsAtWarehouse, seesWarehouseQueue } from '@btw/api/access';
  import { loadingBoard, trucksToLoad } from '@btw/api/metrics';
  import { waitLabel } from '@btw/api/trucks';
  import { loadBlockShort } from '@btw/api/po-steps';
  import { Badge, fmtDateTime, fmtNum, say } from '@btw/ui';
  import { SummaryStrip, ChipGroup, EmptyState, Tabs, DataTable, type Column, readQuery, writeQuery, takeIntent, type SummaryTile } from '../page';
  import RecordFor from '../RecordFor.svelte';
  import ErrorState from '../ErrorState.svelte';
  import RecordLoading from './RecordLoading.svelte';
  import { canGroup, scopeEntity } from '../../lib/company.svelte';
  import { watch } from '../../lib/load.svelte';
  import { can } from '../../lib/features';
  import { queueTiles, infoOf } from '../../lib/tiles';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import X from '@lucide/svelte/icons/x';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  let { user, lp = $bindable(readQuery('lp')) }: { user: User; lp?: string } = $props();

  const r = ref();
  // Loading points this user works (same rule as the API): office roles all; loaders and truck planners their own.
  // A pair-scoped planner (Kabonge) sees the points of his pairs only; the user's own loading points come first.
  const showWh = $derived(can(user, 're-export'));
  const own = (id: string) => user.loadingPointIds.includes(id) || loadsAtWarehouse(user, id);
  const points = $derived([
    ...r.suppliers.filter((s) => (user.roles.some((x) => x === 'director' || x === 'admin') || seesLoadingPoint(user, s.id))
      && (!user.roles.includes('planner') || !user.pairs?.length || user.pairs.some((p) => p.supplierId === s.id))).map((s) => ({ id: s.id, label: `${s.code} ${s.city}`, wh: false })),
    ...(showWh ? r.warehouses.filter((w) => w.active !== false && (user.roles.some((x) => x === 'director' || x === 'admin') || seesWarehouseQueue(user, w.id))).map((w) => ({ id: w.id, label: lookup.warehouse(w.id)?.name ?? w.name, wh: true })) : []),
  ].sort((a, b) => Number(own(b.id)) - Number(own(a.id))));
  const isWh = $derived(!!points.find((p) => p.id === lp)?.wh);
  // V3-44: open on the loading point with trucks or work (most trucks waiting, then most lines to load), not the first one
  $effect(() => {
    if ((lp && points.some((p) => p.id === lp)) || !points.length || !ready) return;
    const work = (id: string) => [waitingAt(id), allPending.filter((l) => l.loadingPointId === id).length + (transfers ?? []).filter((o) => o.fromWarehouseId === id && o.status === 'Open').length];
    lp = [...points].sort((a, b) => { const [wa, la] = work(a.id), [wb, lb] = work(b.id); return wb - wa || lb - la; })[0].id;
  });
  $effect(() => { if (lp && readQuery('lp') !== lp) writeQuery({ lp }); });

  const LONG_WAIT_H = 24;
  const waitH = (w: WaitingEntry) => Math.max(0, (Date.now() - Date.parse(w.arrivedAt)) / 36e5);
  const canQueue = $derived(!!lp && canEditQueueAt(user, lp, isWh));
  const canRecord = $derived(!!lp && !isWh && canRecordLoading(user, lp));
  // The agreed transport price is recorded after loading by the transport manager — never by a loader.
  const priceAtLoading = $derived(can(user, 'truck-expenses'));

  // V3-44: every point's queue in one load (the chips show each point's count); the chosen point filters on screen
  let allWaiting = $state<WaitingEntry[]>([]);
  let allLoadings = $state<Loading[]>([]);
  let poList = $state<PurchaseOrder[]>([]);
  let shipList = $state<Shipment[]>([]);
  let transfers = $state<ReexportOrder[] | null>(null);
  let ready = $state(false);
  async function load() {
    [allWaiting, allLoadings, poList, shipList, transfers] = await Promise.all([loading.waiting(), loading.list(), pos.list(), shipments.list(), showWh ? reexports.list({ all: !canGroup(user) }).catch(() => []) : Promise.resolve(null)]);
    ready = true;
  }
  const w = watch(load);
  const waiting = $derived(allWaiting.filter((x) => x.loadingPointId === lp));
  const loadings = $derived(allLoadings.filter((l) => l.loadingPointId === lp));
  const allPending = $derived.by(() => { const live = new Set(trucksToLoad(allLoadings, poList)); return allLoadings.filter((l) => live.has(l)); });
  const waitingAt = (id: string) => allWaiting.filter((x) => x.loadingPointId === id && x.status === 'Waiting').length;

  const queue = $derived(waiting.filter((x) => x.status === 'Waiting'));
  // docs/18: "trucks to load" = pending lines of live orders (the registry), so the list equals the tile
  // V3-83: the same reading as the loader's Home (loadingBoard)
  const board = $derived(loadingBoard(loadings, poList));
  const pending = $derived(board.toLoad);
  const done = $derived(loadings.filter((l) => l.status === 'Loaded').slice(-5).reverse());
  const readyLines = $derived(board.ready.length);
  const shipmentFor = (l: Loading) => shipList.find((sh) => sh.poId === l.poId && sh.truckNo === l.truckNo);
  const poRef = (id: string) => poList.find((p) => p.id === id)?.ref ?? loadings.find((l) => l.poId === id)?.poRef ?? id;
  const poEntity = (l: { poId: string; entityId?: string }) => l.entityId ?? poList.find((p) => p.id === l.poId)?.entityId;
  const lpLabel = $derived(lookup.supplier(lp)?.code ?? (lp ? lookup.warehouse(lp)?.name : '') ?? '');
  // V3-93: at a warehouse, the goods transfers leaving it
  const whOpen = $derived((transfers ?? []).filter((o) => o.fromWarehouseId === lp && o.status === 'Open'));
  const whDone = $derived((transfers ?? []).filter((o) => o.fromWarehouseId === lp && !!o.loadedAt && o.status !== 'Cancelled'));
  const today = new Date().toDateString();

  const fig = $derived(queueTiles(waiting, loadings, poList));
  const tiles = $derived<SummaryTile[]>([
    { key: 'waiting', label: 'Trucks waiting', value: ready ? fig.waiting : null, sub: lpLabel ? `at ${lpLabel}` : undefined, filter: false, info: infoOf('trucksWaiting') },
    { key: 'longest', label: 'Longest wait', value: ready ? fig.longest : null, format: (n) => (n ? waitLabel(n) : '-'), status: fig.longest > LONG_WAIT_H ? 'warn' : undefined, statusLabel: fig.longest > LONG_WAIT_H ? 'Long wait' : undefined, filter: false, info: infoOf('longestWait') },
    // V3-44: says how many of them can load now (the others wait for the order's pro-forma or payment)
    isWh ? { key: 'toLoad', label: 'Transfers to load', value: ready ? whOpen.length : null, sub: ready && whOpen.length ? `${whOpen.filter((o) => !o.truckId).length} need a truck` : 'Goods transfers', status: ready && whOpen.some((o) => !o.truckId) ? 'warn' : undefined, statusLabel: ready && whOpen.some((o) => !o.truckId) ? 'Assign a truck' : undefined, filter: false }
    : { key: 'toLoad', label: 'Trucks to load', value: ready ? pending.length : null, sub: ready && pending.length ? (readyLines === pending.length ? 'all ready to load' : `${readyLines} ready to load`) : 'PO truck lines', status: ready && pending.length && !readyLines ? 'warn' : undefined, statusLabel: ready && pending.length && !readyLines ? 'None ready' : undefined, filter: false, info: infoOf('trucksToLoad') },
    { key: 'loadedToday', label: 'Loaded today', value: ready ? (isWh ? whDone.filter((o) => new Date(o.loadedAt!).toDateString() === today).length : fig.loadedToday) : null, filter: false, info: infoOf('loadedToday') },
  ]);

  // ---- add to queue (V3-46: a searchable list of trucks in its own lazy dialog) ----
  let adding = $state(false);
  const AddTruckDialog = () => import('./AddTruckDialog.svelte');
  const WarehouseLoads = () => import('./WarehouseLoads.svelte');
  export function openAdd() { adding = true; }
  // after a company switch from the "Add truck to queue" action (Group view), open the dialog once the queue is in
  let intentDone = false;
  $effect(() => { if (ready && !intentDone) { intentDone = true; if (takeIntent('add-truck') && canQueue) openAdd(); } });

  // ---- reorder ----
  async function move(x: WaitingEntry, dir: -1 | 1) { await q.move(x.id, dir); say(`${lookup.truck(x.truckId)?.reg} moved ${dir < 0 ? 'up' : 'down'}, the loader is told`); }
  async function moveTo(x: WaitingEntry, position: number) {
    if (!position || position === queue.indexOf(x) + 1) return;
    try { await q.moveTo(x.id, position); say(`${lookup.truck(x.truckId)?.reg} is now #${position}, the loader is told`); } catch (e) { say((e as Error).message); }
  }
  // Drag a row onto another to put it in that place.
  let dragId = $state<string | null>(null); let overId = $state<string | null>(null);
  function dropOn(target: WaitingEntry) { const x = queue.find((y) => y.id === dragId); dragId = null; overId = null; if (x && x.id !== target.id) moveTo(x, queue.indexOf(target) + 1); }

  // ---- remove with a reason (shown to the loader, kept in the audit log) ----
  let rmDlg = $state<HTMLDialogElement>(); let rmEntry = $state<WaitingEntry | null>(null); let rmReason = $state<string>(QUEUE_REMOVE_REASONS[0]); let rmNote = $state(''); let rmErr = $state('');
  function drop(x: WaitingEntry) { rmEntry = x; rmReason = QUEUE_REMOVE_REASONS[0]; rmNote = ''; rmErr = ''; rmDlg?.showModal(); }
  async function confirmDrop(e: Event) {
    e.preventDefault();
    const why = rmReason === 'Other' ? rmNote.trim() : `${rmReason}${rmNote.trim() ? `: ${rmNote.trim()}` : ''}`;
    if (!why) { rmErr = 'Say why the truck leaves the queue'; return; }
    try { await q.remove(rmEntry!.id, why.slice(0, 200)); rmDlg?.close(); say('Removed from the waiting list, the loader sees why'); } catch (err) { rmErr = (err as Error).message; }
  }

  // V3-43: the truck lines to load on the shared table (plain)
  const loadCols: Column<Loading>[] = [
    { key: 'po', label: 'PO', sortValue: (l) => poRef(l.poId), cell: poCell },
    { key: 'truck', label: 'Truck No.', align: 'right', sortValue: (l) => l.truckNo, cell: truckNoCell },
    { key: 'lines', label: 'Lines ordered', sortable: false, class: 'small', cell: linesCell },
    { key: 'act', label: '', sortable: false, stickyEnd: true, cell: recordCell },
  ];
  // V3-44: recently loaded on the shared table (plain)
  const doneCols: Column<Loading>[] = [
    { key: 'po', label: 'PO', sortable: false, cell: poCell },
    { key: 'truck', label: 'Truck', sortable: false, cell: doneTruckCell },
    { key: 'shipment', label: 'Shipment', sortable: false, cell: shipCell },
    { key: 'status', label: 'Status', sortable: false, cell: statusCell },
    { key: 'at', label: 'Loaded at', sortable: false, class: 'small', value: (l) => (l.loadedAt ? fmtDateTime(l.loadedAt) : '-') },
  ];
  let rec = $state<RecordLoading>();
  // V3-15: the waiting list, the lines to load and the recently loaded trucks as tabs (no scrolling to find the next table)
  let qtab = $state<'waiting' | 'load' | 'done'>((readQuery('list') as 'waiting' | 'load' | 'done') || 'waiting');
  function setQtab(k: string) { qtab = k as typeof qtab; writeQuery({ list: k === 'waiting' ? null : k }); }
</script>

{#snippet poCell(l: Loading)}<a class="mono" href="#/pos/{l.poId}">{poRef(l.poId)}</a>{/snippet}
{#snippet doneTruckCell(l: Loading)}<strong>{lookup.truck(l.truckId)?.reg ?? '-'}</strong><div class="caption">Truck {l.truckNo}</div>{/snippet}
{#snippet shipCell(l: Loading)}{@const sh = shipmentFor(l)}{#if sh}<a class="mono" href="#/shipments/{sh.id}">{sh.ref}</a>{:else}-{/if}{/snippet}
{#snippet statusCell(l: Loading)}{@const sh = shipmentFor(l)}<Badge status={sh ? sh.status : 'Loaded'} />{/snippet}
{#snippet truckNoCell(l: Loading)}<strong>{l.truckNo}</strong>{/snippet}
{#snippet linesCell(l: Loading)}{#each l.lines as x}<div>{lookup.product(x.productId)?.brand} · {lookup.product(x.productId)?.pack}: <span class="num">{fmtNum(x.orderedQty)}</span></div>{/each}{/snippet}
{#snippet recordCell(l: Loading)}{@const ent = poEntity(l)}{#if l.blocked}<span title={l.blocked}><Badge tone="warning">{loadBlockShort(l.blocked)}</Badge></span>{:else if canRecord}{#if ent}<RecordFor entityId={ent} cue={false}><button class="btn btn-accent btn-sm" onclick={() => rec?.open(l, queue)}>Record loading</button></RecordFor>{:else}<button class="btn btn-accent btn-sm" onclick={() => rec?.open(l, queue)}>Record loading</button>{/if}{:else}<span class="caption">Recorded by the loader</span>{/if}{/snippet}

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if points.length > 1}
  <div class="points"><ChipGroup label="Loading point" allowEmpty={false} bind:value={lp} options={points.map((p) => ({ value: p.id, label: p.label, n: ready ? waitingAt(p.id) : undefined }))} /></div>
{/if}
<SummaryStrip {tiles} sync={false} label="Queue at {lpLabel || 'the loading point'}" />

{#if !points.length}
  <EmptyState title="No loading point to show" hint="Your account is not linked to a loading point yet." />
{:else}
<Tabs label="Queue lists" tabs={[{ key: 'waiting', label: 'Waiting trucks', n: ready ? queue.length : null }, { key: 'load', label: 'To load', n: ready ? (isWh ? whOpen.length : pending.length) : null }, { key: 'done', label: 'Recently loaded', n: ready ? (isWh ? Math.min(10, whDone.length) : done.length) : null }]} value={qtab} onselect={setQtab} />
<div class="qwrap">
  {#if qtab === 'waiting'}
  <section class="card flush">
    <div class="table-wrap"><table class="table">
      <thead><tr><th class="num">#</th><th>Provider – Truck</th><th class="opt">Driver</th><th class="opt">Waiting</th>{#if canQueue}<th><span class="sr-only">Actions</span></th>{/if}</tr></thead>
      <tbody>
        {#each queue as x, i (x.id)}
          {@const t = lookup.truck(x.truckId)}
          {@const pr = t ? lookup.provider(t.providerId) : undefined}
          {@const h = waitH(x)}
          <tr draggable={canQueue} class:dragging={dragId === x.id} class:over={overId === x.id && dragId !== x.id}
            ondragstart={(e) => { dragId = x.id; e.dataTransfer?.setData('text/plain', x.id); }} ondragover={(e) => { if (dragId) { e.preventDefault(); overId = x.id; } }} ondragleave={() => { if (overId === x.id) overId = null; }} ondrop={(e) => { e.preventDefault(); dropOn(x); }} ondragend={() => { dragId = null; overId = null; }}>
            <!-- V3-44: the place in the live queue, the same number as the board, the drawer and Record loading -->
            <td class="num">{#if canQueue}<span class="grip" aria-hidden="true"><GripVertical size={14} /></span>{/if}<strong>{x.position}</strong></td>
            <td><strong>{t?.reg}</strong> <span class="caption">/ {t?.trailer}</span><div class="caption">{pr?.name} {#if pr && !pr.regular}<Badge tone="warning">Market</Badge>{/if}</div><div class="caption phone">{lookup.driver(x.driverId)?.name}, waiting {waitLabel(h)}</div></td>
            <td class="opt">{lookup.driver(x.driverId)?.name}{#if !lookup.driver(x.driverId)?.hasApp}<div class="caption">No app, SMS updates</div>{/if}</td>
            <td class="small opt" title={fmtDateTime(x.arrivedAt)}><strong class:long={h > LONG_WAIT_H}>{waitLabel(h)}</strong>{#if h > LONG_WAIT_H}<span class="lw"><Badge tone="warning">long wait</Badge></span>{/if}<div class="caption opt">since {fmtDateTime(x.arrivedAt)}</div></td>
            {#if canQueue}<td><div class="acts">
              <button class="btn btn-ghost btn-sm" aria-label="Move {t?.reg} up" disabled={i === 0} onclick={() => move(x, -1)}><ArrowUp size={16} /></button>
              <button class="btn btn-ghost btn-sm" aria-label="Move {t?.reg} down" disabled={i === queue.length - 1} onclick={() => move(x, 1)}><ArrowDown size={16} /></button>
              {#if queue.length > 2}<select class="select pos" aria-label="Move {t?.reg} to place" value={i + 1} onchange={(e) => moveTo(x, Number((e.currentTarget as HTMLSelectElement).value))}>{#each queue as _, k}<option value={k + 1}>#{k + 1}</option>{/each}</select>{/if}
              <button class="btn btn-ghost btn-sm" aria-label="Remove {t?.reg} from queue" onclick={() => drop(x)}><X size={16} /></button>
            </div></td>{/if}
          </tr>
        {:else}<tr><td colspan="5" class="empty">{ready ? 'No trucks waiting at this loading point' : 'Loading…'}</td></tr>{/each}
      </tbody>
    </table></div>
  </section>
  {:else if isWh}
    {#await WarehouseLoads() then m}<m.default {user} wh={lp!} orders={ready ? transfers : null} waiting={allWaiting} view={qtab === 'load' ? 'load' : 'done'} onchanged={w.retry} />{/await}
  {:else if qtab === 'load'}
  <section class="card flush">
    <DataTable plain label="Truck lines to load" noun="truck lines" rows={ready ? pending : null} columns={loadCols} rowKey={(l) => l.id}>
      {#snippet empty()}<div class="empty">Nothing to load here</div>{/snippet}
    </DataTable>
  </section>
  {:else}
  <section class="card flush">
    <DataTable plain label="Recently loaded" noun="trucks" rows={ready ? done : null} columns={doneCols} rowKey={(l) => l.id} emptyTitle="No truck loaded here yet" />
  </section>
  {/if}
</div>
{/if}

<RecordLoading bind:this={rec} {lp} {poRef} {priceAtLoading} />

{#if adding}
  {#await AddTruckDialog() then m}<m.default {lp} waiting={allWaiting} ships={shipList} onclose={() => { adding = false; w.retry(); }} />{/await}
{/if}

<dialog class="sheet" bind:this={rmDlg} aria-labelledby="rm-title">
  {#if rmEntry}
    <form class="body stack" onsubmit={confirmDrop}>
      <div><h3 id="rm-title">Remove {lookup.truck(rmEntry.truckId)?.reg} from the queue</h3><div class="caption">#{queue.indexOf(rmEntry) + 1} at {lookup.supplier(rmEntry.loadingPointId)?.code ?? lookup.warehouse(rmEntry.loadingPointId)?.name} · waiting {waitLabel(waitH(rmEntry))}. The loader sees the reason.</div></div>
      <label class="field"><span>Reason</span><select class="select" bind:value={rmReason}>{#each QUEUE_REMOVE_REASONS as x}<option>{x}</option>{/each}</select></label>
      <label class="field"><span>{rmReason === 'Other' ? 'What happened' : 'Note (optional)'}</span><input class="input" bind:value={rmNote} maxlength="150" placeholder="e.g. clutch failure, towed to Athi River" /></label>
      {#if rmErr}<p class="alert-err" role="alert">{rmErr}</p>{/if}
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => rmDlg?.close()}>Cancel</button><button class="btn btn-danger">Remove from queue</button></div>
    </form>
  {/if}
</dialog>

<style>
  .points { margin-bottom: var(--space-3); }
  .alert-err { margin: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); font-weight: 600; }
  .acts { display: flex; gap: 2px; justify-content: flex-end; align-items: center; }
  .select.pos { width: 72px; height: 32px; padding-top: 0; padding-bottom: 0; }
  .grip { display: inline-flex; color: var(--text-subtle); cursor: grab; margin-right: 4px; vertical-align: middle; }
  tr[draggable='true'] { cursor: grab; }
  tr.dragging { opacity: 0.5; }
  tr.over td { box-shadow: inset 0 2px 0 var(--accent); }
  .long { color: var(--warning); }
  .lw { margin-left: 6px; }
  .mono { white-space: nowrap; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  /* V3-6: keep the hidden header labels inside the table scroller (they widened the page in Safari) */
  .table-wrap { position: relative; }
  .phone { display: none; }
  @media (max-width: 600px) {
    .opt { display: none; }
    .phone { display: block; }
    .grip { display: none; }
    .select.pos { display: none; }
    .acts .btn { padding-inline: 6px; }
  }
  .qwrap { margin-top: var(--space-3); }
</style>
