<script lang="ts">
  import { destinationLabel } from '../../lib/planning';
  import { auth, lookup, reports, type PlanningReport, type ReportFilter } from '@btw/api';
  import { Badge, say } from '@btw/ui';
  import { BarChart, ChartCard, StatTile, compact, usd } from '../charts';
  import { watch, attempt } from '../../lib/load.svelte';
  import ErrorState from '../ErrorState.svelte';
  import { openPrefilledPos } from './draft';
  import { day } from './fmt';
  import DataTable from '../page/DataTable.svelte';
  import type { Column } from '../page/datatable';
  let { filter }: { filter: ReportFilter } = $props();
  let horizon = $state(90);
  let r = $state<PlanningReport | null>(null);
  let busy = $state('');
  const w = watch(async () => { r = await reports.planning({ warehouseId: filter.warehouseId, productId: filter.productId, horizonDays: horizon }); }, () => [filter.warehouseId, filter.productId, horizon]);
  const canPlan = $derived(!!auth.me()?.roles.includes('planner'));
  const tone = { overdue: 'danger', 'this week': 'warning', soon: 'info' } as const;
  async function draft(items: PlanningReport['suggestions'], key: string) {
    busy = key;
    const err = await attempt(async () => { const n = await openPrefilledPos(items.map((s) => ({ supplierId: s.supplierId, productId: s.productId, warehouseId: s.warehouseId, trucks: s.trucks, capacity: Math.round(s.cases / s.trucks), routeIds: s.routeIds })), 'Replenishment (from planning report)'); say(`${n} purchase order${n === 1 ? '' : 's'} prefilled — check the lines and create`); });
    busy = ''; if (err) say(err);
  }
  const risky = $derived((r?.forecasts ?? []).filter((f) => f.daysToStockOut !== null && f.daysToStockOut <= horizon));
  type Lane = PlanningReport['byLane'][number];
  type Forecast = PlanningReport['forecasts'][number];
  const laneCols: Column<Lane>[] = [
    { key: 'supplier', label: 'Supplier', value: (l) => l.supplier },
    { key: 'lane', label: 'Lane', value: (l) => l.lane, class: 'small' },
    { key: 'trucks', label: 'Trucks', align: 'right', value: (l) => l.trucks },
    { key: 'cases', label: 'Cases', align: 'right', value: (l) => compact(l.cases), sortValue: (l) => l.cases },
    { key: 'orderBy', label: 'Order by', value: (l) => day(l.firstOrderBy), sortValue: (l) => l.firstOrderBy },
  ];
  const forecastCols: Column<Forecast>[] = [
    { key: 'brand', label: 'Brand', value: (f) => `${f.brand} ${f.pack}`, cell: brandCell },
    { key: 'warehouse', label: 'Warehouse', value: (f) => destinationLabel(f.warehouseId) },
    { key: 'perDay', label: 'Per day', align: 'right', value: (f) => f.perDay },
    { key: 'd30', label: '30 days', align: 'right', value: (f) => compact(f.next30), sortValue: (f) => f.next30 },
    { key: 'd60', label: '60 days', align: 'right', value: (f) => compact(f.next60), sortValue: (f) => f.next60 },
    { key: 'd90', label: '90 days', align: 'right', value: (f) => compact(f.next90), sortValue: (f) => f.next90 },
    { key: 'stock', label: 'On hand', align: 'right', value: (f) => compact(f.stock), sortValue: (f) => f.stock },
    { key: 'transit', label: 'In transit', align: 'right', value: (f) => (f.inTransit ? compact(f.inTransit) : null), sortValue: (f) => f.inTransit },
    { key: 'out', label: 'Runs out', value: (f) => (f.stockOutDate ? day(f.stockOutDate) : 'Not within 120 days'), sortValue: (f) => f.stockOutDate },
  ];
</script>

