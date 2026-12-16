<script lang="ts">
  // Trip detail of the Transport costs page, in the page kit's side drawer: the transport fee (agreed vs paid, references,
  // age), every cost line, the payments (directors approve the ones waiting) and — for finance roles — the landing cost.
  import { type CostKind, type TransportFeeRow } from '@btw/api';
  import { Badge, fmtDate, fmtNum } from '@btw/ui';
  import { DetailDrawer, DataTable, type Column } from '../page';
  import { StatusBadge } from '../dashboard';
  import { companyLabel } from '../../lib/companies';
  import TripStatement from './TripStatement.svelte';
  import { COST_KINDS, STATUS_TONE, canPayTrip, canSetPrice, providerName, providerOfTruck, refOfFee, refOfTrip, routeName, tripLoadedAt, truckReg, type CostAct, type Trip } from './costs';

  let { open = $bindable(false), fee = null, trip = null, flagLabel, canApprove = false, canPay = false, canExpense = false, onact }: {
    open?: boolean;
    fee?: TransportFeeRow | null;
    trip?: Trip | null;
    /** age flag → words (from config amber / red days) */ flagLabel: (f: TransportFeeRow['flag']) => { s: string; l: string };
    canApprove?: boolean; canPay?: boolean; canExpense?: boolean;
    onact: (kind: CostAct, shipmentId: string) => void;
  } = $props();

  const r = $derived(fee ? refOfFee(fee) : trip ? refOfTrip(trip) : null);
  const truckId = $derived(fee?.truckId ?? trip?.shipment.legs[0]?.truckId);
  const legs = $derived(trip?.shipment.legs ?? []);
  const costs = $derived(trip?.costs ?? fee?.costs ?? []);
  const loaded = $derived(fee?.loadedAt ?? (trip ? tripLoadedAt(trip) : null));
  const full = $derived(!!trip && trip.goods !== undefined && trip.goods !== null);
  // V3-70: short cases charged to the transport provider (taken off the balance)
  const missing = $derived(trip?.deductions?.length ? { usd: trip.deductedUsd ?? 0, cases: trip.deductions.reduce((a, d) => a + d.cases, 0) } : fee?.deductedUsd ? { usd: fee.deductedUsd, cases: 0 } : null);
  const byKind = (k: CostKind) => (trip?.costs ?? []).filter((c) => c.kind === k).reduce((a, c) => a + (c.amountUsd ?? c.amount), 0);
  // V3-43: the cost lines on the shared table (plain)
  type CostLine = (typeof costs)[number];
  const costCols: Column<CostLine>[] = [
    { key: 'item', label: 'Cost', sortable: false, cell: itemCell },
    { key: 'doc', label: 'Document', sortable: false, class: 'caption', value: (c) => c.docRef ?? '' },
    { key: 'amount', label: 'Amount', align: 'right', sortable: false, class: 'nowrap', value: (c) => `${c.currency} ${fmtNum(c.amount, 2)}` },
  ];
</script>

