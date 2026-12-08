<script lang="ts">
  // V3-42: the warehouse manager's Home (Yonas, Asie). Left (60): what arrives, what is held, the map of trucks coming
  // in. Right (40): the decisions (sign, stock, late trucks, goods transfers) and the arrivals lane by lane.
  import { dashboards, shipments, type DashFilter, type DashResponse, type DashResult, type Shipment } from '@btw/api';
  import type { WarehouseToday } from '@btw/api/dashboards';
  import { watch } from '../../../lib/load.svelte';
  import ErrorState from '../../../components/ErrorState.svelte';
  import './home.css';
  import TodayCard from './TodayCard.svelte';
  import TruckMap from './TruckMap.svelte';
  import StatCard from './StatCard.svelte';
  import Lanes, { type Lane } from './Lanes.svelte';
  import DecisionList, { type DecisionItem } from './DecisionList.svelte';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import Truck from '@lucide/svelte/icons/truck';
  import Clock from '@lucide/svelte/icons/clock';
  import Boxes from '@lucide/svelte/icons/boxes';
  import PackageX from '@lucide/svelte/icons/package-x';
  import PackageMinus from '@lucide/svelte/icons/package-minus';
  import ClipboardList from '@lucide/svelte/icons/clipboard-list';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

  let { filter, onload }: { filter: DashFilter; onload?: (options: DashResponse['options']) => void } = $props();
  type Row = { shipmentId: string; ref: string; truck: string; warehouse: string; from: string; eta: string; late: number; toAcknowledge: boolean; cases?: number };
  let res = $state<DashResponse['results']>({});
  let trips = $state<Shipment[] | null>(null);
  const w = watch(async () => {
    const [r, list] = await Promise.all([dashboards.get(['warehouse-today', 'incoming'], filter), shipments.list().catch(() => [] as Shipment[])]);
    res = r.results; trips = list; onload?.(r.options);
  }, () => JSON.stringify(filter));

  const data = <T,>(k: string) => (res[k as keyof typeof res] as DashResult<T> | undefined)?.data;
  const wt = $derived(data<WarehouseToday>('warehouse-today'));
  const rows = $derived(data<{ rows?: Row[] }>('incoming')?.rows ?? []);
  const toSign = $derived(rows.filter((r) => r.toAcknowledge));
  const late = $derived(rows.filter((r) => !r.toAcknowledge && r.late > 0));
  const onTime = $derived(rows.filter((r) => !r.toAcknowledge && !(r.late > 0)));
  const ids = $derived(new Set(rows.map((r) => r.shipmentId)));
  const coming = $derived((trips ?? []).filter((s) => ids.has(s.id) && s.status !== 'Acknowledged').slice(0, 12));
  const rx = $derived(wt?.reexports ?? null);
  // V3-46 (RC-3): products under 14 days of cover or sold out, the same rule and days as the stock lists ("Low · 5 d")
  const lowCount = $derived((wt?.stock.risk ?? 0) + (wt?.stock.low ?? 0));
  const lowItems = $derived((wt?.stock.items ?? []).slice(0, lowCount));
  const coverText = (x: { cover: number | null; held: number }) => (x.held <= 0 ? 'out of stock' : x.cover === null ? 'low' : `${x.cover} d left`);

  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  /** 1 truck, 2 trucks (QA: the unit followed the number) */
  const per = (n: number | null | undefined, one: string, many: string) => (n === 1 ? one : many);
  const sev = (n: number, high: DecisionItem['severity']): DecisionItem['severity'] => (n > 0 ? high : 'low');
  const list = (xs: string[]) => xs.slice(0, 3).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '');
  const decisions = $derived<DecisionItem[]>([
    { key: 'sign', icon: PenLine, label: 'Sign for arrived trucks', detail: toSign.length ? list(toSign.map((r) => r.truck)) : 'Nothing to sign', count: toSign.length, severity: sev(toSign.length, 'critical'), href: toSign.length ? `#/shipments/${toSign[0].shipmentId}?receive=1` : '#/shipments' },
    { key: 'risk', icon: PackageX, label: 'Low stock, order or move more', detail: lowCount ? list(lowItems.map((x) => x.label)) : 'No product low', count: wt ? lowCount : null, severity: sev(lowCount, 'high'), href: '#/stock' },
    { key: 'late', icon: Clock, label: 'Trucks running late', detail: late.length ? list(late.map((r) => r.truck)) : 'All on time', count: late.length, severity: sev(late.length, 'medium'), href: '#/shipments' },
    { key: 'count', icon: ClipboardList, label: 'Stock to count', detail: wt?.stock.nosales ? 'No sales in 30 days: check what is on the shelf' : 'Nothing to count', count: wt?.stock.nosales ?? null, severity: sev(wt?.stock.nosales ?? 0, 'medium'), href: '#/stock' },
    { key: 'loss', icon: PackageMinus, label: 'Damaged or short, 30 days', detail: wt ? `${count(wt.losses.damaged)} damaged · ${count(wt.losses.short)} short${wt.losses.topCause ? ` · mostly ${wt.losses.topCause.toLowerCase()}` : ''}` : '-', count: wt ? wt.losses.damaged + wt.losses.short : null, severity: sev(wt ? wt.losses.damaged + wt.losses.short : 0, 'medium'), href: '#/dashboards/deliveries' },
    ...(rx ? [{ key: 'rx', icon: ArrowLeftRight, label: 'Goods transfers without a follow-up', detail: rx.noOwner ? `${rx.noOwner} of ${rx.open} open transfers` : rx.open ? `${rx.open} open, all followed` : 'No open transfers', count: rx.noOwner, severity: sev(rx.noOwner, 'medium'), href: '#/re-exports' }] : []),
  ].sort((a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.severity) - ['critical', 'high', 'medium', 'low'].indexOf(b.severity)));
  const decRows = () => [['Decision', 'Count', 'Detail', 'Link'], ...decisions.map((x) => [x.label, x.count ?? '-', x.detail, x.href])];
  /** 6 h, 36 h, then days (QA: "882 h late" was hard to read) */
  const lateBy = (h: number) => (h < 48 ? `${count(h)} h` : `${Math.floor(h / 24)} days`);
  const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const item = (r: Row) => ({ id: r.shipmentId, title: r.truck, sub: `${r.ref} · ${r.warehouse}${r.cases ? ` · ${count(r.cases)} cases` : ''}${r.toAcknowledge ? '' : ` · ${r.late > 0 ? `${lateBy(r.late)} late` : `due ${when(r.eta)}`}`}`, href: `#/shipments/${r.shipmentId}${r.toAcknowledge ? '?receive=1' : ''}` }); // V3-46 (RC-1): opens Receive goods
  const lanes = $derived<Lane[]>([
    { key: 'sign', label: 'Arrived, to sign', tone: 'warning', items: toSign.map(item) },
    { key: 'way', label: 'On the way, on time', tone: 'info', items: onTime.map(item) },
    { key: 'late', label: 'On the way, late', tone: 'danger', items: late.map(item) },
  ]);
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !w.loaded && !res['warehouse-today' as keyof typeof res]}
  <div class="hb-sk">{#each Array(6) as _, i (i)}<div class="card"></div>{/each}</div>
{:else}
  <div class="hb-band" class:hb-busy={w.loading}>
    <div class="hb-side">
      {#if lowCount}
        <a class="low-note" href="#/stock" aria-label="Open stock">
          <TriangleAlert size={18} aria-hidden="true" />
          <span><strong>Low stock: {lowCount} {per(lowCount, 'product', 'products')}</strong>
            <span class="caption">{lowItems.slice(0, 4).map((x) => `${x.label}, ${count(Math.max(0, x.held))} cases, ${coverText(x)}`).join(' · ')}{lowCount > 4 ? ` · ${lowCount - 4} more` : ''}</span></span>
        </a>
      {/if}
      <h3 class="hb-h">Your warehouse</h3>
      <div class="hb-stats">
        <StatCard href="#/shipments" tone={toSign.length ? 'warning' : 'success'} icon={PenLine} label="To sign" value={count(toSign.length)} unit={per(toSign.length, 'truck', 'trucks')} sub={toSign.length ? `${count(wt?.sign.cases)} cases waiting` : 'Nothing waiting'} />
        <StatCard href="#/shipments" tone="info" icon={Truck} label="Arriving this week" value={count(wt?.arriving.trucks)} unit={per(wt?.arriving.trucks, 'truck', 'trucks')} sub={`${count(wt?.arriving.cases)} cases`} />
        <StatCard href="#/shipments" tone={late.length ? 'danger' : 'success'} icon={Clock} label="Running late" value={count(late.length)} unit={per(late.length, 'truck', 'trucks')} sub={late.length ? 'Behind the expected time' : 'All on time'} />
      </div>
      <div class="hb-stats">
        <StatCard href="#/stock" tone={wt?.stock.risk ? 'danger' : lowCount ? 'warning' : 'success'} icon={PackageX} label="Low stock" value={count(wt ? lowCount : null)} unit={per(lowCount, 'product', 'products')} sub={wt?.stock.risk ? `${wt.stock.risk} under 7 days or out` : 'Under 14 days of cover'} />
        <StatCard href="#/stock" tone="warning" icon={Boxes} label="Not selling" value={count(wt?.stock.nosales)} unit={per(wt?.stock.nosales, 'product', 'products')} sub={wt?.stock.over ? `${wt.stock.over} overstocked` : 'No sales in 30 days'} />
        {#if rx}<StatCard href="#/re-exports" tone="info" icon={ArrowLeftRight} label="Goods transfers" value={count(rx.open)} unit="open" sub={rx.noOwner ? `${rx.noOwner} without a follow-up` : rx.open ? 'All followed' : 'None open'} />
        {:else}<StatCard href="#/dashboards/deliveries" tone={wt && wt.losses.damaged + wt.losses.short ? 'danger' : 'success'} icon={PackageMinus} label="Damaged or short" value={count(wt ? wt.losses.damaged + wt.losses.short : null)} unit={per(wt ? wt.losses.damaged + wt.losses.short : null, 'case', 'cases')} sub="Last 30 days" />{/if}
      </div>
      <div class="hb-map">
        <TodayCard title="Trucks coming in" caption="Press a truck to see its order" empty={!coming.length} emptyText="No truck on the way to you" drill={{ label: 'Open shipments', href: '#/shipments' }} fill>
          <TruckMap items={coming} />
        </TodayCard>
      </div>
    </div>
    <div class="hb-right">
      <TodayCard title="Decisions" tone="attention" caption="Yours to clear" rows={decRows} filename="warehouse-decisions"><DecisionList items={decisions} /></TodayCard>
      <Lanes title="Arrivals" link={{ label: 'Open shipments', href: '#/shipments' }} {lanes} />
    </div>
  </div>
{/if}

<style>
  /* V3-46: a light wash of the warning colour with the icon in that colour (no side bar, AGENTS §4) */
  .low-note { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-3); border-radius: var(--radius-lg); background: var(--warning-subtle); color: var(--text); text-decoration: none; margin-bottom: var(--space-3); }
  .low-note :global(svg) { color: var(--warning); flex: none; margin-top: 2px; }
  .low-note span { display: flex; flex-direction: column; gap: 2px; }
  .low-note strong { color: var(--warning); }
</style>
