<script lang="ts">
  // V3-89: Reports & analytics · Driver (the client's driver report file), for the office: pick a driver to see their
  // trips, trucks, days late, cases by month and stops. No prices.
  import { dashboards, type DashResult } from '@btw/api';
  import { lateBand, type RoleDriver } from '@btw/api/dashboards';
  import { fmtDate, fmtNum } from '@btw/ui';
  import { ChartCard, StatTile, Legend, monthLabel } from '../../charts';
  import BarChart from '../../charts/BarChart.svelte';
  import ErrorState from '../../ErrorState.svelte';
  import { DataTable, readQuery, writeQuery, type Column } from '../../page';
  import { watch } from '../../../lib/load.svelte';
  import { num, share } from './fmt';
  import { RANGES, rangeOf, type RangeKey } from './range';
  import FilterBar from './FilterBar.svelte';
  import './role.css';

  let range = $state<RangeKey>('180');
  let driverId = $state(readQuery('driver') ?? '');
  let res = $state<DashResult | null>(null);
  const w = watch(async () => { res = (await dashboards.get(['role-driver'], { ...rangeOf(range), driverId: driverId || undefined })).results['role-driver'] ?? null; }, () => [range, driverId]);
  const d = $derived(res?.data as RoleDriver | undefined);
  const pick = (id: string) => { driverId = id; writeQuery({ driver: id || null }); };

  const BAND = { 'on-time': { label: 'On time', color: 'var(--success)' }, one: { label: '1 day late', color: 'var(--warning-solid)' }, 'two-plus': { label: '2 or more days late', color: 'var(--danger)' } } as const;
  const arrived = $derived((d?.trips ?? []).filter((t) => t.daysLate !== null).slice().reverse());
  const maxLate = $derived(Math.max(2, ...arrived.map((t) => t.daysLate ?? 0)));

  type Trip = RoleDriver['trips'][number];
  const tripCols: Column<Trip>[] = [
    { key: 'left', label: 'Left', sortValue: (r) => r.left, value: (r) => fmtDate(r.left), class: 'nowrap' },
    { key: 'po', label: 'PO', value: (r) => r.poRef },
    { key: 'route', label: 'Route', value: (r) => r.route },
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'company', label: 'Company', value: (r) => r.company },
    { key: 'expected', label: 'Expected', sortValue: (r) => r.expected, value: (r) => fmtDate(r.expected), class: 'nowrap' },
    { key: 'arrived', label: 'Arrived', sortValue: (r) => r.arrived, value: (r) => (r.arrived ? fmtDate(r.arrived) : '-'), class: 'nowrap' },
    { key: 'late', label: 'Days late', align: 'right', sortValue: (r) => r.daysLate, value: (r) => (r.daysLate === null ? '-' : String(r.daysLate)), cell: lateCell },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases), total: (l) => num(l.reduce((a, r) => a + r.cases, 0)) },
  ];
  type Truck = RoleDriver['trucks'][number];
  const truckCols: Column<Truck>[] = [
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'company', label: 'Company', value: (r) => r.company },
    { key: 'trips', label: 'Trips', align: 'right', sortValue: (r) => r.trips, value: (r) => num(r.trips) },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
  ];
  type Stop = RoleDriver['stops'][number];
  const stopCols: Column<Stop>[] = [
    { key: 'at', label: 'Date', sortValue: (r) => r.at, value: (r) => fmtDate(r.at), class: 'nowrap' },
    { key: 'place', label: 'Place', value: (r) => r.place || '-' },
    { key: 'reason', label: 'Reason', value: (r) => r.reason || '-' },
    { key: 'days', label: 'Days stopped', align: 'right', sortValue: (r) => r.days, value: (r) => num(r.days) },
  ];
</script>