{#snippet itemCell(c: CostLine)}{'item' in c && c.item ? c.item : c.kind}{#if c.legId}<span class="caption"> · leg {legs.find((l) => l.id === c.legId)?.seq ?? ''}</span>{/if}{/snippet}

<DetailDrawer bind:open title={r ? `${r.ref} · ${truckReg(truckId)}` : ''} subtitle={r ? `${companyLabel(r.entityId)} · ${providerName(fee?.providerId ?? providerOfTruck(truckId))}` : ''}>
  {#snippet header()}
    {#if r}<StatusBadge status={STATUS_TONE[r.status]} label={r.status} size={12} />
      {#if fee}{@const fl = flagLabel(fee.flag)}<StatusBadge status={fl.s} label={`${fee.ageDays} d · ${fl.l}`} size={12} />{/if}
      {#if trip?.payments.some((p) => p.status === 'Pending approval')}<Badge status="Pending approval" />{/if}{/if}
  {/snippet}
  {#if r}
    <dl class="facts">
      <dt>Route</dt><dd>{#if legs.length}{#each legs as l, i (l.id)}{i ? ' · ' : ''}{routeName(l.routeId)}{/each}{:else}{#each fee?.legs ?? [] as l, i (l.id)}{i ? ' · ' : ''}{routeName(l.routeId)}{/each}{/if}</dd>
      {#if trip?.shipment.grn}<dt>GRN number</dt><dd>{trip.shipment.grn}</dd>{/if}
      <dt>Loaded</dt><dd>{loaded ? fmtDate(loaded) : '-'}</dd>
      <dt>Agreed price</dt><dd>{#if r.agreed}{r.agreed.currency} {fmtNum(r.agreed.amount, 2)}{#if fee?.agreedUsd != null && r.agreed.currency !== 'USD'} <span class="caption">(USD {fmtNum(fee.agreedUsd, 2)})</span>{/if}{:else}<span class="nr">not recorded yet</span>{/if}</dd>
      {#if fee}
        <dt>Paid</dt><dd>USD {fmtNum(fee.paidUsd, 2)}{#if fee.pendingUsd} <span class="caption">+ USD {fmtNum(fee.pendingUsd, 2)} waiting for approval</span>{/if}</dd>
      {:else if trip}
        <dt>Paid</dt><dd>USD {fmtNum(trip.paid, 2)}</dd>
      {/if}
      {#if missing}<dt>Missing cases</dt><dd>USD {fmtNum(missing.usd, 2)} {#if missing.cases}<span class="caption">{fmtNum(missing.cases)} cases</span>{/if}</dd>{/if}
      <dt>Balance</dt><dd>{r.balanceUsd === null ? '-' : `USD ${fmtNum(r.balanceUsd, 2)}`}</dd>
      {#if fee}<dt>References</dt><dd>{fee.references.join(' · ') || '-'}</dd>{/if}
    </dl>

    <section class="sec">
      <div class="overline">Costs</div>
      <DataTable plain label="Costs" noun="costs" rows={costs} columns={costCols} rowKey={(c) => c.id} emptyTitle="No costs yet" />
    </section>

    {#if trip}<TripStatement {trip} canClear={canPay} {canApprove} />{/if}

    {#if full && trip}
      <section class="sec card landing">
        <div class="overline">Landing cost · truck {trip.shipment.truckNo}</div>
        <div class="row between"><span class="muted">Goods (price × loaded qty)</span><span class="num">{fmtNum(trip.goods, 2)}</span></div>
        {#each COST_KINDS as k}{@const v = byKind(k)}<div class="row between small"><span class="muted">+ {k}</span><span class="num" class:subtle={!v}>{v ? fmtNum(v, 2) : '-'}</span></div>{/each}
        <div class="row between total"><span>Landing cost (USD)</span><span class="num">{fmtNum(trip.landing, 2)}</span></div>
        <div class="row between"><span class="muted">Cases</span><span class="num">{fmtNum(trip.cases)}</span></div>
        <div class="row between"><strong>Per case (USD)</strong><strong class="num">{fmtNum(trip.perCase, 2)}</strong></div>
      </section>
    {/if}
  {/if}
  {#snippet footer()}
    {#if r}
      <a class="btn btn-ghost" href="#/shipments/{r.shipmentId}">Open shipment</a>
      {#if canExpense && canSetPrice(r)}<button class="btn btn-secondary" onclick={() => onact('price', r.shipmentId)}>{r.status === 'Not recorded' ? 'Record agreed price' : 'Correct agreed price'}</button>{/if}
      {#if canExpense}<button class="btn btn-secondary" onclick={() => onact('expense', r.shipmentId)}>Record costs</button>{/if}
      {#if canPay && canPayTrip(r)}<button class="btn btn-primary" onclick={() => onact('pay', r.shipmentId)}>Record payment</button>{/if}
    {/if}
  {/snippet}
</DetailDrawer>

<style>
  .facts { display: grid; grid-template-columns: max-content 1fr; gap: var(--space-2) var(--space-4); margin: 0 0 var(--space-4); }
  .facts dt { color: var(--text-muted); font-size: var(--fs-label); font-weight: 600; }
  .facts dd { margin: 0; }
  .sec { margin-bottom: var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); }
  .nr { color: var(--warning); font-weight: 600; }
  .landing { padding: var(--space-3); }
  .landing .total { border-top: 1px solid var(--border); padding-top: var(--space-2); font-weight: 700; }
</style>
