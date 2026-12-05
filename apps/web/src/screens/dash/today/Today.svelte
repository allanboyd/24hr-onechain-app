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
  import TruckMap, { truckStanding } from './TruckMap.svelte';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import HandCoins from '@lucide/svelte/icons/hand-coins';
  import Truck from '@lucide/svelte/icons/truck';
  import Banknote from '@lucide/svelte/icons/banknote';
  import Package from '@lucide/svelte/icons/package';
  import Inbox from '@lucide/svelte/icons/inbox';
  import Tag from '@lucide/svelte/icons/tag';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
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
  const STATE: Record<TodayDecision['severity'], string> = { critical: 'Critical', high: 'High', medium: 'Watch', low: 'Clear' };
  const decRows = () => [['Decision', 'State', 'Count', `Value (${currency.code})`, 'Detail', 'Owner', 'Link'], ...(d?.decisions ?? []).map((x) => [x.label, STATE[x.severity], x.count ?? '-', cvRow(x.value), x.detail, x.owner, x.href])];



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
  // V3-40: Home's loading lanes. In line = issued, not loading yet; Loading now = some trucks loaded; Loaded = all loaded, on the road
  type PoItem = { id: string; ref: string; href: string; cases: number; pair: string; date: string };
  const LANES = [
    { key: 'line', label: 'In line to load', tone: 'warning', stages: ['Created', 'Sent to supplier'] },
    { key: 'now', label: 'Loading now', tone: 'info', stages: ['Loading'] },
    { key: 'done', label: 'Loaded', tone: 'success', stages: ['On the road'] },
  ] as const;
  const laneItems = (names: readonly string[]) => (stages as { label: string; items?: PoItem[] }[]).filter((x) => names.includes(x.label)).flatMap((x) => x.items ?? []).sort((a, b) => (a.date < b.date ? 1 : -1));
</script>

