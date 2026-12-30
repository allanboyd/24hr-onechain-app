<script lang="ts">
  // V3-92: Reports & analytics · Warehouse manager (the client's warehouse manager report file): cash and closing, opening
  // to closing, sales and profit, stock and clients. Live data from GET /v1/dashboards (role-warehouse). A warehouse manager
  // sees all their own warehouses combined, or one of them (V3-95), and no trip costs; directors see every warehouse, or one.
  import { dashboards, lookup, type DashResult, type PeriodPreset } from '@btw/api';
  import type { RoleWarehouse } from '@btw/api/dashboards';
  import { fmtDate, fmtNum } from '@btw/ui';
  import { ChartCard, StatTile, Donut, LineChart, monthLabel } from '../../charts';
  import BarChart from '../../charts/BarChart.svelte';
  import GroupedBars from '../../charts/GroupedBars.svelte';
  import StackedBarH from '../../charts/StackedBarH.svelte';
  import ErrorState from '../../ErrorState.svelte';
  import ReportFilters from '../ReportFilters.svelte';
  import FilterBar from './FilterBar.svelte';
  import { DataTable, Tabs, readQuery, writeQuery, type Column } from '../../page';
  import { watch } from '../../../lib/load.svelte';
  import { money, num, share } from './fmt';
  import './role.css';

  const SECTIONS = [['cash', 'Cash'], ['sales', 'Sales and profit'], ['stock', 'Stock'], ['clients', 'Clients']] as const;
  type Sec = (typeof SECTIONS)[number][0];
  const fromQuery = () => (SECTIONS.find(([k]) => k === readQuery('view'))?.[0] ?? 'cash') as Sec;
  let sec = $state<Sec>(fromQuery());
  const go = (k: Sec) => { sec = k; writeQuery({ view: k === 'cash' ? null : k }); };
  $effect(() => { const f = () => (sec = fromQuery()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); });

  let preset = $state<PeriodPreset | 'custom'>('this-month'), from = $state(''), to = $state(''), wh = $state(''), prod = $state(''), sup = $state('');
  let res = $state<DashResult | null>(null), suppliers = $state<string[]>([]);
  // days in East Africa Time, as the stock card's months
  const eat = (day: string, add = 0) => new Date(Date.parse(`${day}T00:00:00+03:00`) + add * 864e5).toISOString();
  const w = watch(async () => {
    if (!from) return;
    const r = await dashboards.get(['role-warehouse'], { from: eat(from), to: to ? eat(to, 1) : undefined, warehouseId: wh || undefined, productId: prod || undefined, supplierId: sup || undefined });
    res = r.results['role-warehouse'] ?? null; suppliers = r.options.suppliers;
  }, () => [from, to, wh, prod, sup]);
  const d = $derived(res?.data as RoleWarehouse | undefined);
  // V3-95: a warehouse manager opens on all their own warehouses combined, then may pick one
  const allLabel = $derived(d && !d.trips ? 'All my warehouses' : 'All warehouses');
  const place = $derived(d ? (d.warehouseId ? d.warehouses.find((x) => x.id === d!.warehouseId)?.label ?? lookup.warehouse(d.warehouseId)?.name ?? '' : allLabel) : '');
  const count = $derived([wh, prod, sup].filter(Boolean).length + (preset !== 'this-month' ? 1 : 0));
  const clear = () => { wh = ''; prod = ''; sup = ''; from = ''; preset = 'this-month'; };
  const when = $derived(from ? `${fmtDate(from)} to ${fmtDate(to || from)}` : '');
  const flow = (rows: [string, number, string?][]) => rows;
  const BAND_INK = { good: 'var(--success)', warn: 'var(--warning)', bad: 'var(--danger)' } as const;

  type Top = RoleWarehouse['top'][number];
  const topCols: Column<Top>[] = [
    { key: 'label', label: 'Product', value: (r) => r.label },
    { key: 'cases', label: 'Cases sold', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
    { key: 'landed', label: 'Landed cost', align: 'right', sortValue: (r) => r.landed, value: (r) => money(r.landed, true) },
    { key: 'price', label: 'Selling price', align: 'right', sortValue: (r) => r.price, value: (r) => money(r.price, true) },
    { key: 'margin', label: 'Margin', align: 'right', sortValue: (r) => r.margin, value: (r) => (r.margin === null ? '-' : share(r.margin, 1)) },
  ];
  type Way = RoleWarehouse['onTheWay'][number];
  const wayCols: Column<Way>[] = [
    { key: 'ref', label: 'Trip', value: (r) => r.ref, cell: wayCell },
    { key: 'brands', label: 'Product', value: (r) => r.brands || '-' },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (r) => r.cases, value: (r) => num(r.cases) },
    { key: 'expected', label: 'Expected', sortValue: (r) => r.expected, value: (r) => (r.expected ? fmtDate(r.expected) : '-'), class: 'nowrap' },
  ];
  type Term = RoleWarehouse['terms'][number];
  const termCols: Column<Term>[] = [
    { key: 'customer', label: 'Client', value: (r) => r.customer },
    { key: 'terms', label: 'Agreed days', align: 'right', sortValue: (r) => r.terms, value: (r) => num(r.terms) },
    { key: 'within', label: 'Within terms', align: 'right', sortValue: (r) => r.within, value: (r) => money(r.within, true), total: (l) => money(l.reduce((a, r) => a + r.within, 0), true) },
    { key: 'overdue', label: 'Overdue', align: 'right', sortValue: (r) => r.overdue, value: (r) => money(r.overdue, true), cell: overdueCell, total: (l) => money(l.reduce((a, r) => a + r.overdue, 0), true) },
    { key: 'late', label: 'Days late', align: 'right', sortValue: (r) => r.daysLate, value: (r) => (r.overdue > 0 ? num(r.daysLate) : '-') },
  ];
  type Freq = RoleWarehouse['frequent'][number];
  const MODE = { cash: 'Cash only', credit: 'Credit only', both: 'Cash and credit' } as const;
  const freqCols: Column<Freq>[] = [
    { key: 'customer', label: 'Client', value: (r) => r.customer },
    { key: 'mode', label: 'How they pay', value: (r) => MODE[r.mode], filter: 'select' },
    { key: 'purchases', label: 'Purchases', align: 'right', sortValue: (r) => r.purchases, value: (r) => num(r.purchases) },
    { key: 'total', label: 'Bought', align: 'right', sortValue: (r) => r.total, value: (r) => money(r.total, true), total: (l) => money(l.reduce((a, r) => a + r.total, 0), true) },
    { key: 'paid', label: 'Paid', align: 'right', sortValue: (r) => r.paid, value: (r) => money(r.paid, true), total: (l) => money(l.reduce((a, r) => a + r.paid, 0), true) },
    { key: 'unpaid', label: 'Unpaid', align: 'right', sortValue: (r) => r.unpaid, value: (r) => money(r.unpaid, true), total: (l) => money(l.reduce((a, r) => a + r.unpaid, 0), true) },
  ];
  const topTerms = $derived((d?.terms ?? []).slice(0, 10));
