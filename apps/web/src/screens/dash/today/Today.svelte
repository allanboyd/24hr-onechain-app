<script lang="ts">
  // Directors' Overview: stats and the truck map on the left (60), decisions and the loading lanes on the right (40).
  import { dashboards, lookup, shipments, type DashFilter, type DashResponse, type DashResult, type Shipment } from '@btw/api';
  import type { TodayData, TodayDecision } from '@btw/api/dashboards';
  import { watch } from '../../../lib/load.svelte';
  import ErrorState from '../../../components/ErrorState.svelte';
  import { compact } from '../../../components/charts/scale';
  import { currency, cv, cvRow } from '../fmt.svelte';
  import '../../../components/dashboard/report.css';
  import TodayCard from './TodayCard.svelte';
  import { DataTable, type Column } from '../../../components/page';
  import TruckMap, { truckStanding } from './TruckMap.svelte';
  import StatCard from './StatCard.svelte';
  import LoadingLanes from './LoadingLanes.svelte';
  import DecisionList, { SEVERITY } from './DecisionList.svelte';
  import HandCoins from '@lucide/svelte/icons/hand-coins';
  import Truck from '@lucide/svelte/icons/truck';
  import Banknote from '@lucide/svelte/icons/banknote';
  import Package from '@lucide/svelte/icons/package';
  import Inbox from '@lucide/svelte/icons/inbox';
  import Tag from '@lucide/svelte/icons/tag';
  import CircleDollarSign from '@lucide/svelte/icons/circle-dollar-sign';
  import ReceiptText from '@lucide/svelte/icons/receipt-text';
  import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
  import FileText from '@lucide/svelte/icons/file-text';
  import Warehouse from '@lucide/svelte/icons/warehouse';

  let { filter, onload }: { filter: DashFilter; onload?: (options: DashResponse['options']) => void } = $props();

  let res = $state<DashResult<TodayData> | null>(null);
  let extra = $state<DashResponse['results']>({});
  let trips = $state<Shipment[] | null>(null);
  const w = watch(async () => {
    const [r, list] = await Promise.all([
      dashboards.get(['director-today', 'po-pipeline'], filter),
      shipments.list().catch(() => [] as Shipment[]),
    ]);
    res = (r.results['director-today'] as DashResult<TodayData>) ?? null;
    extra = r.results;
    trips = list;
    onload?.(r.options);
  }, () => JSON.stringify(filter));
  const d = $derived(res?.data ?? null);

  const amount = (usd: number) => compact(cv(usd));

  const ICON: Record<TodayDecision['key'], typeof Truck> = { approvals: HandCoins, trucks: Truck, fees: Banknote, stock: Package, acks: Inbox, prices: Tag };
  const decRows = () => [['Decision', 'State', 'Count', `Value (${currency.code})`, 'Detail', 'Owner', 'Link'], ...(d?.decisions ?? []).map((x) => [x.label, SEVERITY[x.severity], x.count ?? '-', cvRow(x.value), x.detail, x.owner, x.href])];



  const decCols: Column<TodayDecision>[] = [
    { key: 'label', label: 'Decision', value: (x) => x.label },
    { key: 'count', label: 'Count', align: 'right', value: (x) => x.count ?? null },
    { key: 'owner', label: 'Owner', value: (x) => x.owner },
  ];
  const tripCols: Column<Shipment>[] = [
    { key: 'truck', label: 'Truck', value: (sh) => lookup.truck(legOf(sh)?.truckId ?? '')?.reg ?? null },
    { key: 'where', label: 'Where', value: (sh) => placeOf(sh) },
    { key: 'standing', label: 'Standing', value: (sh) => truckStanding(sh) },
  ];
  const moving = $derived((trips ?? []).filter((s) => s.status !== 'Acknowledged' && s.status !== 'Cancelled'));
  const legOf = (sh: Shipment) => sh.legs.find((l) => l.status !== 'Acknowledged' && l.status !== 'Cancelled') ?? sh.legs.at(-1);
  const placeOf = (sh: Shipment) => {
    const leg = legOf(sh);
    const hit = leg ? [...leg.passes].reverse().find((p) => p.arrivedAt) ?? leg.passes[0] : undefined;
    return (hit ? lookup.checkpoint(hit.checkpointId)?.name : '')?.split(' (')[0] || 'On the road';
  };
  const onMap = $derived([...moving].sort((a, b) => {
    const at = (sh: Shipment) => {
      const leg = legOf(sh);
      const times = [leg?.lastPing?.at, ...(leg?.passes.map((p) => p.arrivedAt) ?? [])].filter(Boolean) as string[];
      return Math.max(0, ...times.map((t) => Date.parse(t)));
    };
    return at(b) - at(a);
  }).slice(0, 5));
  const truckRows = () => [['Truck', 'Where', 'Standing'], ...onMap.map((sh) => [lookup.truck(legOf(sh)?.truckId ?? '')?.reg ?? '-', placeOf(sh), truckStanding(sh)])];

  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  /** whole amounts while they read easily, then 3.1M */
  const full = (usd: number) => { const v = cv(usd); return Math.abs(v) >= 1e6 ? compact(v) : Math.round(v).toLocaleString('en-US'); };
  const pct = (m: number | null | undefined) => (m == null ? '-' : `${Math.round(m * 100)}%`);
  const moneyVal = (usd: number | null | undefined) => (usd == null ? '-' : `${currency.code} ${amount(usd)}`);
  const stages = $derived(((extra['po-pipeline']?.data as { stages?: { label: string; count: number; items?: { pair: string }[] }[] } | undefined)?.stages) ?? []);
  const openStages = $derived(stages.filter((s) => s.label !== 'Delivered'));
  const poCount = $derived(openStages.reduce((a, s) => a + s.count, 0));
  const onRoad = $derived(stages.find((s) => s.label === 'On the road')?.count ?? 0);
