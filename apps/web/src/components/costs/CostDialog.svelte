<script lang="ts">
  // Record dialog of the Transport costs page: the agreed transport price (Testfie, directors), a trip expense per trip /
  // leg (Testfie, directors, fleet), or a payment (directors, Testfie; above the threshold it waits for a director's approval).
  // Opened on a trip (row / drawer) or from the header action, where the trip is picked first. Every save goes through
  // withUnusualConfirm (amount sanity check) and the currency is always shown and chosen explicitly.
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { CURRENCIES, PAY_KINDS, PAY_METHODS } from '@btw/api/money';
  import { finance, type CostKind, type Currency, type TripPayKind, type TripPayMethod } from '@btw/api';
  import { fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  import { companyLabel } from '../../lib/companies';
  import { EXPENSE_KINDS, PAY_THRESHOLD, routeName, truckReg, type CostAct, type TripRef } from './costs';

  let { open = $bindable(false), kind, trips, shipmentId = '', onmany }: {
    open?: boolean;
    /** V3-80 (PB-1): a payment opened from the header offers "Several trucks" (the pay-many dialog) */ onmany?: () => void;
    kind: CostAct;
    /** trips the action can be recorded on (already filtered for this action and company) */ trips: TripRef[];
    /** preselected trip ('' = pick one) */ shipmentId?: string;
  } = $props();

  let dlg = $state<HTMLDialogElement>();
  let pick = $state('');
  let amount = $state<number | null>(null);
  let currency = $state<Currency>('USD');
  let docRef = $state('');
  let legId = $state('');
  let cost = $state<CostKind>('Taxes & duties');
  let costId = $state('');
  let err = $state(''); let busy = $state(false);

  const trip = $derived(trips.find((t) => t.shipmentId === pick) ?? null);
  const payCost = $derived(trip?.costs.find((c) => c.id === costId) ?? null);
  // V3-22: how it was paid
  const today = new Date().toISOString().slice(0, 10);
  let payKind = $state<TripPayKind>('Payment'), method = $state<TripPayMethod>('Bank transfer'), paidOn = $state(today), clearedOn = $state('');
  const TITLE: Record<CostAct, string> = { price: 'Record agreed price', expense: 'Trip expense', pay: 'Record payment' };
  const SAVED: Record<CostAct, string> = { price: 'Agreed price recorded', expense: 'Truck expense added', pay: 'Payment recorded' };

  function reset() {
    const t = trip; err = '';
    amount = kind === 'pay' ? (t?.balanceUsd ?? null) : kind === 'price' ? (t?.agreed?.amount ?? null) : null;
    currency = (kind === 'price' && t?.agreed?.currency) || 'USD';
    payKind = t?.paidAny ? 'Payment' : 'Deposit'; method = 'Bank transfer'; paidOn = today; clearedOn = '';
    docRef = ''; cost = 'Taxes & duties'; legId = t?.legs[0]?.id ?? '';
    costId = t?.costs.find((c) => c.kind === 'Transport')?.id ?? t?.costs[0]?.id ?? '';
    if (kind === 'pay' && t) { const c = t.costs.find((x) => x.id === costId); if (c && c.currency !== 'USD' && t.balanceUsd !== null) amount = Math.round(t.balanceUsd * (c.fxRate ?? 1) * 100) / 100; }
  }
  $effect(() => {
    if (!dlg) return;
    if (open && !dlg.open) { pick = shipmentId || (kind === 'price' || trips.length === 1 ? trips[0]?.shipmentId ?? '' : ''); reset(); dlg.showModal(); } // V3-44: the price opens on the first trip without one
    else if (!open && dlg.open) dlg.close();
  });
  function choose(id: string) { pick = id; reset(); }
  function many() { open = false; dlg?.close(); onmany?.(); }
  const payUsd = $derived(payCost && amount ? amount / (payCost.fxRate ?? 1) : 0);

  async function save(e: Event) {
    e.preventDefault();
    const t = trip; const amt = Number(amount);
    if (!t) { err = 'Choose the trip'; return; }
    if (!(amt > 0)) { err = 'Enter an amount above zero'; return; }
    if (kind === 'pay' && !docRef.trim()) { err = 'Enter the payment reference'; return; }
    if (kind === 'pay' && !payCost) { err = 'Record the agreed price first'; return; }
    busy = true;
    let saved = true;
    let pending = false;
    err = await attempt(async () => {
      const r = await withUnusualConfirm(async (confirmUnusual) => {
        if (kind === 'price') return finance.setAgreedPrice(t.shipmentId, { amount: amt, currency, docRef: docRef.trim() || undefined, confirmUnusual });
        return finance.pay(t.shipmentId, payCost!.id, amt, docRef.trim(), PAY_THRESHOLD, { confirmUnusual, kind: payKind, method, paidOn, clearedOn: clearedOn || undefined });
      });
      saved = !!r;
      pending = !!r && (r as { status?: string }).status === 'Pending approval';
    });
    busy = false;
    if (err || !saved) return;
    say(pending ? `Above USD ${PAY_THRESHOLD}: sent to a director for approval` : SAVED[kind]);
    open = false;
  }
</script>

<dialog class="sheet" bind:this={dlg} onclose={() => (open = false)} aria-labelledby="cost-dlg-title">
  <form class="body stack" onsubmit={save}>
    <h3 id="cost-dlg-title">{TITLE[kind]}</h3>
    {#if kind === 'pay' && onmany && !shipmentId}
      <div class="sel-seg how" role="group" aria-label="Trucks to pay"><button type="button" aria-pressed="true">One truck</button><button type="button" aria-pressed="false" onclick={many}>Several trucks</button></div>
    {/if}
    {#if !shipmentId}
      <label class="field"><span>Trip</span>
        <select class="select" value={pick} onchange={(e) => choose(e.currentTarget.value)} aria-label="Trip">
          <option value="">{trips.length ? 'Choose a trip' : 'No trip to record this on'}</option>
          {#each trips as t (t.shipmentId)}<option value={t.shipmentId}>{t.ref} · {truckReg(t.truckId)} · {companyLabel(t.entityId)}</option>{/each}
        </select></label>
    {/if}
    {#if trip}
      <p class="muted small"><span class="mono">{trip.ref}</span> · {truckReg(trip.truckId)} · {companyLabel(trip.entityId)}
        {#if trip.agreed} · agreed {trip.agreed.currency} {fmtNum(trip.agreed.amount, 2)}{/if}{#if trip.balanceUsd !== null} · balance USD {fmtNum(trip.balanceUsd, 2)}{/if}</p>
      <div class="form-grid">
        {#if kind === 'pay'}
          <label class="field"><span>Against cost</span><select class="select" bind:value={costId}>{#each trip.costs as c (c.id)}<option value={c.id}>{c.kind} · {c.currency} {fmtNum(c.amount, 2)}</option>{/each}</select></label>
        {/if}
        {#if kind === 'pay'}
          <label class="field"><span>Amount ({payCost?.currency ?? 'USD'})</span><input class="input num" type="number" min="0" step="0.01" bind:value={amount} aria-label="Amount" /></label>
        {:else}
          <!-- V3-44: currency and amount on one row under one visible label -->
          <div class="field money"><span id="cost-dlg-amt">{kind === 'price' ? 'Agreed price' : 'Amount'}</span>
            <span class="cur-amt"><select class="select cur" bind:value={currency} aria-label="Currency">{#each CURRENCIES as c}<option value={c}>{c}</option>{/each}</select><input class="input num" type="number" min="0" step="0.01" bind:value={amount} aria-labelledby="cost-dlg-amt" placeholder="0.00" /></span></div>
        {/if}
        <label class="field"><span>{kind === 'pay' ? 'Payment reference (M-Pesa, bank TT…)' : kind === 'price' ? 'Agreement reference (optional)' : 'Document reference'}</span><input class="input" bind:value={docRef} maxlength="120" placeholder={kind === 'pay' ? 'M-Pesa / bank ref' : kind === 'price' ? 'e.g. rate card Oct 2026, SMS from the provider' : ''} /></label>
        {#if kind === 'pay'}
          <label class="field"><span>Deposit or payment</span><select class="select" bind:value={payKind}>{#each PAY_KINDS as x}<option>{x}</option>{/each}</select></label>
          <label class="field"><span>Paid by</span><select class="select" bind:value={method}>{#each PAY_METHODS as x}<option>{x}</option>{/each}</select></label>
          <label class="field"><span>Date paid</span><input class="input" type="date" bind:value={paidOn} max={today} required /></label>
          <label class="field"><span>Cleared on (if it has)</span><input class="input" type="date" bind:value={clearedOn} min={paidOn} max={today} /></label>
        {/if}
      </div>
      {#if kind === 'pay' && payUsd > PAY_THRESHOLD}<div class="note warn small">Above USD {PAY_THRESHOLD}: this payment will wait for director approval before it counts as paid.</div>{/if}
    {/if}
    {#if err}<p class="error small" role="alert">{err}</p>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => (open = false)}>Cancel</button>
      <button class="btn btn-primary" disabled={busy || !trip}>{kind === 'pay' ? 'Save payment' : 'Save'}</button></div>
  </form>
</dialog>

<style>
  .error { color: var(--danger); margin: 0; }
  .how { align-self: flex-start; }
  .money { grid-column: 1 / -1; }
  .cur-amt { display: flex; gap: var(--space-2); } .cur-amt .cur { flex: 0 0 96px; width: 96px; } .cur-amt .input { flex: 1; min-width: 0; }
  .note.warn { background: var(--warning-subtle); color: var(--warning); border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); }
</style>
