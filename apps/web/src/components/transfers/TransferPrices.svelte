<script lang="ts">
  // V3-75 (TP-2, TM-1): per product of a transfer, the price at the receiving warehouse. Directors and the truck follow-up
  // officer see how it is built (base at the sending warehouse → transfer costs → landing here → recommended); V3-85: the
  // receiving warehouse manager sees the landing here and the recommended price, and sets the price for their warehouse
  // from loading on: accept it or type another.
  import { lookup, pricing, type TransferView } from '@btw/api';
  import { fmtDate, fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  import Check from '@lucide/svelte/icons/check';
  let { view, onsaved, oncancel, cancelLabel = 'Later' }: { view: TransferView; onsaved?: () => void; oncancel?: () => void; cancelLabel?: string } = $props();

  const usd = (n: number | null | undefined) => (n === null || n === undefined ? '-' : fmtNum(n, 2));
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} ${p.pack}` : id; };
  const where = $derived(lookup.warehouse(view.toWarehouseId)?.name ?? '');
  // svelte-ignore state_referenced_locally
  let prices = $state<Record<string, number | null>>(Object.fromEntries(view.lines.map((l) => [l.productId, l.setHere ? l.price : l.recommended])));
  let err = $state(''); let busy = $state(false);
  const editing = $derived(view.canSetPrice);
  const who = (id?: string | null) => (id ? lookup.user(id)?.name ?? id : '');

  async function save() {
    err = '';
    const todo = view.lines.filter((l) => prices[l.productId] && !(l.setHere && l.price === Number(prices[l.productId])));
    if (view.lines.some((l) => !(Number(prices[l.productId]) > 0))) { err = 'Enter a price above zero for each product.'; return; }
    busy = true;
    err = await attempt(async () => {
      for (const l of todo) await pricing.set({ productId: l.productId, warehouseId: view.toWarehouseId, entityId: view.entityId, price: Number(prices[l.productId]), shipmentId: view.shipmentId, recommended: l.recommended });
    });
    busy = false;
    if (!err) { say(todo.length ? `Prices set at ${where}` : 'Prices kept'); onsaved?.(); }
  }
</script>

<div class="tp">
  <div class="scroll">
    <table class="table pt">
      <thead>
        <tr>
          <th>Product</th><th class="num">Cases</th>
          {#if view.showsBuildUp ?? view.showsLanding}<th class="num">Base</th><th class="num">Transfer costs</th>{/if}{#if view.showsLanding}<th class="num">Landing here</th>{/if}
          <th class="num">{view.targetMargin !== undefined ? `Recommended (${Math.round(view.targetMargin * 100)} %)` : 'Recommended'}</th><th class="num">{editing ? `Price at ${where}` : 'Price in force'}</th>
        </tr>
      </thead>
      <tbody>
        {#each view.lines as l (l.productId)}
          <tr>
            <td><strong>{pname(l.productId)}</strong>{#if l.priceById}<div class="caption">Price set by {who(l.priceById)}{l.priceAt ? `, ${fmtDate(l.priceAt)}` : ''}</div>{/if}</td>
            <td class="num">{fmtNum(l.cases)}</td>
            {#if view.showsBuildUp ?? view.showsLanding}<td class="num">{usd(l.base)}</td><td class="num">+ {usd(l.transferCosts)}</td>{/if}{#if view.showsLanding}<td class="num"><strong>{usd(l.landing)}</strong></td>{/if}
            <td class="num rec">
              {#if editing && l.recommended !== null && prices[l.productId] !== l.recommended}<button type="button" class="btn btn-ghost btn-sm use" onclick={() => (prices[l.productId] = l.recommended)} aria-label="Use the recommended price for {pname(l.productId)}">USD {usd(l.recommended)}</button>
              {:else}<span class="pill">USD {usd(l.recommended)}</span>{/if}
            </td>
            <td class="num">
              {#if editing}<input class="input num price" type="number" min="0.01" step="0.01" aria-label="Price of {pname(l.productId)} at {where}" bind:value={prices[l.productId]} />
              {:else}{l.price === null ? '-' : `USD ${usd(l.price)}`}{#if l.setHere}<Check size={14} aria-label="set for this transfer" />{/if}{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if err}<p class="error small" role="alert">{err}</p>{/if}
  {#if editing}
    <div class="row acts">
      {#if oncancel}<button type="button" class="btn btn-ghost" onclick={oncancel}>{cancelLabel}</button>{/if}
      <button type="button" class="btn btn-primary" disabled={busy} onclick={save}>Save prices</button>
    </div>
  {/if}
</div>

<style>
  .tp { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
  .scroll { overflow-x: auto; }
  .pt { width: 100%; }
  .pt td { vertical-align: middle; }
  .price { width: 112px; margin-left: auto; }
  .pill { display: inline-block; padding: 2px var(--space-2); border-radius: var(--radius-full); background: var(--success-subtle); color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
  .use { color: var(--link); font-variant-numeric: tabular-nums; text-decoration: underline; text-underline-offset: 3px; }
  .rec { white-space: nowrap; }
  .acts { justify-content: flex-end; gap: var(--space-2); }
  .error { color: var(--danger); margin: 0; }
  td :global(svg) { vertical-align: -2px; margin-left: 4px; color: var(--success); }
</style>
