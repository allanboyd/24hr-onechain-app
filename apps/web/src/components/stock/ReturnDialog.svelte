<script lang="ts">
  // V3-87: goods a client brings back. From a sale (Sales list) or from the stock card (pick one of the warehouse's
  // recent sales). Cases per line up to what is still sold; the value comes off the client's balance, and money paid above
  // the new total is given back in cash. Saves with sales.returnGoods; the screens reload through onChange.
  import { lookup, sales, type Sale } from '@btw/api';
  import { amount } from '@btw/api';
  import { fmtDate, fmtMoney, fmtNum, say } from '@btw/ui';
  import { DetailDrawer } from '../page';

  let { open = $bindable(false), sale = null, warehouseId = '' }: {
    open?: boolean;
    /** the sale to return from; null = pick one of the warehouse's sales */ sale?: Sale | null;
    warehouseId?: string;
  } = $props();

  let list = $state<Sale[] | null>(null);
  let picked = $state<Sale | null>(null);
  let qty = $state<Record<string, number | null>>({});
  let date = $state('');
  let note = $state('');
  let err = $state('');
  let busy = $state(false);
  const today = () => new Date().toISOString().slice(0, 10);
  const name = (pid: string) => [lookup.product(pid)?.brand ?? pid, lookup.product(pid)?.pack].filter(Boolean).join(' · ');
  const left = (s: Sale) => s.lines.reduce((a, l) => a + l.qty, 0);
  const totalOf = (s: Sale) => s.lines.reduce((a, l) => a + amount(l.qty, l.price), 0);

  let was = false;
  $effect(() => {
    if (open && !was) {
      picked = sale; qty = {}; date = today(); note = ''; err = ''; list = null;
      if (!sale && warehouseId) sales.list(warehouseId).then((xs) => { list = xs.filter((s) => !s.counterpartyEntityId && left(s) > 0).slice(0, 60); }).catch(() => { list = []; });
    }
    was = open;
  });
  function pick(id: string) { picked = list?.find((s) => s.id === id) ?? null; qty = {}; err = ''; }
  const back = $derived(picked ? picked.lines.map((l, i) => ({ l, i, n: Math.max(0, Math.floor(qty[i] ?? 0)) })).filter((x) => x.n > 0) : []);
  const value = $derived(back.reduce((a, x) => a + amount(x.n, x.l.price), 0));
  const refund = $derived(picked ? Math.max(0, Math.round((picked.paid - (totalOf(picked) - value)) * 100) / 100) : 0);

  async function save() {
    if (!picked) { err = 'Pick the sale'; return; }
    if (!back.length) { err = 'Enter the cases returned'; return; }
    const over = back.find((x) => x.n > x.l.qty); if (over) { err = `Only ${over.l.qty} cases of ${lookup.product(over.l.productId)?.brand} are left on this sale`; return; }
    busy = true; err = '';
    try {
      const at = date && date !== today() ? `${date}T12:00:00.000Z` : undefined;
      const r = await sales.returnGoods(picked.id, { lines: back.map((x) => ({ productId: x.l.productId, qty: x.n })), at, note: note.trim() || undefined });
      say(`${r.ret.ref}: ${fmtNum(back.reduce((a, x) => a + x.n, 0))} cases back in stock${r.ret.refund ? `, ${fmtMoney(r.ret.refund, r.ret.currency)} paid back` : ''}`);
      open = false;
    } catch (e) { err = (e as Error).message; }
    busy = false;
  }
</script>

<DetailDrawer bind:open title="Return goods" subtitle={picked ? `${picked.ref} · ${picked.customer}` : 'Pick the sale'} width={520}>
  <section class="form" aria-label="Return goods">
    {#if !sale}
      <label class="field"><span>Sale</span>
        <select class="select" value={picked?.id ?? ''} onchange={(e) => pick(e.currentTarget.value)} disabled={!list}>
          <option value="">{list ? (list.length ? 'Choose…' : 'No sales to return from') : 'Loading…'}</option>
          {#each list ?? [] as s (s.id)}<option value={s.id}>{s.ref} · {s.customer} · {fmtDate(s.at)} · {fmtNum(left(s))} cases</option>{/each}
        </select></label>
    {/if}
    {#if picked}
      <p class="small meta">{picked.kind} · {fmtDate(picked.at)} · {fmtMoney(totalOf(picked), picked.currency)} · paid {fmtMoney(picked.paid, picked.currency)}</p>
      <ul class="lines">
        {#each picked.lines as l, i (i)}
          <li>
            <span class="grow"><strong>{name(l.productId)}</strong><span class="caption block">{fmtNum(l.qty)} sold at {fmtMoney(l.price, picked.currency)}{l.returned ? ` · ${fmtNum(l.returned)} returned before` : ''}</span></span>
            <label class="q"><span class="sr-only">Cases returned of {name(l.productId)}</span><input class="input num" type="number" min="0" max={l.qty} step="1" bind:value={qty[i]} disabled={l.qty <= 0} placeholder="0" /></label>
          </li>
        {/each}
      </ul>
      <div class="form-grid">
        <label class="field"><span>Date</span><input class="input" type="date" bind:value={date} min={picked.at.slice(0, 10)} max={today()} /></label>
        <label class="field"><span>Note (optional)</span><input class="input" bind:value={note} maxlength="300" /></label>
      </div>
      {#if back.length}
        <p class="small">Off the client's balance: <strong>{fmtMoney(value, picked.currency)}</strong>{#if refund > 0} · paid back in cash: <strong>{fmtMoney(refund, picked.currency)}</strong>{/if}</p>
      {/if}
    {/if}
    {#if err}<p class="error small" role="alert">{err}</p>{/if}
  </section>
  {#snippet footer()}
    <button class="btn btn-ghost" onclick={() => (open = false)}>Cancel</button>
    <button class="btn btn-primary" disabled={busy || !picked || !back.length} onclick={save}>Record return</button>
  {/snippet}
</DetailDrawer>

<style>
  .form { display: grid; gap: var(--space-3); }
  .meta { margin: 0; color: var(--text-muted); }
  .lines { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
  .lines li { display: flex; gap: var(--space-3); align-items: center; border-bottom: 1px solid var(--border); padding-bottom: var(--space-2); }
  .grow { flex: 1; min-width: 0; }
  .block { display: block; }
  .q input { width: 88px; }
  .form-grid { display: grid; grid-template-columns: 1fr 2fr; gap: var(--space-3); }
  .error { color: var(--danger); margin: 0; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  @media (max-width: 520px) { .form-grid { grid-template-columns: 1fr; } }
</style>