{#snippet stat(href: string, tone: string, Icon: typeof Truck, label: string, value: string, unit: string, sub: string)}
  <a class="stat tone-{tone}" {href}>
    <span class="si"><Icon size={18} aria-hidden="true" /></span><ArrowUpRight class="go" size={16} aria-hidden="true" />
    <span class="lbl">{label}</span>
    <span class="vl"><b>{value}</b>{#if unit && value !== '-'}<small>{unit}</small>{/if}</span>
    <span class="sb">{sub}</span>
  </a>
{/snippet}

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
      <b class="big">{d.profit.value == null ? 'No sales yet' : `${currency.code} ${full(d.profit.value)}`}</b>
    </div>
  </section>
  <h3 class="moving">What is moving</h3>
  <div class="stats four">
    {@render stat('#/pos', 'info', FileText, 'Issued POs', stages.length ? count(poCount) : '-', 'orders', onRoad ? `${count(onRoad)} on the road` : 'Open orders')}
    {@render stat('#/shipments', 'warning', Truck, 'Trucks on the way', d.trucks.value == null ? '-' : count(d.trucks.value), 'trucks', `${d.trucks.arrivingToday} arrive today${d.trucks.delayed ? ` · ${d.trucks.delayed} delayed` : ''}`)}
    {@render stat('#/transport-costs', 'danger', CircleDollarSign, 'Transport expenses', d.spend.transport == null ? '-' : full(d.spend.transport), currency.code, 'Trucks loaded in this period')}
    {@render stat('#/stock', 'success', Warehouse, 'Stock, incl. received', d.stock ? count(d.stock.cases) : '-', 'cases', d.stock?.value == null ? 'On hand' : `worth ${moneyVal(d.stock.value)}`)}
  </div>
  <div class="stats two">
    {@render stat('#/warehouse-expenses', 'danger', ReceiptText, 'Warehouse expenses', d.spend.warehouse == null ? '-' : full(d.spend.warehouse), currency.code, 'This period')}
    {@render stat('#/sales', 'info', ShoppingCart, 'Sales', d.sales.value == null ? '-' : full(d.sales.value), currency.code, 'This period')}
  </div>
  <div class="map-slot">
    <TodayCard title="Trucks" caption="Where they are now" updatedAt={res?.freshness ?? null} rows={truckRows} filename="trucks-now" empty={!onMap.length} emptyText="No trucks on the road" drill={{ label: 'Open shipments', href: '#/shipments' }} viewToggle fill>
      {#snippet tableView()}
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Truck</th><th>Where</th><th>Standing</th></tr></thead>
          <tbody>{#each onMap as sh (sh.id)}<tr><td>{lookup.truck(legOf(sh)?.truckId ?? '')?.reg ?? '-'}</td><td>{placeOf(sh)}</td><td>{truckStanding(sh)}</td></tr>{/each}</tbody>
        </table></div>
      {/snippet}
      <TruckMap items={onMap} />
    </TodayCard>
  </div>
  </div>

  <div class="graphs">
    <div class="wide">
      <TodayCard title="Decisions" tone="attention" caption="Six things to clear" updatedAt={res?.freshness ?? null} rows={decRows} filename="decisions-today" viewToggle>
        {#snippet tableView()}
          <div class="table-wrap"><table class="table">
            <thead><tr><th>Decision</th><th class="num">Count</th><th>Owner</th></tr></thead>
            <tbody>{#each d.decisions as x}<tr><td>{x.label}</td><td class="num">{x.count ?? '-'}</td><td>{x.owner}</td></tr>{/each}</tbody>
          </table></div>
        {/snippet}
        <ul class="dec">
          {#each d.decisions as x (x.key)}
            {@const Icon = ICON[x.key]}
            <li class="sev-{x.severity}"><a href={x.href}>
              <span class="ic"><Icon size={16} aria-hidden="true" /></span>
              <span class="tx"><b>{x.label}</b><span>{x.detail}</span></span>
              <span class="st">{STATE[x.severity]}</span>
              <span class="ct"><b>{x.count ?? '-'}</b></span>
              <ChevronRight size={15} class="chev" aria-hidden="true" />
            </a></li>
          {/each}
        </ul>
      </TodayCard>
    </div>
    <div class="wide">
      <section class="card lanes" aria-labelledby="lanes-h">
        <header><h3 id="lanes-h">Loading, order by order</h3><a href="#/shipments">Open shipments</a></header>
        {#each LANES as l (l.key)}{@const xs = laneItems(l.stages)}
          <div class="lane tone-{l.tone}">
            <div class="lh"><b>{l.label}</b><span class="n">{xs.length}</span></div>
            {#each xs.slice(0, 3) as x (x.id)}<a class="po" href={x.href}><b>{x.ref}</b><span>{x.pair.split('\u2013').at(-1)?.trim()} · {count(x.cases)} cases</span></a>
            {:else}<p class="none">None</p>{/each}
            {#if xs.length > 3}<a class="more" href="#/pos">{xs.length - 3} more</a>{/if}
          </div>
        {/each}
      </section>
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
  .profit header, .lanes header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); } .profit h3 { margin: 0; font-size: 17px; } .profit header a { font-size: 13px; font-weight: 600; color: var(--link); }
  .pf { display: flex; align-items: center; gap: var(--space-6); min-width: 0; }
  .ring { flex: none; width: 112px; height: 112px; } .ring .trk { fill: none; stroke: var(--surface-sunken); stroke-width: 11; } .ring .arc { fill: none; stroke: var(--success); stroke-width: 11; stroke-linecap: round; }
  .loss .ring .arc { stroke: var(--danger); } .ring text { text-anchor: middle; fill: var(--success); } .loss .ring text { fill: var(--danger); } .ring .rv { font: 800 24px var(--ff-display); } .ring .rl { font: 600 11px var(--ff-body); fill: var(--text-muted); }
  .big { font: 800 clamp(28px, 3.4vw, 46px)/1.1 var(--ff-display); color: var(--success); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; min-width: 0; overflow-wrap: anywhere; } .loss .big { color: var(--danger); }
  .moving { margin: var(--space-2) 0 0; font-size: 17px; }
  .stats { display: grid; gap: var(--space-3); } .stats.four { grid-template-columns: repeat(4, minmax(0, 1fr)); } .stats.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat { --t: var(--info); --ts: var(--info-subtle); position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: var(--space-4); border: 1px solid color-mix(in srgb, var(--t) 28%, transparent); border-radius: var(--radius-lg); background: linear-gradient(135deg, color-mix(in srgb, var(--ts) 45%, var(--surface)), var(--ts)); color: var(--text); text-decoration: none; transition: box-shadow .15s, transform .15s; }
  .stat:hover { box-shadow: var(--elevation-2); transform: translateY(-1px); } .stat:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .stat .si { display: grid; place-items: center; width: 36px; height: 36px; margin-bottom: var(--space-3); border-radius: var(--radius-md); background: var(--surface); color: var(--t); box-shadow: 0 1px 2px rgb(0 0 0 / .06); }
  .stat :global(.go) { position: absolute; top: var(--space-4); right: var(--space-4); color: var(--text-muted); }
  .stat .lbl { font-size: 13px; font-weight: 600; color: var(--text-muted); }
  .stat .vl { display: flex; align-items: baseline; gap: 6px; min-width: 0; } .stat .vl b { font: 800 26px/1.2 var(--ff-display); font-variant-numeric: tabular-nums; } .stat .vl small { font-size: 13px; font-weight: 600; color: var(--text-muted); }
  .stat .sb { font-size: 12.5px; font-weight: 600; color: var(--t); line-height: 1.35; }
  .lanes { display: flex; flex-direction: column; gap: var(--space-3); width: 100%; padding: var(--space-5); }
  .lanes header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); } .lanes h3 { margin: 0; font-size: 17px; } .lanes header a { font-size: 13px; font-weight: 600; color: var(--link); }
  .lane { --t: var(--info); --ts: var(--info-subtle); display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border: 1px solid color-mix(in srgb, var(--t) 28%, transparent); border-radius: var(--radius-lg); background: linear-gradient(135deg, color-mix(in srgb, var(--ts) 45%, var(--surface)), var(--ts)); }
  .lane .lh { display: flex; justify-content: space-between; align-items: center; } .lane .lh b { color: var(--t); font-size: 14px; } .lane .n { min-width: 24px; padding: 1px 8px; border-radius: var(--radius-full); background: var(--surface); color: var(--t); font: 700 12px/18px var(--ff-body); text-align: center; }
  .po { display: flex; flex-direction: column; padding: 8px var(--space-3); border-radius: var(--radius-md); background: color-mix(in srgb, var(--surface) 82%, transparent); color: var(--text); text-decoration: none; } .po:hover { background: var(--surface); }
  .po b { font-size: 13px; font-weight: 700; } .po span { font-size: 12.5px; color: var(--text-muted); }
  .lane .none { margin: 0; font-size: 13px; color: var(--text-muted); } .lane .more { font-size: 12.5px; font-weight: 600; color: var(--t); }
  /* the colour of a card or a lane: after their defaults, so it wins */
  .stat.tone-warning, .lane.tone-warning { --t: var(--warning); --ts: var(--warning-subtle); } .stat.tone-success, .lane.tone-success { --t: var(--success); --ts: var(--success-subtle); } .stat.tone-danger, .lane.tone-danger { --t: var(--danger); --ts: var(--danger-subtle); }
  .sk { display: grid; gap: 14px; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: var(--space-4); }
  .skel { height: 118px; }

  .graphs { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); align-items: stretch; }
  .graphs > div { display: flex; min-width: 0; }
  .graphs > .wide { grid-column: 1 / -1; }
  .graphs > div > :global(.tc) { flex: 1; width: 100%; }
  .dec { display: grid; grid-template-columns: 1fr; }

  .dec { list-style: none; margin: 0; padding: 0; }
  .dec li { border-top: 1px solid color-mix(in srgb, var(--text-on-primary) 22%, transparent); }
  .dec li:first-child { border-top: 0; }
  .dec a { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto auto 14px; align-items: center; gap: var(--space-2); padding: 8px 0; color: var(--text-on-primary); text-decoration: none; }
  .dec a:hover b { text-decoration: underline; }
  .dec :global(.chev) { color: var(--text-on-primary-muted); }
  .dec .ic { display: grid; place-items: center; width: 30px; height: 30px; border-radius: var(--radius-md); background: color-mix(in srgb, currentColor 18%, transparent); }
  /* Urgency, read on the navy card in light mode and the blue card in dark mode. */
  .dec .sev-critical .ic, .dec .sev-critical .st, .dec .sev-critical .ct b { color: color-mix(in srgb, var(--danger) 62%, white); }
  .dec .sev-high .ic, .dec .sev-high .st, .dec .sev-high .ct b { color: var(--warning-solid); }
  .dec .sev-medium .ic, .dec .sev-medium .st, .dec .sev-medium .ct b { color: color-mix(in srgb, var(--warning-solid) 68%, white); }
  .dec .sev-low .ic, .dec .sev-low .st, .dec .sev-low .ct b { color: color-mix(in srgb, var(--success) 52%, white); }
  :global([data-theme='dark']) .dec .sev-critical .ic, :global([data-theme='dark']) .dec .sev-critical .st, :global([data-theme='dark']) .dec .sev-critical .ct b { color: var(--danger); }
  :global([data-theme='dark']) .dec .sev-high .ic, :global([data-theme='dark']) .dec .sev-high .st, :global([data-theme='dark']) .dec .sev-high .ct b { color: var(--warning-solid); }
  :global([data-theme='dark']) .dec .sev-medium .ic, :global([data-theme='dark']) .dec .sev-medium .st, :global([data-theme='dark']) .dec .sev-medium .ct b { color: var(--on-primary-accent); }
  :global([data-theme='dark']) .dec .sev-low .ic, :global([data-theme='dark']) .dec .sev-low .st, :global([data-theme='dark']) .dec .sev-low .ct b { color: var(--success); }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .dec .sev-critical .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-critical .st,
    :global(:root:not([data-theme='light'])) .dec .sev-critical .ct b { color: var(--danger); }
    :global(:root:not([data-theme='light'])) .dec .sev-high .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-high .st,
    :global(:root:not([data-theme='light'])) .dec .sev-high .ct b { color: var(--warning-solid); }
    :global(:root:not([data-theme='light'])) .dec .sev-medium .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-medium .st,
    :global(:root:not([data-theme='light'])) .dec .sev-medium .ct b { color: var(--on-primary-accent); }
    :global(:root:not([data-theme='light'])) .dec .sev-low .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-low .st,
    :global(:root:not([data-theme='light'])) .dec .sev-low .ct b { color: var(--success); }
  }
  .tx { display: flex; flex-direction: column; min-width: 0; font-size: 11px; color: var(--text-on-primary-muted); }
  .tx b { font-size: 13px; font-weight: 600; color: var(--text-on-primary); line-height: 1.3; }
  .tx > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
  .st { justify-self: end; padding: 0; border-radius: 0; font-size: 12px; font-weight: 700; background: transparent; }
  .ct b { font-size: 16px; font-variant-numeric: tabular-nums; }

  @media (max-width: 1280px) {
    .band { grid-template-columns: 1fr; }
  }
  @media (max-width: 1100px) {
    .stats.four, .stats.two, .sk { grid-template-columns: 1fr 1fr; }
    .graphs { grid-template-columns: 1fr; }
  }
</style>
