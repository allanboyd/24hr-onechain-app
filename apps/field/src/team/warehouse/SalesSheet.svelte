<script lang="ts">
  // V3-24: a warehouse manager's sales on the phone: what was sold, who still owes, a new sale (the directors' price) and
  // money received. Opened from the receiver home; its own chunk.
  import { sales, type Sale, type User } from '@btw/api';
  import { Badge } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Sheet from '../../components/Sheet.svelte';
  import CompanyDot from '../../components/CompanyDot.svelte';
  import NewSale from '../components/NewSale.svelte';
  import RecordPayment from '../components/RecordPayment.svelte';
  import { dayLabel, num, usd } from '../fmt';
  import { warehouseLabel } from '../../lib';
  let { user, onclose }: { user: User; onclose: () => void } = $props();
  let list = $state<Sale[] | null>(null), error = $state('');
  let creating = $state(false), paying = $state<Sale | null>(null);
  const load = () => sales.list().then((x) => { list = x; error = ''; }, (e) => { list = []; error = (e as Error).message; });
  load();
  const total = (s: Sale) => s.lines.reduce((a, l) => a + l.qty * l.price, 0);
  const owes = (s: Sale) => s.status !== 'Paid' && total(s) - s.paid > 0.005;
  const today = new Date().toISOString().slice(0, 10);
  const soldToday = $derived((list ?? []).filter((s) => s.at.slice(0, 10) === today).reduce((a, s) => a + total(s), 0));
  const owed = $derived((list ?? []).reduce((a, s) => a + Math.max(0, total(s) - s.paid), 0));
</script>

{#if creating}<NewSale {user} own onclose={() => (creating = false)} ondone={() => { creating = false; load(); }} />
{:else if paying}<RecordPayment sale={paying} onclose={() => (paying = null)} ondone={() => { paying = null; load(); }} />
{:else}
<Sheet modal title="Sales" {onclose}>
  <div class="sum"><span>Sold today <strong>{usd(soldToday)}</strong></span><span>Owed <strong>{usd(owed)}</strong></span></div>
  <button class="btn btn-accent btn-lg btn-block" onclick={() => (creating = true)}><Plus size={20} />New sale</button>
  {#if error}<p class="error-box" role="alert">{error}</p>{/if}
  {#if !list}<div class="skeleton" style="height:120px"></div>{/if}
  <ul>
    {#each (list ?? []).slice(0, 60) as s (s.id)}
      <li><CompanyDot entityId={s.entityId} />
        <span class="grow"><strong>{s.customer}</strong><span class="caption">{s.ref} · {dayLabel(s.at)} · {warehouseLabel(s.warehouseId)} · {num(s.lines.reduce((a, l) => a + l.qty, 0))} cases</span>{#if owes(s)}<span class="caption">owes {usd(total(s) - s.paid)}</span>{/if}</span>
        <span class="end"><strong>{usd(total(s))}</strong>{#if owes(s)}<button class="btn btn-secondary" onclick={() => (paying = s)} aria-label="Record payment for {s.ref}">Payment</button>{:else}<Badge status={s.status} />{/if}</span></li>
    {:else}{#if list && !error}<li class="caption">No sales yet.</li>{/if}{/each}
  </ul>
</Sheet>
{/if}

<style>
  .sum { display: flex; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3); }
  ul { list-style: none; margin: var(--space-3) 0 0; padding: 0; }
  li { display: flex; align-items: center; gap: var(--space-2); min-height: 60px; border-bottom: 1px solid var(--border); padding: 8px 0; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .end { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
</style>
