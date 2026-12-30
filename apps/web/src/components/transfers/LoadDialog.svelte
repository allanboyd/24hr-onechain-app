<script lang="ts">
  // V3-75 (UI-3): load a goods transfer (wide form): the truck on the left (from the list, or a market truck), the cases
  // loaded per product on the right. No goods prices. V3-88: the people with truck expenses (the transport manager,
  // directors) may give the agreed transport price here, like Record loading for PO trucks; a loader never sees it.
  // V3-93: the trucks waiting in the warehouse queue come first, in queue order; the assigned truck, else #1, is picked.
  import { loading, lookup, ref, reexports, settings, type Currency, type MoneySettings, type ReexportOrder, type WaitingEntry } from '@btw/api';
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { canAny } from '../../lib/features';
  import { session } from '../../lib/session.svelte';
  import { transferTruckError } from '@btw/api/money';
  import { fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  let { order, onclose, ondone }: { order: ReexportOrder; onclose: () => void; ondone: () => void } = $props();

  let dlg = $state<HTMLDialogElement>();
  $effect(() => { dlg?.showModal(); });
  const trucks = ref().trucks.filter((t) => t.active !== false);
  const drivers = ref().drivers.filter((d) => d.active !== false);
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} · ${p.pack}` : id; };
  // svelte-ignore state_referenced_locally
  const start = order;
  let mode = $state<'list' | 'market'>('list');
  let truckId = $state(start.truckId ?? ''); let driverId = $state(start.driverId ?? '');
  let reg = $state(''); let company = $state(''); let driverName = $state(''); let driverPhone = $state('');
  let qty = $state<Record<string, number>>(Object.fromEntries(start.lines.map((l) => [l.productId, l.qty])));
  let err = $state(''); let busy = $state(false);
  $effect(() => { if (mode === 'list' && truckId && !driverId) driverId = lookup.truck(truckId)?.defaultDriverId ?? ''; });
  const total = $derived(Object.values(qty).reduce((a, n) => a + (Number(n) || 0), 0));
  // V3-85: the same truck rules as the other pickers: not on a trip, within its cases limit
  let onTrip = $state<Map<string, string>>(new Map()); let limits = $state<Partial<MoneySettings> | undefined>(undefined);
  let queue = $state<WaitingEntry[]>([]);
  const here = $derived(new Map(queue.map((w) => [w.truckId, w.position])));
  $effect(() => {
    loading.busyTrucks().then((b) => (onTrip = new Map(b.map((x) => [x.truckId, x.place])))).catch(() => {});
    loading.waiting(start.fromWarehouseId).then((q) => {
      queue = q.filter((w) => w.status === 'Waiting').sort((a, b) => a.position - b.position);
      if (!truckId && queue[0]) { truckId = queue[0].truckId; driverId = queue[0].driverId || ''; }
    }).catch(() => {});
    settings.money().then((m) => (limits = m)).catch(() => {});
  });
  // V3-88: this transfer's own assigned truck waits here, it is not busy for it
  const why = (id: string) => { const t = lookup.truck(id); return t ? transferTruckError(t, total, id !== start.truckId && !here.has(id) && onTrip.has(id), limits) : undefined; };
  const queued = $derived(queue.map((w) => trucks.find((t) => t.id === w.truckId)).filter((t) => !!t));
  const others = $derived(trucks.filter((t) => !here.has(t.id)));
  const priceHere = $derived(!!session.user && canAny(session.user, ['truck-expenses']));
  let transport = $state(''); let currency = $state<Currency>('USD');

  async function submit(e: Event) {
    e.preventDefault(); err = '';
    if (mode === 'list' && (!truckId || !driverId)) { err = 'Pick the truck and the driver.'; return; }
    if (mode === 'list' && why(truckId)) { err = `${why(truckId)}.`; return; }
    if (mode === 'market' && (!reg.trim() || !driverName.trim())) { err = 'Type the truck registration and the driver name.'; return; }
    const input = mode === 'market' ? { market: { company, reg, driverName, driverPhone }, loadedQty: qty } : { truckId, driverId, loadedQty: qty };
    const price = priceHere && Number(transport) > 0 ? { agreedTransport: Number(transport), transportCurrency: currency } : {};
    let done: unknown;
    busy = true; err = await attempt(async () => { done = await withUnusualConfirm((confirmUnusual) => reexports.load(order.id, { ...input, ...price, ...(price.agreedTransport ? { confirmUnusual } : {}) })); }); busy = false;
    if (!err && done !== undefined) { say(`${order.ref} loaded. Hand it over to the driver`); ondone(); dlg?.close(); }
  }
</script>

<dialog class="sheet form-wide ld" bind:this={dlg} aria-labelledby="ld-t" {onclose}>
  <form onsubmit={submit}>
    <div class="fw-head"><h3 id="ld-t">Load {order.ref}</h3><span class="caption">{fmtNum(total)} cases</span></div>
    <div class="fw-body">
      <div class="fw-cols">
        <div class="fw-col">
          <section class="fw-sec" aria-label="Truck">
            <h4>Truck</h4>
            <div class="sel-seg full" role="radiogroup" aria-label="Truck">
              <label><input class="sr-only" type="radio" value="list" bind:group={mode} />Truck from the list</label>
              <label><input class="sr-only" type="radio" value="market" bind:group={mode} />Market truck</label>
            </div>
            {#if mode === 'list'}
              <label class="field full"><span>Truck</span><select class="select" bind:value={truckId}><option value="">Pick a truck</option>{#if queued.length}<optgroup label="Waiting here">{#each queued as t (t.id)}{@const w = why(t.id)}<option value={t.id} disabled={!!w}>#{here.get(t.id)} {t.reg} · {lookup.provider(t.providerId)?.name}{w ? ' (over its cases limit)' : ''}</option>{/each}</optgroup>{/if}<optgroup label={queued.length ? 'Other trucks' : 'Trucks'}>{#each others as t (t.id)}{@const w = why(t.id)}<option value={t.id} disabled={!!w}>{t.reg} · {lookup.provider(t.providerId)?.name}{onTrip.has(t.id) && t.id !== start.truckId ? ` (${onTrip.get(t.id)})` : w ? ' (over its cases limit)' : ''}</option>{/each}</optgroup></select></label>
              <label class="field full"><span>Driver</span><select class="select" bind:value={driverId}><option value="">Pick the driver</option>{#each drivers as d (d.id)}<option value={d.id}>{d.name}</option>{/each}</select></label>
            {:else}
              <label class="field"><span>Truck registration</span><input class="input" bind:value={reg} placeholder="RAD 123A" /></label>
              <label class="field"><span>Transporter</span><input class="input" bind:value={company} placeholder="Company or owner" /></label>
              <label class="field"><span>Driver name</span><input class="input" bind:value={driverName} /></label>
              <label class="field"><span>Driver phone</span><input class="input" bind:value={driverPhone} placeholder="+250…" /></label>
            {/if}
            {#if priceHere}
              <label class="field"><span>Agreed transport price (optional)</span><input class="input num" type="number" min="0" step="0.01" bind:value={transport} /></label>
              <label class="field"><span>Currency</span><select class="select" bind:value={currency}>{#each ['USD', 'KES', 'UGX', 'TZS', 'RWF'] as c}<option>{c}</option>{/each}</select></label>
            {/if}
          </section>
        </div>
        <div class="fw-col">
          <section class="cases" aria-label="Cases loaded">
            <h4>Cases loaded</h4>
            <div class="cl hd" aria-hidden="true"><span>Product</span><span>Asked</span><span>Loaded</span></div>
            {#each order.lines as l (l.productId)}
              <div class="cl"><span class="pn">{pname(l.productId)}</span><span class="num muted">{fmtNum(l.qty)}</span><input class="input num" type="number" min="0" aria-label="Cases of {pname(l.productId)} loaded" bind:value={qty[l.productId]} /></div>
            {/each}
          </section>
        </div>
      </div>
      {#if err}<p class="error small" role="alert">{err}</p>{/if}
    </div>
    <div class="fw-foot"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>Loaded, create the shipment</button></div>
  </form>
</dialog>

<style>
  h4 { margin: 0; padding-bottom: var(--space-2); border-bottom: 1px solid var(--border); font-size: var(--fs-body); }
  .full { grid-column: 1 / -1; }
  .sel-seg { justify-self: start; }
  .sr-only { position: absolute; opacity: 0; width: 1px; height: 1px; margin: 0; pointer-events: none; }
  .sel-seg label:has(> input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .cases { display: flex; flex-direction: column; gap: var(--space-2); }
  .cl { display: grid; grid-template-columns: minmax(0, 1fr) 72px 104px; gap: var(--space-2); align-items: center; }
  .cl.hd { font-size: var(--fs-body-sm); color: var(--text-muted); font-weight: 600; }
  .cl.hd span:not(:first-child), .muted { text-align: right; }
  .muted { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .pn { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .error { color: var(--danger); margin: 0; }
</style>
