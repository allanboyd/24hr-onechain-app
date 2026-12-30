<script lang="ts">
  // V3-89: Reports & analytics · Loader (the client's loader report file): cases loaded against the orders, by month,
  // loading point and truck; trucks loaded and loads on the road. A loader sees their own loading points; no prices.
  import { dashboards, type DashResult } from '@btw/api';
  import type { RoleLoader } from '@btw/api/dashboards';
  import { fmtDate, fmtNum } from '@btw/ui';
  import { ChartCard, StatTile, monthLabel } from '../../charts';
  import GroupedBars from '../../charts/GroupedBars.svelte';
  import BarChart from '../../charts/BarChart.svelte';
  import ErrorState from '../../ErrorState.svelte';
  import { DataTable, type Column } from '../../page';
  import { watch } from '../../../lib/load.svelte';
  import { num, share } from './fmt';
  import { RANGES, rangeOf, type RangeKey } from './range';
  import FilterBar from './FilterBar.svelte';
  import './role.css';

  let range = $state<RangeKey>('180');
  let res = $state<DashResult | null>(null);
  const w = watch(async () => { res = (await dashboards.get(['role-loader'], rangeOf(range))).results['role-loader'] ?? null; }, () => [range]);
  const d = $derived(res?.data as RoleLoader | undefined);
  let by = $state<'point' | 'truck'>('point');
  const groups = $derived(d ? (by === 'point' ? d.byPoint.map((x) => ({ label: x.label, loaded: x.loaded, loadings: x.loadings })) : d.byTruck.map((x) => ({ label: x.label, loaded: x.loaded, loadings: x.loadings }))) : []);

  type Row = RoleLoader['trucks'][number];
  const truckCols: Column<Row>[] = [
    { key: 'at', label: 'Loaded', sortValue: (r) => r.at, value: (r) => fmtDate(r.at), class: 'nowrap' },
    { key: 'po', label: 'PO', value: (r) => r.poRef },
    { key: 'point', label: 'Loading point', value: (r) => r.point, filter: 'select' },
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'driver', label: 'Driver', value: (r) => r.driver || '-' },
    { key: 'ordered', label: 'Ordered', align: 'right', sortValue: (r) => r.ordered, value: (r) => num(r.ordered), total: (l) => num(l.reduce((a, r) => a + r.ordered, 0)) },
    { key: 'loaded', label: 'Loaded', align: 'right', sortValue: (r) => r.loaded, value: (r) => num(r.loaded), total: (l) => num(l.reduce((a, r) => a + r.loaded, 0)) },
    { key: 'short', label: 'Short', align: 'right', sortValue: (r) => r.short, value: (r) => (r.short ? num(r.short) : '-'), total: (l) => num(l.reduce((a, r) => a + r.short, 0)) },
  ];
  type Road = RoleLoader['onRoad'][number];
  const roadCols: Column<Road>[] = [
    { key: 'po', label: 'PO', value: (r) => r.poRef, cell: shipCell },
    { key: 'point', label: 'Loading point', value: (r) => r.point },
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'driver', label: 'Driver', value: (r) => r.driver || '-' },
    { key: 'left', label: 'Left', sortValue: (r) => r.left, value: (r) => (r.left ? fmtDate(r.left) : '-') },
    { key: 'expected', label: 'Expected', sortValue: (r) => r.expected, value: (r) => fmtDate(r.expected) },
    { key: 'status', label: 'Status', value: (r) => r.status },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
  ];
</script>

