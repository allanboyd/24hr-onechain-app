<script lang="ts">
  // docs/14 B-07 (roles document §6.2–6.4): the combined performance report — directors only. Four levels (product,
  // warehouse, company incl. the receiving companies Asie / Yonas, whole business): quantity received, goods / truck /
  // warehouse cost, landed cost and per case (landed cost v2, B-06), selling price, sold, revenue, cost of units sold,
  // profit, margin, stock on hand; profit bridge; landed cost per truck; fast / slow products; the target-margin helper.
  import { lookup, reports, ref, type PerformanceReport, type PerfLevel, type PerfRow, type User } from '@btw/api';
  import Tabs from '../components/page/Tabs.svelte';
  import { fmtNum } from '@btw/ui';
  import { priceForMargin } from '@btw/api/money';
  import { DashboardGrid, DashboardPanel, StackedBarH, StatusBadge, Waterfall } from '../components/dashboard';
  import { watch } from '../lib/load.svelte';
  import { companyLabel } from '../lib/companies';
  import { DataTable, PageHeader, readQuery, writeQuery, type Column } from '../components/page';
  let { user: _user }: { params?: any; user: User } = $props();

  const PERIODS = [['last-30', 'Last 30 days'], ['last-90', 'Last 90 days'], ['this-quarter', 'This quarter'], ['last-quarter', 'Last quarter'], ['ytd', 'Year to date'], ['last-12m', 'Last 12 months']] as const;
  const LEVELS: [PerfLevel, string][] = [['product', 'Product'], ['warehouse', 'Warehouse'], ['company', 'Company (BTW, Nihna, Kivu)'], ['receiving', 'Received by (Asie, Yonas)'], ['business', 'Whole business']];
  let period = $state<(typeof PERIODS)[number][0]>('last-90');
  let level = $state<PerfLevel>('product');
  let warehouseId = $state('');
  let target = $state(20);
  let rep = $state<PerformanceReport | null>(null);
  const range = $derived(reports.resolvePeriod(period, Date.now()));
  const w = watch(async () => { rep = await reports.performance({ level, from: range.from, to: range.to, warehouseId: warehouseId || undefined, targetMargin: target / 100 }); }, () => [period, level, warehouseId, target]);

  const usd = (n: number) => `USD ${fmtNum(n)}`;
  const usd2 = (n: number) => `USD ${fmtNum(n, 2)}`;
  const pct = (n: number | null) => (n === null ? '-' : `${fmtNum(n * 100, 1)} %`);
  const nameOf = (r: PerfRow) => level === 'product' ? `${lookup.product(r.productId!)?.brand ?? r.productId} · ${lookup.product(r.productId!)?.pack ?? ''}`
    : level === 'warehouse' ? lookup.warehouse(r.warehouseId!)?.name ?? r.key : level === 'company' ? companyLabel(r.entityId) : level === 'receiving' ? lookup.company(r.receivingCompanyId!)?.name ?? r.key : 'Whole business';
  const rows = $derived(rep?.rows ?? []);
  const maxRev = $derived(Math.max(1, ...rows.map((r) => r.revenue)));
  const maxProfit = $derived(Math.max(1, ...rows.map((r) => Math.abs(r.profit))));
  const marginStatus = (m: number | null) => (m === null ? 'none' : m >= target / 100 ? 'good' : m >= 0 ? 'warn' : 'bad');
  const periodLabel = $derived(range.label);
  const filterText = $derived(`Level: ${LEVELS.find(([k]) => k === level)?.[1]}${warehouseId ? ` · ${lookup.warehouse(warehouseId)?.name}` : ''} · target margin ${target} %`);

  const tableRows = () => [
    ['Name', 'Qty received', 'Goods cost', 'Truck cost', 'Warehouse expenses', 'Total landed cost', 'Landed per case', 'Selling price', 'Qty sold', 'Revenue', 'Cost of units sold', 'Profit', 'Margin %', 'Stock on hand', `Price for ${target} %`],
    ...rows.map((r) => [nameOf(r), r.qtyReceived, r.goodsCost, r.truckCost, r.warehouseCost, r.landedCost, r.landedPerUnit ?? '', r.sellingPrice ?? '', r.qtySold, r.revenue, r.cogs, r.profit, r.margin === null ? '' : Math.round(r.margin * 1000) / 10, r.stockOnHand, r.priceForTarget ?? '']),
  ];
  const steps = $derived(rep?.waterfall ?? []);
  // landed cost per case composition (product level): top 10 by cases received
  const comp = $derived.by(() => {
    const xs = [...rows].filter((r) => r.qtyReceived > 0).sort((a, b) => b.qtyReceived - a.qtyReceived).slice(0, 10);
    return { cats: xs.map(nameOf), parts: [{ name: 'Goods', values: xs.map((r) => r.goodsCost / r.qtyReceived) }, { name: 'Truck', values: xs.map((r) => r.truckCost / r.qtyReceived) }, { name: 'Warehouse', values: xs.map((r) => r.warehouseCost / r.qtyReceived) }] };
  });

  // target-margin helper (§6.4): price needed = landed cost per case ÷ (1 − target margin)
  let pick = $state('');
  $effect(() => { if (rows.length && !rows.some((r) => r.key === pick)) pick = (rows.find((r) => r.landedPerUnit !== null) ?? rows[0]).key; });
  const helper = $derived(rows.find((r) => r.key === pick) ?? rows.find((r) => r.landedPerUnit !== null) ?? null);
  const unitOf = (r: PerfRow) => r.landedPerUnit ?? (r.qtySold ? r.cogs / r.qtySold : null);
  const needed = $derived(helper && unitOf(helper) !== null ? priceForMargin(unitOf(helper)!, target / 100) : null);
  const trucks = $derived(rep?.byTruck ?? []);
  const truckRows = () => [['Shipment', 'Truck', 'Warehouse', 'Company', 'Received', 'Good cases', 'Goods', 'Truck', 'Warehouse', 'Total', 'Per case'], ...trucks.map((t) => [t.ref, lookup.truck(t.truckId)?.reg ?? '', lookup.warehouse(t.warehouseId)?.name ?? '', companyLabel(t.entityId), t.at.slice(0, 10), t.good, t.goods, t.truck, t.warehouse, t.total, t.perUnit ?? ''])];
  const whs = ref().warehouses;
  // docs/17 Phase 2 (F8): the long page is split into sections (in the address: ?tab=summary|products|trucks|pricing)
  const SECTIONS = [['summary', 'Summary'], ['products', 'Products'], ['trucks', 'Trucks'], ['pricing', 'Pricing helper']] as const;
  type Sec = (typeof SECTIONS)[number][0];
  let sec = $state<Sec>((SECTIONS.find(([k]) => k === readQuery('tab'))?.[0] ?? 'summary') as Sec);
  function go(k: Sec) { sec = k; writeQuery({ tab: k === 'summary' ? null : k }); }
  // V3-43: the two tables on DataTable (plain); figures as before, empty cells "-"
  const f2 = (n: number | null) => (n === null ? null : fmtNum(n, 2));
  const showTotals = $derived(!!rep && rows.length > 1);
  const tot = (get: (t: PerformanceReport['totals']) => string | null) => (showTotals ? () => (rep ? get(rep.totals) : null) : undefined);
  const perfCols = $derived<Column<PerfRow>[]>([
    { key: 'name', label: LEVELS.find(([k]) => k === level)?.[1] ?? 'Name', value: nameOf, cell: perfName, class: 'pname' },
    { key: 'received', label: 'Received', align: 'right', sortValue: (r) => r.qtyReceived, value: (r) => fmtNum(r.qtyReceived), total: tot((t) => fmtNum(t.qtyReceived)) },
    { key: 'goods', label: 'Goods', align: 'right', sortValue: (r) => r.goodsCost, value: (r) => fmtNum(r.goodsCost), total: tot((t) => fmtNum(t.goodsCost)) },
    { key: 'truck', label: 'Truck', align: 'right', sortValue: (r) => r.truckCost, value: (r) => fmtNum(r.truckCost), total: tot((t) => fmtNum(t.truckCost)) },
    { key: 'warehouse', label: 'Warehouse', align: 'right', sortValue: (r) => r.warehouseCost, value: (r) => fmtNum(r.warehouseCost), total: tot((t) => fmtNum(t.warehouseCost)) },
    { key: 'landed', label: 'Landed', align: 'right', sortValue: (r) => r.landedCost, value: (r) => fmtNum(r.landedCost), total: tot((t) => fmtNum(t.landedCost)) },
    { key: 'perCase', label: 'Per case', align: 'right', sortValue: (r) => r.landedPerUnit, value: (r) => f2(r.landedPerUnit), total: tot((t) => f2(t.landedPerUnit) ?? '-') },
    { key: 'price', label: 'Selling price', align: 'right', sortValue: (r) => r.sellingPrice, value: (r) => f2(r.sellingPrice) },
    { key: 'sold', label: 'Sold', align: 'right', sortValue: (r) => r.qtySold, value: (r) => fmtNum(r.qtySold), total: tot((t) => fmtNum(t.qtySold)) },
    { key: 'revenue', label: 'Revenue', align: 'right', sortValue: (r) => r.revenue, value: (r) => fmtNum(r.revenue), cell: revCell, class: 'bar', total: tot((t) => fmtNum(t.revenue)) },
    { key: 'cogs', label: 'Cost of sold', align: 'right', sortValue: (r) => r.cogs, value: (r) => fmtNum(r.cogs), total: tot((t) => fmtNum(t.cogs)) },
    { key: 'profit', label: 'Profit', align: 'right', sortValue: (r) => r.profit, value: (r) => fmtNum(r.profit), cell: profitCell, class: 'bar', total: tot((t) => fmtNum(t.profit)) },
    { key: 'margin', label: 'Margin', align: 'right', sortValue: (r) => r.margin, value: (r) => pct(r.margin), cell: marginCell, total: tot((t) => pct(t.margin)) },
    { key: 'onHand', label: 'On hand', align: 'right', sortValue: (r) => r.stockOnHand, value: (r) => fmtNum(r.stockOnHand), total: tot((t) => fmtNum(t.stockOnHand)) },
    { key: 'target', label: `Price for ${target} %`, align: 'right', sortValue: (r) => r.priceForTarget, value: (r) => f2(r.priceForTarget) },
  ]);
  type TruckRow = PerformanceReport['byTruck'][number];
  const truckCols: Column<TruckRow>[] = [
    { key: 'ref', label: 'Shipment', value: (t) => t.ref, cell: shipCell },
    { key: 'reg', label: 'Truck', value: (t) => lookup.truck(t.truckId)?.reg ?? null },
    { key: 'wh', label: 'Warehouse', value: (t) => lookup.warehouse(t.warehouseId)?.name ?? null },
    { key: 'company', label: 'Company', value: (t) => companyLabel(t.entityId) },
    { key: 'at', label: 'Received', value: (t) => t.at.slice(0, 10), class: 'small nowrap' },
    { key: 'good', label: 'Good cases', align: 'right', sortValue: (t) => t.good, value: (t) => fmtNum(t.good) },
    { key: 'goods', label: 'Goods', align: 'right', sortValue: (t) => t.goods, value: (t) => fmtNum(t.goods) },
    { key: 'truckCost', label: 'Truck', align: 'right', sortValue: (t) => t.truck, value: (t) => fmtNum(t.truck) },
    { key: 'whCost', label: 'Warehouse', align: 'right', sortValue: (t) => t.warehouse, value: (t) => fmtNum(t.warehouse) },
    { key: 'total', label: 'Total', align: 'right', sortValue: (t) => t.total, value: (t) => fmtNum(t.total) },
    { key: 'perCase', label: 'Per case', align: 'right', sortValue: (t) => t.perUnit, value: (t) => f2(t.perUnit) },
  ];
  const fsRows = () => [['Product', 'Speed (cases/day)', 'Days of stock', 'Held'], ...(rep?.fast ?? []).map((x) => [`Fast: ${lookup.product(x.productId)?.brand}`, x.perDay, x.cover ?? '', x.held]), ...(rep?.slow ?? []).map((x) => [`Slow: ${lookup.product(x.productId)?.brand}`, x.perDay, x.cover ?? 'no sales', x.held])];
