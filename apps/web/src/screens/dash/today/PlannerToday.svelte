<script lang="ts">
  // V3-41: the purchase planner's Home (Kabonge). Left (60): the plan in force today with planned against actual, five
  // stats of the orders, the map of trucks by purchase order. Right (40): Kabonge's decisions and the loading lanes.
  // Everything comes from Kabonge's own scope (the server cuts it down to his buyer-supplier pairs, when he has any).
  import { planLeftToOrder } from '@btw/api/metrics';
  import { fmtDate } from '@btw/ui';
  import { dashboards, pos, shipments, type PurchaseOrder, type DashFilter, type DashResponse, type DashResult, type PeriodPlan, type Shipment } from '@btw/api';
  import { watch } from '../../../lib/load.svelte';
  import { company, GROUP, inScope } from '../../../lib/company.svelte';
  import { companyLabel } from '../../../lib/companies';
  import { periodLabel, periodPlans, plannedVsActual, type PlannedVsActual } from '../../../lib/planning';
  import ErrorState from '../../../components/ErrorState.svelte';
  import '../../../components/dashboard/report.css';
  import TodayCard from './TodayCard.svelte';
  import TruckMap, { truckStanding } from './TruckMap.svelte';
  import StatCard from './StatCard.svelte';
  import LoadingLanes from './LoadingLanes.svelte';
  import DecisionList, { type DecisionItem } from './DecisionList.svelte';
  import FileText from '@lucide/svelte/icons/file-text';
  import Hourglass from '@lucide/svelte/icons/hourglass';
  import Loader from '@lucide/svelte/icons/loader';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import Truck from '@lucide/svelte/icons/truck';
  import CalendarClock from '@lucide/svelte/icons/calendar-clock';
  import Send from '@lucide/svelte/icons/send';
  import TrendingDown from '@lucide/svelte/icons/trending-down';
  import PackageMinus from '@lucide/svelte/icons/package-minus';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';

  let { filter, onload }: { filter: DashFilter; onload?: (options: DashResponse['options']) => void } = $props();

  type Stage = { label: string; count: number; items?: { id: string; ref: string; href: string; cases: number; pair: string; date: string }[] };
  let res = $state<DashResponse['results']>({});
  let trips = $state<Shipment[] | null>(null);
  let plans = $state<PeriodPlan[] | null>(null);
  let pv = $state<PlannedVsActual | null>(null);
  let orders = $state<PurchaseOrder[]>([]);
  const today = new Date().toISOString().slice(0, 10);
  const w = watch(async () => {
    const [r, list, pp, po] = await Promise.all([
      dashboards.get(['po-pipeline', 'order-this-week', 'open-orders', 'ordered-loaded-delivered'], filter),
      shipments.list().catch(() => [] as Shipment[]),
      periodPlans.list().catch(() => [] as PeriodPlan[]),
      pos.list().catch(() => [] as PurchaseOrder[]),
    ]);
    res = r.results; trips = list; orders = po; onload?.(r.options);
    // the plan(s) in force today, in the company at the top (all of Kabonge's companies in the Group view)
    plans = pp.filter((p) => p.status === 'Active' && p.from.slice(0, 10) <= today && p.to.slice(0, 10) >= today && inScope(p.entityId));
    pv = plans.length
      ? await plannedVsActual({ from: plans.map((p) => p.from).sort()[0], to: plans.map((p) => p.to).sort().at(-1)!, ...(company.active !== GROUP ? { entityId: company.active } : {}) }).catch(() => null)
      : null;
  }, () => JSON.stringify(filter));

  const data = <T,>(k: string) => (res[k as keyof typeof res] as DashResult<T> | undefined)?.data;
  const stages = $derived(data<{ stages?: Stage[] }>('po-pipeline')?.stages ?? []);
  const of = (...names: string[]) => stages.filter((s) => names.includes(s.label)).reduce((a, s) => a + s.count, 0);
  const issued = $derived(stages.filter((s) => s.label !== 'Delivered').reduce((a, s) => a + s.count, 0));
  const waiting = $derived(of('Created', 'Sent to supplier'));
  const loadingNow = $derived(of('Loading'));
  const loaded = $derived(of('On the road'));
  const awaiting = $derived(of('Awaiting approval'));
  const notSent = $derived(of('Created'));
  const moving = $derived((trips ?? []).filter((s) => s.status !== 'Acknowledged' && s.status !== 'Cancelled'));
  const late = $derived(moving.filter((s) => truckStanding(s) === 'Delayed').length);
  const onMap = $derived(moving.slice(0, 12));
  const open = $derived(data<{ rows?: { days: number; status: string }[] }>('open-orders')?.rows ?? []);
  const oldest = $derived(open.length ? Math.max(...open.map((r) => r.days)) : null);
  // the oldest order still waiting to load (issued or sent, no truck loaded yet)
  const waitItems = $derived(stages.filter((s) => s.label === 'Created' || s.label === 'Sent to supplier').flatMap((s) => s.items ?? []));
  const oldestWait = $derived(waitItems.length ? Math.max(...waitItems.map((x) => Math.floor((Date.now() - Date.parse(x.date)) / 864e5))) : null);
  const stuck = $derived(open.filter((r) => r.status === 'bad').length);
  const week = $derived(data<{ overdue?: number; thisWeek?: number; rows?: { orderBy: string }[] }>('order-this-week'));
  const nextBy = $derived((week?.rows ?? []).map((x) => x.orderBy).filter(Boolean).sort()[0] ?? null);
  // V3-46 (PL-1): orders of the last 30 days whose loaded trucks took less than ordered (the cases are still to order)
  const shortPos = $derived(orders.filter((p) => (p.notLoaded ?? 0) > 0 && inScope(p.entityId) && Date.parse(p.date) >= Date.now() - 30 * 864e5));
  const short = $derived(shortPos.length);
  const shortCases = $derived(shortPos.reduce((a, p) => a + (p.notLoaded ?? 0), 0));
  const m = $derived(pv?.measures ?? null);
  // V3-83: what is really left to order on the plan: lines short of their plan (nothing or part ordered) and their cases,
  // the same figure as Plan vs actual "Not ordered yet" (planned against ordered only, no expected-by-today figure)
  const left = $derived(planLeftToOrder(pv?.lines ?? []));

  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const sev = (n: number, high: DecisionItem['severity']): DecisionItem['severity'] => (n > 0 ? high : 'low');
  const decisions = $derived<DecisionItem[]>([
    { key: 'overdue', icon: CalendarClock, label: 'Order today', detail: week?.overdue ? 'Stock runs out before a new truck arrives' : 'Nothing overdue', count: week?.overdue ?? null, severity: sev(week?.overdue ?? 0, 'critical'), href: '#/pos/new' },
    { key: 'plan', icon: TrendingDown, label: 'Plan not ordered yet', detail: m ? (left.lines ? `${count(left.cases)} cases not ordered · ${count(left.lines)} ${left.lines === 1 ? 'line' : 'lines'}` : 'Every plan line is ordered') : 'No plan in force today', count: m ? left.lines : null, severity: sev(m ? left.lines : 0, 'medium'), href: '#/dashboards/plan-vs-actual' },
    { key: 'notsent', icon: Send, label: 'Not sent to the supplier', detail: notSent ? 'Created, not yet emailed' : 'Every order is sent', count: notSent, severity: sev(notSent, 'high'), href: '#/pos?stage=Created' },
    { key: 'stuck', icon: Hourglass, label: 'Not fully loaded after 7 days', detail: stuck ? `Oldest ${oldest} days since issue` : 'None that old', count: stuck, severity: sev(stuck, 'high'), href: '#/pos' },
    { key: 'week', icon: CalendarClock, label: 'Order this week', detail: week?.thisWeek ? 'Suggested before stock runs low' : nextBy ? `Nothing due this week · next by ${fmtDate(nextBy)}` : 'Nothing due this week', count: week?.thisWeek ?? null, severity: sev(week?.thisWeek ?? 0, 'medium'), href: '#/pos/new' },
    { key: 'short', icon: PackageMinus, label: 'Cases not loaded', detail: short ? `${count(shortCases)} cases on ${short === 1 ? shortPos[0].ref : `${short} orders`}: order them again if still needed` : 'Loaded as ordered', count: short, severity: sev(short, 'high'), href: short === 1 ? `#/pos/${shortPos[0].id}` : '#/pos' },
    ...(awaiting ? [{ key: 'approval', icon: ShieldCheck, label: 'Waiting for a director', detail: 'Orders to approve before they go out', count: awaiting, severity: 'medium' as const, href: '#/pos?stage=Awaiting%20approval' }] : []),
  ].sort((a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.severity) - ['critical', 'high', 'medium', 'low'].indexOf(b.severity)));
  const decRows = () => [['Decision', 'Count', 'Detail', 'Link'], ...decisions.map((x) => [x.label, x.count ?? '-', x.detail, x.href])];
  const planName = $derived(plans?.length === 1 ? plans[0].title || periodLabel(plans[0]) : plans?.length ? `${plans.length} plans` : '');
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !w.loaded && !res['po-pipeline' as keyof typeof res]}
  <div class="sk">{#each Array(6) as _, i (i)}<div class="card skel"></div>{/each}</div>
{:else}
  <div class="band" class:busy={w.loading}>
    <div class="side">
      <section class="card plan" aria-labelledby="plan-h">
        <header><div><h3 id="plan-h">Plan in force today</h3>
          {#if plans?.length}<p class="pn">{planName} · {#each plans as p, i (p.id)}{i ? ', ' : ''}{periodLabel(p)}{plans.length > 1 || company.active === GROUP ? ` (${companyLabel(p.entityId)})` : ''}{/each}</p>{/if}</div>
          <a href="#/dashboards/plan-vs-actual">Open the plan</a></header>
        {#if !plans?.length}
          <p class="none">No plan covers today. <a href="#/period-plans/new">Create the plan</a> to compare orders against it.</p>
        {:else if m}
          <div class="pf">
            <svg class="ring" viewBox="0 0 120 120" role="img" aria-label="{pctOf(m.ordered, m.planned)}% of the plan ordered"><circle cx="60" cy="60" r="50" class="trk" />
              <circle cx="60" cy="60" r="50" class="arc" pathLength="100" stroke-dasharray="{Math.min(100, pctOf(m.ordered, m.planned))} 100" transform="rotate(-90 60 60)" />
              <text x="60" y="58" class="rv">{pctOf(m.ordered, m.planned)}%</text><text x="60" y="78" class="rl">of the plan</text></svg>
            <dl class="pv">
              <div><dt>Planned</dt><dd>{count(m.planned)}</dd><span>cases</span></div>
              <div><dt>Ordered</dt><dd>{count(m.ordered)}</dd><span>cases on POs</span></div>
            </dl>
          </div>
        {:else}<div class="skeleton" style="height:112px"></div>{/if}
      </section>

      <h3 class="moving">What is moving</h3>
      <div class="stats three">
        <StatCard href="#/pos" tone="info" icon={FileText} label="Issued POs" value={count(issued)} unit={issued === 1 ? "order" : "orders"} sub="Not yet delivered" />
        <StatCard href="#/pos?stage=Sent" tone="warning" icon={Hourglass} label="Waiting to load" value={count(waiting)} unit={waiting === 1 ? "order" : "orders"} sub={oldestWait == null ? 'None waiting' : oldestWait === 0 ? 'Issued today' : `Oldest ${oldestWait} day${oldestWait === 1 ? '' : 's'}`} />
        <StatCard href="#/pos?stage=Loading" tone="info" icon={Loader} label="Loading now" value={count(loadingNow)} unit={loadingNow === 1 ? "order" : "orders"} sub={loadingNow ? "Some trucks loaded" : "None loading"} />
      </div>
      <div class="stats two">
        <StatCard href="#/pos?stage=On%20the%20road" tone="success" icon={PackageCheck} label="Loaded" value={count(loaded)} unit={loaded === 1 ? "order" : "orders"} sub="All trucks loaded, on the road" />
        <StatCard href="#/shipments" tone={late ? 'danger' : 'warning'} icon={Truck} label="Trucks on the way" value={trips ? count(moving.length) : '-'} unit="trucks" sub={late ? `${late} delayed` : 'All on time'} />
      </div>

      <div class="map-slot">
        <TodayCard title="Orders on the road" empty={!onMap.length} emptyText="No order on the road" drill={{ label: 'Open shipments', href: '#/shipments' }}>
          <TruckMap items={onMap} by="po" />
        </TodayCard>
      </div>
    </div>

    <div class="right">
      <TodayCard title="Decisions" tone="attention" rows={decRows} filename="planner-decisions">
        <DecisionList items={decisions} />
      </TodayCard>
      <LoadingLanes stages={stages as never} />
    </div>
  </div>
{/if}

<style>
  .busy { opacity: 0.6; transition: opacity 0.2s; }
  .band { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--space-4); align-items: stretch; margin-bottom: var(--space-4); }
  .side, .right { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; }
  .map-slot { display: flex; flex: 1; min-width: 0; min-height: 300px; }
  .map-slot > :global(.tc) { flex: 1; width: 100%; }
  .plan { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-5); border-top: 4px solid var(--success); }
  /* V3-41: planned and ordered only; no expected-by-today figures (the human: they bring bias) */
  .plan header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); } .plan h3 { margin: 0; font-size: 17px; }
  .plan header a { flex: none; font-size: 13px; font-weight: 600; color: var(--link); } .pn { margin: 2px 0 0; font-size: 13px; color: var(--text-muted); }
  .none { margin: 0; color: var(--text-muted); }
  .pf { display: flex; align-items: center; gap: var(--space-5); min-width: 0; }
  .ring { flex: none; width: 112px; height: 112px; } .ring circle { fill: none; stroke-width: 11; } .ring .trk { stroke: var(--surface-sunken); }
  .ring .arc { stroke: var(--success); stroke-linecap: round; }
  .ring text { text-anchor: middle; fill: var(--success); } .ring .rv { font: 800 24px var(--ff-display); } .ring .rl { font: 600 11px var(--ff-body); fill: var(--text-muted); }
  .pv { flex: 1; min-width: 0; margin: 0; display: grid; grid-template-columns: repeat(2, max-content); gap: var(--space-3) 56px; }
  .pv div { display: flex; flex-direction: column; min-width: 0; } .pv dt { font-size: 12px; font-weight: 600; color: var(--text-muted); }
  .pv dd { margin: 0; font: 800 30px/1.15 var(--ff-display); font-variant-numeric: tabular-nums; } .pv span { font-size: 12px; color: var(--text-muted); }
  .moving { margin: var(--space-2) 0 0; font-size: 17px; }
  .stats { display: grid; gap: var(--space-3); } .stats.three { grid-template-columns: repeat(3, minmax(0, 1fr)); } .stats.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sk { display: grid; gap: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: var(--space-4); } .skel { height: 118px; }
  @media (max-width: 1100px) { .band { grid-template-columns: 1fr; } }
  @media (max-width: 600px) { .stats.three, .stats.two, .sk { grid-template-columns: 1fr 1fr; } .stats.three > :global(:last-child) { grid-column: 1 / -1; } .pf { flex-direction: column; align-items: flex-start; } }
</style>