{#snippet brandCell(f: Forecast)}{f.brand} <span class="caption">{f.pack}</span>{/snippet}

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<div class="row between" style="margin-bottom:var(--space-3)">
  <p class="caption grow" style="max-width:80ch">{r?.method ?? ''}</p>
  <label class="field" style="min-width:150px"><span>Look ahead</span><select class="select" bind:value={horizon}><option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option></select></label>
</div>
{#if !r}<div class="card"><div class="skeleton" style="height:120px"></div></div>
{:else}
  <div class="tiles">
    <StatTile label="Orders to place" value={String(r.suggestions.length)} hint="{r.suggestions.filter((s) => s.urgency !== 'soon').length} this week or overdue" />
    <StatTile label="Trucks suggested" value={String(r.suggestions.reduce((a, s) => a + s.trucks, 0))} hint="{compact(r.suggestions.reduce((a, s) => a + s.cases, 0))} cases" />
    <StatTile label="Estimated purchase" value={usd(r.suggestions.reduce((a, s) => a + s.estValue, 0))} hint="at current supplier prices" />
    <StatTile label="Stock-outs ahead" value={String(risky.length)} upIsGood={false} hint="within {horizon} days if nothing is ordered" />
  </div>

  <section class="card" style="margin-top:var(--space-4)">
    <header class="row between"><div><h3>Suggested orders</h3><p class="caption">Order by = stock-out date − lane lead time (actual median transit + 4 days to order and load) − 3 days safety.</p></div>
      {#if canPlan && r.suggestions.length}<button class="btn btn-primary" disabled={!!busy} onclick={() => draft(r!.suggestions, 'all')}>{busy === 'all' ? 'Opening…' : 'Order all (prefill purchase orders)'}</button>{/if}</header>
    <ul class="sugg">
      {#each r.suggestions as s, i}
        <li>
          <Badge tone={tone[s.urgency]}>{s.urgency === 'overdue' ? 'Order now' : s.urgency === 'this week' ? 'This week' : 'Soon'}</Badge>
          <div class="grow"><div><b>{s.text}</b></div><div class="caption">{s.lane} · lead time {s.leadTimeDays} days · arrives by {day(s.arriveBy)} · ≈ {usd(s.estValue)}</div></div>
          {#if canPlan}<button class="btn btn-secondary btn-sm" disabled={!!busy} onclick={() => draft([s], String(i))}>{busy === String(i) ? 'Opening…' : 'Order this'}</button>{/if}
        </li>
      {:else}<li class="empty">No orders needed in the next 4 weeks — stock and trucks on the road cover expected demand.</li>{/each}
    </ul>
    {#if !canPlan}<p class="caption">Planners can turn a suggestion into a purchase order with one click.</p>{/if}
  </section>

  <div class="charts-grid">
    <ChartCard title="Days until stock-out" subtitle="if nothing new is ordered (trucks on the road included)" filename="days-to-stockout" rows={() => [['Brand', 'Warehouse', 'Days to stock-out', 'Stock-out date'], ...risky.map((f) => [`${f.brand} ${f.pack}`, destinationLabel(f.warehouseId) ?? f.warehouseId, f.daysToStockOut ?? '', f.stockOutDate ? day(f.stockOutDate) : ''])]}>
      {#if risky.length}<BarChart label="Days until stock-out" horizontal categories={risky.map((f) => `${f.brand} · ${destinationLabel(f.warehouseId)}`)} series={[{ name: 'Days', values: risky.map((f) => f.daysToStockOut ?? 0), slot: 1 }]} format={(n) => `${n} d`} />{:else}<p class="empty">No stock-outs expected in {horizon} days.</p>{/if}
    </ChartCard>
    <ChartCard title="By supplier lane" filename="orders-by-lane" rows={() => [['Supplier', 'Lane', 'Trucks', 'Cases', 'First order by'], ...r!.byLane.map((l) => [l.supplier, l.lane, l.trucks, l.cases, day(l.firstOrderBy)])]}>
      <DataTable plain label="Orders by supplier lane" rows={r.byLane} columns={laneCols} rowKey={(l) => String(r!.byLane.indexOf(l))} emptyTitle="Nothing to order." />
    </ChartCard>
    <ChartCard span={2} title="Demand forecast" subtitle="cases expected to sell, per brand and warehouse" filename="demand-forecast" rows={() => [['Brand', 'Pack', 'Warehouse', 'Per day now', 'Next 30 days', 'Next 60 days', 'Next 90 days', 'On hand', 'In transit', 'Stock-out', 'Lead time (days)'], ...r!.forecasts.map((f) => [f.brand, f.pack, destinationLabel(f.warehouseId) ?? '', f.perDay, f.next30, f.next60, f.next90, f.stock, f.inTransit, f.stockOutDate ? day(f.stockOutDate) : '', f.lane?.leadDays ?? ''])]}>
      <DataTable plain label="Demand forecast" rows={r.forecasts} columns={forecastCols} rowKey={(f) => String(r!.forecasts.indexOf(f))} />
    </ChartCard>
  </div>
{/if}

<style>
  .sugg { list-style: none; margin: var(--space-3) 0 0; padding: 0; }
  .sugg li { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3) 0; border-top: 1px solid var(--border); flex-wrap: wrap; }
</style>