</script>


<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !d && w.loading}
  <div class="sk">{#each Array(7) as _, i (i)}<div class="card skel"></div>{/each}</div>
{:else if d}
  <div class="band" class:busy={w.loading}>
  <div class="side">
  <section class="card profit" class:loss={(d.profit.value ?? 0) < 0} aria-labelledby="pf-h">
    <header><h3 id="pf-h">Profit</h3><a href="#/management/perf">Open full report</a></header>
    <div class="pf">
      <svg class="ring" viewBox="0 0 120 120" role="img" aria-label="{pct(d.profit.margin)} of sales"><circle cx="60" cy="60" r="50" class="trk" /><circle cx="60" cy="60" r="50" class="arc" pathLength="100" stroke-dasharray="{Math.max(0, Math.min(100, (d.profit.margin ?? 0) * 100))} 100" transform="rotate(-90 60 60)" />
        <text x="60" y="58" class="rv">{pct(d.profit.margin)}</text><text x="60" y="78" class="rl">of sales</text></svg>
      <!-- V3-49 (UI-A20): no sales is a quiet note, not a green headline -->
      {#if d.profit.value == null}<p class="nosales"><b>No sales yet</b><span class="caption">Profit shows once sales are recorded in this period.</span></p>
      {:else}<b class="big">{`${currency.code} ${full(d.profit.value)}`}</b>{/if}
    </div>
  </section>
  <h3 class="moving">What is moving</h3>
  <div class="stats four">
    <StatCard href={'#/pos'} tone={'info'} icon={FileText} label={'Issued POs'} value={stages.length ? count(poCount) : '-'} unit={'orders'} sub={onRoad ? `${count(onRoad)} on the road` : 'Open orders'} />
    <StatCard href={'#/shipments'} tone={'warning'} icon={Truck} label={'Trucks on the way'} value={d.trucks.value == null ? '-' : count(d.trucks.value)} unit={'trucks'} sub={`${d.trucks.arrivingToday} arrive today${d.trucks.delayed ? ` · ${d.trucks.delayed} delayed` : ''}`} />
    <StatCard href={'#/trucks?tab=costs'} tone={'danger'} icon={CircleDollarSign} label={'Transport expenses'} value={d.spend.transport == null ? '-' : full(d.spend.transport)} unit={currency.code} sub={'Trucks loaded in this period'} />
    <StatCard href={'#/stock'} tone={'success'} icon={Warehouse} label={'Stock, incl. received'} value={d.stock ? count(d.stock.cases) : '-'} unit={'cases'} sub={d.stock?.value == null ? 'On hand' : `worth ${moneyVal(d.stock.value)}`} />
  </div>
  <div class="stats two">
    <StatCard href={'#/warehouse-expenses'} tone={'danger'} icon={ReceiptText} label={'Warehouse expenses'} value={d.spend.warehouse == null ? '-' : full(d.spend.warehouse)} unit={currency.code} sub={'This period'} />
    <StatCard href={'#/sales'} tone={'info'} icon={ShoppingCart} label={'Sales'} value={d.sales.value == null ? '-' : full(d.sales.value)} unit={currency.code} sub={'This period'} />
  </div>
  <div class="map-slot">
    <TodayCard title="Trucks" caption="Where they are now" updatedAt={res?.freshness ?? null} rows={truckRows} filename="trucks-now" empty={!onMap.length} emptyText="No trucks on the road" drill={{ label: 'Open shipments', href: '#/shipments' }} viewToggle fill>
      {#snippet tableView()}
        <DataTable plain label="Trucks on the road" rows={onMap} columns={tripCols} rowKey={(sh) => sh.id} />
      {/snippet}
      <TruckMap items={onMap} />
    </TodayCard>
  </div>
  </div>

  <div class="graphs">
    <div class="wide">
      <TodayCard title="Decisions" tone="attention" caption="Six things to clear" updatedAt={res?.freshness ?? null} rows={decRows} filename="decisions-today" viewToggle>
        {#snippet tableView()}
          <DataTable plain label="Decisions" rows={d.decisions} columns={decCols} rowKey={(x) => x.key} />
        {/snippet}
        <DecisionList items={d.decisions.map((x) => ({ ...x, icon: ICON[x.key] }))} />
      </TodayCard>
    </div>
    <div class="wide">
      <LoadingLanes stages={stages as never} />
    </div>
  </div>
  </div>

{/if}

<style>
  .busy { opacity: 0.6; transition: opacity 0.2s; }
  .band { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); /* V3-40: 60 stats and map, 40 decisions and charts */ gap: var(--space-4); align-items: stretch; margin-bottom: var(--space-4); }
  .side { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; min-height: 100%; }
  .map-slot { display: flex; flex: 1; min-width: 0; min-height: 240px; }
  .map-slot > :global(.tc) { flex: 1; width: 100%; }
  .profit { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-5); border-top: 4px solid var(--success); }
  .profit.loss { border-top-color: var(--danger); }
  .profit header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); } .profit h3 { margin: 0; font-size: 17px; } .profit header a { font-size: 13px; font-weight: 600; color: var(--link); }
  .pf { display: flex; align-items: center; gap: var(--space-6); min-width: 0; }
  .ring { flex: none; width: 112px; height: 112px; } .ring .trk { fill: none; stroke: var(--surface-sunken); stroke-width: 11; } .ring .arc { fill: none; stroke: var(--success); stroke-width: 11; stroke-linecap: round; }
  .nosales { display: flex; flex-direction: column; gap: 2px; margin: 0; } .nosales b { font-size: var(--fs-h4); color: var(--text-muted); }
  .loss .ring .arc { stroke: var(--danger); } .ring text { text-anchor: middle; fill: var(--success); } .loss .ring text { fill: var(--danger); } .ring .rv { font: 800 24px var(--ff-display); } .ring .rl { font: 600 11px var(--ff-body); fill: var(--text-muted); }
  .big { font: 800 clamp(28px, 3.4vw, 46px)/1.1 var(--ff-display); color: var(--success); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; min-width: 0; overflow-wrap: anywhere; } .loss .big { color: var(--danger); }
  .moving { margin: var(--space-2) 0 0; font-size: 17px; }
  .stats { display: grid; gap: var(--space-3); } .stats.four { grid-template-columns: repeat(4, minmax(0, 1fr)); } .stats.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sk { display: grid; gap: 14px; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: var(--space-4); }
  .skel { height: 118px; }

  .graphs { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); align-items: stretch; }
  .graphs > div { display: flex; min-width: 0; }
  .graphs > .wide { grid-column: 1 / -1; }
  .graphs > div > :global(.tc) { flex: 1; width: 100%; }


  @media (max-width: 1280px) {
    .band { grid-template-columns: 1fr; }
  }
  @media (max-width: 1100px) {
    .stats.four, .stats.two, .sk { grid-template-columns: 1fr 1fr; }
    .graphs { grid-template-columns: 1fr; }
  }
</style>
