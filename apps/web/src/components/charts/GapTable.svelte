<script lang="ts">
  // Reconciliation table beneath <GroupedBars>: each series per item, then the absolute and % gap between consecutive series, with status chips.
  import StatusBadge from './StatusBadge.svelte';
  import { gapOf, gapText } from './gap';
  import { createRawSnippet } from 'svelte';
  import DataTable from '../page/DataTable.svelte';
  import type { Column } from '../page/datatable';
  let { categories, series, format = (n: number) => n.toLocaleString('en-US'), tolerance = 0.005, itemLabel = 'Item', unit = '', onselect }: {
    categories: string[]; series: { name: string; values: (number | null)[] }[]; format?: (n: number) => string;
    tolerance?: number; itemLabel?: string; unit?: string; onselect?: (category: string) => void;
  } = $props();
  const steps = $derived(series.slice(1).map((s, i) => ({ from: series[i], to: s })));
  const worst = (i: number) => {
    const gs = steps.map((st) => gapOf(st.from.values[i], st.to.values[i], tolerance).status);
    return gs.includes('bad') ? 'bad' : gs.includes('warn') ? 'warn' : gs.every((g) => g === 'none') ? 'none' : 'good';
  };
  const word = { good: 'Matches', warn: 'Check', bad: 'Gap', none: 'No data' } as const;
  // one row per item; its series values, the gap between each pair of consecutive series, and the worst status
  type Item = { c: string; i: number };
  const items = $derived<Item[]>(categories.map((c, i) => ({ c, i })));
  const columns = $derived<Column<Item>[]>([
    { key: 'item', label: itemLabel, value: (r) => r.c, cell: itemCell, sortable: false },
    ...series.map((s, k): Column<Item> => ({ key: `s${k}`, label: s.name, align: 'right', sortable: false, value: (r) => (s.values[r.i] == null ? null : format(s.values[r.i]!)) })),
    ...steps.map((st, k): Column<Item> => ({ key: `g${k}`, label: `${st.to.name} vs ${st.from.name.toLowerCase()}`, align: 'right', sortable: false, value: (r) => gapText(gap(k, r), format), cell: gapCells[k] })),
    { key: 'status', label: 'Status', value: (r) => word[worst(r.i)], cell: statusCell, sortable: false },
  ]);
  const gap = (k: number, r: Item) => gapOf(steps[k].from.values[r.i], steps[k].to.values[r.i], tolerance);
  const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  // one cell snippet per gap column: the gap text, red or amber when it is off
  const gapCells = $derived(steps.map((_, k) => createRawSnippet<[Item]>((r) => ({ render: () => { const g = gap(k, r()); return `<span class="g-${g.status}">${esc(gapText(g, format))}</span>`; } }))));
</script>

{#snippet itemCell(r: Item)}{#if onselect}<button class="linkish" onclick={() => onselect(r.c)}>{r.c}</button>{:else}{r.c}{/if}{/snippet}
{#snippet statusCell(r: Item)}{@const st = worst(r.i)}<StatusBadge status={st} label={word[st]} />{/snippet}
<div class="gap-table">
  <DataTable plain label="Gaps between {series.map((s) => s.name.toLowerCase()).join(', ')}{unit ? ` in ${unit}` : ''}" rows={items} {columns} rowKey={(r) => String(r.i)} emptyTitle="No data yet" />
</div>
<style>
  .gap-table { margin-top: var(--space-2); }
  .gap-table :global(td) { height: 38px; }
  .gap-table :global(.g-bad) { color: var(--danger); font-weight: 600; } .gap-table :global(.g-warn) { color: var(--warning); font-weight: 600; }
  .linkish { background: none; border: 0; padding: 0; font: inherit; color: var(--link); cursor: pointer; text-align: left; }
</style>