<div class="role-rep">
<header class="hd"><h1>Driver</h1>{#if d?.driver}<span class="muted small">{d.driver}</span>{/if}</header>
<FilterBar count={range !== '180' ? 1 : 0} caption={[d?.driver, RANGES.find(([k]) => k === range)?.[1]].filter(Boolean).join(' · ')} onclear={range !== '180' ? () => (range = '180') : undefined}>
  <label class="field"><span>Driver</span><select class="select" value={d?.driverId ?? driverId} onchange={(e) => pick(e.currentTarget.value)} disabled={!d?.drivers.length}>
    {#each d?.drivers ?? [] as x (x.id)}<option value={x.id}>{x.name} · {fmtNum(x.trips)} {x.trips === 1 ? 'trip' : 'trips'}</option>{:else}<option value="">-</option>{/each}
  </select></label>
  <label class="field"><span>Period</span><select class="select" bind:value={range}>{#each RANGES as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
</FilterBar>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !d}
  <div class="tiles four">{#each Array(4) as _}<div class="card"><div class="skeleton" style="height:64px"></div></div>{/each}</div>
{:else if !d.driverId}
  <div class="card block"><p class="empty small">No trips in this period</p></div>
{:else}
  {@const k = d.tiles}
  <div class="tiles four">
    <StatTile label="Trips" value={num(k.trips)} />
    <StatTile label="Cases moved" value={num(k.cases)} />
    <StatTile label="Trips on time" value={k.onTime === null ? '-' : share(k.onTime)} />
    <StatTile label="Average days late" value={k.avgDaysLate === null ? '-' : fmtNum(k.avgDaysLate, 1)} />
  </div>
  <div class="charts-grid">
    <ChartCard title="Days late by trip" subtitle="arrived trips" rows={() => [['Left', 'Route', 'Days late'], ...arrived.map((t) => [fmtDate(t.left), t.route, t.daysLate ?? ''])]}>
      {#if arrived.length}
        <ul class="late" aria-label="Days late by trip">
          {#each arrived as t (t.legId)}
            {@const b = BAND[lateBand(t.daysLate) ?? 'on-time']}
            <li>
              <span class="when small">{fmtDate(t.left)}</span>
              <span class="track"><span class="bar" style="width:{t.daysLate ? Math.max(6, (t.daysLate / maxLate) * 100) : 2}%; background:{b.color}"></span></span>
              <span class="what small" style="color:{b.color}">{t.daysLate ? `${t.daysLate} ${t.daysLate === 1 ? 'day' : 'days'}` : 'On time'}</span>
            </li>
          {/each}
        </ul>
        <Legend items={Object.values(BAND).map((x) => ({ name: x.label, color: x.color }))} />
      {:else}<p class="empty small">No arrived trips in this period</p>{/if}
    </ChartCard>
    <ChartCard title="Cases moved" subtitle="by month" rows={() => [['Month', 'Cases'], ...d!.months.map((m) => [monthLabel(m.month), m.cases])]}>
      {#if d.months.length}<BarChart label="Cases moved by month" categories={d.months.map((m) => monthLabel(m.month))} series={[{ name: 'Cases', values: d.months.map((m) => m.cases) }]} format={(x) => fmtNum(x)} filename="cases-by-month" />
      {:else}<p class="empty small">No trips in this period</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="dr-trucks">
    <h3 id="dr-trucks" class="ct">Trucks driven</h3>
    <DataTable id="driver-trucks" label="Trucks driven" noun="trucks" rows={d.trucks} columns={truckCols} rowKey={(r) => r.truckId} filename="trucks-driven" tools={false} />
  </section>
  <section class="card block" aria-labelledby="dr-trips">
    <h3 id="dr-trips" class="ct">Trips</h3>
    <DataTable id="driver-trips" label="Trips" noun="trips" rows={d.trips} columns={tripCols} rowKey={(r) => r.legId} filename="driver-trips" maxHeight="420px" />
  </section>
  <section class="card block" aria-labelledby="dr-stops">
    <h3 id="dr-stops" class="ct">Stops on trips</h3>
    <DataTable id="driver-stops" label="Stops on trips" noun="stops" rows={d.stops} columns={stopCols} rowKey={(r) => `${r.legId}|${r.at}`} emptyTitle="No stops recorded" filename="driver-stops" tools={false} />
  </section>
{/if}
</div>

{#snippet lateCell(r: Trip)}{#if r.daysLate === null}-{:else}<span class="chip {r.daysLate === 0 ? 'good' : r.daysLate === 1 ? 'warn' : 'bad'}">{r.daysLate}</span>{/if}{/snippet}

<style>
  .late { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 320px; overflow-y: auto; }
  .late li { display: grid; grid-template-columns: 92px minmax(0, 1fr) 76px; align-items: center; gap: var(--space-2); }
  .track { height: 12px; border-radius: 6px; background: var(--surface-sunken); overflow: hidden; }
  .bar { display: block; height: 100%; border-radius: 6px; }
  .what { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  .when { color: var(--text-muted); white-space: nowrap; }
</style>
