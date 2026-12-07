<script lang="ts">
  import { destinationLabel } from '../../lib/planning';
  import { lookup, reports, type InventoryReport, type ReportFilter } from '@btw/api';
  import { Badge } from '@btw/ui';
  import { BarChart, ChartCard, StatTile, compact, usd } from '../charts';
  import { drill } from '../../lib/tab';
  import { watch } from '../../lib/load.svelte';
  import ErrorState from '../ErrorState.svelte';
  import DataTable from '../page/DataTable.svelte';
  import type { Column } from '../page/datatable';
  let { filter }: { filter: ReportFilter } = $props();
  let r = $state<InventoryReport | null>(null);
  const w = watch(async () => { r = await reports.inventory({ warehouseId: filter.warehouseId, productId: filter.productId }); }, () => [filter.warehouseId, filter.productId]);
  const RISK: Record<string, { label: string; tone: 'danger' | 'warning' | 'info' | 'success' | 'neutral'; level: string }> = {
    out: { label: 'Out of stock', tone: 'danger', level: 'Out of stock' }, 'stock-out risk': { label: 'Stock-out risk', tone: 'danger', level: 'Low' }, low: { label: 'Low', tone: 'warning', level: 'Low' },
    ok: { label: 'OK', tone: 'success', level: '' }, overstock: { label: 'Overstock', tone: 'info', level: 'Overstock' }, dead: { label: 'Not selling', tone: 'neutral', level: '' },
  };
  const wname = (id: string) => destinationLabel(id) ?? id;
  type Line = InventoryReport['rows'][number];
  const lineCols: Column<Line>[] = [
    { key: 'brand', label: 'Brand', value: (x) => `${x.brand} ${x.pack}`, cell: brandCell },
    { key: 'warehouse', label: 'Warehouse', value: (x) => wname(x.warehouseId) },
    { key: 'cases', label: 'Cases', align: 'right', value: (x) => compact(x.closing), sortValue: (x) => x.closing },
    { key: 'transit', label: 'In transit', align: 'right', value: (x) => (x.inTransit ? compact(x.inTransit) : null), sortValue: (x) => x.inTransit },
    { key: 'value', label: 'Value', align: 'right', value: (x) => usd(x.value), sortValue: (x) => x.value },
    { key: 'perDay', label: 'Per day', align: 'right', value: (x) => x.perDay },
    { key: 'cover', label: 'Cover', align: 'right', value: (x) => (x.coverDays === null ? null : `${x.coverDays} d`), sortValue: (x) => x.coverDays },
    { key: 'age', label: 'Oldest', align: 'right', value: (x) => `${x.ageDays} d`, sortValue: (x) => x.ageDays },
    { key: 'status', label: 'Status', value: (x) => RISK[x.risk].label, cell: riskCell },
  ];
</script>

{#snippet brandCell(x: Line)}{x.brand} <span class="caption">{x.pack}</span>{/snippet}
{#snippet riskCell(x: Line)}<Badge tone={RISK[x.risk].tone}>{RISK[x.risk].label}</Badge>{/snippet}

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if !r}<div class="tiles">{#each Array(4) as _}<div class="card"><div class="skeleton" style="height:56px"></div></div>{/each}</div>
{:else}
  <div class="tiles">
    <StatTile label="Stock value" value={usd(r.totalValue)} hint="{compact(r.totalCases)} cases at landing cost" onclick={() => drill('/stock', {})} />
    <StatTile label="In transit" value={usd(r.inTransitValue)} hint="{compact(r.inTransitCases)} cases on the road" onclick={() => drill('/shipments', { show: 'road' })} />
    <StatTile label="Stock-out risk" value={String(r.riskCounts['stock-out risk'] + r.riskCounts.out + r.riskCounts.low)} upIsGood={false} hint="under 14 days of cover" onclick={() => drill('/stock', { level: 'Low' })} />
    <StatTile label="Overstock or not selling" value={String(r.riskCounts.overstock + r.riskCounts.dead)} upIsGood={false} hint="over 60 days of cover, or no sale in 30 days" onclick={() => drill('/stock', { level: 'Overstock' })} />
  </div>
  <div class="charts-grid">
    <ChartCard title="Stock value by warehouse" subtitle="click to open the stock list" filename="stock-by-warehouse" rows={() => [['Warehouse', 'Cases', 'Value (USD)', 'Days of cover', 'Items needing attention'], ...r!.byWarehouse.map((x) => [x.name, x.cases, x.value, x.coverDays ?? '', x.risks])]}>
      <BarChart label="Stock value by warehouse" horizontal categories={r.byWarehouse.map((x) => x.name)} series={[{ name: 'Value', values: r.byWarehouse.map((x) => x.value) }]} format={usd} onselect={(c) => drill('/stock', { wh: r!.byWarehouse.find((x) => x.name === c)?.warehouseId })} />
    </ChartCard>
    <ChartCard title="Stock age" subtitle="how long the cases on hand have been in the warehouse (first in, first out)" filename="stock-ageing" rows={() => [['Age', 'Cases', 'Value (USD)'], ...r!.ageing.map((a) => [a.label, a.cases, a.value])]}>
      <BarChart label="Stock by age" categories={r.ageing.map((a) => a.label)} series={[{ name: 'Value', values: r.ageing.map((a) => a.value), slot: 3 }]} format={usd} />
    </ChartCard>
    <ChartCard span={2} title="Stock by brand and warehouse" filename="stock-lines" rows={() => [['Brand', 'Pack', 'Warehouse', 'Cases', 'In transit', 'Value (USD)', 'Per day', 'Days of cover', 'Oldest (days)', 'Status'], ...r!.rows.map((x) => [x.brand, x.pack, wname(x.warehouseId), x.closing, x.inTransit, x.value, x.perDay, x.coverDays ?? '', x.ageDays, RISK[x.risk].label])]}>
      <DataTable plain label="Stock by brand and warehouse" rows={r.rows} columns={lineCols} rowKey={(x) => String(r!.rows.indexOf(x))}
        onrowclick={(x) => drill('/stock', { wh: x.warehouseId, q: lookup.product(x.productId)?.sku })} />
    </ChartCard>
  </div>
{/if}
