<script lang="ts">
  // docs/14 B-03: goods transfers between warehouses. The sending warehouse raises a transfer from its stock, loads it
  // (a truck from the list or a market truck, no prices) and it ships as a new shipment with the transfer's ref; the
  // receiving warehouse receives it. V3-75: tabs with counts (to load, on the road, received, prices to set), each row
  // shows its progress and opens the transfer (#/re-exports/:id); new transfer and load are wide dialogs (lazy).
  // V3-85: people without the Group view see the transfers of all their companies; opening or loading one of another
  // company switches to it first. Every To load row has Load for the people who load; rows with a truck have Trip costs.
  import { lookup, ref, reexports, warehouse, type ReexportOrder, type User, type WarehouseStockRow } from '@btw/api';
  import { fmtDate, fmtNum, router } from '@btw/ui';
  import { canLoadReexport, canRaiseReexport } from '@btw/api/money';
  import { loadsAtWarehouse } from '@btw/api/access';
  import { can } from '../lib/features';
  import { canGroup, company, GROUP, setCompany } from '../lib/company.svelte';
  import { companyBrand } from '../lib/companies';
  import TripCostsButton from '../components/transfers/TripCostsButton.svelte';
  import { StatusBadge } from '../components/dashboard';
  import { watch } from '../lib/load.svelte';
  import { companyLabel } from '../lib/companies';
  import ErrorState from '../components/ErrorState.svelte';
  import { PageHeader, Tabs, EmptyState, DataTable, queryFilters, readQuery, tableQuery, ts, type Column } from '../components/page';
  import { STAGE_LABEL, STAGE_STEP, STAGE_TONE, TAB_LABEL, inTab, type TabKey } from '../components/transfers/stage';
  import Plus from '@lucide/svelte/icons/plus';
  import SearchX from '@lucide/svelte/icons/search-x';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Receipt from '@lucide/svelte/icons/receipt';
  let { user }: { params?: any; user: User } = $props();

  const raiser = $derived(ref().warehouses.some((w) => canRaiseReexport(user, w.id)));
  const loader = $derived(ref().warehouses.some((w) => canLoadReexport(user, w.id)));
  const seesCosts = $derived(can(user, 'truck-expenses'));
  // V3-93: the warehouse managers load at their warehouses (loading points); without the Truck desk they see the queue here
  const queueWhs = $derived(can(user, 'loading') ? [] : ref().warehouses.filter((x) => x.active !== false && loadsAtWarehouse(user, x.id)).map((x) => x.id));
  let version = $state(0);
  const allCos = $derived(!canGroup(user)); // V3-85
  let orders = $state<ReexportOrder[] | null>(null);
  let stock = $state<WarehouseStockRow[]>([]);
  const w = watch(async () => {
    orders = await reexports.list({ all: allCos }); version++;
    if (raiser) stock = (await warehouse.stock({})).filter((r) => r.held > 0);
  });
  const f = queryFilters({ show: '', q: '', route: '', company: '' });
  const tq = tableQuery(f, { search: 'q', filters: { route: 'route', company: 'company' } });
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const searchExtra = (o: ReexportOrder) => `${o.note ?? ''} ${whName(o.fromWarehouseId)} ${whName(o.toWarehouseId)} ${o.lines.map((l) => lookup.product(l.productId)?.brand).join(' ')} ${o.truckId ? lookup.truck(o.truckId)?.reg ?? '' : ''} ${o.driverId ? lookup.driver(o.driverId)?.name ?? '' : ''}`;
  let shown = $state(0);
  const KEYS: TabKey[] = ['all', 'open', 'road', 'received', 'cancelled'];
  const tab = $derived<TabKey>((KEYS as string[]).includes(f.values.show) ? (f.values.show as TabKey) : 'all');
  const count = (k: TabKey) => (orders ? orders.filter((o) => inTab(o, k)).length : null);
  const tabs = $derived(KEYS.filter((k) => k !== 'cancelled' || (count(k) ?? 0) > 0).map((k) => ({ key: k, label: TAB_LABEL[k], n: count(k) })));
  // the people who load open on To load when there is one they load
  let defaulted = false;
  $effect(() => {
    if (defaulted || !orders) return; defaulted = true;
    if (readQuery('show') || readQuery('q')) return;
    // V3-85: To load only when there is one this person loads
    if (loader && orders.some((o) => o.status === 'Open' && canLoadReexport(user, o.fromWarehouseId))) f.set('show', 'open');
  });
  const listed = $derived((orders ?? []).filter((o) => inTab(o, tab)));
  const cases = (o: ReexportOrder) => o.lines.reduce((a, l) => a + (l.loadedQty ?? l.qty), 0);
  const routeOf = (o: ReexportOrder) => `${o.fromWarehouseId}>${o.toWarehouseId}`;
  const routeLabel = (k: string) => { const [a, b] = k.split('>'); return `${whName(a)} → ${whName(b)}`; };
  const columns: Column<ReexportOrder>[] = [
    { key: 'ref', label: 'Transfer', sticky: true, value: (o) => o.ref, cell: refCell, mobile: 'title' },
    { key: 'route', label: 'From → to', value: (o) => routeLabel(routeOf(o)), cell: routeCell, filter: 'select', filterValue: routeOf, filterLabel: routeLabel },
    { key: 'status', label: 'Progress', value: (o) => STAGE_LABEL[o.status], sortValue: (o) => STAGE_STEP[o.status], cell: statusCell, mobile: 'aside' },
    { key: 'goods', label: 'Goods', sortable: false, csv: (o) => o.lines.map((l) => `${lookup.product(l.productId)?.brand} x ${l.loadedQty ?? l.qty}`).join('; '), cell: goodsCell, class: 'small', hideBelow: 1000 },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: cases, value: (o) => fmtNum(cases(o)), csv: cases, total: (l) => fmtNum(l.reduce((a, o) => a + cases(o), 0)) },
    { key: 'company', label: 'Company', value: (o) => companyLabel(o.entityId), class: 'small', filter: 'select', filterValue: (o) => o.entityId, filterLabel: (id) => companyLabel(id), hideBelow: 1100 },
    { key: 'truck', label: 'Truck', value: (o) => (o.truckId ? lookup.truck(o.truckId)?.reg ?? null : null), cell: truckCell, class: 'small', hideBelow: 1200 },
    { key: 'raised', label: 'Raised', sortValue: (o) => ts(o.createdAt), csv: (o) => o.createdAt, cell: raisedCell, class: 'small nowrap' },
  ];
  // new transfer / load: wide dialogs, loaded when opened
  let newMod = $state<typeof import('../components/transfers/NewTransferDialog.svelte') | null>(null); let drafting = $state(false);
  async function newTransfer() { newMod ??= await import('../components/transfers/NewTransferDialog.svelte'); drafting = true; }
  let loadMod = $state<typeof import('../components/transfers/LoadDialog.svelte') | null>(null); let loadingOrder = $state<ReexportOrder | null>(null);
  async function startLoad(o: ReexportOrder) { if (elsewhere(o)) return openIn(o, 'load'); loadMod ??= await import('../components/transfers/LoadDialog.svelte'); loadingOrder = o; }
  /** V3-85: a transfer of another company than the one open: switch to it, then open the transfer (and its load form). */
  const elsewhere = (o: ReexportOrder) => company.active !== GROUP && o.entityId !== company.active;
  function openIn(o: ReexportOrder, intent?: string) {
    if (!elsewhere(o)) { router.go(`/re-exports/${o.id}`); return; }
    const q = new URLSearchParams({ co: companyBrand(o.entityId).code }); if (intent) q.set('do', intent);
    setCompany(user, o.entityId); router.go(`/re-exports/${o.id}?${q}`);
  }
