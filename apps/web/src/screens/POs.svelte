<script lang="ts">
  import { ask } from '../lib/ask.svelte';
  import { fullAccess } from '@btw/api/rules';
  // docs/09 §4 + docs/17 Phase 1: the Purchase orders work page — opens on the order list with a summary strip (orders by
  // stage, from the metric registry), filters in the address, and one "Create purchase order" action. Charts: Home · Purchasing.
  // Needs-action default (no filter in the address): directors with approvals on → Awaiting approval; planners → Not sent.
  import { watch } from '../lib/load.svelte';
  import ErrorState from '../components/ErrorState.svelte';
  import { loading, lookup, pos, ref, shipments, type Loading, type PoStage, type PurchaseOrder, type Shipment, type User } from '@btw/api';
  import { Badge, fmtDate, fmtMoney, fmtNum, router } from '@btw/ui';
  import SearchX from '@lucide/svelte/icons/search-x';
  import ChartColumn from '@lucide/svelte/icons/chart-column';
  import Download from '@lucide/svelte/icons/download';
  import Eye from '@lucide/svelte/icons/eye';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Truck from '@lucide/svelte/icons/truck';
  import PoFormModal from '../components/PoFormModal.svelte';
  import Send from '@lucide/svelte/icons/send';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { say } from '@btw/ui';
  import { attempt } from '../lib/load.svelte';
  import { describe } from '../lib/errors';
  import { poServer, isNotAvailable } from '../lib/admin';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import { PageHeader, SummaryStrip, Tabs, ActionInCompany, EmptyState, DataTable, queryFilters, readQuery, takeIntent, ts, type Column, type SummaryTile, tableQuery } from '../components/page';
  import { labelTone, poApprovals, revTag, STAGES, stageLabel } from '../lib/orders';
  import { poStageTiles, infoOf } from '../lib/tiles';
  import { seesPrices } from '@btw/api/access';
  let { user }: { params?: any; user: User } = $props();
  const money = $derived(seesPrices(user)); // loaders and receivers: no prices (docs/12 A-04)
  const approvals = poApprovals();
  const canCreate = $derived(user.roles.some((r) => r === 'planner' || r === 'director' || r === 'admin'));
  let list = $state<PurchaseOrder[] | null>(null);
  let loads = $state<Loading[]>([]);
  let ships = $state<Shipment[]>([]);
  async function load() { [list, loads, ships] = await Promise.all([pos.list({ all: true }), loading.list().catch(() => []), shipments.list().catch(() => [])]); }
  const w = watch(load);

  // V3-8: search + Company / Supplier / Amount filters live in the table (TanStack); same address names as before
  // (?q= ?entity= ?supplier=, now one or more ids separated by commas; ?amount=from,to)
  const f = queryFilters({ stage: '', entity: '', supplier: '', q: '', amount: '' });
  const tq = tableQuery(f, { search: 'q', filters: { company: 'entity', supplier: 'supplier', amount: ['amount', 'range'] } });
  let shown = $state(0);
  const live = $derived((list ?? []).filter((p) => p.status !== 'Deleted'));
  // docs/18: the strip counts are the registry's "orders at a stage" (latest revision, not deleted)
  const fig = $derived(poStageTiles(list ?? []));
  const atStage = (p: PurchaseOrder, s: string) => p.stage === s && !p.supersededById;
  const tiles = $derived<SummaryTile[]>([
    ...(approvals ? [{ key: 'Awaiting approval', label: 'Awaiting approval', value: list ? fig.awaiting : null, status: fig.awaiting ? 'warn' : 'good', statusLabel: fig.awaiting ? 'Needs a director' : 'None waiting', icon: ArrowRight, info: infoOf('poAwaiting') }] : []),
    { key: 'Created', label: 'Not sent', value: list ? fig.notSent : null, status: fig.notSent ? 'warn' : 'good', statusLabel: 'To the supplier', icon: ArrowRight, info: infoOf('poNotSent') },
    ...(approvals ? [] : [{ key: 'Sent', label: 'Sent, waiting to load', value: list ? fig.sent : null, status: 'good', statusLabel: 'Waiting to load', icon: ArrowUp, info: infoOf('poSent') }]),
    { key: 'Loading', label: 'Loading', value: list ? fig.loading : null, status: 'good', statusLabel: 'At the point', icon: ArrowUp, info: infoOf('poLoading') },
    { key: 'On the road', label: 'On the road', value: list ? fig.onRoad : null, status: 'good', statusLabel: 'In transit', icon: ArrowRight, info: infoOf('poOnRoad') },
  ]);
  // open on what needs this person (only when nothing is chosen in the address)
  let defaulted = false;
  let auto = $state('');
  $effect(() => {
    if (defaulted || !list) return;
    defaulted = true;
    if (readQuery('stage') || readQuery('q') || readQuery('entity') || readQuery('supplier') || readQuery('amount')) return;
    if (approvals && fullAccess(user.roles) && fig.awaiting) auto = 'Awaiting approval';
    else if (user.roles.includes('planner') && fig.notSent) auto = 'Created';
    if (auto) f.set('stage', auto);
  });
  // 'all' = every order, chosen on purpose (sticks in the address, so the needs-action default does not come back)
  const stage = $derived((f.values.stage === 'all' ? '' : f.values.stage) as PoStage | '');
  const stageNames = $derived(Object.fromEntries(STAGES().map((s) => [s, stageLabel(s)])));
  const tileKeys = $derived(tiles.map((t) => t.key));
  // V3-41: the stages as tabs (like Period plans), each with its count
  const countAt = (st: PoStage) => (st === 'Deleted' ? (list ?? []).filter((p) => p.status === 'Deleted').length : live.filter((p) => (tileKeys.includes(st) ? atStage(p, st) : p.stage === st)).length);
  const stageTabs = $derived([{ key: 'all', label: 'All', n: list ? live.length : null }, ...STAGES().map((st) => ({ key: st as string, label: stageLabel(st), n: list ? countAt(st) : null }))]);
  // the stage (summary strip / Status) stays here; the table applies search + filters on top
  const rows = $derived((stage === 'Deleted' ? list ?? [] : live).filter((p) => !stage || (tileKeys.includes(stage) ? atStage(p, stage) : p.stage === stage)));
  const r = ref();
  function progress(po: PurchaseOrder) {
    const ld = loads.filter((l) => l.poId === po.id), sh = ships.filter((s) => s.poId === po.id && !s.fromWarehouseId);
    return { trucks: ld.length || po.trucks || 0, loaded: ld.filter((l) => l.status === 'Loaded').length, delivered: sh.filter((s) => s.status === 'Acknowledged').length };
  }
  const shortDate = (d?: string) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
  function clearAll() { f.clear(); }
  // V3-41: the purchase order form opens in a modal here (create, or one part of an update)
  let formOpen = $state(false), formPo = $state<string | undefined>(undefined), formMode = $state<'all' | 'details' | 'lines'>('all');
  function openForm(id?: string, mode: 'all' | 'details' | 'lines' = 'all') { formPo = id; formMode = mode; formOpen = true; }
  $effect(() => { if (list && takeIntent('create-po')) openForm(); });
  // V3-41: actions on the list (the same rules and calls as the order page)
  let busy = $state(''), err = $state('');
  async function send(po: PurchaseOrder) {
    const sup = lookup.supplier(po.supplierId);
    if (!(await ask({ title: `${poServer.available ? 'Email' : 'Send'} ${po.ref}`, message: poServer.available ? `It goes to ${sup?.code ?? 'the supplier'}${sup?.email ? ` at ${sup.email}` : ''}.` : `It is marked as sent to ${sup?.code ?? 'the supplier'}.`, ok: poServer.available ? 'Email it' : 'Mark as sent' }))) return;
    busy = po.id; const e = await attempt(() => poServer.send(po.id)); busy = '';
    say(e || (poServer.available ? `${po.ref} emailed to ${sup?.email}` : `${po.ref} recorded as sent`)); if (!e) w.retry();
  }
  async function pdf(po: PurchaseOrder) {
    busy = `pdf${po.id}`;
    try { const blob = await poServer.pdf(po.id); const url = URL.createObjectURL(blob); Object.assign(document.createElement('a'), { href: url, download: `${po.ref}.pdf` }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    catch (e) { say(isNotAvailable(e) ? 'The PDF needs the server. Open the order and use Print, then Save as PDF.' : describe(e).message); }
    busy = '';
  }
  let delDlg = $state<HTMLDialogElement>(), delPo = $state<PurchaseOrder | null>(null), delReason = $state('');
  function askDelete(po: PurchaseOrder) { delPo = po; delReason = ''; err = ''; delDlg?.showModal(); }
  async function remove() {
    if (!delPo || !delReason.trim()) { err = 'Say why the order is deleted'; return; }
    busy = 'delete'; err = await attempt(() => pos.remove(delPo!.id, delReason.trim())); busy = '';
    if (!err) { delDlg?.close(); say(`${delPo.ref} deleted, kept in the history with your reason`); w.retry(); }
  }
  const supplierText = (po: PurchaseOrder) => `${lookup.supplier(po.supplierId)?.code}, ${lookup.supplier(po.supplierId)?.city}`;
  const columns = $derived<Column<PurchaseOrder>[]>([
    { key: 'ref', label: 'Reference', sticky: true, value: (po) => po.baseRef ?? po.ref, filterValue: (po) => `${po.ref} ${po.baseRef ?? ''}`, csv: (po) => po.ref, cell: refCell },
    { key: 'title', label: 'Title', value: (po) => po.title, cell: titleCell },
    { key: 'company', label: 'Company', value: (po) => lookup.entity(po.entityId)?.code, hidden: true, hideBelow: 900, filter: 'select', filterValue: (po) => po.entityId, filterLabel: (id) => lookup.entity(id)?.shortName || lookup.entity(id)?.code || id },
    { key: 'supplier', label: 'Supplier', value: supplierText, class: 'nowrap', hideBelow: 760, filter: 'select', filterValue: (po) => po.supplierId, filterLabel: (id) => { const s = lookup.supplier(id); return s ? `${s.code}, ${s.city}` : id; } },
    { key: 'trucks', label: 'Trucks', align: 'right', value: (po) => po.trucks ?? null, hidden: true },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (po) => po.cases ?? null, value: (po) => (po.cases !== undefined ? fmtNum(po.cases) : null), csv: (po) => po.cases ?? '', cell: casesCell },
    ...(money ? [{ key: 'amount', label: 'Amount', align: 'right' as const, filter: 'range' as const, sortValue: (po: PurchaseOrder) => po.amount ?? null, value: (po: PurchaseOrder) => (po.amount !== undefined ? fmtMoney(po.amount, po.currency) : null), csv: (po: PurchaseOrder) => (po.amount !== undefined ? `${po.currency} ${po.amount}` : '') }] : []),
    { key: 'date', label: 'Created', sortValue: (po) => ts(po.date), csv: (po) => po.date?.slice(0, 10), cell: createdCell },
    { key: 'status', label: 'Status', value: (po) => stageLabel(po.stage), cell: statusCell },
    { key: 'progress', label: 'Progress', sortValue: (po) => (po.status === 'Issued' ? progress(po).loaded / Math.max(1, progress(po).trucks) : null), csv: (po) => { const pr = progress(po); return po.status === 'Issued' ? `${pr.loaded}/${pr.trucks} loaded` : ''; }, cell: progressCell, hidden: true, hideBelow: 1000 },
    { key: 'acts', label: '', sortable: false, csv: false, stickyEnd: true, cell: actsCell, mobile: 'actions', class: 'nowrap' }, // V3-49 (UI-A3)
  ]);
</script>

<PageHeader overline="Procurement" title="Purchase orders" description="Orders to the suppliers, from sending to delivery.">
  {#snippet secondary()}<a class="btn btn-secondary" href="#/dashboards/purchasing"><ChartColumn size={16} aria-hidden="true" />See the analysis</a>{/snippet}
  {#snippet primary()}<ActionInCompany label="Create purchase order" what="purchase order" intent="create-po" when={canCreate} onclick={() => openForm()} />{/snippet}
</PageHeader>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<SummaryStrip tiles={tiles.map((t) => ({ ...t, filter: false }))} sync={false} label="Purchase orders by stage" />
<Tabs label="Purchase orders by stage" tabs={stageTabs} value={stage || 'all'} onselect={(k) => f.set('stage', k)} />


<DataTable id="pos" label="Purchase orders" noun="orders" rows={list ? rows : null} {columns} rowKey={(po) => po.id} onrowclick={(po) => router.go(`/pos/${po.id}`)}
  rowClass={(po) => (po.status === 'Deleted' ? 'deleted' : '')} initialSort={{ key: 'date', dir: 'desc' }} filename="purchase-orders" card={phoneCard}
  searchable searchPlaceholder="Search reference, title, supplier…" bind:search={tq.search.get, tq.search.set}
  bind:filters={tq.filters.get, tq.filters.set} bind:shown>
  {#snippet empty()}
    {#if stage || f.values.q || f.values.entity || f.values.supplier || f.values.amount}<EmptyState title="No purchase orders match these filters" icon={SearchX} compact><button class="btn btn-secondary btn-sm" onclick={clearAll}>Clear filters</button></EmptyState>{:else}<EmptyState title="No purchase orders yet" hint="Create one with the button above." compact />{/if}
  {/snippet}
</DataTable>

{#snippet actsCell(po: PurchaseOrder)}{@const pr = progress(po)}{@const open = po.status !== 'Deleted' && po.stage !== 'Delivered'}
  <div class="acts" role="group" aria-label="Actions on {po.ref}">
    {#if approvals && po.status === 'Awaiting approval' && fullAccess(user.roles)}<a class="btn btn-accent btn-sm" href="#/pos/{po.id}" onclick={(e) => e.stopPropagation()}>Approve</a>
    {:else if canCreate && po.stage === 'Created' && po.status !== 'Awaiting approval'}<button class="btn btn-primary btn-sm" disabled={busy === po.id} onclick={(e) => { e.stopPropagation(); send(po); }}><Send size={14} aria-hidden="true" />Send</button>{/if}
    <a class="btn btn-ghost btn-sm icon" href="#/pos/{po.id}" title="Open" aria-label="Open {po.ref}" onclick={(e) => e.stopPropagation()}><Eye size={16} aria-hidden="true" /></a>
    {#if canCreate && open && po.status !== 'Awaiting approval'}<button class="btn btn-ghost btn-sm icon" title="Edit order details" aria-label="Edit the order details of {po.ref}" onclick={(e) => { e.stopPropagation(); openForm(po.id, 'details'); }}><Pencil size={16} aria-hidden="true" /></button>
      <button class="btn btn-ghost btn-sm icon" title="Edit trucks and goods" aria-label="Edit the trucks and goods of {po.ref}" onclick={(e) => { e.stopPropagation(); openForm(po.id, 'lines'); }}><Truck size={16} aria-hidden="true" /></button>{/if}
    {#if money && po.status !== 'Deleted'}<button class="btn btn-ghost btn-sm icon" title="Download PDF" aria-label="Download the PDF of {po.ref}" disabled={busy === `pdf${po.id}`} onclick={(e) => { e.stopPropagation(); pdf(po); }}><Download size={16} aria-hidden="true" /></button>{/if}
    {#if canCreate && open && pr.loaded === 0}<button class="btn btn-ghost btn-sm icon danger" title="Delete" aria-label="Delete {po.ref}" onclick={(e) => { e.stopPropagation(); askDelete(po); }}><Trash size={16} aria-hidden="true" /></button>{/if}
  </div>
{/snippet}
{#snippet refCell(po: PurchaseOrder)}<span class="mono nowrap"><a href="#/pos/{po.id}">{po.baseRef ?? po.ref}</a>{#if po.revision}{' '}<Badge tone="accent">{revTag(po.revision)}</Badge>
  <div class="caption">{po.revisionKind === 'updated' ? 'updated by the office' : 'revised at loading'}</div>{/if}</span>{/snippet}
{#snippet titleCell(po: PurchaseOrder)}{po.title || '-'}{#if po.status === 'Deleted' && po.deleteReason}<div class="caption">“{po.deleteReason}”</div>{/if}{/snippet}
<!-- V3-46 (QO-2): the person who created the original order; a revision at loading names the loader as a caption -->
{#snippet createdCell(po: PurchaseOrder)}<span class="small nowrap">{shortDate(po.date)}<div class="caption">{lookup.user(po.createdById ?? po.approvedById)?.name ?? ''}</div>{#if po.revisionKind === 'revised at loading' && po.onBehalfOfId}<div class="caption">revised at loading by {lookup.user(po.onBehalfOfId)?.name ?? '-'}</div>{/if}</span>{/snippet}
<!-- V3-46 (PL-1): cases the loaded trucks did not take, under the order's cases -->
{#snippet casesCell(po: PurchaseOrder)}<span class="num">{po.cases !== undefined ? fmtNum(po.cases) : '-'}</span>{#if po.notLoaded}<div class="caption short">{fmtNum(po.notLoaded)} not loaded</div>{/if}{/snippet}
{#snippet statusCell(po: PurchaseOrder)}<Badge tone={labelTone(po.stage ?? '')}>{stageLabel(po.stage)}</Badge>{/snippet}
{#snippet progressCell(po: PurchaseOrder)}{@const pr = progress(po)}{#if po.status === 'Issued'}<span class="small">{pr.loaded}/{pr.trucks} loaded{#if pr.delivered} · {pr.delivered} delivered{/if}</span>{/if}{/snippet}
<!-- Phone: stacked cards -->
{#snippet phoneCard(po: PurchaseOrder)}
  <div class="row between"><a class="mono" href="#/pos/{po.id}">{po.baseRef ?? po.ref}</a>{#if po.revision}<Badge tone="accent">{revTag(po.revision)}</Badge>{/if}<span class="grow"></span><Badge tone={labelTone(po.stage ?? '')}>{stageLabel(po.stage)}</Badge></div>
  <div>{po.title || '-'} · <span class="muted">{lookup.supplier(po.supplierId)?.code} {lookup.supplier(po.supplierId)?.city}</span></div>
  <div class="row between"><span class="small">{po.trucks} {po.trucks === 1 ? 'truck' : 'trucks'} · {fmtNum(po.cases ?? 0)} cases</span>{#if money && po.amount !== undefined}<strong class="num">{fmtMoney(po.amount, po.currency)}</strong>{/if}</div>
{/snippet}

{#key formPo + formMode}<PoFormModal bind:open={formOpen} poId={formPo} mode={formMode} {user} />{/key}

<dialog class="sheet" bind:this={delDlg} aria-labelledby="del-h">
  <form class="body stack" onsubmit={(e) => { e.preventDefault(); remove(); }}>
    <h3 id="del-h">Delete {delPo?.ref}</h3>
    <p class="small muted">Only while nothing is loaded. The order stays in the history with your reason.</p>
    <label class="field"><span>Why is it deleted?</span><input class="input" bind:value={delReason} maxlength="300" autocomplete="off" /></label>
    {#if err}<p class="error small" role="alert">{err}</p>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => delDlg?.close()}>Cancel</button><button class="btn btn-danger" disabled={busy === 'delete' || !delReason.trim()}>{busy === 'delete' ? 'Deleting' : 'Delete order'}</button></div>
  </form>
</dialog>

<style>
  .short { color: var(--warning); white-space: nowrap; }
  :global(.nowrap) { white-space: nowrap; }
  .acts { display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
  .acts .icon { width: 32px; padding: 0; justify-content: center; } .acts .danger { color: var(--danger); }
  .error { color: var(--danger); margin: 0; }
  :global(tr.deleted td) { color: var(--text-muted); }
  :global(tr.deleted .mono a) { text-decoration: line-through; }
  .grow { flex: 1; }
</style>
