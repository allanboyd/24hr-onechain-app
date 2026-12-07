<script lang="ts">
  // Card around one chart: title, subtitle, period, "View data" (table of the same numbers) and CSV.
  import type { Snippet } from 'svelte';
  import { downloadCsv, type Rows } from './scale';
  import InfoTip from '../page/InfoTip.svelte';
  import Table from '@lucide/svelte/icons/table-2';
  import Download from '@lucide/svelte/icons/download';
  import ChartIcon from '@lucide/svelte/icons/chart-column';
  import DataTable from '../page/DataTable.svelte';
  import type { Column } from '../page/datatable';
  let { title, subtitle = '', period = '', rows, filename, span = 1, children, actions }: {
    title: string; subtitle?: string; period?: string; /** header row first */ rows?: () => Rows; filename?: string;
    /** grid columns to span in .charts-grid (1 or 2) */ span?: 1 | 2; children: Snippet; actions?: Snippet;
  } = $props();
  let table = $state(false);
  const note = $derived([subtitle, period].filter(Boolean));
  const data = $derived(table && rows ? rows() : []);
  const isNum = (v: unknown) => typeof v === 'number';
  // "View data": the same rows as the chart, in the same order, in the one table (numbers right-aligned)
  type DataRow = { i: number; v: (string | number)[] };
  const dataRows = $derived<DataRow[]>(data.slice(1).map((v, i) => ({ i, v })));
  const dataCols = $derived<Column<DataRow>[]>((data[0] ?? []).map((h, c) => ({
    key: String(c), label: String(h), align: dataRows.length && isNum(dataRows[0].v[c]) ? 'right' : undefined, sortable: false,
    value: (r) => { const x = r.v[c]; return isNum(x) ? (x as number).toLocaleString('en-US', { maximumFractionDigits: 2 }) : x === '' ? null : x; },
  })));
</script>
<section class="card chart-card" class:wide={span === 2}>
  <header>
    <div class="title-row">
      <h3>{title}</h3>
      {#if note.length}<InfoTip lines={note} label="About {title}" size={15} />{/if}
    </div>
    <div class="tools">
      {@render actions?.()}
      {#if rows}
        <div class="view-toggle" role="group" aria-label="View mode">
          <button type="button" class="ibtn" aria-pressed={!table} aria-label="Show chart" title="Show chart" onclick={() => (table = false)}><ChartIcon size={16} aria-hidden="true" /></button>
          <button type="button" class="ibtn" aria-pressed={table} aria-label="Show table" title="Show table" onclick={() => (table = true)}><Table size={16} aria-hidden="true" /></button>
        </div>
        <button type="button" class="ibtn" onclick={() => downloadCsv(filename ?? title.toLowerCase().replace(/\W+/g, '-'), rows())} title="Download CSV" aria-label="Download CSV"><Download size={16} aria-hidden="true" /></button>
      {/if}
    </div>
  </header>
  {#if table}
    <DataTable plain label="Data behind {title}" rows={dataRows} columns={dataCols} rowKey={(r) => String(r.i)} maxHeight="340px" emptyTitle="No data" />
  {:else}
    {@render children()}
  {/if}
</section>
<style>
  .chart-card { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; width: 100%; height: auto; align-self: start; padding: var(--space-4) var(--space-5); }
  .chart-card > header { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin: 0; min-height: 32px; }
  .title-row { display: flex; align-items: center; gap: 2px; min-width: 0; flex: 1 1 auto; }
  .chart-card h3 { margin: 0; min-width: 0; font-size: var(--fs-h4); line-height: var(--lh-h4); }
  .tools { display: flex; align-items: center; gap: var(--space-1); flex: none; margin-left: auto; }
  .view-toggle { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--surface-sunken); }
  .ibtn { display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--radius-full); border: 0; background: none; color: var(--text-subtle); cursor: pointer; }
  .ibtn:hover, .view-toggle .ibtn[aria-pressed='true'] { color: var(--text); background: var(--surface-sunken); }
  .wide { grid-column: span 2; }
  @media (max-width: 1100px) { .wide { grid-column: auto; } }
</style>