</script>

<div class="role-rep">
<header class="hd"><h1>Warehouse manager</h1>{#if d}<span class="muted small">{place} · {when}</span>{/if}</header>
<FilterBar {count} caption={when} onclear={count ? clear : undefined}>
  <ReportFilters bind:preset bind:from bind:to bind:wh bind:prod presets={['this-month', 'last-month', 'last-90', 'this-quarter', 'ytd', 'last-12m']} brandLabel="Product"
    warehouseIds={d ? d.warehouses.map((x) => x.id) : null} {allLabel}>
    <label class="field"><span>Supplier</span><select class="select" bind:value={sup}><option value="">All suppliers</option>{#each suppliers as s (s)}<option value={s}>{lookup.supplier(s)?.code ?? s}</option>{/each}</select></label>
  </ReportFilters>
</FilterBar>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<Tabs label="Warehouse manager" tabs={SECTIONS.map(([key, label]) => ({ key, label }))} value={sec} onselect={go} hrefOf={(x) => `#/dashboards/warehouse-manager${x === 'cash' ? '' : `?view=${x}`}`} />

{#if !d}
  <div class="tiles four">{#each Array(4) as _}<div class="card"><div class="skeleton" style="height:64px"></div></div>{/each}</div>
{:else if sec === 'cash'}
  {@const c = d.cash}
  <div class="tiles" style:--n={c.kpis.transportPaid !== null ? 3 : 5}>
    <StatTile label="Cash received" value={money(c.kpis.received, true)} />
    <StatTile label="Still to collect" value={money(c.kpis.toCollect, true)} />
    <StatTile label="Warehouse expenses" value={money(c.kpis.warehouseBills, true)} />
    {#if c.kpis.transportPaid !== null}<StatTile label="Transport bills paid" value={money(c.kpis.transportPaid, true)} />{/if}
    <StatTile label="Sent to the company account" value={money(c.sent, true)} />
    <StatTile label="Cash in hand" value={c.inHand === null ? '-' : money(c.inHand, true)} />
  </div>
  <div class="g2">
    <section class="card block" aria-labelledby="wm-stmt">
      <h3 id="wm-stmt" class="ct">Statement for this period</h3>
      <table class="stmt"><tbody>
        {#each c.statement as x (x.label)}<tr class={x.kind}><td>{x.label}</td><td class="num">{#if x.kind === 'missing'}<a class="chip" href="#/warehouse-expenses?view=cash">Not set yet</a>{:else}{money((x.value ?? 0) || 0, true)}{/if}</td></tr>{/each}
      </tbody></table>
    </section>
    {#if d.stock}
      {@const s = d.stock}
      <section class="card block" aria-labelledby="wm-stock-oc">
        <h3 id="wm-stock-oc" class="ct">Stock: opening to closing<span class="chip">{num(s.opening.qty)} → {num(s.closing.qty)} cases</span></h3>
        <table class="stmt"><tbody>
          {#each flow([['Opening stock', s.opening.qty, money(s.opening.value, true)], ['+ Goods received', s.received.qty, money(s.received.value, true)], ['- Sold', s.sold.qty, money(s.sold.value, true)], ['- Moved out', s.out.qty, money(s.out.value, true)], ['Closing stock', s.closing.qty, money(s.closing.value, true)]]) as [l, q, v] (l)}
            <tr class:total={l.startsWith('Opening') || l.startsWith('Closing')}><td>{l}</td><td class="num">{num(q)} cases</td><td class="num">{v}</td></tr>
          {/each}
        </tbody></table>
      </section>
    {/if}
    <section class="card block" aria-labelledby="wm-clients-oc">
      <h3 id="wm-clients-oc" class="ct">Client balances: opening to closing<span class="chip warn">Closing {money(d.clients.closing, true)}</span></h3>
      <table class="stmt"><tbody>
        <tr class="total"><td>Opening balance</td><td class="num">{money(d.clients.opening, true)}</td></tr>
        <tr><td>+ New credit sales</td><td class="num">{money(d.clients.added, true)}</td></tr>
        <tr class="out"><td>- Payments collected</td><td class="num">{money(d.clients.paid, true)}</td></tr>
        <tr class="total"><td>Closing balance</td><td class="num">{money(d.clients.closing, true)}</td></tr>
      </tbody></table>
    </section>
    {#if d.bills}
      <section class="card block" aria-labelledby="wm-bills">
        <h3 id="wm-bills" class="ct">Transport bills: opening to closing<span class="chip bad">Closing {money(d.bills.closing, true)}</span></h3>
        <table class="stmt"><tbody>
          <tr class="total"><td>Opening balance</td><td class="num">{money(d.bills.opening, true)}</td></tr>
          <tr><td>+ New bills</td><td class="num">{money(d.bills.added, true)}</td></tr>
          <tr class="out"><td>- Payments made</td><td class="num">{money(d.bills.paid, true)}</td></tr>
          <tr class="total"><td>Closing balance</td><td class="num">{money(d.bills.closing, true)}</td></tr>
        </tbody></table>
      </section>
    {/if}
    <section class="card block" class:full={(3 + (d.stock ? 1 : 0) + (d.bills ? 1 : 0)) % 2 === 1} aria-labelledby="wm-coll">
      <h3 id="wm-coll" class="ct">Sales this period: collected and still to collect</h3>
      <dl class="trio">
        <div><dt>Total sales</dt><dd>{money(d.collected.total, true)}</dd><dd class="small muted">{num(d.collected.cases)} cases</dd></div>
        <div><dt>Collected</dt><dd>{money(d.collected.collected, true)}</dd><dd class="small muted">{d.collected.total > 0 ? share(d.collected.collected / d.collected.total) : '-'}</dd></div>
        <div><dt>Credit not collected yet</dt><dd class="out">{money(d.collected.toCollect, true)}</dd><dd class="small muted">{d.collected.total > 0 ? share(d.collected.toCollect / d.collected.total) : '-'}</dd></div>
      </dl>
    </section>
  </div>
  <div class="charts-grid tight">
    <ChartCard title="Cash in hand" subtitle="month by month" rows={() => [['Month', 'Cash in hand'], ...c.months.map((m) => [monthLabel(m.month), m.inHand ?? ''])]}>
      {#if c.months.some((m) => m.inHand !== null)}<LineChart label="Cash in hand by month" labels={c.months.map((m) => monthLabel(m.month))} time={false} series={[{ name: 'Cash in hand', values: c.months.map((m) => m.inHand), area: true }]} format={(x) => money(x)} filename="cash-in-hand" />
      {:else}<p class="empty small">Cash at the start is not set yet</p>{/if}
    </ChartCard>
    <ChartCard title="Cash in and cash sent" subtitle="month by month" rows={() => [['Month', 'Cash in', 'Sent to the company'], ...c.months.map((m) => [monthLabel(m.month), m.received, m.sent])]}>
      {#if c.months.some((m) => m.received || m.sent)}<GroupedBars label="Cash in and cash sent by month" categories={c.months.map((m) => monthLabel(m.month))} series={[{ name: 'Cash in', values: c.months.map((m) => m.received), ink: 'navy' }, { name: 'Sent to the company', values: c.months.map((m) => m.sent), ink: 'teal' }]} format={(x) => money(x)} height={280} filename="cash-in-and-sent" />
      {:else}<p class="empty small">No cash in this period</p>{/if}
    </ChartCard>
  </div>
{:else if sec === 'sales'}
  {@const s = d.sales}
  <div class="tiles four">
    <StatTile label="Total sales" value={money(s.total)} />
    <StatTile label="Paid in cash" value={s.cashShare === null ? '-' : share(s.cashShare)} />
    <StatTile label="Sold on credit" value={money(s.credit)} />
    <StatTile label="Cases sold" value={num(s.cases)} />
  </div>
  <div class="charts-grid">
    <ChartCard title="Cash and credit sales" subtitle="by month, USD" rows={() => [['Month', 'Cash', 'Credit'], ...s.byMonth.map((m) => [monthLabel(m.month), m.cash, m.credit])]}>
      {#if s.byMonth.some((m) => m.cash || m.credit)}<BarChart label="Cash and credit sales by month" stacked categories={s.byMonth.map((m) => monthLabel(m.month))} series={[{ name: 'Cash sales', values: s.byMonth.map((m) => m.cash), ink: 'navy' }, { name: 'Credit sales', values: s.byMonth.map((m) => m.credit), ink: 'teal' }]} format={(x) => money(x)} height={280} filename="cash-credit-by-month" />
      {:else}<p class="empty small">No sales in this period</p>{/if}
    </ChartCard>
    <ChartCard title="Net profit" subtitle="by month, USD" rows={() => [['Month', 'Gross profit', 'Net profit'], ...d!.profit.map((m) => [monthLabel(m.month), m.grossProfit, m.netProfit])]}>
      {#if d.profit.some((m) => m.netProfit || m.grossProfit)}<BarChart label="Net profit by month" categories={d.profit.map((m) => monthLabel(m.month))} series={[{ name: 'Net profit', values: d.profit.map((m) => m.netProfit), ink: 'navy' }]} format={(x) => money(x)} height={280} filename="net-profit-by-month" />
      {:else}<p class="empty small">No profit in this period</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="wm-top">
    <h3 id="wm-top" class="ct">Landed cost and selling price, top 12 products</h3>
    <DataTable id="wm-top" label="Landed cost and selling price, top 12 products" noun="products" rows={d.top} columns={topCols} rowKey={(r) => r.productId} emptyTitle="No sales in this period" filename="top-products" />
  </section>
{:else if sec === 'stock'}
  <div class="tiles four">
    <StatTile label="Opening stock" value={d.stock ? num(d.stock.opening.qty) : '-'} />
    <StatTile label="Goods received" value={d.stock ? num(d.stock.received.qty) : '-'} />
    <StatTile label="Sold" value={d.stock ? num(d.stock.sold.qty) : '-'} />
    <StatTile label="Closing stock" value={d.stock ? num(d.stock.closing.qty) : '-'} />
  </div>
  <div class="charts-grid">
    <ChartCard title="Cases in stock" subtitle="month by month" rows={() => [['Month', 'Cases'], ...d!.stockMonths.map((m) => [monthLabel(m.month), m.cases])]}>
      {#if d.stockMonths.some((m) => m.cases)}<LineChart label="Cases in stock by month" labels={d.stockMonths.map((m) => monthLabel(m.month))} time={false} series={[{ name: 'Cases', values: d.stockMonths.map((m) => m.cases), area: true }]} format={(x) => fmtNum(x)} filename="cases-in-stock" />
      {:else}<p class="empty small">No stock in this period</p>{/if}
    </ChartCard>
    <ChartCard title="Stock by category" subtitle="cases" rows={() => [['Category', 'Cases'], ...d!.categories.map((x) => [x.label, x.cases])]}>
      {#if d.categories.length}<Donut label="Stock by category" data={d.categories.map((x) => ({ label: x.label, value: x.cases }))} format={(x) => fmtNum(x)} center={num(d.categories.reduce((a, x) => a + x.cases, 0))} snug filename="stock-by-category" />
      {:else}<p class="empty small">No stock on hand</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="wm-cover">
    <h3 id="wm-cover" class="ct">Brands running out soonest{#if d.soldOut}<span class="chip bad">{num(d.soldOut)} sold out</span>{/if}</h3>
    {#if d.cover.length}
      <ul class="battery" aria-label="Weeks of cover">
        {#each d.cover as x (x.productId)}
          <li><span class="bn">{x.label}</span><span class="cell" aria-hidden="true"><span class="fill" style="width:{Math.max(2, Math.min(100, (x.weeks / 12) * 100))}%;background:{BAND_INK[x.band]}"></span></span><b class="wk" style="color:{BAND_INK[x.band]}">{fmtNum(x.weeks, 1)} weeks</b><span class="small muted">{num(x.onHand)} cases left</span></li>
        {/each}
      </ul>
      <div class="legend small"><span><i style="background:var(--danger)"></i>Under 2 weeks</span><span><i style="background:var(--warning)"></i>Under a month</span><span><i style="background:var(--success)"></i>A month or more</span></div>
    {:else}<p class="empty small">No stock with sales</p>{/if}
  </section>
  <div class="charts-grid tight">
    <ChartCard title="Goods received" subtitle="by month, cases" rows={() => [['Month', 'Good', 'Damaged', 'Short'], ...d!.received.map((m) => [monthLabel(m.month), m.good, m.damaged, m.short])]}>
      {#if d.received.some((m) => m.good || m.damaged || m.short)}<BarChart label="Goods received by month" stacked categories={d.received.map((m) => monthLabel(m.month))} series={[{ name: 'Good', values: d.received.map((m) => m.good), ink: 'navy' }, { name: 'Damaged', values: d.received.map((m) => m.damaged), ink: 'bad' }, { name: 'Short', values: d.received.map((m) => m.short), ink: 'warn' }]} format={(x) => fmtNum(x)} height={280} filename="goods-received" />
      {:else}<p class="empty small">Nothing received in this period</p>{/if}
    </ChartCard>
    <section class="card block" aria-labelledby="wm-way">
      <h3 id="wm-way" class="ct">Goods on the way</h3>
      <DataTable id="wm-way" label="Goods on the way" noun="trucks" rows={d.onTheWay} columns={wayCols} rowKey={(r) => r.shipmentId} emptyTitle="Nothing on the way" filename="goods-on-the-way" maxHeight="360px" />
    </section>
  </div>
{:else if sec === 'clients'}
  {@const p = d.pay}
  <section class="card block" aria-labelledby="wm-pay">
    <h3 id="wm-pay" class="ct">How clients pay<span class="chip">Total {money(p.paid + p.unpaid, true)}</span></h3>
    <div class="tiles four">
      <StatTile label="Paid so far" value={money(p.paid, true)} hint={p.paid + p.unpaid > 0 ? share(p.paid / (p.paid + p.unpaid)) : undefined} />
      <StatTile label="Still unpaid" value={money(p.unpaid, true)} hint={p.paid + p.unpaid > 0 ? share(p.unpaid / (p.paid + p.unpaid)) : undefined} />
      <StatTile label="Cash only" value={`${num(p.modes.cash)} ${p.modes.cash === 1 ? 'client' : 'clients'}`} />
      <StatTile label="Credit only" value={`${num(p.modes.credit)} ${p.modes.credit === 1 ? 'client' : 'clients'}`} hint={`${num(p.modes.both)} pay both ways`} />
    </div>
    {#if p.byMonth.some((m) => m.cash || m.credit)}<BarChart label="Cash and credit sales by month" stacked categories={p.byMonth.map((m) => monthLabel(m.month))} series={[{ name: 'Cash', values: p.byMonth.map((m) => m.cash), ink: 'good' }, { name: 'Credit', values: p.byMonth.map((m) => m.credit), ink: 'warn' }]} format={(x) => money(x)} height={260} filename="clients-pay-by-month" />{/if}
  </section>
  <div class="charts-grid tight">
    <ChartCard title="Client balances" subtitle="within the agreed credit time and overdue, USD" span={2} rows={() => [['Client', 'Agreed days', 'Within terms', 'Overdue', 'Days late'], ...d!.terms.map((x) => [x.customer, x.terms, x.within, x.overdue, x.daysLate])]}>
      {#if topTerms.length}<StackedBarH label="Client balances within terms and overdue" categories={topTerms.map((x) => (x.overdue > 0 ? `${x.customer} · ${num(x.daysLate)} days late` : x.customer))} parts={[{ name: 'Within terms', ink: 'good', values: topTerms.map((x) => x.within) }, { name: 'Overdue', ink: 'bad', values: topTerms.map((x) => x.overdue) }]} format={(x) => money(x)} filename="client-balances" />
      {:else}<p class="empty small">Nothing owed</p>{/if}
    </ChartCard>
  </div>
  <section class="card block" aria-labelledby="wm-terms">
    <h3 id="wm-terms" class="ct">Balances per client<span class="chip">Total {money(d.owed.total, true)}</span></h3>
    <DataTable id="wm-terms" label="Balances per client" noun="clients" rows={d.terms} columns={termCols} rowKey={(r) => r.customer} emptyTitle="Nothing owed" filename="client-balances" maxHeight="420px" searchable searchPlaceholder="Client" />
  </section>
  <section class="card block" aria-labelledby="wm-freq">
    <h3 id="wm-freq" class="ct">Clients from most to least frequent</h3>
    <DataTable id="wm-freq" label="Clients from most to least frequent" noun="clients" rows={d.frequent} columns={freqCols} rowKey={(r) => r.customer} emptyTitle="No sales in this period" filename="clients-by-frequency" maxHeight="420px" searchable searchPlaceholder="Client" />
  </section>
  <div class="charts-grid tight">
    <ChartCard title="Money owed by clients" subtitle="by age, USD" span={2} rows={() => [['Age', 'USD'], ...d!.owed.ages.map((a) => [a.label, a.usd])]}>
      {#if d.owed.total > 0}<BarChart label="Money owed by clients by age" horizontal categories={d.owed.ages.map((a) => a.label)} series={[{ name: 'Owed', values: d.owed.ages.map((a) => a.usd), ink: 'warn' }]} format={(x) => money(x)} filename="owed-by-age" />
      {:else}<p class="empty small">Nothing owed</p>{/if}
    </ChartCard>
  </div>
{/if}
</div>

{#snippet wayCell(r: Way)}<a href="#/shipments/{r.shipmentId}">{r.ref}</a>{/snippet}
{#snippet overdueCell(r: Term)}<span class:late={r.overdue > 0}>{money(r.overdue, true)}</span>{/snippet}

<style>
  /* V3-95: two even columns; an odd last card takes the whole row (no half-empty rows) */
  .g2 { display: grid; gap: var(--space-4); grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: var(--space-4); }
  .g2 > .block { margin-top: 0; }
  .g2 > .full { grid-column: 1 / -1; }
  @media (max-width: 900px) { .g2 { grid-template-columns: minmax(0, 1fr); } }
  .trio { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin: 0; }
  .trio > div { min-width: 0; padding: var(--space-3); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .trio dt { font-size: 12px; color: var(--text-muted); font-weight: 600; }
  .trio dd { margin: 2px 0 0; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .trio dd.small { font-size: 12px; font-weight: 400; }
  .trio dd.out { color: var(--danger); }
  @media (max-width: 480px) { .trio { grid-template-columns: minmax(0, 1fr); } }
  .ct { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
  .ct .chip { font-family: var(--ff-body); }
  .stmt { width: 100%; border-collapse: collapse; font-size: 14px; }
  .stmt td { padding: 8px 0; border-top: 1px solid var(--border); }
  .stmt tr:first-child td { border-top: 0; }
  .stmt td.num { text-align: right; font-variant-numeric: tabular-nums; padding-left: var(--space-3); white-space: nowrap; }
  .stmt tr.out td.num { color: var(--danger); }
  .stmt tr.total td { font-weight: 700; }
  .stmt tr.missing td:first-child { color: var(--text-muted); }
  .battery { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
  .battery li { display: grid; grid-template-columns: minmax(120px, 1.2fr) minmax(100px, 2fr) 90px minmax(90px, auto); align-items: center; gap: var(--space-3); }
  .battery .bn { text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .battery .cell { height: 18px; border: 2px solid var(--border-strong, var(--border)); border-radius: 4px; padding: 2px; position: relative; }
  .battery .fill { display: block; height: 100%; border-radius: 2px; }
  .battery .wk { font-variant-numeric: tabular-nums; }
  .legend { display: flex; gap: var(--space-3); flex-wrap: wrap; color: var(--text-muted); }
  .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
  .late { color: var(--danger); font-weight: 600; }
  @media (max-width: 600px) { .battery li { grid-template-columns: 1fr 90px; } .battery .cell { grid-column: 1 / -1; grid-row: 2; } .battery .bn { text-align: left; } }
</style>
