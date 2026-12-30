<script lang="ts">
  // V3-89: Reports & analytics · Purchase planner (the client's planner report file): the plan year, suppliers and orders,
  // brands (sourcing and profit) and stock cover. Live data from GET /v1/dashboards (role-planner), scoped by role and company.
  import { dashboards, lookup, ref, type DashResult } from '@btw/api';
  import type { RolePlanner } from '@btw/api/dashboards';
  import { fmtDate, fmtNum } from '@btw/ui';
  import { ChartCard, StatTile, Donut, monthLabel, compact } from '../../charts';
  import GroupedBars from '../../charts/GroupedBars.svelte';
  import BarChart from '../../charts/BarChart.svelte';
  import StackedBarH from '../../charts/StackedBarH.svelte';
  import ErrorState from '../../ErrorState.svelte';
  import { DataTable, Tabs, readQuery, writeQuery, type Column } from '../../page';
  import { watch } from '../../../lib/load.svelte';
  import { money, num, share, signed } from './fmt';
  import FilterBar from './FilterBar.svelte';
  import './role.css';

  const SECTIONS = [['plan', 'Plan and orders'], ['suppliers', 'Suppliers'], ['brands', 'Brands'], ['stock', 'Stock cover']] as const;
  type Sec = (typeof SECTIONS)[number][0];
  const fromQuery = () => (SECTIONS.find(([k]) => k === readQuery('view'))?.[0] ?? 'plan') as Sec;
  let sec = $state<Sec>(fromQuery());
  const go = (k: Sec) => { sec = k; writeQuery({ view: k === 'plan' ? null : k }); };
  // a link to another section of this report changes only the query: the screen stays, so follow it here
  $effect(() => { const f = () => (sec = fromQuery()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); });

  let yearFrom = $state(''), warehouseId = $state('');
  let res = $state<DashResult | null>(null);
  const w = watch(async () => { res = (await dashboards.get(['role-planner'], { from: yearFrom || undefined, warehouseId: warehouseId || undefined })).results['role-planner'] ?? null; }, () => [yearFrom, warehouseId]);
  const d = $derived(res?.data as RolePlanner | undefined);
  let measure = $state<'value' | 'cases'>('value');
  const val = (r: { plannedUsd: number; orderedUsd: number; plannedCases: number; orderedCases: number }, k: 'planned' | 'ordered') => (measure === 'value' ? (k === 'planned' ? r.plannedUsd : r.orderedUsd) : k === 'planned' ? r.plannedCases : r.orderedCases);
  const fmtM = (n: number) => (measure === 'value' ? money(n) : compact(n));
  const whs = ref().warehouses;

  // brand sourcing: one brand at a time
  let brand = $state('');
  const brands = $derived([...new Set((d?.prices ?? []).map((p) => p.brand))]);
  $effect(() => { if (brands.length && !brands.includes(brand)) brand = brands[0]; });
  const priceRows = $derived((d?.prices ?? []).filter((p) => p.brand === brand));
  const packOf = (p: { pack: string; brand: string }) => p.pack || p.brand;
  const packs = $derived([...new Set(priceRows.map(packOf))]);
  const priceSuppliers = $derived([...new Set(priceRows.map((p) => p.supplier))]);
  const flow = $derived(d?.flows.find((f) => f.brand === brand));

  type Bank = RolePlanner['bank']['rows'][number];
  const bankCols: Column<Bank>[] = [
    { key: 'po', label: 'PO', value: (r) => r.poRef ?? '-', cell: poCell },
    { key: 'supplier', label: 'Supplier', value: (r) => r.supplier },
    { key: 'bank', label: 'Bank', value: (r) => r.bank ?? '-' },
    { key: 'amount', label: 'Amount', align: 'right', sortValue: (r) => r.amount, value: (r) => money(r.amount, true) },
    { key: 'repaid', label: 'Repaid', align: 'right', sortValue: (r) => r.repaid, value: (r) => money(r.repaid, true) },
    { key: 'outstanding', label: 'Outstanding', align: 'right', sortValue: (r) => r.outstanding, value: (r) => money(r.outstanding, true) },
    { key: 'due', label: 'Repay by', sortValue: (r) => r.due, value: (r) => `${fmtDate(r.due)}${r.estimated ? ' (estimated)' : ''}`, cell: dueCell },
  ];
  type Transit = RolePlanner['transit'][number];
  const transitCols = $derived<Column<Transit>[]>([
    { key: 'po', label: 'PO', value: (r) => r.poRef, cell: shipCell },
    { key: 'brands', label: 'Brands', value: (r) => r.brands || '-' },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
    { key: 'truck', label: 'Truck', value: (r) => r.truck },
    { key: 'driver', label: 'Driver', value: (r) => r.driver || '-' },
    { key: 'expected', label: 'Expected', sortValue: (r) => r.expected, value: (r) => fmtDate(r.expected) },
    ...(d?.pricesHidden ? [] : [{ key: 'value', label: 'Value', align: 'right' as const, sortValue: (r: Transit) => r.value, value: (r: Transit) => (r.value === null ? '-' : money(r.value, true)) }]),
  ]);
  type Watch = RolePlanner['prices'][number];
  const watchCols: Column<Watch>[] = [
    { key: 'brand', label: 'Brand', value: (r) => `${r.brand}${r.pack ? ` · ${r.pack}` : ''}` },
    { key: 'supplier', label: 'Supplier', value: (r) => r.supplier },
    { key: 'first', label: 'First order', align: 'right', sortValue: (r) => r.firstPrice, value: (r) => `${money(r.firstPrice, true)} · ${fmtDate(r.firstDate)}` },
    { key: 'last', label: 'Last order', align: 'right', sortValue: (r) => r.lastPrice, value: (r) => `${money(r.lastPrice, true)} · ${fmtDate(r.lastDate)}` },
    { key: 'change', label: 'Change', align: 'right', sortValue: (r) => r.change, value: (r) => (r.change === null ? '-' : signed(r.change)), cell: changeCell },
  ];
  type Profit = NonNullable<RolePlanner['profit']>['brands'][number];
  const profitCols: Column<Profit>[] = [
    { key: 'brand', label: 'Brand', sticky: true, value: (r) => r.brand },
    { key: 'cases', label: 'Cases sold', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
    { key: 'revenue', label: 'Sales', align: 'right', sortValue: (r) => r.revenue, value: (r) => money(r.revenue, true) },
    { key: 'cost', label: 'Landed cost', align: 'right', sortValue: (r) => r.cost, value: (r) => money(r.cost, true) },
    { key: 'profit', label: 'Profit', align: 'right', sortValue: (r) => r.profit, value: (r) => money(r.profit, true) },
    { key: 'margin', label: 'Margin', align: 'right', sortValue: (r) => r.margin, value: (r) => (r.margin === null ? '-' : share(r.margin, 1)) },
  ];
  type Cover = RolePlanner['cover'][number];
  const COVER_TONE: Record<string, string> = { 'Running out': 'bad', OK: 'good', Overstock: 'warn', 'No sales': '' };
  const coverCols: Column<Cover>[] = [
    { key: 'brand', label: 'Brand', sticky: true, value: (r) => r.label },
    { key: 'onHand', label: 'On hand', align: 'right', sortValue: (r) => r.onHand, value: (r) => num(r.onHand) },
    { key: 'perMonth', label: 'Sold a month', align: 'right', sortValue: (r) => r.perMonth, value: (r) => num(r.perMonth) },
    { key: 'months', label: 'Months of cover', align: 'right', sortValue: (r) => r.months, value: (r) => (r.months === null ? '-' : fmtNum(r.months, 1)) },
    { key: 'status', label: 'Status', value: (r) => r.status, cell: coverCell, filter: 'select' },
  ];
  const soonest = $derived((d?.cover ?? []).filter((r) => r.months !== null).slice(0, 10));
</script>

<div class="role-rep">
<header class="hd"><h1>Purchase planner</h1>{#if d}<span class="muted small">Plan year {d.year.label}</span>{/if}</header>
<FilterBar count={(yearFrom ? 1 : 0) + (warehouseId ? 1 : 0)} caption={d ? `Plan year ${d.year.label}` : ''} onclear={yearFrom || warehouseId ? () => { yearFrom = ''; warehouseId = ''; } : undefined}>
  <label class="field"><span>Plan year</span><select class="select" bind:value={yearFrom}>{#if d}{#each d.years as y (y.key)}<option value={y.current ? '' : y.from}>{y.key}</option>{/each}{:else}<option value="">{yearFrom ? yearFrom.slice(0, 4) : new Date().getFullYear()}</option>{/if}</select></label>
  {#if sec === 'brands' || sec === 'stock'}
    <label class="field"><span>Warehouse</span><select class="select" bind:value={warehouseId}><option value="">All warehouses</option>{#each whs as x (x.id)}<option value={x.id}>{lookup.warehouse(x.id)?.name}</option>{/each}</select></label>
  {/if}
  {#if sec === 'brands' && d?.prices.length}
    <label class="field"><span>Brand</span><select class="select" bind:value={brand}>{#each brands as b (b)}<option value={b}>{b}</option>{/each}</select></label>
  {/if}
</FilterBar>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<Tabs label="Purchase planner" tabs={SECTIONS.map(([key, label]) => ({ key, label }))} value={sec} onselect={go} hrefOf={(k) => `#/dashboards/planner${k === 'plan' ? '' : `?view=${k}`}`} />

{#if !d}
  <div class="tiles three">{#each Array(3) as _}<div class="card"><div class="skeleton" style="height:64px"></div></div>{/each}</div>
{:else if sec === 'plan'}
  {@const k = d.tiles}
  <div class="tiles three">
    <StatTile label="Planned purchases" value={d.pricesHidden ? `${num(k.plannedCases)} cases` : money(k.plannedUsd)} hint={d.pricesHidden ? undefined : `${num(k.plannedCases)} cases`} />
    <StatTile label="Purchase orders issued" value={d.pricesHidden ? `${num(k.poCases)} cases` : money(k.poUsd)} hint={`${d.pricesHidden ? '' : `${num(k.poCases)} cases · `}${num(k.poCount)} POs`} />
    <StatTile label="Plan used against plan due" value={k.usedValue === null ? '-' : share(k.usedValue)} hint={`${k.usedCases === null ? '-' : share(k.usedCases)} in cases · ${k.ofYear === null ? '-' : share(k.ofYear)} of the full year`} />
  </div>
  <div class="charts-grid">
    <ChartCard title="Cases planned and ordered" subtitle="by month" span={2} rows={() => [['Month', 'Planned', 'PO issued'], ...d!.months.map((m) => [monthLabel(m.key), m.plannedCases, m.orderedCases])]}>
      <GroupedBars label="Cases planned and ordered by month" categories={d.months.map((m) => monthLabel(m.key))} series={[{ name: 'Planned', values: d.months.map((m) => m.plannedCases), ink: 'planned' }, { name: 'PO issued', values: d.months.map((m) => m.orderedCases), ink: 'navy' }]} format={(x) => fmtNum(x)} unit="cases" height={280} filename="planned-vs-ordered" />
    </ChartCard>
  </div>
  <div class="switch" role="group" aria-label="Show">
    <span class="small muted">Show</span>
    <button class="sel-chip" aria-pressed={measure === 'value'} onclick={() => (measure = 'value')}>Value</button>
    <button class="sel-chip" aria-pressed={measure === 'cases'} onclick={() => (measure = 'cases')}>Cases</button>
  </div>
  <div class="charts-grid tight">
    <ChartCard title="By supplier" subtitle={measure === 'value' ? 'USD' : 'cases'} rows={() => [['Supplier', 'Planned', 'PO issued'], ...d!.bySupplier.map((r) => [r.label, val(r, 'planned'), val(r, 'ordered')])]}>
      {#if d.bySupplier.length}<GroupedBars label="Planned and PO issued by supplier" categories={d.bySupplier.map((r) => r.label)} series={[{ name: 'Planned', values: d.bySupplier.map((r) => val(r, 'planned')), ink: 'planned' }, { name: 'PO issued', values: d.bySupplier.map((r) => val(r, 'ordered')), ink: 'navy' }]} format={fmtM} height={260} filename="plan-by-supplier" />
      {:else}<p class="empty small">No plans or orders in this plan year</p>{/if}
    </ChartCard>
    <ChartCard title="By category" subtitle={measure === 'value' ? 'USD' : 'cases'} rows={() => [['Category', 'Planned', 'PO issued'], ...d!.byCategory.map((r) => [r.label, val(r, 'planned'), val(r, 'ordered')])]}>
      {#if d.byCategory.length}<GroupedBars label="Planned and PO issued by category" categories={d.byCategory.map((r) => r.label)} series={[{ name: 'Planned', values: d.byCategory.map((r) => val(r, 'planned')), ink: 'planned' }, { name: 'PO issued', values: d.byCategory.map((r) => val(r, 'ordered')), ink: 'navy' }]} format={fmtM} height={260} filename="plan-by-category" />
      {:else}<p class="empty small">No plans or orders in this plan year</p>{/if}
    </ChartCard>
  </div>
{:else if sec === 'suppliers'}
  <div class="charts-grid">
    <ChartCard title="Money placed with suppliers" subtitle="PO value, USD" rows={() => [['Supplier', 'USD', 'POs'], ...d!.money.suppliers.map((s) => [s.label, s.usd, s.orders])]}>
      {#if d.money.suppliers.length && !d.pricesHidden}<Donut label="PO value by supplier" data={d.money.suppliers.map((s) => ({ label: s.label, value: s.usd }))} format={(x) => money(x)} center={money(d.money.suppliers.reduce((a, s) => a + s.usd, 0))} snug filename="money-with-suppliers" />
      {:else}<p class="empty small">No purchase orders in this plan year</p>{/if}
    </ChartCard>
    <ChartCard title="Credit notes from suppliers" subtitle="USD" rows={() => [['Supplier', 'USD', 'Credit notes'], ...d!.creditNotes.map((r) => [r.label, r.usd, r.count])]}>
      {#if d.creditNotes.length}<BarChart label="Credit notes by supplier" horizontal categories={d.creditNotes.map((r) => r.label)} series={[{ name: 'Credit notes', values: d.creditNotes.map((r) => r.usd) }]} format={(x) => money(x)} filename="credit-notes" />
      {:else}<p class="empty small">No credit notes</p>{/if}
    </ChartCard>
    <ChartCard title="Purchase orders by month and supplier" subtitle="USD" span={2} rows={() => [['Month', ...d!.money.suppliers.map((s) => s.label)], ...d!.money.byMonth.map((m) => [monthLabel(m.month), ...d!.money.suppliers.map((s) => m.bySupplier[s.supplierId] ?? 0)])]}>
      {#if d.money.suppliers.length && !d.pricesHidden}<BarChart label="PO value by month and supplier" stacked categories={d.money.byMonth.map((m) => monthLabel(m.month))} series={d.money.suppliers.map((s) => ({ name: s.label, values: d!.money.byMonth.map((m) => m.bySupplier[s.supplierId] ?? 0) }))} format={(x) => money(x)} height={280} filename="pos-by-month-supplier" />
      {:else}<p class="empty small">No purchase orders in this plan year</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="bank-h">
    <h3 id="bank-h" class="ct">Bank credit to repay</h3>
    <div class="tiles three">
      <StatTile label="Outstanding" value={money(d.bank.outstanding, true)} />
      <StatTile label="Due in the next 14 days" value={money(d.bank.dueSoon, true)} />
      <StatTile label="Overdue" value={money(d.bank.overdue, true)} />
    </div>
    <DataTable id="planner-bank" label="Bank credit to repay" noun="credits" rows={d.bank.rows} columns={bankCols} rowKey={(r) => r.id} emptyTitle="No bank credit" filename="bank-credit" maxHeight="360px" />
  </section>
  <section class="card block" aria-labelledby="transit-h">
      <h3 id="transit-h" class="ct">Orders in transit</h3>
      <DataTable id="planner-transit" label="Orders in transit" noun="trucks" rows={d.transit} columns={transitCols} rowKey={(r) => r.shipmentId} emptyTitle="No orders on the road" filename="orders-in-transit" maxHeight="360px" />
  </section>
{:else if sec === 'brands'}
  <div class="charts-grid">
    <ChartCard title="Price per case" subtitle="by pack and supplier, USD" rows={() => [['Pack', 'Supplier', 'Average', 'Cases'], ...priceRows.map((p) => [p.pack, p.supplier, p.avg, p.cases])]}>
      {#if priceRows.length}<GroupedBars label="Price per case by pack and supplier" categories={packs} series={priceSuppliers.map((s, i) => ({ name: s, slot: i, values: packs.map((pk) => priceRows.find((p) => p.supplier === s && packOf(p) === pk)?.avg ?? null) }))} format={(x) => money(x, true)} height={260} filename="price-per-case" />
      {:else}<p class="empty small">No orders with prices in this plan year</p>{/if}
    </ChartCard>
    <ChartCard title="Where the brand comes from and goes" subtitle="cases" rows={() => [['Side', 'Name', 'Cases'], ...(flow?.from ?? []).map((x) => ['From', x.label, x.cases]), ...(flow?.to ?? []).map((x) => ['To', x.label, x.cases])]}>
      {#if flow}
        <div class="flow">
          <div><h4 class="small muted">From</h4><ul>{#each flow.from as x (x.label)}<li><span>{x.label}</span><span class="num">{num(x.cases)}</span></li>{/each}</ul></div>
          <div><h4 class="small muted">To</h4><ul>{#each flow.to as x (x.label)}<li><span>{x.label}</span><span class="num">{num(x.cases)}</span></li>{/each}</ul></div>
        </div>
      {:else}<p class="empty small">No orders for this brand</p>{/if}
    </ChartCard>
    <ChartCard title="Supplier price change" subtitle="first to last order" span={2} rows={() => [['Supplier', 'Change %', 'Products', 'Dearer'], ...d!.dearer.map((r) => [r.label, Math.round(r.change * 1000) / 10, r.products, r.dearer])]}>
      {#if d.dearer.length}<BarChart label="Price change by supplier, first to last order" horizontal categories={d.dearer.map((r) => r.label)} series={[{ name: 'Change', values: d.dearer.map((r) => Math.round(r.change * 1000) / 10), ink: 'warn' }]} format={(x) => `${x > 0 ? '+' : ''}${fmtNum(x, 1)}%`} filename="supplier-price-change" />
      {:else}<p class="empty small">Not enough orders to compare</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="watch-h">
      <h3 id="watch-h" class="ct">Price watch</h3>
      <DataTable id="planner-watch" label="Price watch" noun="prices" rows={d.prices} columns={watchCols} rowKey={(r) => `${r.productId}|${r.supplierId}`} emptyTitle="No orders with prices" filename="price-watch" maxHeight="360px" />
  </section>
  {#if d.profit}
    {@const p = d.profit}
    <div class="charts-grid">
      <ChartCard title="Most profit" subtitle="by brand, USD" rows={() => [['Brand', 'Profit', 'Margin %'], ...p.most.map((b) => [b.brand, b.profit, b.margin === null ? '' : Math.round(b.margin * 1000) / 10])]}>
        {#if p.most.length}<BarChart label="Brands with the most profit" horizontal categories={p.most.map((b) => b.brand)} series={[{ name: 'Profit', values: p.most.map((b) => b.profit), ink: 'good' }]} format={(x) => money(x)} filename="most-profit" />
        {:else}<p class="empty small">No sales in this plan year</p>{/if}
      </ChartCard>
      <ChartCard title="Least profit" subtitle="by brand, USD" rows={() => [['Brand', 'Profit', 'Margin %'], ...p.least.map((b) => [b.brand, b.profit, b.margin === null ? '' : Math.round(b.margin * 1000) / 10])]}>
        {#if p.least.length}<BarChart label="Brands with the least profit" horizontal categories={p.least.map((b) => b.brand)} series={[{ name: 'Profit', values: p.least.map((b) => b.profit), ink: 'cost' }]} format={(x) => money(x)} filename="least-profit" />
        {:else}<p class="empty small">No sales in this plan year</p>{/if}
      </ChartCard>
      <ChartCard title="Where the top brands sell" subtitle="cases" span={2} rows={() => [['Brand', ...p.where.warehouses], ...p.where.brands.map((b, i) => [b, ...p.where.cases.map((row) => row[i])])]}>
        {#if p.where.brands.length}<StackedBarH label="Cases sold by brand and warehouse" categories={p.where.brands} parts={p.where.warehouses.map((wh, i) => ({ name: wh, slot: i, values: p.where.cases[i] }))} format={(x) => fmtNum(x)} filename="where-brands-sell" />
        {:else}<p class="empty small">No sales in this plan year</p>{/if}
      </ChartCard>
    </div>
    <section class="card block" aria-labelledby="brands-h">
      <h3 id="brands-h" class="ct">All brands, most to least profit</h3>
      <DataTable id="planner-profit" label="All brands by profit" noun="brands" rows={p.brands} columns={profitCols} rowKey={(r) => r.brand} filename="brands-by-profit" maxHeight="420px" searchable searchPlaceholder="Brand" />
    </section>
  {/if}
{:else if sec === 'stock'}
  <div class="charts-grid">
    <ChartCard title="Running out soonest" subtitle="months of cover" span={2} rows={() => [['Brand', 'Months of cover', 'Status'], ...soonest.map((r) => [r.label, r.months ?? '', r.status])]}>
      {#if soonest.length}<BarChart label="Months of cover, lowest first" horizontal categories={soonest.map((r) => r.label)} series={[{ name: 'Months of cover', values: soonest.map((r) => r.months ?? 0), ink: 'teal' }]} format={(x) => fmtNum(x, 1)} filename="running-out" />
      {:else}<p class="empty small">No stock with sales</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="cover-h">
    <h3 id="cover-h" class="ct">Stock cover by brand</h3>
    <DataTable id="planner-cover" label="Stock cover by brand" noun="brands" rows={d.cover} columns={coverCols} rowKey={(r) => r.productId} emptyTitle="No stock on hand" filename="stock-cover" maxHeight="480px" />
  </section>
{/if}
</div>

{#snippet poCell(r: Bank)}{#if r.poId}<a href="#/pos/{r.poId}">{r.poRef ?? '-'}</a>{:else}-{/if}{/snippet}
{#snippet dueCell(r: Bank)}<span class="chip {r.state === 'overdue' ? 'bad' : r.state === 'soon' ? 'warn' : r.state === 'repaid' ? 'good' : ''}">{fmtDate(r.due)}</span>{#if r.estimated}<span class="small muted est">estimated</span>{/if}{/snippet}
{#snippet shipCell(r: Transit)}<a href="#/shipments/{r.shipmentId}">{r.poRef}</a>{/snippet}
{#snippet changeCell(r: Watch)}<span class:up={(r.change ?? 0) > 0} class:down={(r.change ?? 0) < 0}>{r.change === null ? '-' : signed(r.change)}</span>{/snippet}
{#snippet coverCell(r: Cover)}<span class="chip {COVER_TONE[r.status]}">{r.status}</span>{/snippet}

<style>
  .flow { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); }
  .flow ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .flow li { display: flex; justify-content: space-between; gap: var(--space-2); }
  .flow h4 { margin: 0 0 var(--space-2); }
  .up { color: var(--danger); font-weight: 600; }
  .down { color: var(--success); font-weight: 600; }
  .est { margin-left: var(--space-2); }
</style>
