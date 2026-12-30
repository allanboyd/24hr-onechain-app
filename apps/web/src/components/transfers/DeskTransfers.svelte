<script lang="ts">
  // V3-88: Truck desk · Goods transfers, run like the purchase-order trucks: four tiles (to load with the ones that need a
  // truck, on the road, trip costs missing, unpaid), then the list in four views. To load is grouped per sending warehouse
  // ("Waiting to load at <warehouse>", trucks assigned first: their trucks count as queued, rules.transferWaiting). Every
  // row carries its actions with the dialogs of the Goods transfers screen (Assign truck, Load) and of the Costs tab (trip
  // costs, agreed price, payment). Who may press what: the same rules as the server (money.ts, access.ts).
  // V3-93: each warehouse is a loading point; its group reads the warehouse queue (the trucks waiting there, the assigned
  // ones are the transfers' trucks) and links to it on the Queues tab.
  import { loading, lookup, type ReexportOrder, type TransportFeeRow, type User, type WaitingEntry } from '@btw/api';
  import { canLoadReexport, canRaiseReexport } from '@btw/api/money';
  import { canRecordPayment } from '@btw/api/access';
  import { transferDesk, transferMoney, waitingByWarehouse, type DeskTransfer, type DeskTransferKey } from '@btw/api/transfers';
  import type { TruckRow } from '@btw/api/trucks';
  import { ago, fmtDate, fmtDateTime, fmtNum } from '@btw/ui';
  import { SummaryStrip, Tabs, DataTable, EmptyState, ChipGroup, queryFilters, type Column, type SummaryTile } from '../page';
  import { StatusBadge } from '../dashboard';
  import { companyLabel } from '../../lib/companies';
  import { company, GROUP } from '../../lib/company.svelte';
  import { can } from '../../lib/features';
  import { canPayTrip, canSetPrice, refOfFee, refOfTrip, STATUS_TONE, type CostAct, type Trip } from '../costs/costs';
  import TripCostsButton from './TripCostsButton.svelte';
  import { STAGE_LABEL, STAGE_TONE } from './stage';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Truck from '@lucide/svelte/icons/truck';
  import Navigation from '@lucide/svelte/icons/navigation';
  import Warehouse from '@lucide/svelte/icons/warehouse';
  import SearchX from '@lucide/svelte/icons/search-x';
  let { user, orders, trips, fees, rows, recordPrice, onopen, onact, onchanged }: {
    user: User;
    /** the transfers of the company (null = loading) */ orders: ReexportOrder[] | null;
    trips: Trip[] | null; fees: TransportFeeRow[] | null;
    /** the board's truck rows (where a truck is, its last check-in) */ rows: TruckRow[];
    /** may record agreed prices (truck expenses) */ recordPrice: boolean;
    onopen: (x: TruckRow) => void;
    onact: (kind: CostAct, shipmentId: string) => void;
    onchanged: () => void;
  } = $props();

  // ---- the desk's transfers, tiles and views (packages/api transfers.ts, tested) ----
  const money = $derived(transferMoney(trips, fees));
  const desk = $derived(transferDesk(orders ?? [], money));
  const t = $derived(desk.tiles);
  const ready = $derived(!!orders);
  const f = queryFilters({ list: '', only: '', q: '' });
  const KEYS: DeskTransferKey[] = ['load', 'road', 'costs', 'received'];
  const LABEL: Record<DeskTransferKey, string> = { load: 'To load', road: 'On the road', costs: 'Trip costs', received: 'Received' };
  const view = $derived<DeskTransferKey>((KEYS as string[]).includes(f.values.list) ? (f.values.list as DeskTransferKey) : 'load');
  const inView = (k: DeskTransferKey) => desk.rows.filter((r) => r.tabs.includes(k));
  const tabs = $derived(KEYS.map((k) => ({ key: k, label: LABEL[k], n: ready ? inView(k).length : null })));
  function go(k: DeskTransferKey, only = '') { f.set('list', k === 'load' ? '' : k); f.set('only', only); }
  // a tile = a view with its filter
  const TILE: Record<string, [DeskTransferKey, string]> = { load: ['load', ''], road: ['road', ''], nocosts: ['costs', 'nocosts'], unpaid: ['costs', 'unpaid'] };
  const tileValue = $derived(Object.entries(TILE).find(([, [k, o]]) => k === view && o === f.values.only)?.[0] ?? '');
  const tiles = $derived<SummaryTile[]>([
    { key: 'load', label: 'To load', value: ready ? t.toLoad : null, sub: t.noTruck ? `${t.noTruck} truck${t.noTruck === 1 ? '' : 's'} not assigned` : 'Every one has a truck', status: t.noTruck ? 'warn' : undefined, statusLabel: t.noTruck ? 'Assign a truck' : undefined },
    { key: 'road', label: 'On the road', value: ready ? t.road : null, sub: 'Loaded, not received' },
    { key: 'nocosts', label: 'Trip costs missing', value: ready ? t.costsMissing : null, status: t.costsMissing ? 'warn' : undefined, statusLabel: t.costsMissing ? 'Enter them' : undefined, sub: 'Needed before receiving' },
    { key: 'unpaid', label: 'Unpaid', value: ready ? t.unpaid : null, sub: t.noPrice ? `${t.noPrice} without an agreed price` : 'Every trip has its price', status: t.unpaid ? 'bad' : undefined, statusLabel: t.unpaid ? 'To pay' : undefined },
  ]);

  // ---- names ----
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const truckOf = (o: ReexportOrder) => (o.truckId ? lookup.truck(o.truckId) : undefined);
  const driverOf = (o: ReexportOrder) => (o.driverId ? lookup.driver(o.driverId) : undefined);
  const cases = (o: ReexportOrder) => o.lines.reduce((a, l) => a + (l.loadedQty ?? l.qty), 0);
  const group = $derived(company.active === GROUP);
  const deskRow = (o: ReexportOrder) => (o.truckId ? rows.find((x) => x.truck.id === o.truckId && (!o.shipmentId || x.shipmentId === o.shipmentId)) : undefined);
  const text = (r: DeskTransfer) => [r.order.ref, r.order.note, whName(r.order.fromWarehouseId), whName(r.order.toWarehouseId), truckOf(r.order)?.reg, driverOf(r.order)?.name, r.order.lines.map((l) => lookup.product(l.productId)?.brand).join(' ')].join(' ').toLowerCase();

  // ---- the list of the view, with its chips ----
  const CHIPS: Partial<Record<DeskTransferKey, { value: string; label: string; test: (r: DeskTransfer) => boolean }[]>> = {
    load: [{ value: 'notruck', label: 'Needs a truck', test: (r) => !r.order.truckId }],
    costs: [{ value: 'nocosts', label: 'Costs missing', test: (r) => !!r.money && !r.money.costsEntered }, { value: 'noprice', label: 'No agreed price', test: (r) => r.money?.status === 'Not recorded' }, { value: 'unpaid', label: 'Unpaid', test: (r) => !!r.money && r.money.status !== 'Paid' }],
  };
  const chips = $derived(CHIPS[view] ?? []);
  const chip = $derived(chips.find((c) => c.value === f.values.only));
  const listed = $derived(inView(view).filter((r) => (!chip || chip.test(r))));
  const searched = $derived(f.values.q ? listed.filter((r) => text(r).includes(f.values.q.toLowerCase())) : listed);
  const groups = $derived(waitingByWarehouse(searched));
  let waiting = $state<WaitingEntry[]>([]);
  $effect(() => { void orders; loading.waiting().then((x) => (waiting = x)).catch(() => {}); });
  const inQueue = (wh: string) => waiting.filter((x) => x.loadingPointId === wh && x.status === 'Waiting').length;

  // ---- who may do what (the server checks the same) ----
  const seesCosts = $derived(can(user, 'truck-expenses'));
  const canPay = $derived(canRecordPayment(user));
  const feeOf = $derived(new Map((fees ?? []).map((r) => [r.shipmentId, r])));
  const tripOf = $derived(new Map((trips ?? []).map((x) => [x.shipment.id, x])));
  const refOf = (id: string) => { const tr = tripOf.get(id); if (tr) return refOfTrip(tr); const fe = feeOf.get(id); return fe ? refOfFee(fe) : null; };
  const agreedText = (id: string) => { const r = refOf(id); return r?.agreed ? `${r.agreed.currency} ${fmtNum(r.agreed.amount)}` : null; };
  const balanceOf = (id: string) => refOf(id)?.balanceUsd ?? null;

  // ---- dialogs (the Goods transfers screen's, loaded when opened) ----
  let truckMod = $state<typeof import('./AssignTruckDialog.svelte') | null>(null); let assigning = $state<ReexportOrder | null>(null);
  async function assign(o: ReexportOrder) { truckMod ??= await import('./AssignTruckDialog.svelte'); assigning = o; }
  let loadMod = $state<typeof import('./LoadDialog.svelte') | null>(null); let loadingOrder = $state<ReexportOrder | null>(null);
  async function load(o: ReexportOrder) { loadMod ??= await import('./LoadDialog.svelte'); loadingOrder = o; }

  // ---- columns per view ----
  const refCol: Column<DeskTransfer> = { key: 'ref', label: 'Transfer', sticky: true, mobile: 'title', value: (r) => r.order.ref, cell: refCell };
  const routeCol: Column<DeskTransfer> = { key: 'route', label: 'From → to', value: (r) => `${whName(r.order.fromWarehouseId)} → ${whName(r.order.toWarehouseId)}`, cell: routeCell };
  const casesCol: Column<DeskTransfer> = { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => cases(r.order), value: (r) => fmtNum(cases(r.order)), csv: (r) => cases(r.order), hideBelow: 700 };
  const truckCol: Column<DeskTransfer> = { key: 'truck', label: 'Truck · driver', value: (r) => truckOf(r.order)?.reg ?? null, cell: truckCell, class: 'small' };
  const companyCols = (): Column<DeskTransfer>[] => group ? [{ key: 'company', label: 'Company', value: (r) => companyLabel(r.order.entityId), class: 'small', hideBelow: 1100 }] : [];
  const actCol: Column<DeskTransfer> = { key: 'act', label: '', sortable: false, csv: false, hideable: false, stickyEnd: true, cell: actCell, mobile: 'actions' };
  const columns = $derived.by<Column<DeskTransfer>[]>(() => {
    if (view === 'road') return [refCol, routeCol, truckCol,
      { key: 'where', label: 'Where now', value: (r) => deskRow(r.order)?.where ?? null, cell: whereCell, class: 'small' },
      { key: 'eta', label: 'ETA', sortValue: (r) => deskRow(r.order)?.eta?.eta ?? '', value: (r) => { const e = deskRow(r.order)?.eta; return e ? `${fmtDateTime(e.eta)}, ${e.state}` : null; }, class: 'small', hideBelow: 1000 },
      { key: 'progress', label: 'Progress', value: (r) => STAGE_LABEL[r.order.status], cell: stageCell, mobile: 'aside' }, ...companyCols(), actCol];
    if (view === 'costs') return [refCol, truckCol,
      { key: 'progress', label: 'Progress', value: (r) => STAGE_LABEL[r.order.status], cell: stageCell, hideBelow: 900 },
      { key: 'costs', label: 'Trip costs', value: (r) => (r.money?.costsEntered ? 'Entered' : 'Not entered'), cell: costsCell, mobile: 'aside' },
      { key: 'agreed', label: 'Agreed price', align: 'right', value: (r) => (r.order.shipmentId ? agreedText(r.order.shipmentId) ?? 'not recorded' : null), cell: agreedCell, class: 'nowrap' },
      { key: 'balance', label: 'Balance (USD)', align: 'right', sortValue: (r) => (r.order.shipmentId ? balanceOf(r.order.shipmentId) ?? -1 : -1), value: (r) => { const b = r.order.shipmentId ? balanceOf(r.order.shipmentId) : null; return b === null ? null : fmtNum(b); } },
      { key: 'status', label: 'Payment', value: (r) => r.money?.status ?? null, cell: payCell, hideBelow: 800 }, ...companyCols(), actCol];
    return [refCol, routeCol, casesCol, truckCol,
      { key: 'received', label: 'Received', sortValue: (r) => r.order.deliveredAt ?? '', value: (r) => (r.order.deliveredAt ? fmtDate(r.order.deliveredAt) : null), class: 'small nowrap' },
      { key: 'status', label: 'Payment', value: (r) => r.money?.status ?? null, cell: payCell, hideBelow: 800 }, ...companyCols(), actCol];
  });
  const loadCols = $derived<Column<DeskTransfer>[]>([refCol,
    { key: 'to', label: 'To', value: (r) => whName(r.order.toWarehouseId), class: 'small' }, casesCol, truckCol,
    { key: 'raised', label: 'Raised', sortValue: (r) => r.order.createdAt, value: (r) => fmtDate(r.order.createdAt), cell: raisedCell, class: 'small nowrap', hideBelow: 900 }, ...companyCols(), actCol]);
  const clearAll = () => f.clear(['only', 'q']);