</script>

<PageHeader overline="Finance" title="Performance and margins" description="Landed cost, selling price and profit by product, warehouse, company or the whole business."
  info="Landed cost = goods + truck + a share of the warehouse expenses of the month the goods were received (landed cost v2). Profit = revenue − cost of units sold − warehouse costs of months with nothing received.">
  {#snippet secondary()}<a class="btn btn-secondary" href="#/selling-prices">Selling prices</a>{/snippet}
</PageHeader>

<Tabs label="Sections" tabs={SECTIONS.map(([key, label]) => ({ key, label }))} value={sec} onselect={go} hrefOf={(k) => `#/performance${k === 'summary' ? '' : `?tab=${k}`}`} />

<div class="filters">
  <label class="field"><span>Period</span><select class="select" bind:value={period}>{#each PERIODS as [k, l]}<option value={k}>{l}</option>{/each}</select></label>
  <label class="field"><span>Level</span><select class="select" bind:value={level}>{#each LEVELS as [k, l]}<option value={k}>{l}</option>{/each}</select></label>
  <label class="field"><span>Warehouse</span><select class="select" bind:value={warehouseId}><option value="">All warehouses</option>{#each whs as x (x.id)}<option value={x.id}>{lookup.warehouse(x.id)?.name}</option>{/each}</select></label>
  <label class="field" style="min-width:120px"><span>Target margin %</span><input class="input num" type="number" min="0" max="90" step="1" bind:value={target} /></label>
</div>

{#if rep && sec === 'summary'}
  <div class="grid-kpi kpis">
    <div class="card kpi"><div class="overline">Revenue</div><div class="display">{usd(rep.totals.revenue)}</div><div class="caption">{fmtNum(rep.totals.qtySold)} cases sold</div></div>
    <div class="card kpi"><div class="overline">Cost of units sold</div><div class="display">{usd(rep.totals.cogs)}</div><div class="caption">landed cost of what was sold</div></div>
    <div class="card kpi"><div class="overline">Profit</div><div class="display">{usd(rep.netProfit)}</div><div class="caption">after {usd(rep.otherCosts)} other costs</div></div>
    <div class="card kpi"><div class="overline">Margin</div><div class="display">{pct(rep.totals.margin)}</div><div class="caption"><StatusBadge status={marginStatus(rep.totals.margin)} label={rep.totals.margin !== null && rep.totals.margin >= target / 100 ? `At or above ${target} %` : `Below ${target} %`} /></div></div>
  </div>
{/if}

<DashboardGrid cols={2}>
  {#if sec === 'summary'}
  <DashboardPanel title="Profit bridge" subtitle="revenue → goods → truck → warehouse → other → profit" unit="USD" period={periodLabel} updatedAt={rep?.generatedAt} {filterText}
    definition="Revenue of the period less the landed cost of the units sold, split into goods, truck and warehouse parts; Other = warehouse expenses of months with no goods received (not in any landed cost)."
    loading={!rep && !w.error} error={w.error} onretry={w.retry} rows={() => [['Step', 'USD'], ...steps.map((s) => [s.label, s.value])]} filename="profit-bridge">
    <Waterfall label="Profit bridge, USD" steps={steps} format={usd} />
  </DashboardPanel>
  {/if}
  {#if sec === 'summary'}
  <DashboardPanel title="Landed cost per case" subtitle="goods + truck + warehouse share · top 10 by cases received" unit="USD per case" period={periodLabel} updatedAt={rep?.generatedAt} {filterText}
    definition={rep?.method ?? ''} loading={!rep && !w.error} error={w.error} onretry={w.retry} filename="landed-cost-per-case"
    rows={() => [['Name', 'Goods', 'Truck', 'Warehouse'], ...comp.cats.map((c, i) => [c, ...comp.parts.map((p) => Math.round(p.values[i] * 100) / 100)])]}>
    <StackedBarH label="Landed cost per case, USD" categories={comp.cats} parts={comp.parts} format={usd2} />
  </DashboardPanel>
  {/if}

  {#if sec === 'products'}
  <DashboardPanel span="full" title="Combined performance" subtitle="{LEVELS.find(([k]) => k === level)?.[1]} · in-cell bars: revenue and profit" unit="USD · cases" period={periodLabel} updatedAt={rep?.generatedAt} {filterText}
    definition={rep?.method ?? ''} loading={!rep && !w.error} error={w.error} onretry={w.retry} rows={tableRows} filename="combined-performance">
    <div class="perf"><DataTable plain label="Combined performance" {rows} columns={perfCols} rowKey={(r) => r.key} selected={helper?.key ?? null} onrowclick={(r) => { pick = r.key; go('pricing'); }} /></div>
    <p class="caption">Goods moved between our own warehouses (Gisenyi → Goma, goods transfers to Juba) count once in company and business totals; their extra truck and warehouse costs stay. Click a row to open it in the pricing helper.</p>
  </DashboardPanel>
  {/if}

  {#if sec === 'pricing'}
  <DashboardPanel title="Target-margin helper" subtitle="price needed = landed cost per case ÷ (1 − target margin)" unit="USD per case" period={periodLabel}
    definition="Uses the landed cost per case of the row picked here or in the Products table (this period's receipts; else the cost of what was sold)." empty={!helper} emptyText="No rows for this period">
    {#if helper}
      {@const unit = unitOf(helper)}
      <div class="helper">
        <label class="field"><span>Row</span><select class="select" bind:value={pick}>{#each rows as r (r.key)}<option value={r.key}>{nameOf(r)}</option>{/each}</select></label>
        <label class="field"><span>Target margin %</span><input class="input num" type="number" min="0" max="90" bind:value={target} /></label>
        <dl>
          <dt>Landed cost per case</dt><dd>{unit === null ? '-' : usd2(unit)}</dd>
          <dt>Selling price now</dt><dd>{helper.sellingPrice === null ? (helper.avgSalePrice === null ? '-' : `${usd2(helper.avgSalePrice)} (average sold)`) : usd2(helper.sellingPrice)}</dd>
          <dt>Margin at that price</dt><dd>{helper.marginAtPrice === null ? pct(helper.margin) : pct(helper.marginAtPrice)}</dd>
          <dt class="strong">Price for {target} %</dt><dd class="strong">{needed === null ? '-' : usd2(needed)}</dd>
        </dl>
        {#if level === 'product' || level === 'warehouse'}<a class="btn btn-primary btn-sm" href="#/selling-prices{helper.productId ? `?product=${helper.productId}` : ''}">Set a selling price</a>{/if}
      </div>
    {/if}
  </DashboardPanel>
  {/if}

  {#if sec === 'products'}
  <DashboardPanel title="Fast and slow products" subtitle="cases sold per day · days of stock" unit="cases" period={periodLabel} updatedAt={rep?.generatedAt}
    definition="Speed = cases sold per day in the period. Days of stock = stock on hand ÷ speed (no sales = slowest)." loading={!rep && !w.error} rows={fsRows} filename="fast-slow">
    <div class="fs">
      <div><h3 class="small">Fastest</h3><ol>{#each rep?.fast ?? [] as x (x.productId)}<li><span class="grow">{lookup.product(x.productId)?.brand}</span><span class="num">{fmtNum(x.perDay, 1)}/day</span><StatusBadge status="good" label={x.cover === null ? '-' : `${x.cover} d`} size={12} /></li>{/each}</ol></div>
      <div><h3 class="small">Slowest</h3><ol>{#each rep?.slow ?? [] as x (x.productId)}<li><span class="grow">{lookup.product(x.productId)?.brand}</span><span class="num">{fmtNum(x.held)} held</span><StatusBadge status={x.cover === null || x.cover > 60 ? 'bad' : 'warn'} label={x.cover === null ? 'no sales' : `${x.cover} d`} size={12} /></li>{/each}</ol></div>
    </div>
  </DashboardPanel>
  {/if}

  {#if sec === 'trucks'}
  <DashboardPanel span="full" title="Landed cost per truck" subtitle="received in the period, newest first" unit="USD" period={periodLabel} updatedAt={rep?.generatedAt}
    definition="Each shipment's goods cost, its truck costs (all legs) and the warehouse share at the warehouse that received it, ÷ good cases received." loading={!rep && !w.error} rows={truckRows} filename="landed-cost-per-truck">
    <DataTable plain label="Landed cost per truck" rows={trucks.slice(0, 150)} columns={truckCols} rowKey={(t) => t.shipmentId} maxHeight="420px" />
  </DashboardPanel>
  {/if}
</DashboardGrid>

{#snippet perfName(r: PerfRow)}<strong>{nameOf(r)}</strong>{#if r.estimated}<div class="caption">cost estimated (no receipts yet)</div>{/if}{/snippet}
{#snippet revCell(r: PerfRow)}<span class="fill rev" style="width:{(r.revenue / maxRev) * 100}%"></span><span class="v">{fmtNum(r.revenue)}</span>{/snippet}
{#snippet profitCell(r: PerfRow)}<span class="fill" class:neg={r.profit < 0} style="width:{(Math.abs(r.profit) / maxProfit) * 100}%"></span><span class="v">{r.profit < 0 ? '−' : ''}{fmtNum(Math.abs(r.profit))}</span>{/snippet}
{#snippet marginCell(r: PerfRow)}<StatusBadge status={marginStatus(r.margin)} label={pct(r.margin)} size={12} />{/snippet}
{#snippet shipCell(t: TruckRow)}<a href="#/shipments/{t.shipmentId}">{t.ref}</a>{#if t.reexport}<div class="caption">goods transfer</div>{:else if t.transfer}<div class="caption">transfer</div>{/if}{/snippet}

<style>
  .kpis { margin-bottom: var(--space-4); display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-3); }
  .perf :global(td.pname) { min-width: 200px; }
  .perf :global(td.bar) { position: relative; min-width: 120px; }
  .fill { position: absolute; left: 4px; top: 25%; height: 50%; border-radius: 3px; background: var(--viz-1, var(--primary)); opacity: 0.28; max-width: calc(100% - 8px); }
  .fill.rev { background: var(--viz-2, var(--accent)); }
  .fill.neg { background: var(--danger); }
  .v { position: relative; display: block; text-align: right; font-variant-numeric: tabular-nums; }
  .helper { display: grid; gap: var(--space-3); }
  dl { display: grid; grid-template-columns: 1fr auto; gap: 6px var(--space-4); margin: 0; }
  dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
  .strong { font-weight: 700; font-size: 1.1em; }
  .fs { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); }
  .fs ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .fs li { display: flex; align-items: center; gap: var(--space-2); }
  @media (max-width: 640px) { .fs { grid-template-columns: 1fr; } }
</style>
