<script lang="ts">
  // V3-75 (TM-1, UI-4): one goods transfer: route, goods, the steps and the prices at the receiving warehouse.
  // V3-85: the steps card (raised → truck → loaded → on the road → trip costs → received → prices) with the next step's
  // button; "Load on a truck" in the header for the people who load; prices can be set from loading, with the landing
  // per case to guide them (directors, the truck follow-up officer, the receiving warehouse's managers).
  import { lookup, reexports, type ReexportOrder, type TransferView, type User } from '@btw/api';
  import { fmtNum, router, say } from '@btw/ui';
  import { canLoadReexport, canRaiseReexport } from '@btw/api/money';
  import { tick } from 'svelte';
  import { ask } from '../lib/ask.svelte';
  import { attempt, watch } from '../lib/load.svelte';
  import { companyLabel } from '../lib/companies';
  import { can } from '../lib/features';
  import { canGroup, company, setCompany } from '../lib/company.svelte';
  import { StatusBadge } from '../components/dashboard';
  import { PageHeader, takeIntent } from '../components/page';
  import ErrorState from '../components/ErrorState.svelte';
  import TransferPrices from '../components/transfers/TransferPrices.svelte';
  import TransferSteps from '../components/transfers/TransferSteps.svelte';
  import TripCostsButton from '../components/transfers/TripCostsButton.svelte';
  import { STAGE_LABEL, STAGE_TONE } from '../components/transfers/stage';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import Truck from '@lucide/svelte/icons/truck';
  import X from '@lucide/svelte/icons/x';
  let { params, user }: { params: { id: string }; user: User } = $props();

  let order = $state<ReexportOrder | null | undefined>(undefined);
  let view = $state<TransferView | null>(null);
  const w = watch(async () => {
    const o = await reexports.get(params.id);
    // V3-85: a link to a transfer of another of the person's companies: switch to that company (the page reloads in it)
    if (o === null && !canGroup(user)) { const x = (await reexports.list({ all: true }).catch(() => [])).find((r) => r.id === params.id); if (x && x.entityId !== company.active) { setCompany(user, x.entityId); return; } }
    order = o;
    view = order?.shipmentId ? await reexports.transfer(order.shipmentId).catch(() => null) : null;
  });
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} ${p.pack}` : id; };
  const cases = $derived(order ? order.lines.reduce((a, l) => a + (l.loadedQty ?? l.qty), 0) : 0);
  const open = $derived(!!order && order.status === 'Open');
  const canCancel = $derived(open && canRaiseReexport(user, order!.fromWarehouseId));
  const canLoad = $derived(open && canLoadReexport(user, order!.fromWarehouseId));
  const seesCosts = $derived(!!order?.shipmentId && can(user, 'truck-expenses'));
  let loadMod = $state<typeof import('../components/transfers/LoadDialog.svelte') | null>(null); let loading = $state(false);
  async function openLoad() { loadMod ??= await import('../components/transfers/LoadDialog.svelte'); loading = true; }
  let truckMod = $state<typeof import('../components/transfers/AssignTruckDialog.svelte') | null>(null); let assigning = $state(false);
  async function openTruck() { truckMod ??= await import('../components/transfers/AssignTruckDialog.svelte'); assigning = true; }
  // from the list in another company: ?do=load opens the load form once the transfer is here
  let intentDone = false;
  let costsBtn = $state<{ open: () => void }>();
  $effect(() => { if (!intentDone && order && w.loaded) { intentDone = true; if (takeIntent('load') && canLoad) openLoad(); else if (takeIntent('costs')) setTimeout(() => costsBtn?.open(), 0); } });
  let pricesEl = $state<HTMLElement>();
  async function toPrices() { await tick(); pricesEl?.scrollIntoView({ behavior: 'smooth', block: 'start' }); pricesEl?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true }); }
  async function cancel() {
    if (!order || !(await ask({ title: `Cancel ${order.ref}`, message: 'The goods transfer is cancelled. It stays in the history.', ok: 'Cancel the transfer', cancel: 'Keep it', danger: true }))) return;
    const e = await attempt(() => reexports.cancel(order!.id, 'Cancelled from the web')); say(e || `${order.ref} cancelled`); w.retry();
  }
</script>

<a class="back" href="#/re-exports"><ArrowLeft size={16} aria-hidden="true" />Goods transfers</a>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if order === null}<p class="caption">This goods transfer was not found.</p>
{:else if order}
  <PageHeader title={order.ref}>
    <StatusBadge status={STAGE_TONE[order.status]} label={STAGE_LABEL[order.status]} size={12} />
    {#if (order.toPrice ?? 0) > 0}<span class="badge tone-warning">Prices to set</span>{/if}
    {#snippet secondary()}
      {#if order?.shipmentId}<a class="btn btn-secondary" href="#/shipments/{order.shipmentId}">Open shipment</a>{/if}
      {#if seesCosts}<TripCostsButton bind:this={costsBtn} shipmentId={order!.shipmentId!} onsaved={w.retry} />{/if}
      {#if canCancel}<button class="btn btn-ghost" onclick={cancel}><X size={16} aria-hidden="true" />Cancel</button>{/if}
    {/snippet}
    {#snippet primary()}{#if canLoad}<button class="btn btn-primary" onclick={openLoad}><Truck size={18} aria-hidden="true" />Load on a truck</button>{/if}{/snippet}
  </PageHeader>

  <TransferSteps {order} {view} {user} onassign={openTruck} onload={openLoad} onprices={toPrices} onsaved={w.retry} />

  <section class="card route" aria-label="Route">
    <div class="ends">
      <div><span class="caption">From</span><strong>{whName(order.fromWarehouseId)}</strong></div>
      <ArrowRight size={20} aria-hidden="true" />
      <div><span class="caption">To</span><strong>{whName(order.toWarehouseId)}</strong></div>
    </div>
    <dl class="facts">
      <div><dt>Company</dt><dd>{companyLabel(order.entityId)}</dd></div>
      <div><dt>Cases</dt><dd class="num">{fmtNum(cases)}</dd></div>
      <div><dt>Truck</dt><dd>{order.truckId ? lookup.truck(order.truckId)?.reg ?? '-' : '-'}</dd></div>
      <div><dt>Note</dt><dd>{order.note || '-'}</dd></div>
    </dl>
  </section>


  {#if view}
    <section class="card" aria-labelledby="pr-h" bind:this={pricesEl}>
      <div class="row between"><h2 id="pr-h" class="sec">Prices at {whName(order.toWarehouseId)}</h2>{#if view.canSetPrice && !view.lines.every((l) => l.setHere)}<span class="badge tone-info">Set the selling price</span>{/if}</div>
      {#key view}<TransferPrices {view} onsaved={w.retry} />{/key}
    </section>
  {:else}
    <section class="card" aria-labelledby="gd-h">
      <h2 id="gd-h" class="sec">Goods</h2>
      <table class="table">
        <thead><tr><th>Product</th><th class="num">Cases</th></tr></thead>
        <tbody>{#each order.lines as l (l.productId)}<tr><td>{pname(l.productId)}</td><td class="num">{fmtNum(l.loadedQty ?? l.qty)}</td></tr>{/each}</tbody>
      </table>
    </section>
  {/if}
  {#if loading && loadMod}<loadMod.default {order} onclose={() => (loading = false)} ondone={() => { w.retry(); router.go(`/re-exports/${order!.id}`); }} />{/if}
  {#if assigning && truckMod}<truckMod.default {order} onclose={() => (assigning = false)} ondone={w.retry} />{/if}
{/if}

<style>
  .back { display: inline-flex; align-items: center; gap: var(--space-1); margin-bottom: var(--space-2); color: var(--link); font-weight: 600; text-decoration: none; }
  .back:hover { text-decoration: underline; }
  .card { margin-bottom: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
  .sec { margin: 0; font-size: var(--fs-h4); line-height: var(--lh-h4); }
  .route { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-4) var(--space-8); }
  .ends { display: flex; align-items: center; gap: var(--space-4); }
  .ends > div { display: flex; flex-direction: column; gap: 2px; }
  .ends strong { font-size: var(--fs-h4); line-height: var(--lh-h4); }
  .ends > :global(svg) { color: var(--text-subtle); flex: none; }
  .facts { display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-8); margin: 0; }
  .facts dt { font-size: var(--fs-caption); color: var(--text-muted); }
  .facts dd { margin: 0; font-weight: 600; max-width: 280px; }
</style>
