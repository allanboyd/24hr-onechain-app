<script lang="ts">
  // V3-22 (WA-30): a trip like a bank statement. The agreed price, then each payment with the balance after it; below it
  // the other trip costs by type and what it cost in total to bring the goods to the warehouse.
  import { finance, type TripPayment } from '@btw/api';
  import { tripStatement } from '@btw/api/money';
  import { Badge, fmtDate, fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  import type { Trip } from './costs';
  let { trip, canClear = false, canApprove = false }: { trip: Trip; /** may set the day a payment cleared */ canClear?: boolean; canApprove?: boolean } = $props();
  const s = $derived(tripStatement(trip.costs, trip.payments));
  const today = new Date().toISOString().slice(0, 10);
  const m = (v: number) => fmtNum(v, 2);
  const bank = (p: TripPayment) => p.method === 'Cheque' || p.method === 'Bank transfer';
  let busy = $state(''), clearing = $state<string | null>(null), day = $state(today), err = $state('');
  async function approve(id: string) { busy = id; const e = await attempt(() => finance.approve(id)); busy = ''; say(e || 'Payment approved'); }
  async function clear(p: TripPayment) { busy = p.id; err = await attempt(() => finance.clear(p.id, day)); busy = ''; if (!err) { clearing = null; say('Clearing date saved'); } }
</script>

<section class="sec" aria-label="Trip statement">
  <div class="overline">Transport statement ({s.currency})</div>
  {#if !s.recorded}<p class="small nr">The agreed price is not recorded yet.</p>{/if}
  <div class="scroll"><table class="table st">
    <thead><tr><th>Date</th><th>What</th><th class="num">Amount</th><th class="num">Balance</th></tr></thead>
    <tbody>
      {#if s.recorded}<tr><td class="small">-</td><td><strong>Agreed price</strong></td><td class="num">{m(s.agreed)}</td><td class="num"><strong>{m(s.agreed)}</strong></td></tr>{/if}
      {#each s.lines as l (l.payment.id)}{@const p = l.payment}
        <tr class:wait={l.waiting}>
          <td class="small nowrap">{fmtDate(l.day)}</td>
          <td><span>{p.kind ?? 'Payment'}{p.method ? ` · ${p.method}` : ''}</span><span class="caption mono ref">{p.reference}</span>
            {#if l.waiting}{#if canApprove}<button class="btn btn-accent btn-sm" disabled={busy === p.id} onclick={() => approve(p.id)}>Approve</button>{:else}<Badge status="Pending approval" />{/if}{/if}
            {#if p.clearedOn}<span class="caption ref">Cleared {fmtDate(p.clearedOn)}</span>{:else if canClear && bank(p) && !l.waiting}
              {#if clearing === p.id}<span class="clr"><input class="input" type="date" aria-label="Day it cleared" bind:value={day} max={today} min={l.day} /><button class="btn btn-secondary btn-sm" disabled={busy === p.id} onclick={() => clear(p)}>Save</button></span>
              {:else}<button class="btn btn-ghost btn-sm" onclick={() => { clearing = p.id; day = today; err = ''; }}>Set the day it cleared</button>{/if}
            {:else if bank(p) && !l.waiting}<span class="caption ref">Not cleared</span>{:else if !p.method}<span class="caption ref">Cleared -</span>{/if}</td>
          <td class="num nowrap">-{m(l.amount)}</td>
          <td class="num nowrap">{l.waiting ? '-' : m(l.balance)}</td>
        </tr>
      {/each}
      {#if !s.lines.length}<tr><td class="empty small" colspan="4">No payments yet</td></tr>{/if}
    </tbody>
    <tfoot><tr><td colspan="3"><strong>Balance</strong>{#if s.notCleared} <span class="caption">{m(s.notCleared)} paid but not cleared by the bank</span>{/if}</td><td class="num nowrap"><strong>{s.recorded ? m(s.balance) : '-'}</strong></td></tr></tfoot>
  </table></div>
  {#if err}<p class="error small" role="alert">{err}</p>{/if}
</section>

<section class="sec" aria-label="Cost to bring the goods">
  <div class="overline">Cost to bring the goods to the warehouse (USD)</div>
  {#if trip.shipment.grn}<div class="small">GRN number <strong>{trip.shipment.grn}</strong></div>{/if}
  <div class="scroll"><table class="table st">
    {#if s.items.length}<thead><tr><th>Cost</th><th class="num">Quantity</th><th class="num">Price</th><th class="num">Amount</th></tr></thead>{/if}
    <tbody>
      {#each s.items as x (x.id)}<tr><td>{x.item}{#if x.currency !== 'USD'}<span class="caption ref">{x.currency} {m(x.amount)}</span>{/if}</td><td class="num">{fmtNum(x.qty, Number.isInteger(x.qty) ? 0 : 2)}</td><td class="num">{m(x.unitPrice)}</td><td class="num">{m(x.amountUsd)}</td></tr>{/each}
      {#each s.other as o (o.kind)}<tr><td colspan="3">{o.kind}{#if o.paidUsd} <span class="caption">paid {m(o.paidUsd)}</span>{/if}</td><td class="num">{m(o.amountUsd)}</td></tr>{/each}
      {#if !s.other.length && !s.items.length}<tr><td class="caption" colspan="3">No other trip costs recorded</td><td class="num">-</td></tr>{/if}
      <tr><td colspan="3"><strong>Total costs</strong></td><td class="num"><strong>{m(s.otherUsd)}</strong></td></tr>
      <tr><td colspan="3">Transport, agreed</td><td class="num">{s.recorded ? m(s.agreedUsd) : '-'}</td></tr>
    </tbody>
    <tfoot><tr><td colspan="3"><strong>Total</strong></td><td class="num"><strong>{m(s.totalUsd)}</strong></td></tr></tfoot>
  </table></div>
</section>

<style>
  .scroll { overflow-x: auto; }
  .st :is(th, td) { padding-inline: var(--space-2); }
  .ref { display: block; overflow-wrap: anywhere; }
  .wait { color: var(--text-muted); }
  .clr { display: flex; gap: var(--space-1); align-items: center; }
  .clr .input { width: 140px; }
  .nr { color: var(--warning); }
  .sec { margin-top: var(--space-4); }
</style>
