<script lang="ts">
  // V3-46 (RC-3): the warehouse Home warns when products are low (metrics.stockLevel: under 14 days of sales, or sold
  // out), the same rule and days as the stock list and the web Home. Tap opens the stock list. Lazy chunk.
  import { lookup, warehouse, type User, type WarehouseStockRow } from '@btw/api';
  import { lowLabel, stockLevel } from '@btw/api/metrics';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  let { user, rev = 0, onopen }: { user: User; rev?: number; onopen: () => void } = $props();
  let rows = $state<WarehouseStockRow[]>([]);
  $effect(() => {
    void rev;
    if (!user.features?.includes('warehouse-stock' as never)) return;
    warehouse.stock({ from: new Date(Date.now() - 30 * 864e5).toISOString() }).then((r) => (rows = r)).catch(() => (rows = []));
  });
  const low = $derived(rows.map((r) => ({ r, l: stockLevel(r.held, r.sold) })).filter((x) => x.l.low).sort((a, b) => (a.l.cover ?? -1) - (b.l.cover ?? -1)));
  const name = (pid: string) => { const p = lookup.product(pid); return p ? `${p.brand} ${p.pack}` : pid; };
</script>

{#if low.length}
  <button class="low" onclick={onopen} aria-label="Low stock, open the stock list">
    <TriangleAlert size={20} aria-hidden="true" />
    <span class="grow"><strong>Low stock: {low.length} {low.length === 1 ? 'product' : 'products'}</strong>
      <span class="sub">{low.slice(0, 3).map((x) => `${name(x.r.productId)} ${lowLabel(x.l)}`).join(' · ')}{low.length > 3 ? ` · ${low.length - 3} more` : ''}</span></span>
    <ChevronRight size={18} aria-hidden="true" />
  </button>
{/if}

<style>
  .low { display: flex; align-items: center; gap: var(--space-2); width: 100%; margin: 0 0 var(--space-3); padding: var(--space-3); border: 0; border-radius: var(--radius-lg); background: var(--warning-subtle); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
  .low > :global(svg:first-child) { color: var(--warning); flex: none; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .grow strong { color: var(--warning); }
  .sub { font-size: var(--fs-small); color: var(--text-muted); }
</style>
