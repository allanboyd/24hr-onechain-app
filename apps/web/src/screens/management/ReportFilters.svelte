<script lang="ts" module>
  // Management pages' filter bar (the report's): Combined / one warehouse, and Day · Week · 30 days · Year to date.
  // Kept in the address (?wh= ?p=). Shared by every live Management page (V3-10).
  import { queryFilters } from '../../components/page';
  import { customDates, datesOf } from '../dash/period';
  export const reportFilters = () => queryFilters({ wh: '', p: '30', from: '', to: '' });
  export type ReportF = ReturnType<typeof reportFilters>;
  /** the dashboards API filter for these choices */
  export const apiFilter = (f: ReportF) => ({ ...(f.values.p === 'custom' ? customDates(f.values.from, f.values.to) : datesOf(f.values.p)), warehouseId: f.values.wh || undefined });
  export const CHOICES = [{ key: 'today', label: 'Today' }, { key: '7', label: 'Week' }, { key: '30', label: '30 days' }, { key: 'ytd', label: 'Year to date' }, { key: 'custom', label: 'Custom' }];
</script>

<script lang="ts">
  import { ref } from '@btw/api';
  import { destinationLabel } from '../../lib/planning';
  let { f, periods = CHOICES }: { f: ReportF; periods?: { key: string; label: string }[] } = $props();
  const warehouses = $derived(ref().warehouses);
</script>

<!-- V3-42: drop-down lists on an even grid, the same as the filter bar on Home -->
<div class="ctl card" role="group" aria-label="Report filters">
  <label>Warehouse
    <select class="select" value={f.values.wh} onchange={(e) => f.set('wh', e.currentTarget.value)}><option value="">All warehouses</option>{#each warehouses as x (x.id)}<option value={x.id}>{destinationLabel(x.id)}</option>{/each}</select>
  </label>
  <label>Period
    <select class="select" value={f.values.p} onchange={(e) => f.set('p', e.currentTarget.value)}>{#each periods as c (c.key)}<option value={c.key}>{c.key === 'custom' ? 'Custom dates' : c.label}</option>{/each}</select>
  </label>
  {#if f.values.p === 'custom'}
    <label>From <input class="select" type="date" value={f.values.from} max={f.values.to || undefined} onchange={(e) => f.set('from', e.currentTarget.value)} /></label>
    <label>To <input class="select" type="date" value={f.values.to} min={f.values.from || undefined} onchange={(e) => f.set('to', e.currentTarget.value)} /></label>
  {/if}
</div>

<style>
  input[type='date'].select { background-image: none; padding-right: 8px; }
  .ctl { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px 14px; align-items: end; padding: var(--space-3) var(--space-4); position: sticky; top: 68px; z-index: 5; }
  .ctl label { display: flex; flex-direction: column; justify-content: space-between; gap: 2px; min-width: 0; height: 48px; font-size: 11px; font-weight: 600; color: var(--text-muted); line-height: 1.2; }
  .ctl .select { width: 100%; min-width: 0; height: 32px; }
  @media (max-width: 900px) { .ctl { top: 60px; } }
</style>
