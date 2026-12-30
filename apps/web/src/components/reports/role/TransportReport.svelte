<script lang="ts">
  // V3-92: Reports & analytics · Transport manager (the client's transport manager report file): trips and delays, routes
  // and cost, bills and providers, balances owed to the truck suppliers (the Truck desk Costs tab's fee rows) and trucks.
  // Live data from GET /v1/dashboards (role-transport), for the transport manager and directors.
  import { dashboards, lookup, type DashResult, type PeriodPreset } from '@btw/api';
  import type { RoleTransport } from '@btw/api/dashboards';
  import { fmtDate, fmtNum } from '@btw/ui';
  import { ChartCard, StatTile, Donut, monthLabel } from '../../charts';
  import BarChart from '../../charts/BarChart.svelte';
  import StackedBarH from '../../charts/StackedBarH.svelte';
  import ErrorState from '../../ErrorState.svelte';
  import ReportFilters from '../ReportFilters.svelte';
  import FilterBar from './FilterBar.svelte';
  import { toFilter } from '../filter';
  import { DataTable, Tabs, readQuery, writeQuery, type Column } from '../../page';
  import { watch } from '../../../lib/load.svelte';
  import { money, num, share } from './fmt';
  import './role.css';

  const SECTIONS = [['trips', 'Trips and delays'], ['routes', 'Routes and cost'], ['bills', 'Bills and providers'], ['balances', 'Balances'], ['trucks', 'Trucks']] as const;
  type Sec = (typeof SECTIONS)[number][0];
  const fromQuery = () => (SECTIONS.find(([k]) => k === readQuery('view'))?.[0] ?? 'trips') as Sec;
  let sec = $state<Sec>(fromQuery());
  const go = (k: Sec) => { sec = k; writeQuery({ view: k === 'trips' ? null : k }); };
  $effect(() => { const f = () => (sec = fromQuery()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); });

  let preset = $state<PeriodPreset | 'custom'>('this-month'), from = $state(''), to = $state(''), wh = $state(''), prod = $state(''), sup = $state('');
  let res = $state<DashResult | null>(null), suppliers = $state<string[]>([]);
  const w = watch(async () => {
    if (!from) return;
    const r = await dashboards.get(['role-transport'], { ...toFilter({ from, to, wh, prod }), supplierId: sup || undefined });
    res = r.results['role-transport'] ?? null; suppliers = r.options.suppliers;
  }, () => [from, to, wh, prod, sup]);
  const d = $derived(res?.data as RoleTransport | undefined);
  const count = $derived([wh, prod, sup].filter(Boolean).length + (preset !== 'this-month' ? 1 : 0));
  const clear = () => { wh = ''; prod = ''; sup = ''; from = ''; preset = 'this-month'; };
  const when = $derived(from ? `${fmtDate(from)} to ${fmtDate(to || from)}` : '');
  const BAND = { good: 'Up to half a day', warn: 'Up to a day and a half', bad: 'More than a day and a half' } as const;
  const AGE = [['young', 'Under 30 days', 'good'], ['mid', '31 to 60 days', 'warn'], ['old', 'Over 60 days', 'bad']] as const;

  type Truck = RoleTransport['trucks'][number];
  const truckCols: Column<Truck>[] = [
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'company', label: 'Company', value: (r) => r.company, filter: 'select' },
    { key: 'route', label: 'Most used route', value: (r) => r.route },
    { key: 'onRoute', label: 'Trips on it', align: 'right', sortValue: (r) => r.onRoute, value: (r) => num(r.onRoute) },
    { key: 'trips', label: 'All trips', align: 'right', sortValue: (r) => r.trips, value: (r) => num(r.trips) },
  ];
  type Trip = RoleTransport['trips'][number];
  const tripCols: Column<Trip>[] = [
    { key: 'ref', label: 'Trip', value: (r) => r.ref, cell: tripCell },
    { key: 'po', label: 'PO', value: (r) => r.poRef },
    { key: 'left', label: 'Left', sortValue: (r) => r.left, value: (r) => fmtDate(r.left), class: 'nowrap' },
    { key: 'route', label: 'Route', value: (r) => r.route, filter: 'select' },
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'company', label: 'Company', value: (r) => r.company, filter: 'select' },
    { key: 'expected', label: 'Expected', sortValue: (r) => r.expected, value: (r) => fmtDate(r.expected), class: 'nowrap' },
    { key: 'arrived', label: 'Arrived', sortValue: (r) => r.arrived, value: (r) => (r.arrived ? fmtDate(r.arrived) : '-'), class: 'nowrap' },
    { key: 'late', label: 'Days late', align: 'right', sortValue: (r) => r.daysLate, value: (r) => (r.daysLate === null ? '-' : num(r.daysLate)) },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases), total: (l) => num(l.reduce((a, r) => a + r.cases, 0)) },
    { key: 'cost', label: 'Cost', align: 'right', sortValue: (r) => r.cost, value: (r) => (r.cost === null ? '-' : money(r.cost, true)), csv: (r) => r.cost ?? '', total: (l) => money(l.reduce((a, r) => a + (r.cost ?? 0), 0), true) },
  ];
  type Prov = NonNullable<RoleTransport['balances']>['providers'][number];
  const provCols: Column<Prov>[] = [
    { key: 'label', label: 'Truck supplier', value: (r) => r.label },
    { key: 'trips', label: 'Trips', align: 'right', sortValue: (r) => r.trips, value: (r) => num(r.trips) },
    { key: 'charged', label: 'Charged', align: 'right', sortValue: (r) => r.charged, value: (r) => money(r.charged, true), total: (l) => money(l.reduce((a, r) => a + r.charged, 0), true) },
    { key: 'paid', label: 'Paid', align: 'right', sortValue: (r) => r.paid, value: (r) => money(r.paid, true), total: (l) => money(l.reduce((a, r) => a + r.paid, 0), true) },
    { key: 'owing', label: 'Owing', align: 'right', sortValue: (r) => r.owing, value: (r) => money(r.owing, true), cell: owingCell, total: (l) => money(l.reduce((a, r) => a + r.owing, 0), true) },
  ];
  type Unpaid = NonNullable<RoleTransport['balances']>['unpaid'][number];
  const unpaidCols: Column<Unpaid>[] = [
    { key: 'provider', label: 'Truck supplier', value: (r) => r.provider, filter: 'select' },
    { key: 'ref', label: 'Trip', value: (r) => r.ref, cell: feeCell },
    { key: 'route', label: 'Route', value: (r) => r.route },
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'charged', label: 'Charged', align: 'right', sortValue: (r) => r.charged, value: (r) => money(r.charged, true) },
    { key: 'paid', label: 'Paid', align: 'right', sortValue: (r) => r.paid, value: (r) => money(r.paid, true) },
    { key: 'owing', label: 'Owing', align: 'right', sortValue: (r) => r.owing, value: (r) => money(r.owing, true), cell: unpaidOwing },
    { key: 'age', label: 'Days old', align: 'right', sortValue: (r) => r.ageDays, value: (r) => num(r.ageDays), cell: ageCell },
  ];
  type Road = RoleTransport['onRoad'][number];
  const roadCols: Column<Road>[] = [
    { key: 'truck', label: 'Truck', value: (r) => r.truck, cell: roadCell },
    { key: 'route', label: 'Route', value: (r) => r.route },
    { key: 'from', label: 'From', value: (r) => r.from },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
    { key: 'left', label: 'Left', sortValue: (r) => r.left, value: (r) => (r.left ? fmtDate(r.left) : '-'), class: 'nowrap' },
    { key: 'expected', label: 'Expected', sortValue: (r) => r.expected, value: (r) => fmtDate(r.expected), class: 'nowrap' },
  ];
