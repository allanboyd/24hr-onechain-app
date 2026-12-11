<script lang="ts">
  // FX-4: the associated transport costs of one truck, laid out like the client's paper: what it was, quantity, price,
  // amount; the total, the agreed transport, and what it cost in all. Saved as one. Open with `openSheet(shipmentId?, truckId?)`.
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { COST_ITEMS, CURRENCIES, costItemsFor, costSheetError, pairCostLines, sheetAmount, tripStatement } from '@btw/api/money';
  import { finance, lookup, type CostSheetLine, type Currency } from '@btw/api';
  import { fmtDate, fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  import { companyLabel } from '../../lib/companies';
  import { inScope } from '../../lib/company.svelte';
  import Copy from '@lucide/svelte/icons/copy';
  import Lock from '@lucide/svelte/icons/lock';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { providerName, providerOfTruck, routeName, tripLoadedAt, truckReg, type Trip } from './costs';
  let { trips }: { trips: Trip[] | null } = $props();

  type Row = { key: number; id?: string; item: string; qty: number | null; unitPrice: number | null; paid: boolean };
  let dlg = $state<HTMLDialogElement>(), pick = $state(''), forTruck = $state(''), rows = $state<Row[]>([]), removed = $state<string[]>([]), grn = $state(''), currency = $state<Currency>('USD'), err = $state(''), busy = $state(false);
  let n = 0;
  const at = (t: Trip) => Date.parse(tripLoadedAt(t) ?? '') || 0;
  const mine = (truckId: string) => (trips ?? []).filter((t) => inScope(t.shipment.entityId) && (!truckId || t.shipment.legs[0]?.truckId === truckId)).sort((a, b) => at(b) - at(a));
  const choices = $derived(mine(forTruck));
  const trip = $derived((trips ?? []).find((t) => t.shipment.id === pick) ?? null);
  const truckOf = (t: Trip) => t.shipment.legs[0]?.truckId;
  const st = $derived(trip ? tripStatement(trip.costs, trip.payments) : null);
  const row = (x: Partial<Row> = {}): Row => ({ key: ++n, item: '', qty: 1, unitPrice: null, paid: false, ...x });
  function load() {
    err = ''; removed = []; const t = trip; if (!t) { rows = []; grn = ''; return; }
    grn = t.shipment.grn ?? '';
    const own = t.costs.filter((c) => c.kind !== 'Transport' && c.item);
    currency = own[0]?.currency ?? 'USD';
    rows = own.length ? own.map((c) => row({ id: c.id, item: c.item!, qty: c.qty ?? 1, unitPrice: c.unitPrice ?? c.amount, paid: t.payments.some((p) => p.costId === c.id) }))
      : costItemsFor(lookup.warehouse(t.shipment.warehouseId)).flatMap((x) => (x.cases ? perProduct(t, x.item) : [row({ item: x.item, qty: 1 })]));
    if (!rows.length) rows = [row(), row(), row()];
  }
  // V3-41 (client, 5 Dec): a tax charged per case differs by item, so a mixed truck gets one line per product with its cases
  function perProduct(t: Trip, item: string) {
    const by = new Map<string, number>();
    for (const l of t.shipment.legs[0]?.lines ?? []) if (l.loadedQty > 0) by.set(l.productId, (by.get(l.productId) ?? 0) + l.loadedQty);
    if (by.size === 0) return [row({ item, qty: t.cases || 1 })];
    return [...by].map(([pid, cases]) => { const p = lookup.product(pid); return row({ item: `${item} · ${p ? `${p.brand} ${p.pack}` : 'item'}`.slice(0, 80), qty: cases }); });
  }
  export function openSheet(shipmentId = '', truckId = '') {
    forTruck = truckId;
    const own = mine(truckId);
    pick = shipmentId || (truckId || own.length === 1 ? own[0]?.shipment.id ?? '' : ''); load(); dlg?.showModal();
  }
  const locked = $derived(rows.some((r) => r.paid));
  const amountOf = (r: Row) => (r.item.trim() && Number(r.qty) > 0 && Number(r.unitPrice) > 0 ? sheetAmount({ qty: Number(r.qty), unitPrice: Number(r.unitPrice) }) : 0);
  const total = $derived(Math.round(rows.reduce((a, r) => a + amountOf(r), 0) * 100) / 100);
  // older costs of the trip without a line of their own, and the transport, shown so the total is the whole cost
  const sameCur = $derived(!!st && (currency === 'USD'));
  const other = $derived(st ? Math.round(st.other.reduce((a, o) => a + o.amountUsd, 0) * 100) / 100 : 0);
  const grand = $derived(st ? Math.round((total + other + st.agreedUsd) * 100) / 100 : 0);
  // the last truck on the same route with a cost sheet: its prices can be copied
  const last = $derived.by(() => { const t = trip; if (!t) return null; const rt = t.shipment.legs[0]?.routeId;
    return (trips ?? []).filter((x) => x.shipment.id !== t.shipment.id && x.shipment.legs[0]?.routeId === rt && x.costs.some((c) => c.item)).sort((a, b) => at(b) - at(a))[0] ?? null; });
  function copyPrices() {
    if (!last) return; const from = last.costs.filter((c) => c.item); currency = locked ? currency : from[0].currency;
    // CN-1: the same cost can be on a truck twice (two parking money lines): each line of the last truck fills its own row
    const pos = pairCostLines(rows.map((r) => r.item), from.map((c) => c.item!)), add: Row[] = [];
    from.forEach((c, k) => { const r = pos[k] == null ? null : rows[pos[k]!];
      if (r) { if (!r.paid && !r.unitPrice) r.unitPrice = c.unitPrice ?? c.amount; } else add.push(row({ item: c.item!, qty: COST_ITEMS.find((x) => x.item === c.item)?.cases ? trip?.cases || 1 : c.qty ?? 1, unitPrice: c.unitPrice ?? c.amount })); });
    rows.push(...add);
    rows = rows.filter((r) => r.id || r.item.trim());
  }
  function drop(r: Row) { if (r.id) removed = [...removed, r.id]; rows = rows.filter((x) => x.key !== r.key); }
  const known = $derived([...new Set([...COST_ITEMS.map((x) => x.item), ...(trips ?? []).flatMap((t) => t.costs.map((c) => c.item ?? '')).filter(Boolean)])]);
  async function save(e: Event) {
    e.preventDefault(); const t = trip; if (!t) { err = 'Choose the truck'; return; }
    // a list line left without a price was not paid on this truck: it is not saved
    const kept = rows.filter((r) => r.id || (r.item.trim() && Number(r.unitPrice) > 0));
    const half = rows.find((r) => !r.id && !r.item.trim() && Number(r.unitPrice) > 0); if (half) { err = 'Say what each cost was'; return; }
    const lines: CostSheetLine[] = kept.map((r) => ({ id: r.id, item: r.item.trim(), qty: Number(r.qty), unitPrice: Number(r.unitPrice) }));
    const input = { currency, lines, removed: $state.snapshot(removed), grn: grn.trim() || null };
    const bad = costSheetError(input); if (bad) { err = bad; return; }
    if (!lines.length && !removed.length && (grn.trim() || null) === (t.shipment.grn ?? null)) { err = 'Enter the price of at least one cost'; return; }
    busy = true; let saved = true;
    err = await attempt(async () => { saved = !!(await withUnusualConfirm((confirmUnusual) => finance.saveCostSheet(t.shipment.id, { ...input, confirmUnusual }))); });
    busy = false; if (err || !saved) return;
    say('Costs saved'); dlg?.close();
  }
</script>

<dialog class="sheet cs" bind:this={dlg} aria-labelledby="cs-title">
  <form class="body stack" onsubmit={save} novalidate>
    <div><h3 id="cs-title">Associated transport costs</h3>{#if trip}<p class="caption sub">{truckReg(truckOf(trip))} · {providerName(providerOfTruck(truckOf(trip)))} · {routeName(trip.shipment.legs[0]?.routeId)} · {tripLoadedAt(trip) ? fmtDate(tripLoadedAt(trip)!) : companyLabel(trip.shipment.entityId)}</p>{/if}</div>
    <div class="top">
      <label class="field"><span>Truck</span><select class="select" bind:value={pick} onchange={load}><option value="">{choices.length ? 'Choose the truck' : 'No truck to record costs on'}</option>{#each choices as t (t.shipment.id)}<option value={t.shipment.id}>{truckReg(truckOf(t))} · {t.shipment.ref} · {routeName(t.shipment.legs[0]?.routeId)}</option>{/each}</select></label>
      <label class="field"><span>GRN number</span><input class="input" bind:value={grn} maxlength="40" placeholder="e.g. 121" autocomplete="off" disabled={!trip} /></label>
      <label class="field"><span>Currency</span><select class="select" bind:value={currency} disabled={!trip || locked}>{#each CURRENCIES as c}<option value={c}>{c}</option>{/each}</select></label>
    </div>
    {#if trip}
      <div class="lines" role="table" aria-label="Costs">
        <div class="ln hd" role="row"><span role="columnheader">Cost</span><span role="columnheader" class="r">Quantity</span><span role="columnheader" class="r">Price</span><span role="columnheader" class="r">Amount</span><span></span></div>
        {#each rows as r, i (r.key)}
          <div class="ln" role="row">
            <input class="input it" bind:value={r.item} list="cs-items" maxlength="80" aria-label="Cost {i + 1}" placeholder="Type the cost" disabled={r.paid} autocomplete="off" />
            <input class="input num" type="number" min="0" step="any" inputmode="decimal" bind:value={r.qty} aria-label="Quantity, {r.item || `cost ${i + 1}`}" disabled={r.paid} />
            <input class="input num" type="number" min="0" step="any" inputmode="decimal" bind:value={r.unitPrice} placeholder="0.00" aria-label="Price, {r.item || `cost ${i + 1}`}" disabled={r.paid} />
            <span class="r amt">{amountOf(r) ? fmtNum(amountOf(r), 2) : '-'}</span>
            {#if r.paid}<span class="lk" title="A payment was made" role="img" aria-label="A payment was made"><Lock size={16} aria-hidden="true" /></span>{:else}<button type="button" class="btn btn-ghost btn-sm" aria-label="Remove {r.item || `cost ${i + 1}`}" onclick={() => drop(r)}><Trash size={16} aria-hidden="true" /></button>{/if}
          </div>
        {/each}
      </div>
      <datalist id="cs-items">{#each known as k}<option value={k}></option>{/each}</datalist>
      <div class="row acts"><button type="button" class="btn btn-ghost btn-sm" onclick={() => rows.push(row())}><Plus size={16} aria-hidden="true" />Add a cost</button>
        {#if last}<button type="button" class="btn btn-ghost btn-sm" onclick={copyPrices}><Copy size={16} aria-hidden="true" />Copy prices from {truckReg(truckOf(last))}</button>{/if}</div>
      <dl class="sum">
        <div><dt>Costs on this sheet ({currency})</dt><dd>{fmtNum(total, 2)}</dd></div>
        {#if st && sameCur}
          {#if other}<div class="mut"><dt>Other costs recorded before</dt><dd>{fmtNum(other, 2)}</dd></div>{/if}
          <div class="mut"><dt>Transport, agreed</dt><dd>{st.recorded ? fmtNum(st.agreedUsd, 2) : 'Not recorded'}</dd></div>
          <div class="all"><dt>Total with transport (USD)</dt><dd>{fmtNum(grand, 2)}</dd></div>
        {/if}
      </dl>
    {/if}
    {#if err}<p class="error" role="alert">{err}</p>{/if}
    <div class="row end"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy || !trip}>Save costs</button></div>
  </form>
</dialog>

<style>
  dialog.cs { width: min(860px, calc(100vw - 32px)); }
  .sub { margin: 2px 0 0; }
  .top { display: grid; grid-template-columns: minmax(0, 1fr) 150px 110px; gap: var(--space-4); }
  .lines { border: 1px solid var(--border); border-radius: var(--radius-md); max-height: min(44vh, 460px); overflow: auto; }
  .ln { display: grid; grid-template-columns: minmax(0, 1fr) 100px 110px 110px 40px; gap: var(--space-2); align-items: center; padding: 4px var(--space-3); border-top: 1px solid var(--border); }
  .ln.hd { position: sticky; top: 0; z-index: 1; border-top: 0; padding-block: var(--space-2); background: var(--surface-sunken); font-size: var(--fs-caption); font-weight: 600; color: var(--text-muted); }
  .ln .input { height: 36px; } .ln .num { appearance: textfield; -moz-appearance: textfield; padding-inline: var(--space-2); } .ln .num::-webkit-inner-spin-button { display: none; } .ln:not(.hd):not(:hover):not(:focus-within) .it { border-color: transparent; background: none; }
  .r { text-align: right; } .amt { font-variant-numeric: tabular-nums; font-weight: 600; } .lk { display: grid; place-items: center; color: var(--text-muted); }
  .acts { gap: var(--space-2); flex-wrap: wrap; }
  .sum { margin: 0; display: flex; flex-direction: column; gap: 6px; padding: var(--space-3) var(--space-4); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .sum div { display: flex; justify-content: space-between; gap: var(--space-4); } .sum dd { margin: 0; font-variant-numeric: tabular-nums; font-weight: 600; } .sum .mut { color: var(--text-muted); } .sum .mut dd { font-weight: 500; }
  .sum .all { padding-top: 6px; border-top: 1px solid var(--border-strong); font-weight: 700; font-size: 17px; } .sum .all dd { font-weight: 800; }
  .end { justify-content: flex-end; } .error { color: var(--danger); font-weight: 600; margin: 0; }
  @media (max-width: 640px) {
    .top { grid-template-columns: 1fr 1fr; } .top > :first-child { grid-column: 1 / -1; }
    .ln.hd { display: none; } .ln { grid-template-columns: 1fr 1fr 1fr 36px; padding: var(--space-2) var(--space-3); } .ln:nth-child(2) { border-top: 0; } .ln .it { grid-column: 1 / -1; font-weight: 600; }
  }
</style>
