<script lang="ts">
  // V3-22 (WA-30): a trip like a bank statement. The agreed price, then each payment with the balance after it; below it
  // the other trip costs by type and what it cost in total to bring the goods to the warehouse.
  import { finance, type TripPayment } from '@btw/api';
  import { tripStatement } from '@btw/api/money';
  import { Badge, fmtDate, fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  import { DataTable, type Column } from '../page';
  import type { Trip } from './costs';
  let { trip, canClear = false, canApprove = false }: { trip: Trip; /** may set the day a payment cleared */ canClear?: boolean; canApprove?: boolean } = $props();
  const s = $derived(tripStatement(trip.costs, trip.payments, trip.deductions));
  const today = new Date().toISOString().slice(0, 10);
  const m = (v: number) => fmtNum(v, 2);
  const bank = (p: TripPayment) => p.method === 'Cheque' || p.method === 'Bank transfer';
  let busy = $state(''), clearing = $state<string | null>(null), day = $state(today), err = $state('');
  async function approve(id: string) { busy = id; const e = await attempt(() => finance.approve(id)); busy = ''; say(e || 'Payment approved'); }
  async function clear(p: TripPayment) { busy = p.id; err = await attempt(() => finance.clear(p.id, day)); busy = ''; if (!err) { clearing = null; say('Clearing date saved'); } }

  // V3-43: both tables on the shared table (plain, in statement order). Rows of a statement: the agreed price, each
  // payment, then the balance; costs: each item, other costs by type, then the totals.
  type Line = (typeof s.lines)[number];
  type StRow = { key: string; kind: 'agreed' } | { key: string; kind: 'deduct' } | { key: string; kind: 'pay'; l: Line } | { key: string; kind: 'none' } | { key: string; kind: 'balance' };
  const stRows = $derived<StRow[]>([
    ...(s.recorded ? [{ key: 'agreed', kind: 'agreed' as const }] : []),
    ...(s.recorded && s.deducted ? [{ key: 'deduct', kind: 'deduct' as const }] : []), // V3-70: missing cases charged to the provider
    ...s.lines.map((l) => ({ key: l.payment.id, kind: 'pay' as const, l })),
    ...(s.lines.length ? [] : [{ key: 'none', kind: 'none' as const }]),
    { key: 'balance', kind: 'balance' as const },
  ]);
  const stCols: Column<StRow>[] = [
    { key: 'date', label: 'Date', sortable: false, class: 'small nowrap', cell: dateCell },
    { key: 'what', label: 'What', sortable: false, cell: whatCell },
    { key: 'amount', label: 'Amount', align: 'right', sortable: false, class: 'nowrap', cell: amountCell },
    { key: 'balance', label: 'Balance', align: 'right', sortable: false, class: 'nowrap', cell: balanceCell },
  ];
  type Item = (typeof s.items)[number]; type Other = (typeof s.other)[number];
  type CostRow = { key: string; kind: 'item'; x: Item } | { key: string; kind: 'other'; o: Other } | { key: string; kind: 'none' | 'costs' | 'transport' | 'total' };
  const costRows = $derived<CostRow[]>([
    ...s.items.map((x) => ({ key: `i-${x.id}`, kind: 'item' as const, x })),
    ...s.other.map((o) => ({ key: `o-${o.kind}`, kind: 'other' as const, o })),
    ...(!s.other.length && !s.items.length ? [{ key: 'none', kind: 'none' as const }] : []),
    { key: 'costs', kind: 'costs' as const }, { key: 'transport', kind: 'transport' as const }, { key: 'total', kind: 'total' as const },
  ]);
  // quantity and price only when there are priced items (as before)
  const costCols = $derived<Column<CostRow>[]>([
    { key: 'cost', label: 'Cost', sortable: false, cell: costCell },
    ...(s.items.length ? [
      { key: 'qty', label: 'Quantity', align: 'right' as const, sortable: false, cell: qtyCell },
      { key: 'price', label: 'Price', align: 'right' as const, sortable: false, cell: priceCell },
    ] : []),
    { key: 'amount', label: 'Amount', align: 'right', sortable: false, cell: costAmountCell },
  ]);
</script>

{#snippet dateCell(x: StRow)}{#if x.kind === 'pay'}{fmtDate(x.l.day)}{:else if x.kind === 'agreed'}-{/if}{/snippet}
{#snippet whatCell(x: StRow)}
  {#if x.kind === 'agreed'}<strong>Agreed price</strong>
  {:else if x.kind === 'deduct'}<span>Missing cases</span><span class="caption ref">{fmtNum(s.missingCases)} cases</span>
  {:else if x.kind === 'none'}<span class="small muted">No payments yet</span>
  {:else if x.kind === 'balance'}<strong>Balance</strong>{#if s.notCleared} <span class="caption">{m(s.notCleared)} paid but not cleared by the bank</span>{/if}
  {:else}{@const l = x.l}{@const p = l.payment}
    <span>{p.kind ?? 'Payment'}{p.method ? ` · ${p.method}` : ''}</span><span class="caption mono ref">{p.reference}</span>
    {#if l.waiting}{#if canApprove}<button class="btn btn-accent btn-sm" disabled={busy === p.id} onclick={() => approve(p.id)}>Approve</button>{:else}<Badge status="Pending approval" />{/if}{/if}
    {#if p.clearedOn}<span class="caption ref">Cleared {fmtDate(p.clearedOn)}</span>{:else if canClear && bank(p) && !l.waiting}
      {#if clearing === p.id}<span class="clr"><input class="input" type="date" aria-label="Day it cleared" bind:value={day} max={today} min={l.day} /><button class="btn btn-secondary btn-sm" disabled={busy === p.id} onclick={() => clear(p)}>Save</button></span>
      {:else}<button class="btn btn-ghost btn-sm" onclick={() => { clearing = p.id; day = today; err = ''; }}>Set the day it cleared</button>{/if}
    {:else if bank(p) && !l.waiting}<span class="caption ref">Not cleared</span>{:else if !p.method}<span class="caption ref">Cleared -</span>{/if}
  {/if}
{/snippet}
{#snippet amountCell(x: StRow)}{#if x.kind === 'agreed'}{m(s.agreed)}{:else if x.kind === 'deduct'}-{m(s.deducted)}{:else if x.kind === 'pay'}-{m(x.l.amount)}{/if}{/snippet}
{#snippet balanceCell(x: StRow)}
  {#if x.kind === 'agreed'}<strong>{m(s.agreed)}</strong>{:else if x.kind === 'deduct'}{m(s.agreed - s.deducted)}{:else if x.kind === 'pay'}{x.l.waiting ? '-' : m(x.l.balance)}{:else if x.kind === 'balance'}<strong>{s.recorded ? m(s.balance) : '-'}</strong>{/if}
{/snippet}
{#snippet costCell(r: CostRow)}
  {#if r.kind === 'item'}{r.x.item}{#if r.x.currency !== 'USD'}<span class="caption ref">{r.x.currency} {m(r.x.amount)}</span>{/if}
  {:else if r.kind === 'other'}{r.o.kind}{#if r.o.paidUsd} <span class="caption">paid {m(r.o.paidUsd)}</span>{/if}
  {:else if r.kind === 'none'}<span class="caption">No other trip costs recorded</span>
  {:else if r.kind === 'costs'}<strong>Total costs</strong>{:else if r.kind === 'transport'}Transport, agreed{:else}<strong>Total</strong>{/if}
{/snippet}
{#snippet qtyCell(r: CostRow)}{#if r.kind === 'item'}{fmtNum(r.x.qty, Number.isInteger(r.x.qty) ? 0 : 2)}{/if}{/snippet}
{#snippet priceCell(r: CostRow)}{#if r.kind === 'item'}{m(r.x.unitPrice)}{/if}{/snippet}
{#snippet costAmountCell(r: CostRow)}
  {#if r.kind === 'item'}{m(r.x.amountUsd)}{:else if r.kind === 'other'}{m(r.o.amountUsd)}{:else if r.kind === 'none'}-
  {:else if r.kind === 'costs'}<strong>{m(s.otherUsd)}</strong>{:else if r.kind === 'transport'}{s.recorded ? m(s.agreedUsd) : '-'}{:else}<strong>{m(s.totalUsd)}</strong>{/if}
{/snippet}

<section class="sec" aria-label="Trip statement">
  <div class="overline">Transport statement ({s.currency})</div>
  {#if !s.recorded}<p class="small nr">The agreed price is not recorded yet.</p>{/if}
  <div class="st"><DataTable plain label="Transport statement" noun="lines" rows={stRows} columns={stCols} rowKey={(x) => x.key} rowClass={(x) => (x.kind === 'pay' && x.l.waiting ? 'wait' : '')} /></div>
  {#if err}<p class="error small" role="alert">{err}</p>{/if}
</section>

<section class="sec" aria-label="Cost to bring the goods">
  <div class="overline">Cost to bring the goods to the warehouse (USD)</div>
  {#if trip.shipment.grn}<div class="small">GRN number <strong>{trip.shipment.grn}</strong></div>{/if}
  <div class="st"><DataTable plain label="Costs to the warehouse" noun="costs" rows={costRows} columns={costCols} rowKey={(x) => x.key} /></div>
</section>

<style>
  .st :global(:is(th, td)) { padding-inline: var(--space-2); }
  .ref { display: block; overflow-wrap: anywhere; }
  .st :global(tr.wait) { color: var(--text-muted); }
  .clr { display: flex; gap: var(--space-1); align-items: center; }
  .clr .input { width: 140px; }
  .nr { color: var(--warning); }
  .sec { margin-top: var(--space-4); }
</style>