</script>

<div class="role-rep">
<header class="hd"><h1>Transport manager</h1>{#if when}<span class="muted small">{when}</span>{/if}</header>
<FilterBar {count} caption={when} onclear={count ? clear : undefined}>
  <ReportFilters bind:preset bind:from bind:to bind:wh bind:prod presets={['this-month', 'last-month', 'last-90', 'this-quarter', 'ytd', 'last-12m']} brandLabel="Product">
    <label class="field"><span>Supplier</span><select class="select" bind:value={sup}><option value="">All suppliers</option>{#each suppliers as s (s)}<option value={s}>{lookup.supplier(s)?.code ?? s}</option>{/each}</select></label>
  </ReportFilters>
</FilterBar>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<Tabs label="Transport manager" tabs={SECTIONS.map(([key, label]) => ({ key, label }))} value={sec} onselect={go} hrefOf={(x) => `#/dashboards/transport${x === 'trips' ? '' : `?view=${x}`}`} />

{#if !d}
  <div class="tiles four">{#each Array(4) as _}<div class="card"><div class="skeleton" style="height:64px"></div></div>{/each}</div>
{:else}
  {@const k = d.tiles}
  <div class="tiles four">
    <StatTile label="Trips" value={num(k.trips)} />
    <StatTile label="Trips on time" value={k.onTime === null ? '-' : share(k.onTime)} />
    <StatTile label="Transport spend" value={money(k.spend)} />
    <StatTile label="Cost per case" value={k.costPerCase === null ? '-' : money(k.costPerCase, true)} />
  </div>

  {#if sec === 'trips'}
    <div class="charts-grid">
      <ChartCard title="Trips by month" span={2} rows={() => [['Month', 'On time', 'Late', 'On the road'], ...d!.months.map((m) => [monthLabel(m.month), m.onTime, m.late, m.open])]}>
        {#if d.months.some((m) => m.onTime || m.late || m.open)}<BarChart label="Trips by month" stacked categories={d.months.map((m) => monthLabel(m.month))} series={[{ name: 'On time', values: d.months.map((m) => m.onTime), ink: 'navy' }, { name: 'Late', values: d.months.map((m) => m.late), ink: 'bad' }, { name: 'On the road', values: d.months.map((m) => m.open), ink: 'slate' }]} format={(x) => fmtNum(x)} height={300} filename="trips-by-month" />
        {:else}<p class="empty small">No trips in this period</p>{/if}
      </ChartCard>
      <ChartCard title="Average delay" subtitle="by route, days" span={2} rows={() => [['Route', 'Average days late', 'Trips arrived'], ...d!.delay.map((r) => [r.route, r.avgDelay, r.trips])]}>
        {#if d.delay.length}<BarChart label="Average delay by route" horizontal stacked categories={d.delay.map((r) => `${r.route} · ${fmtNum(r.avgDelay, 1)} days`)} series={(['good', 'warn', 'bad'] as const).map((b) => ({ name: BAND[b], values: d!.delay.map((r) => (r.band === b ? r.avgDelay : 0)), ink: b }))} format={(x) => `${fmtNum(x, 1)} days`} filename="delay-by-route" />
        {:else}<p class="empty small">No trips arrived in this period</p>{/if}
      </ChartCard>
    </div>
  {:else if sec === 'routes'}
    <div class="charts-grid">
      <ChartCard title="Trips by route" rows={() => [['Route', 'Trips'], ...d!.byRoute.map((r) => [r.route, r.trips])]}>
        {#if d.byRoute.length}<BarChart label="Trips by route" horizontal categories={d.byRoute.map((r) => r.route)} series={[{ name: 'Trips', values: d.byRoute.map((r) => r.trips), ink: 'teal' }]} format={(x) => fmtNum(x)} filename="trips-by-route" />
        {:else}<p class="empty small">No trips in this period</p>{/if}
      </ChartCard>
      <ChartCard title="Transport cost per case" subtitle="by route, USD" rows={() => [['Route', 'USD per case'], ...d!.costByRoute.map((r) => [r.route, r.perCase])]}>
        {#if d.costByRoute.length}<BarChart label="Transport cost per case by route" horizontal categories={d.costByRoute.map((r) => r.route)} series={[{ name: 'Cost per case', values: d.costByRoute.map((r) => r.perCase) }]} format={(x) => money(x, true)} filename="cost-per-case-by-route" />
        {:else}<p class="empty small">No trip costs in this period</p>{/if}
      </ChartCard>
    </div>
    <section class="card block" aria-labelledby="tm-trucks">
      <h3 id="tm-trucks" class="ct">Route each truck uses most</h3>
      <DataTable id="tm-trucks" label="Route each truck uses most" noun="trucks" rows={d.trucks} columns={truckCols} rowKey={(r) => r.truckId} emptyTitle="No trips in this period" filename="truck-routes" maxHeight="420px" searchable searchPlaceholder="Truck" />
    </section>
    <section class="card block" aria-labelledby="tm-trips">
      <h3 id="tm-trips" class="ct">All trips</h3>
      <DataTable id="tm-trips" label="All trips" noun="trips" rows={d.trips} columns={tripCols} rowKey={(r) => r.shipmentId} emptyTitle="No trips in this period" filename="trips" maxHeight="480px" searchable searchPlaceholder="Trip, PO or truck" />
    </section>
  {:else if sec === 'bills'}
    <div class="charts-grid">
      <ChartCard title="Transport spend" subtitle="by provider, USD" rows={() => [['Provider', 'USD'], ...d!.providers.map((p) => [p.label, p.usd])]}>
        {#if d.providers.length}<Donut label="Transport spend by provider" data={d.providers.map((p) => ({ label: p.label, value: p.usd }))} format={(x) => money(x)} center={money(k.spend)} snug filename="spend-by-provider" />
        {:else}<p class="empty small">No trip costs in this period</p>{/if}
      </ChartCard>
      <ChartCard title="Transport bills" subtitle="by type, USD" rows={() => [['Type', 'USD'], ...d!.kinds.map((x) => [x.kind, x.usd])]}>
        {#if d.kinds.length}<BarChart label="Transport bills by type" horizontal categories={d.kinds.map((x) => x.kind)} series={[{ name: 'USD', values: d.kinds.map((x) => x.usd), ink: 'teal' }]} format={(x) => money(x)} filename="bills-by-type" />
        {:else}<p class="empty small">No trip costs in this period</p>{/if}
      </ChartCard>
      <ChartCard title="Transport payments" subtitle="by month, USD" span={2} rows={() => [['Month', 'USD'], ...d!.payments.map((m) => [monthLabel(m.month), m.usd])]}>
        {#if d.payments.some((m) => m.usd)}<BarChart label="Transport payments by month" categories={d.payments.map((m) => monthLabel(m.month))} series={[{ name: 'Paid', values: d.payments.map((m) => m.usd), ink: 'navy' }]} format={(x) => money(x)} height={280} filename="payments-by-month" />
        {:else}<p class="empty small">No transport payments in this period</p>{/if}
      </ChartCard>
    </div>
  {:else if sec === 'balances'}
    {#if d.balances}
      {@const b = d.balances}
      <div class="tiles three">
        <StatTile label="Owed to truck suppliers" value={money(b.owed, true)} />
        <StatTile label="Unpaid over 60 days" value={money(b.over60, true)} />
        <StatTile label="Transport fees paid so far" value={b.paidShare === null ? '-' : share(b.paidShare)} />
      </div>
      <div class="charts-grid tight">
        <ChartCard title="Balance owed to each truck supplier" subtitle="by age, USD" span={2} rows={() => [['Truck supplier', ...AGE.map((a) => a[1])], ...b.providers.map((p) => [p.label, ...AGE.map((a) => p.ages[a[0]])])]}>
          {#if b.providers.some((p) => p.owing > 0)}<StackedBarH label="Balance owed by truck supplier and age" categories={b.providers.filter((p) => p.owing > 0).map((p) => p.label)} parts={AGE.map(([key, name, ink]) => ({ name, ink, values: b.providers.filter((p) => p.owing > 0).map((p) => p.ages[key]) }))} format={(x) => money(x)} filename="balance-by-age" />
          {:else}<p class="empty small">Nothing owed</p>{/if}
        </ChartCard>
      </div>
      <section class="card block" aria-labelledby="tm-prov">
        <h3 id="tm-prov" class="ct">Transport fees: charged, paid and owing</h3>
        <DataTable id="tm-providers" label="Transport fees by truck supplier" noun="suppliers" rows={b.providers} columns={provCols} rowKey={(r) => r.label} emptyTitle="No agreed transport prices" filename="fees-by-supplier" />
      </section>
      <section class="card block" aria-labelledby="tm-unpaid">
        <h3 id="tm-unpaid" class="ct">Unpaid transport fees, largest first</h3>
        <DataTable id="tm-unpaid" label="Unpaid transport fees" noun="trips" rows={b.unpaid} columns={unpaidCols} rowKey={(r) => r.shipmentId} emptyTitle="No unpaid fees" filename="unpaid-fees" maxHeight="480px" searchable searchPlaceholder="Trip or truck" />
      </section>
    {:else}<p class="empty small">No transport fees</p>{/if}
  {:else if sec === 'trucks'}
    <section class="card block" aria-labelledby="tm-road">
      <h3 id="tm-road" class="ct">Trucks on the road now</h3>
      <DataTable id="tm-road" label="Trucks on the road now" noun="trucks" rows={d.onRoad} columns={roadCols} rowKey={(r) => r.shipmentId} emptyTitle="No trucks on the road" filename="trucks-on-the-road" maxHeight="420px" />
    </section>
    <div class="charts-grid tight">
      <ChartCard title="Truck problems" subtitle="days lost" span={2} rows={() => [['Reason', 'Days lost', 'Stops'], ...d!.lost.map((x) => [x.reason, x.days, x.stops])]}>
        {#if d.lost.length}<BarChart label="Days lost by reason" horizontal categories={d.lost.map((x) => x.reason)} series={[{ name: 'Days lost', values: d.lost.map((x) => x.days), ink: 'bad' }]} format={(x) => `${fmtNum(x, 1)} days`} filename="days-lost" />
        {:else}<p class="empty small">No truck stops in this period</p>{/if}
      </ChartCard>
    </div>
  {/if}
{/if}
</div>

{#snippet tripCell(r: Trip)}<a href="#/shipments/{r.shipmentId}">{r.ref}</a>{/snippet}
{#snippet feeCell(r: Unpaid)}<a href="#/trucks?tab=costs&q={encodeURIComponent(r.ref)}">{r.ref}</a>{/snippet}
{#snippet roadCell(r: Road)}<a href="#/shipments/{r.shipmentId}">{r.truck}</a>{/snippet}
{#snippet owingCell(r: Prov)}<span class:owing={r.owing > 0}>{money(r.owing, true)}</span>{/snippet}
{#snippet unpaidOwing(r: Unpaid)}<span class="owing">{money(r.owing, true)}</span>{/snippet}
{#snippet ageCell(r: Unpaid)}<span class="chip {r.age === 'old' ? 'bad' : r.age === 'mid' ? 'warn' : 'good'}">{num(r.ageDays)}</span>{/snippet}

<style>
  .owing { color: var(--danger); font-weight: 600; }
</style>
