<script lang="ts">
  // Purchasing (Kabonge, directors) and Loading (loaders, Testfie, Kabonge, directors) — docs/15: PO pipeline, ordered vs
  // loaded vs delivered, open orders, plan vs actual, today's loading list (no prices), loading status, dispatched today.
  import type { DashKey, DashResult } from '@btw/api';
  import { DashboardPanel, StageBars, GroupedBars, StatusBadge, type Stage } from '../../../components/dashboard';
  import PlanUsedTile from '../../../components/PlanUsedTile.svelte';
  import { frame, money, cvRow, n0, pctF, day, dayTime, currency } from '../fmt.svelte';
  import FileText from '@lucide/svelte/icons/file-text';
  import Camera from '@lucide/svelte/icons/camera';
  import StatRow from '../StatRow.svelte';
  import TruckStage from '../TruckStage.svelte';
  import { DataTable, type Column } from '../../../components/page';
  let { key, r, link, span }: { key: DashKey; r?: DashResult; link?: string; span?: 1 | 2 | 'full' } = $props();
  const d = $derived((r?.data ?? {}) as any);
  const fr = $derived(frame(r));
  const drill = $derived(link ? { label: 'Open the list', href: link } : undefined);
  const hidden = $derived(!!r?.pricesHidden);

  // pipeline: click a stage → its orders listed beneath
  let stage = $state<string | null>(null);
  const stages = $derived((d.stages ?? []).map((s: any) => ({ label: s.label, count: s.count, value: hidden || s.value == null ? undefined : s.value })) as Stage[]);
  const items = $derived(stage ? (d.stages ?? []).find((s: any) => s.label === stage)?.items ?? [] : []);
  const stageRows = () => [['Stage', 'Orders', ...(hidden ? [] : [`Value (${currency.code})`])], ...(d.stages ?? []).map((s: any) => [s.label, s.count, ...(hidden ? [] : [cvRow(s.value)])])];
  // ordered / loaded / delivered
  const cats = $derived((d.rows ?? []).map((x: any) => x.ref));
  const series = $derived([{ name: 'Ordered', values: (d.rows ?? []).map((x: any) => x.ordered) }, { name: 'Loaded', values: (d.rows ?? []).map((x: any) => x.loaded) }, { name: 'Delivered', values: (d.rows ?? []).map((x: any) => x.delivered) }]);
  const oldRows = () => [['Order', 'Ordered (cases)', 'Loaded (cases)', 'Delivered (cases)'], ...(d.rows ?? []).map((x: any) => [x.ref, x.ordered, x.loaded ?? '', x.delivered ?? ''])];
  const openRow = (x: any) => (location.hash = `/pos/${x.id}`);
  const tone = (s: string) => (s === 'bad' ? 'Over 7 days' : s === 'warn' ? '3–7 days' : 'Under 3 days');
  // loading list
  const chip = (s: string) => (s === 'Loaded' ? 'good' : s === 'To load' ? 'warn' : 'none');
  const idx = (x: any) => String((d.rows ?? []).indexOf(x));
  const orderCols: Column<any>[] = [
    { key: 'product', label: 'Product', value: (x) => x.product, cell: productCell },
    { key: 'warehouse', label: 'Warehouse', value: (x) => x.warehouse, class: 'small', hideBelow: 480 },
    { key: 'orderBy', label: 'Order by', value: (x) => x.orderBy, cell: orderByCell },
    { key: 'cases', label: 'Cases', align: 'right', sortValue: (x) => x.cases, cell: casesCell },
  ];
  const openCols: Column<any>[] = [
    { key: 'ref', label: 'Order', value: (x) => x.ref, cell: refCell },
    { key: 'pair', label: 'Pair', value: (x) => x.pair, class: 'small', hideBelow: 480 },
    { key: 'days', label: 'Waiting', sortValue: (x) => x.days, cell: waitCell },
    { key: 'trucks', label: 'Trucks', align: 'right', sortValue: (x) => x.trucksLoaded, value: (x) => `${x.trucksLoaded}/${x.trucks}` },
  ];
  const groupsOf = (rows: any[]) => [...new Set(rows.map((x) => x.from))].map((f) => ({ from: f, rows: rows.filter((x) => x.from === f) }));