</script>

<SummaryStrip {tiles} sync={false} value={tileValue} label="Goods transfers" onchange={(k) => { const x = TILE[k]; if (x) go(x[0], x[1]); else go(view); }} />

<div class="sub"><Tabs label="Goods transfers by step" {tabs} value={view} onselect={(k) => go(k)} /></div>

{#if chips.length}<div class="chips"><ChipGroup label="Show" options={chips.map((c) => ({ value: c.value, label: c.label, n: ready ? inView(view).filter(c.test).length : null }))} value={f.values.only} onchange={(v) => f.set('only', v)} /></div>{/if}

{#if view === 'load'}
  <label class="search"><span class="sr-only">Search</span><input class="input" type="search" placeholder="Transfer, warehouse, product, truck…" value={f.values.q} oninput={(e) => f.set('q', e.currentTarget.value)} /></label>
  {#if !ready}<div class="card sk" aria-busy="true"></div>
  {:else if !groups.length}
    {#if f.values.only || f.values.q}<EmptyState title="No goods transfers here" icon={SearchX} compact><button class="btn btn-secondary btn-sm" onclick={clearAll}>Show all</button></EmptyState>{:else}<EmptyState title="Nothing waiting to load" compact />{/if}
  {:else}
    {#each groups as g (g.warehouseId)}
      {@const queued = g.rows.filter((r) => r.order.truckId).length}
      {@const n = inQueue(g.warehouseId)}
      <section class="wq" aria-label="Waiting to load at {whName(g.warehouseId)}">
        <h3 class="row"><Warehouse size={18} aria-hidden="true" />Waiting to load at {whName(g.warehouseId)}<span class="caption">{queued} with a truck, {g.rows.length - queued} need a truck</span><a class="caption qlink" href="#/trucks?tab=queues&lp={g.warehouseId}">{n} {n === 1 ? 'truck' : 'trucks'} in the queue</a></h3>
        <DataTable id="desk-transfers-load" label="Waiting to load at {whName(g.warehouseId)}" noun="transfers" rows={g.rows} columns={loadCols} rowKey={(r) => r.order.id} filename="transfers-to-load" />
      </section>
    {/each}
  {/if}
{:else}
  <DataTable id="desk-transfers-{view}" label="Goods transfers, {LABEL[view].toLowerCase()}" noun="transfers" rows={ready ? listed : null} {columns} rowKey={(r) => r.order.id} filename="goods-transfers-{view}"
    searchable searchPlaceholder="Transfer, warehouse, product, truck…" searchExtra={text} initialSort={view === 'received' ? { key: 'received', dir: 'desc' } : undefined}>
    {#snippet empty()}{#if f.values.only}<EmptyState title="No goods transfers here" icon={SearchX} compact><button class="btn btn-secondary btn-sm" onclick={clearAll}>Show all</button></EmptyState>{:else}<EmptyState title={view === 'road' ? 'No goods transfer on the road' : view === 'costs' ? 'Nothing to enter or pay' : 'No goods transfer received yet'} compact />{/if}{/snippet}
  </DataTable>
{/if}

{#if assigning && truckMod}<truckMod.default order={assigning} onclose={() => (assigning = null)} ondone={onchanged} />{/if}
{#if loadingOrder && loadMod}<loadMod.default order={loadingOrder} onclose={() => (loadingOrder = null)} ondone={onchanged} />{/if}

{#snippet refCell(r: DeskTransfer)}<a class="ref" href="#/re-exports/{r.order.id}" onclick={(e) => e.stopPropagation()}>{r.order.ref}</a>{#if r.order.note}<div class="caption clip">{r.order.note}</div>{/if}{/snippet}
{#snippet routeCell(r: DeskTransfer)}<span class="route">{whName(r.order.fromWarehouseId)}<ArrowRight size={14} aria-hidden="true" />{whName(r.order.toWarehouseId)}</span>{/snippet}
{#snippet truckCell(r: DeskTransfer)}
  {@const tr = truckOf(r.order)}{@const d = driverOf(r.order)}
  {#if tr}{tr.reg}<div class="caption">{[d?.name, d?.phone].filter(Boolean).join(' · ') || '-'}</div>{:else}<StatusBadge status="warn" label="Needs a truck" size={12} />{/if}
{/snippet}
{#snippet whereCell(r: DeskTransfer)}
  {@const x = deskRow(r.order)}
  {x?.where ?? '-'}{#if x?.position?.at}<div class="caption">{x.position.source === 'gps' ? 'GPS' : 'last check-in'} {ago(x.position.at)}</div>{:else if x?.lastMoveAt}<div class="caption">last moved {ago(x.lastMoveAt)}</div>{/if}
{/snippet}
{#snippet stageCell(r: DeskTransfer)}<StatusBadge status={STAGE_TONE[r.order.status]} label={STAGE_LABEL[r.order.status]} size={12} />{/snippet}
{#snippet costsCell(r: DeskTransfer)}{#if r.money}<StatusBadge status={r.money.costsEntered ? 'good' : 'warn'} label={r.money.costsEntered ? 'Entered' : 'Not entered'} size={12} />{:else}-{/if}{/snippet}
{#snippet agreedCell(r: DeskTransfer)}{@const a = r.order.shipmentId ? agreedText(r.order.shipmentId) : null}<span class:nr={!a}>{a ?? 'not recorded'}</span>{/snippet}
{#snippet payCell(r: DeskTransfer)}{#if r.money}<StatusBadge status={STATUS_TONE[r.money.status]} label={r.money.status} size={12} />{:else}-{/if}{/snippet}
{#snippet raisedCell(r: DeskTransfer)}{fmtDate(r.order.createdAt)}<div class="caption">{lookup.user(r.order.createdById)?.name ?? '-'}</div>{/snippet}
{#snippet actCell(r: DeskTransfer)}
  {@const o = r.order}{@const sid = o.shipmentId}{@const x = sid ? refOf(sid) : null}
  <span class="acts">
    {#if o.status === 'Open' && canRaiseReexport(user, o.fromWarehouseId)}<button class="btn btn-sm {o.truckId ? 'btn-ghost' : 'btn-secondary'}" aria-label="{o.truckId ? 'Change truck' : 'Assign truck'} for {o.ref}" onclick={(e) => { e.stopPropagation(); assign(o); }}><Truck size={16} aria-hidden="true" />{o.truckId ? 'Change truck' : 'Assign truck'}</button>{/if}
    {#if o.status === 'Open' && canLoadReexport(user, o.fromWarehouseId)}<button class="btn btn-sm btn-primary" aria-label="Load {o.ref} on a truck" onclick={(e) => { e.stopPropagation(); load(o); }}>Load</button>{/if}
    {#if view === 'road' && deskRow(o)}<button class="btn btn-sm btn-ghost" aria-label="Truck of {o.ref}" onclick={(e) => { e.stopPropagation(); onopen(deskRow(o)!); }}><Truck size={16} aria-hidden="true" />Truck</button>{/if}
    {#if view === 'road' && sid && o.status === 'Loaded'}<a class="btn btn-sm btn-ghost" href="#/shipments/{sid}"><Navigation size={16} aria-hidden="true" />Check in</a>{/if}
    {#if sid && seesCosts && (view === 'road' || view === 'costs')}<TripCostsButton shipmentId={sid} ref={o.ref} label={r.money?.costsEntered ? 'Trip costs' : 'Enter trip costs'} cls="btn btn-sm {view === 'costs' && !r.money?.costsEntered ? 'btn-secondary' : 'btn-ghost'}" onsaved={onchanged} />{/if}
    {#if view === 'costs' && sid && x && recordPrice && canSetPrice(x)}<button class="btn btn-sm btn-ghost" onclick={(e) => { e.stopPropagation(); onact('price', sid); }}>{x.status === 'Not recorded' ? 'Agreed price' : 'Correct price'}</button>{/if}
    {#if (view === 'costs' || view === 'received') && sid && x && canPay && canPayTrip(x)}<button class="btn btn-sm btn-ghost" aria-label="Pay the transporter of {o.ref}" onclick={(e) => { e.stopPropagation(); onact('pay', sid); }}>Pay</button>{/if}
  </span>
{/snippet}

<style>
  .sub { margin-top: var(--space-4); }
  .chips { margin: var(--space-3) 0 0; }
  .search { display: block; max-width: 420px; margin: var(--space-3) 0; }
  .wq { margin-top: var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .wq h3 { margin: 0; gap: var(--space-2); align-items: center; flex-wrap: wrap; font-size: var(--fs-h4); line-height: var(--lh-h4); }
  .wq h3 :global(svg) { color: var(--text-subtle); }
  .qlink { color: var(--link); text-decoration: none; font-weight: 600; }
  .qlink:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sk { height: 160px; margin-top: var(--space-4); }
  .ref { font-weight: 700; color: var(--link); text-decoration: none; }
  .ref:hover { text-decoration: underline; text-underline-offset: 3px; }
  .clip { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .route { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .route :global(svg) { color: var(--text-subtle); flex: none; }
  .acts { display: inline-flex; flex-wrap: wrap; gap: var(--space-1); justify-content: flex-end; }
  .nr { color: var(--warning); font-weight: 600; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