</script>

<PageHeader title="Goods transfers" analysis="warehouse">
  {#snippet primary()}{#if raiser}<button class="btn btn-primary" onclick={newTransfer} disabled={!stock.length}><Plus size={18} aria-hidden="true" />New goods transfer</button>{/if}{/snippet}
</PageHeader>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if queueWhs.length && (tab === 'all' || tab === 'open')}{#await import('../components/transfers/WarehouseQueue.svelte') then Q}<Q.default {user} whs={queueWhs} {version} />{/await}{/if}
<Tabs label="Goods transfers by progress" {tabs} value={tab} onselect={(k) => f.set('show', k === 'all' ? '' : k)} />

<DataTable id="reexports" label="Goods transfers" noun="transfers" rows={orders ? listed : null} {columns} rowKey={(o) => o.id} initialSort={{ key: 'raised', dir: 'desc' }} filename="goods-transfers"
  onrowclick={(o) => openIn(o)} searchable searchPlaceholder="Transfer, warehouse, product, truck…" {searchExtra} bind:search={tq.search.get, tq.search.set} bind:filters={tq.filters.get, tq.filters.set} bind:shown>
  {#snippet empty()}{#if orders?.length}<EmptyState title="No goods transfers here" icon={SearchX} compact><button class="btn btn-secondary btn-sm" onclick={() => f.clear()}>Show all</button></EmptyState>{:else}<EmptyState title="No goods transfers yet" compact />{/if}{/snippet}
</DataTable>

{#if drafting && newMod}<newMod.default {user} {stock} onclose={() => (drafting = false)} ondone={(id) => { w.retry(); router.go(`/re-exports/${id}`); }} />{/if}
{#if loadingOrder && loadMod}<loadMod.default order={loadingOrder} onclose={() => (loadingOrder = null)} ondone={w.retry} />{/if}

{#snippet refCell(o: ReexportOrder)}<a class="ref" href="#/re-exports/{o.id}" onclick={(e) => { e.stopPropagation(); if (elsewhere(o)) { e.preventDefault(); openIn(o); } }}>{o.ref}</a>{#if o.note}<div class="caption clip">{o.note}</div>{/if}{/snippet}
{#snippet routeCell(o: ReexportOrder)}<span class="route">{whName(o.fromWarehouseId)}<ArrowRight size={14} aria-hidden="true" />{whName(o.toWarehouseId)}</span>{/snippet}
{#snippet statusCell(o: ReexportOrder)}
  <div class="prog">
    <span class="steps" aria-hidden="true">{#each [1, 2, 3, 4] as i (i)}<i class:on={i <= STAGE_STEP[o.status]}></i>{/each}</span>
    <StatusBadge status={STAGE_TONE[o.status]} label={STAGE_LABEL[o.status]} size={12} />
    {#if o.status === 'Open' && canLoadReexport(user, o.fromWarehouseId)}<button class="btn btn-primary btn-sm" aria-label="Load {o.ref} on a truck" onclick={(e) => { e.stopPropagation(); startLoad(o); }}>Load</button>{/if}
    {#if o.shipmentId && seesCosts}{#if elsewhere(o)}<button class="btn btn-secondary btn-sm" aria-label="Trip costs of {o.ref}" onclick={(e) => { e.stopPropagation(); openIn(o, 'costs'); }}><Receipt size={16} aria-hidden="true" />Trip costs</button>{:else}<TripCostsButton shipmentId={o.shipmentId} ref={o.ref} cls="btn btn-secondary btn-sm" onsaved={w.retry} />{/if}{/if}
  </div>
{/snippet}
{#snippet goodsCell(o: ReexportOrder)}{#each o.lines as l (l.productId)}<div>{lookup.product(l.productId)?.brand} × {fmtNum(l.loadedQty ?? l.qty)}</div>{/each}{/snippet}
{#snippet truckCell(o: ReexportOrder)}{o.truckId ? lookup.truck(o.truckId)?.reg ?? '-' : '-'}{#if o.driverId}<div class="caption">{lookup.driver(o.driverId)?.name}</div>{/if}{/snippet}
{#snippet raisedCell(o: ReexportOrder)}{fmtDate(o.createdAt)}<div class="caption">{lookup.user(o.createdById)?.name ?? '-'}</div>{/snippet}

<style>
  .ref { font-weight: 700; color: var(--link); text-decoration: none; }
  .ref:hover { text-decoration: underline; text-underline-offset: 3px; }
  .clip { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .route { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .route :global(svg) { color: var(--text-subtle); flex: none; }
  .prog { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
  .steps { display: inline-flex; gap: 3px; }
  .steps i { width: 14px; height: 4px; border-radius: var(--radius-full); background: var(--border-strong); }
  .steps i.on { background: var(--success); }
</style>