</script>

{#if key === 'order-this-week'}
  <StatRow label="What to order" items={[
    { label: 'Overdue', value: n0(d.overdue), sub: 'Order today', href: '#/pos/new' },
    { label: 'This week', value: n0(d.thisWeek), sub: 'Order this week', href: '#/pos/new' },
    { label: 'Soon', value: n0(d.soon), sub: 'Can wait', href: '#/pos/new' },
    { label: 'Cases', value: n0((d.rows ?? []).reduce((a: number, x: any) => a + (x.cases ?? 0), 0)), sub: 'Suggested on this list', href: '#/pos/new' },
  ]} />
  <!-- V3-83 (H5): nothing overdue or due this week: say so, then list what is next -->
  {@const noneDue = !d.overdue && !d.thisWeek && !!(d.rows ?? []).length}
  <DashboardPanel span={span ?? 'full'} subtitle="suggested trucks so stock does not run out" decision="Raise the overdue lines today; hold anything already on the road." {...fr} title={noneDue ? 'Order next' : r?.title ?? ''} rows={() => [['Urgency', 'Warehouse', 'Product', 'Supplier', 'Cases', 'Trucks', 'Order by', 'Arrive by', 'Stock-out', ...(hidden ? [] : [`Est. value (${currency.code})`])], ...(d.rows ?? []).map((x: any) => [x.urgency, x.warehouse, x.product, x.supplier, x.cases, x.trucks, x.orderBy, x.arriveBy, x.stockOutDate ?? '', ...(hidden ? [] : [cvRow(x.estValue)])])]} filename="order-this-week" drill={{ label: 'Raise a purchase order', href: '#/pos/new' }} emptyText="No suggested order this week">
    {#if noneDue}<p class="nodue" role="status"><b>Nothing due this week.</b> Next: order by {day([...d.rows].sort((a: any, b: any) => String(a.orderBy).localeCompare(String(b.orderBy)))[0].orderBy)}.</p>{/if}
    <DataTable plain label="Suggested orders" rows={d.rows ?? []} columns={orderCols} rowKey={idx} onrowclick={() => (location.hash = '/pos/new')} />
    {#if d.byLane?.length}<p class="caption">By lane: {d.byLane.map((l: any) => `${l.lane} ${n0(l.trucks)} truck${l.trucks === 1 ? '' : 's'} · order from ${day(l.firstOrderBy)}`).join(' · ')}.</p>{/if}
  </DashboardPanel>
{:else if key === 'po-pipeline'}
  <DashboardPanel span={span ?? 1} subtitle="click a stage for its orders" decision="Chase the stage with the most value stuck." {...fr} title={r?.title ?? ''} rows={stageRows} filename="po-pipeline" {drill} filterText={stage ? `Stage: ${stage}` : ''}>
    <StageBars label="Purchase orders by stage" {stages} formatValue={money} countLabel="orders" onselect={(s) => (stage = stage === s.label ? null : s.label)} />
    {#if stage}
      <div class="row between sel"><b class="small">{stage}: {items.length} order{items.length === 1 ? '' : 's'}</b><button class="btn btn-ghost btn-sm" onclick={() => (stage = null)}>Clear</button></div>
      <ul class="list">{#each items as x}<li><a href={x.href}><b>{x.ref}</b></a><span class="caption">{x.pair} · {day(x.date)}</span><span class="num small">{n0(x.cases)} cases{x.value != null ? ` · ${money(x.value)}` : ''}</span></li>{:else}<li class="caption">No orders at this stage.</li>{/each}</ul>
    {/if}
  </DashboardPanel>
{:else if key === 'ordered-loaded-delivered'}
  <DashboardPanel span={span ?? 1} subtitle="per order, with the gap at each step" decision="Investigate the order with the largest gap." {...fr} title={r?.title ?? ''} rows={oldRows} filename="ordered-loaded-delivered" {drill}>
    <GroupedBars label="Cases ordered, loaded and delivered per order" categories={cats} {series} unit="cases" format={(n) => n0(n)} gaps={false} height={240} onselect={(c) => { const x = d.rows.find((y: any) => y.ref === c); if (x) openRow(x); }} />
  </DashboardPanel>
{:else if key === 'open-orders'}
  <DashboardPanel span={span ?? 1} subtitle="issued, not fully loaded · oldest first" decision="Load or cancel the oldest orders first." {...fr} title={r?.title ?? ''} rows={() => [['Order', 'Pair', 'Days waiting', 'Trucks loaded', 'Cases'], ...(d.rows ?? []).map((x: any) => [x.ref, x.pair, x.days, `${x.trucksLoaded}/${x.trucks}`, x.cases])]} filename="open-orders" {drill}>
    <DataTable plain label="Open orders" rows={d.rows ?? []} columns={openCols} rowKey={(x) => x.id ?? idx(x)} onrowclick={openRow} />
  </DashboardPanel>
{:else if key === 'plan-vs-actual'}
  <PlanUsedTile />
{:else if key === 'loading-list'}
  <StatRow label="Today's loading" items={[
    { label: 'To load', value: n0((d.rows ?? []).filter((x: any) => x.status === 'To load').length), sub: 'Truck lines', href: '#/trucks?tab=queues' },
    { label: 'Loaded today', value: n0((d.rows ?? []).filter((x: any) => x.status === 'Loaded').length), sub: 'Left the queue', href: '#/trucks?tab=queues' },
    { label: 'In the queue', value: n0((d.queue ?? []).length), sub: 'Trucks waiting', href: '#/trucks?tab=queues' },
  ]} />
  <TruckStage mode="loading" />
  <DashboardPanel span={span ?? 1} subtitle="to load · loaded today, quantities only" decision="Load the next truck in the queue." {...fr} title={r?.title ?? ''} rows={() => [['Order', 'Loading point', 'Truck', 'Driver', 'Ordered (cases)', 'Loaded (cases)', 'Status'], ...(d.rows ?? []).map((x: any) => [x.poRef, x.loadingPoint, x.truck, x.driver, x.ordered, x.loaded ?? '', x.status])]} filename="loading-list" drill={{ label: 'Open the queues', href: '#/trucks?tab=queues' }} empty={!(d.rows ?? []).length && !(d.queue ?? []).length} emptyText="Nothing to load today">
    <ul class="cards">
      {#each d.rows ?? [] as x}
        <li class="lcard"><div class="row between"><b>{x.truck ?? `${x.poRef}`}</b><StatusBadge status={chip(x.status)} label={x.status} /></div>
          <div class="caption">{x.poRef} · {x.loadingPoint}{x.driver ? ` · ${x.driver}` : ''}</div>
          <div class="small">{x.loaded == null ? `${n0(x.ordered)} cases ordered` : `${n0(x.loaded)} of ${n0(x.ordered)} cases · loaded ${dayTime(x.at)}`}</div></li>
      {/each}
    </ul>
    {#if d.queue?.length}<p class="caption">Waiting in the queue: {d.queue.map((q: any) => `#${q.position} ${q.truck}`).join(' · ')}</p>{/if}
  </DashboardPanel>
{:else if key === 'loading-status'}
  <DashboardPanel span={span ?? 1} subtitle="loaded of ordered · documents and photos" decision="Chase missing documents and unfinished loads." {...fr} title={r?.title ?? ''} rows={() => [['Order', 'Pair', 'Ordered', 'Loaded', 'Trucks loaded', 'Documents', 'Photos', 'Stage'], ...(d.rows ?? []).map((x: any) => [x.ref, x.pair, x.ordered, x.loaded ?? '', `${x.trucksLoaded}/${x.trucks}`, x.docs, x.photos, x.stage])]} filename="loading-status" {drill}>
    <ul class="prog">
      {#each d.rows ?? [] as x}
        <li><a href="#/pos/{x.id}" class="row between"><b>{x.ref}</b><span class="caption">{x.pair}</span></a>
          <div class="meter" role="img" aria-label="{pctF(x.pct, 0)} loaded"><span style:width="{Math.min(100, (x.pct ?? 0) * 100)}%"></span></div>
          <div class="row between caption"><span>{x.loaded === null ? 'Not loaded yet' : `${n0(x.loaded)} of ${n0(x.ordered)} cases (${pctF(x.pct, 0)})`} · trucks {x.trucksLoaded}/{x.trucks}</span>
            <span class="icons"><span title="Documents"><FileText size={14} aria-hidden="true" /> {x.docs}</span><span title="Photos"><Camera size={14} aria-hidden="true" /> {x.photos}</span></span></div></li>
      {/each}
    </ul>
  </DashboardPanel>
{:else if key === 'dispatched-today'}
  <DashboardPanel span={span ?? 1} subtitle="left the loading point today" decision="Call any truck that left without a next update." {...fr} title={r?.title ?? ''} rows={() => [['Shipment', 'Truck', 'From', 'To', 'Left at', 'Cases'], ...(d.rows ?? []).map((x: any) => [x.ref, x.truck, x.from, x.to, x.at, x.cases])]} filename="dispatched-today" drill={{ label: 'Open shipments', href: '#/shipments' }} emptyText="No truck left in the last 24 hours">
    {#each groupsOf(d.rows ?? []) as g}
      <h4 class="overline">{g.from}</h4>
      <ul class="list">{#each g.rows as x}<li><a href="#/shipments/{x.id}"><b>{x.truck}</b></a><span class="caption">{x.ref} → {x.to}</span><span class="small">{dayTime(x.at)}</span></li>{/each}</ul>
    {/each}
  </DashboardPanel>
{/if}

{#snippet productCell(x: any)}<b>{x.product}</b><div class="caption">{x.supplier} · {x.lane}</div>{/snippet}
{#snippet orderByCell(x: any)}<StatusBadge status={x.urgency === 'overdue' ? 'bad' : x.urgency === 'this week' ? 'warn' : 'none'} label={day(x.orderBy)} />{/snippet}
{#snippet casesCell(x: any)}{n0(x.cases)}{#if x.trucks > 1}<span class="caption"> · {x.trucks} trucks</span>{/if}{/snippet}
{#snippet refCell(x: any)}<b>{x.ref}</b>{/snippet}
{#snippet waitCell(x: any)}<div class="age"><span class="bar" style:width="{Math.min(100, x.days * 7)}%" class:bad={x.status === 'bad'} class:warn={x.status === 'warn'}></span></div><StatusBadge status={x.status} label="{x.days} d · {tone(x.status)}" />{/snippet}

<style>
  .nodue { margin: 0 0 var(--space-2); font-size: 14px; color: var(--text-muted); } .nodue b { color: var(--text); }
  .sel { margin-top: var(--space-2); }
  .list { list-style: none; margin: var(--space-2) 0 0; padding: 0; }
  .list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--space-3); padding: var(--space-2) 0; border-top: 1px solid var(--border); }
  .list li .caption { grid-column: 1; }
  .cards { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  .lcard { border: 1px solid var(--border); border-radius: var(--radius-md); padding: var(--space-3); display: flex; flex-direction: column; gap: 4px; }
  .prog { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-3); }
  .prog a { color: var(--text); text-decoration: none; }
  .meter { height: 8px; background: var(--surface-sunken); border-radius: 4px; overflow: hidden; margin: 4px 0; }
  .meter span { display: block; height: 100%; background: var(--viz-1); }
  .icons { display: inline-flex; gap: var(--space-3); }
  .icons span { display: inline-flex; align-items: center; gap: 3px; }
  .age { height: 4px; background: var(--surface-sunken); border-radius: 2px; margin-bottom: 4px; max-width: 120px; }
  .age .bar { display: block; height: 100%; border-radius: 2px; background: var(--success); }
  .age .bar.warn { background: var(--warning-solid); }
  .age .bar.bad { background: var(--danger); }
  h4.overline { margin: var(--space-3) 0 0; }
</style>
