<script lang="ts">
  // V3-75 (TM-1, UI-4): one goods transfer. The steps (raised, loaded, on the road, received) with when and who, the goods,
  // and the prices at the receiving warehouse: for directors base → transfer costs → landing → recommended → price in
  // force; the receiving warehouse manager sets the price there once received.
  import { lookup, reexports, type ReexportOrder, type TransferView, type User } from '@btw/api';
  import { fmtDateTime, fmtNum, router, say } from '@btw/ui';
  import { canRaiseReexport } from '@btw/api/money';
  import { ask } from '../lib/ask.svelte';
  import { attempt, watch } from '../lib/load.svelte';
  import { companyLabel } from '../lib/companies';
  import { StatusBadge } from '../components/dashboard';
  import { PageHeader } from '../components/page';
  import ErrorState from '../components/ErrorState.svelte';
  import TransferPrices from '../components/transfers/TransferPrices.svelte';
  import { STAGE_LABEL, STAGE_STEP, STAGE_TONE } from '../components/transfers/stage';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import Check from '@lucide/svelte/icons/check';
  import Truck from '@lucide/svelte/icons/truck';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import ClipboardList from '@lucide/svelte/icons/clipboard-list';
  import Navigation from '@lucide/svelte/icons/navigation';
  import X from '@lucide/svelte/icons/x';
  let { params, user }: { params: { id: string }; user: User } = $props();

  let order = $state<ReexportOrder | null | undefined>(undefined);
  let view = $state<TransferView | null>(null);
  const w = watch(async () => {
    order = await reexports.get(params.id);
    view = order?.shipmentId ? await reexports.transfer(order.shipmentId).catch(() => null) : null;
  });
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} ${p.pack}` : id; };
  const cases = $derived(order ? order.lines.reduce((a, l) => a + (l.loadedQty ?? l.qty), 0) : 0);
  const step = $derived(order ? STAGE_STEP[order.status] : 0);
  const ICON = { raised: ClipboardList, loaded: Truck, road: Navigation, received: PackageCheck } as const;
  const steps = $derived.by(() => {
    if (!order) return [];
    const st = view?.stages ?? [];
    const at = (k: string) => st.find((s) => s.key === k);
    return ([
      { key: 'raised', label: 'Raised', at: order.createdAt, by: lookup.user(order.createdById)?.name ?? null },
      { key: 'loaded', label: 'Loaded', at: order.loadedAt ?? null, by: order.loadedById ? lookup.user(order.loadedById)?.name ?? null : null },
      { key: 'road', label: 'On the road', at: at('road')?.at ?? null, by: order.driverId ? lookup.driver(order.driverId)?.name ?? null : null },
      { key: 'received', label: 'Received', at: at('received')?.at ?? order.deliveredAt ?? null, by: at('received')?.byName ?? null },
    ] as const).map((s, i) => ({ ...s, done: i < step, here: i === step && order!.status !== 'Cancelled' }));
  });
  const canAct = $derived(!!order && order.status === 'Open' && canRaiseReexport(user, order.fromWarehouseId));
  let loadMod = $state<typeof import('../components/transfers/LoadDialog.svelte') | null>(null); let loading = $state(false);
  async function openLoad() { loadMod ??= await import('../components/transfers/LoadDialog.svelte'); loading = true; }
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
      {#if canAct}<button class="btn btn-ghost" onclick={cancel}><X size={16} aria-hidden="true" />Cancel</button>{/if}
    {/snippet}
    {#snippet primary()}{#if canAct}<button class="btn btn-primary" onclick={openLoad}><Truck size={16} aria-hidden="true" />Load</button>{/if}{/snippet}
  </PageHeader>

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

  <section class="card" aria-labelledby="st-h">
    <h2 id="st-h" class="sec">Progress</h2>
    <ol class="track" class:off={order.status === 'Cancelled'}>
      {#each steps as s (s.key)}
        {@const Icon = ICON[s.key]}
        <li class:done={s.done} class:here={s.here}>
          <span class="dot" aria-hidden="true">{#if s.done}<Check size={14} />{:else}<Icon size={14} />{/if}</span>
          <span class="lbl">{s.label}</span>
          <span class="caption">{s.at ? fmtDateTime(s.at) : '-'}</span>
          {#if s.by && s.at}<span class="caption">{s.by}</span>{/if}
        </li>
      {/each}
    </ol>
  </section>

  {#if view}
    <section class="card" aria-labelledby="pr-h">
      <div class="row between"><h2 id="pr-h" class="sec">Prices at {whName(order.toWarehouseId)}</h2>{#if view.canSetPrice}<span class="badge tone-info">Set the selling price</span>{/if}</div>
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
  .track { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-3); }
  .track li { position: relative; display: flex; flex-direction: column; gap: 2px; padding-top: var(--space-8); min-width: 0; }
  .track li::before { content: ''; position: absolute; top: 13px; left: 28px; right: calc(-1 * var(--space-3)); height: 2px; background: var(--border); }
  .track li:last-child::before { display: none; }
  .track li.done::before { background: var(--success); }
  .dot { position: absolute; top: 0; left: 0; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--surface); border: 2px solid var(--border-strong); color: var(--text-subtle); }
  .done .dot { background: var(--success); border-color: var(--success); color: var(--surface); }
  .here .dot { background: var(--accent); border-color: var(--accent); color: var(--text-on-accent); box-shadow: 0 0 0 4px var(--accent-subtle); }
  .lbl { font-weight: 600; }
  .here .lbl { color: var(--text); }
  li:not(.done):not(.here) .lbl { color: var(--text-muted); }
  .off { opacity: .55; }
  @media (max-width: 640px) {
    .track { grid-template-columns: 1fr; gap: var(--space-4); }
    .track li { padding: 0 0 0 40px; min-height: 28px; }
    .track li::before { top: 30px; left: 13px; right: auto; bottom: calc(-1 * var(--space-4)); width: 2px; height: auto; }
  }
</style>
