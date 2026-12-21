<script lang="ts">
  // V3-85: the new prices of a goods transfer at the receiving warehouse, set when it was raised and put in force when it is
  // received. Next to them, for information only: the landing at the sending warehouse and at the receiving one (estimated
  // from past trips on that route until the trip costs are entered, then the real one) and the difference, orange when the
  // price is under the landing. Directors, the truck follow-up officer and the managers of either warehouse see the landing;
  // the people who raise it may change the prices until it is loaded.
  import { lookup, reexports, type ReexportOrder, type TransferEstimate, type TransferView, type User } from '@btw/api';
  import { canRaiseReexport, transferFigures } from '@btw/api/money';
  import { fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  import Check from '@lucide/svelte/icons/check';
  let { order, view, user, onsaved }: { order: ReexportOrder; view: TransferView | null; user: User; onsaved?: () => void } = $props();

  const usd = (n: number | null | undefined) => (n === null || n === undefined ? '-' : fmtNum(n, 2));
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} ${p.pack}` : id; };
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const figures = $derived(transferFigures(user, order.fromWarehouseId, order.toWarehouseId) === 'full');
  const actual = $derived(!!view?.costsEntered);
  const editing = $derived(order.status === 'Open' && canRaiseReexport(user, order.fromWarehouseId));
  let est = $state<TransferEstimate | null>(null);
  $effect(() => {
    if (!figures || actual) return;
    reexports.estimate({ from: order.fromWarehouseId, to: order.toWarehouseId, entityId: order.entityId, productIds: order.lines.map((l) => l.productId) }).then((x) => (est = x)).catch(() => (est = null));
  });
  // svelte-ignore state_referenced_locally
  let prices = $state<Record<string, number | null>>(Object.fromEntries(order.lines.map((l) => [l.productId, l.price ?? null])));
  let err = $state(''); let busy = $state(false);
  const rows = $derived(order.lines.map((l) => {
    const v = view?.lines.find((x) => x.productId === l.productId), e = est?.lines.find((x) => x.productId === l.productId);
    const base = v?.base ?? e?.base ?? null, landing = actual ? v?.landing ?? null : e?.estLanding ?? null;
    const price = editing ? Number(prices[l.productId]) || null : l.price ?? null;
    return { productId: l.productId, cases: l.loadedQty ?? l.qty, base, landing, price, diff: price !== null && landing !== null ? Math.round((price - landing) * 100) / 100 : null, by: l.priceById ? lookup.user(l.priceById)?.name ?? null : null };
  }));
  const changed = $derived(order.lines.some((l) => Number(prices[l.productId]) !== (l.price ?? null)));
  async function save() {
    err = '';
    if (order.lines.some((l) => !(Number(prices[l.productId]) > 0))) { err = 'Enter a price above zero for each product.'; return; }
    busy = true;
    err = await attempt(() => reexports.prices(order.id, { prices: Object.fromEntries(order.lines.map((l) => [l.productId, Number(prices[l.productId])])) }));
    busy = false;
    if (!err) { say(`Prices at ${whName(order.toWarehouseId)} saved. They apply when the goods are received`); onsaved?.(); }
  }
</script>

<div class="tp">
  <div class="scroll">
    <table class="table pt">
      <thead>
        <tr>
          <th>Product</th><th class="num">Cases</th>
          {#if figures}<th class="num">Landing at {whName(order.fromWarehouseId)}</th><th class="num">{actual ? 'Landing here' : 'Landing here, estimated'}</th>{/if}
          <th class="num">New price</th>
          {#if figures}<th class="num">Difference</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r.productId)}
          <tr>
            <td><strong>{pname(r.productId)}</strong>{#if r.by}<div class="caption">Set by {r.by}</div>{/if}</td>
            <td class="num">{fmtNum(r.cases)}</td>
            {#if figures}<td class="num">{usd(r.base)}</td><td class="num">{usd(r.landing)}</td>{/if}
            <td class="num">
              {#if editing}<input class="input num price" type="number" min="0.01" step="0.01" aria-label="New price of {pname(r.productId)} at {whName(order.toWarehouseId)}" bind:value={prices[r.productId]} />
              {:else}{r.price === null ? '-' : `USD ${usd(r.price)}`}{#if order.status === 'Delivered' && r.price !== null}<Check size={14} aria-label="in force" />{/if}{/if}
            </td>
            {#if figures}<td class="num" class:under={r.diff !== null && r.diff < 0}>{r.diff === null ? '-' : `${r.diff > 0 ? '+' : ''}${usd(r.diff)}`}</td>{/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if err}<p class="error small" role="alert">{err}</p>{/if}
  {#if editing}<div class="row acts"><button type="button" class="btn btn-primary" disabled={busy || !changed} onclick={save}>Save prices</button></div>{/if}
</div>

<style>
  .tp { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
  .scroll { overflow-x: auto; }
  .pt { width: 100%; }
  .pt td { vertical-align: middle; }
  .price { width: 112px; margin-left: auto; }
  .under { color: var(--warning-text, var(--warning)); font-weight: 600; }
  .acts { justify-content: flex-end; }
  .error { color: var(--danger); margin: 0; }
  td :global(svg) { vertical-align: -2px; margin-left: 4px; color: var(--success); }
</style>
