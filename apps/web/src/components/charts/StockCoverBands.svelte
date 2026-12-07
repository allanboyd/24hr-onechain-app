<script lang="ts" module>
  import type { Status } from './status';
  export interface CoverBand { label: string; /** inclusive upper bound in days (omit for the last, open band) */ max?: number; status: Status; note?: string }
  /** The client's sample bands: ≤ 7, 8–14, 15–21, 22–28, 29–60, > 60 days. */
  export const DEFAULT_BANDS: CoverBand[] = [
    { label: '≤ 7 days', max: 7, status: 'bad', note: 'Stock-out risk' },
    { label: '8–14 days', max: 14, status: 'warn', note: 'Low' },
    { label: '15–21 days', max: 21, status: 'good', note: 'Healthy' },
    { label: '22–28 days', max: 28, status: 'good', note: 'Healthy' },
    { label: '29–60 days', max: 60, status: 'warn', note: 'Slow' },
    { label: '> 60 days', status: 'bad', note: 'Overstock' },
  ];
  export function bandCounts(days: (number | null)[], bands: CoverBand[] = DEFAULT_BANDS) {
    const known = days.filter((d): d is number => d != null);
    const counts = bands.map(() => 0);
    for (const d of known) { const i = bands.findIndex((b) => b.max == null || d <= b.max); counts[i === -1 ? bands.length - 1 : i]++; }
    return { counts, total: known.length, missing: days.length - known.length };
  }
</script>
<script lang="ts">
  // Distribution of products by days of stock cover: band · products · % · bar, coloured and labelled by state. HTML (no Plotly).
  import { STATUS } from './status';
  import DataTable from '../page/DataTable.svelte';
  import type { Column } from '../page/datatable';
  let { days, bands = DEFAULT_BANDS, itemLabel = 'Products', onselect, selected = null }: {
    days: (number | null)[]; bands?: CoverBand[]; itemLabel?: string; onselect?: (band: CoverBand | null) => void; selected?: string | null;
  } = $props();
  const c = $derived(bandCounts(days, bands));
  type Row = { b: CoverBand; i: number };
  const rows = $derived<Row[]>(bands.map((b, i) => ({ b, i })));
  const share = (r: Row) => (c.total ? c.counts[r.i] / c.total : 0);
  // bands stay in their order (no sorting); the total row counts the products with a cover figure
  const columns = $derived<Column<Row>[]>([
    { key: 'band', label: 'Days of cover', value: (r) => r.b.label, cell: bandCell, sortable: false },
    { key: 'n', label: itemLabel, align: 'right', value: (r) => c.counts[r.i], sortable: false, total: () => c.total },
    { key: 'pct', label: '%', align: 'right', value: (r) => `${(share(r) * 100).toFixed(1)}%`, sortable: false, total: () => (c.total ? '100.0%' : '-') },
    { key: 'bar', label: '', cell: barCell, sortable: false, width: '42%', total: () => '' },
  ]);
</script>

{#snippet bandCell(r: Row)}{@const m = STATUS[r.b.status]}
  {#if onselect}<button class="band" aria-pressed={selected === r.b.label} onclick={() => onselect(selected === r.b.label ? null : r.b)}><m.icon size={14} aria-hidden="true" style="color:{m.ink}" />{r.b.label}</button>
  {:else}<span class="band"><m.icon size={14} aria-hidden="true" style="color:{m.ink}" />{r.b.label}</span>{/if}
  {#if r.b.note}<span class="caption"> · {r.b.note}</span>{/if}{/snippet}
{#snippet barCell(r: Row)}<div class="track"><div class="fill" style:width="{share(r) * 100}%" style:background={STATUS[r.b.status].fill}></div></div>{/snippet}
<div class="bands">
  <DataTable plain label="{itemLabel} by days of stock cover" rows={rows} {columns} rowKey={(r) => r.b.label} selected={(r) => selected === r.b.label}
    onrowclick={onselect ? (r) => onselect(selected === r.b.label ? null : r.b) : undefined} />
  {#if c.missing}<p class="caption missing">{c.missing} {itemLabel.toLowerCase()} have no sales history yet, not counted (no data, not zero).</p>{/if}
</div>
<style>
  .bands :global(td) { height: 36px; }
  .missing { margin: var(--space-2) 0 0; font-weight: 600; }
  .band { display: inline-flex; align-items: center; gap: 6px; background: none; border: 0; padding: 0; font: inherit; color: inherit; }
  button.band { cursor: pointer; color: var(--link); }
  .track { height: 10px; border-radius: 5px; background: var(--surface-sunken); }
  .fill { height: 100%; border-radius: 5px; min-width: 2px; }
</style>