<div class="role-rep">
<header class="hd"><h1>Loader</h1></header>
<FilterBar count={range !== '180' ? 1 : 0} caption={RANGES.find(([k]) => k === range)?.[1]} onclear={range !== '180' ? () => (range = '180') : undefined}>
  <label class="field"><span>Period</span><select class="select" bind:value={range}>{#each RANGES as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
</FilterBar>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !d}
  <div class="tiles four">{#each Array(4) as _}<div class="card"><div class="skeleton" style="height:64px"></div></div>{/each}</div>
{:else}
  {@const k = d.tiles}
  <div class="tiles four">
    <StatTile label="Cases loaded" value={num(k.loaded)} />
    <StatTile label="Cases ordered" value={num(k.ordered)} />
    <StatTile label="Loaded against ordered" value={k.loadedVsOrdered === null ? '-' : share(k.loadedVsOrdered, 1)} />
    <StatTile label="Loadings" value={num(k.loadings)} />
  </div>
  <div class="charts-grid">
    <ChartCard title="Cases ordered and loaded" subtitle="by month" span={2} rows={() => [['Month', 'Ordered', 'Loaded'], ...d!.months.map((m) => [monthLabel(m.month), m.ordered, m.loaded])]}>
      {#if d.months.some((m) => m.ordered || m.loaded)}<GroupedBars label="Cases ordered and loaded by month" categories={d.months.map((m) => monthLabel(m.month))} series={[{ name: 'Ordered', values: d.months.map((m) => m.ordered), ink: 'planned' }, { name: 'Loaded', values: d.months.map((m) => m.loaded), ink: 'navy' }]} format={(x) => fmtNum(x)} unit="cases" height={280} filename="ordered-vs-loaded" />
      {:else}<p class="empty small">No loadings in this period</p>{/if}
    </ChartCard>
    <ChartCard title="Cases short of the order" subtitle="by loading point" rows={() => [['Loading point', 'Cases short'], ...d!.shortByPoint.map((x) => [x.label, x.short])]}>
      {#if d.shortByPoint.length}<BarChart label="Cases short of the order by loading point" horizontal categories={d.shortByPoint.map((x) => x.label)} series={[{ name: 'Short', values: d.shortByPoint.map((x) => x.short), ink: 'warn' }]} format={(x) => fmtNum(x)} filename="short-by-point" />
      {:else}<p class="empty small">Nothing loaded short</p>{/if}
    </ChartCard>
    <ChartCard title={by === 'point' ? 'Loaded by loading point' : 'Loaded by truck'} subtitle="cases and loadings" rows={() => [[by === 'point' ? 'Loading point' : 'Truck', 'Cases loaded', 'Loadings'], ...groups.map((x) => [x.label, x.loaded, x.loadings])]}>
      {#snippet actions()}
        <div class="switch" role="group" aria-label="Group by">
          <button class="sel-chip" aria-pressed={by === 'point'} onclick={() => (by = 'point')}>Loading point</button>
          <button class="sel-chip" aria-pressed={by === 'truck'} onclick={() => (by = 'truck')}>Truck</button>
        </div>
      {/snippet}
      {#if groups.length}<BarChart label="Cases loaded" horizontal categories={groups.map((x) => `${x.label} · ${fmtNum(x.loadings)} loadings`)} series={[{ name: 'Cases loaded', values: groups.map((x) => x.loaded) }]} format={(x) => fmtNum(x)} filename="loaded-by" />
      {:else}<p class="empty small">No loadings in this period</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="ld-trucks">
    <h3 id="ld-trucks" class="ct">Trucks loaded</h3>
    <DataTable id="loader-trucks" label="Trucks loaded" noun="loadings" rows={d.trucks} columns={truckCols} rowKey={(r) => r.id} emptyTitle="No loadings in this period" filename="trucks-loaded" maxHeight="420px" searchable searchPlaceholder="PO or truck" />
  </section>
  <section class="card block" aria-labelledby="ld-road">
    <h3 id="ld-road" class="ct">Loads on the road</h3>
    <DataTable id="loader-road" label="Loads on the road" noun="trucks" rows={d.onRoad} columns={roadCols} rowKey={(r) => r.shipmentId} emptyTitle="No loads on the road" filename="loads-on-the-road" maxHeight="360px" />
  </section>
{/if}
</div>

{#snippet shipCell(r: Road)}<a href="#/shipments/{r.shipmentId}">{r.poRef}</a>{/snippet}
