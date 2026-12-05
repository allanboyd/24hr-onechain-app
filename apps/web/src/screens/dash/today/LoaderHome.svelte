<script lang="ts">
  // V3-42: the loader's Home (Eric, Moses, Joel) on the web. Their work is on the phone; here: what waits at their
  // loading point, what is loading, what left. A short to-do instead of a decisions list. Quantities only, no prices.
  import { dashboards, type DashFilter, type DashResponse, type DashResult } from '@btw/api';
  import { watch } from '../../../lib/load.svelte';
  import ErrorState from '../../../components/ErrorState.svelte';
  import './home.css';
  import TodayCard from './TodayCard.svelte';
  import StatCard from './StatCard.svelte';
  import Lanes, { type Lane } from './Lanes.svelte';
  import DecisionList, { type DecisionItem } from './DecisionList.svelte';
  import Hourglass from '@lucide/svelte/icons/hourglass';
  import Truck from '@lucide/svelte/icons/truck';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import Send from '@lucide/svelte/icons/send';
  import ListOrdered from '@lucide/svelte/icons/list-ordered';

  let { filter, onload }: { filter: DashFilter; onload?: (options: DashResponse['options']) => void } = $props();
  type Row = { id: string; poRef: string; loadingPoint: string; truck: string | null; driver: string; ordered: number; loaded: number | null; status: 'Ready to load' | 'Waiting for a truck' | 'Loaded'; at: string | null };
  type Q = { id: string; truck: string; driver: string; loadingPoint: string; position: number; since: string };
  type Left = { id: string; ref: string; truck: string; from: string; to: string; at: string; cases: number };
  let res = $state<DashResponse['results']>({});
  const w = watch(async () => { const r = await dashboards.get(['loading-list', 'dispatched-today'], filter); res = r.results; onload?.(r.options); }, () => JSON.stringify(filter));
  const data = <T,>(k: string) => (res[k as keyof typeof res] as DashResult<T> | undefined)?.data;
  const ll = $derived(data<{ rows?: Row[]; queue?: Q[] }>('loading-list'));
  const rows = $derived(ll?.rows ?? []), queue = $derived(ll?.queue ?? []);
  const left = $derived(data<{ rows?: Left[] }>('dispatched-today')?.rows ?? []);
  const of = (s: Row['status']) => rows.filter((r) => r.status === s);
  const ready = $derived(of('Ready to load')), noTruck = $derived(of('Waiting for a truck')), done = $derived(of('Loaded'));
  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  /** 1 truck, 2 trucks (QA: the unit followed the number) */
  const per = (n: number | null | undefined, one: string, many: string) => (n === 1 ? one : many);
  const cases = (xs: Row[]) => xs.reduce((a, r) => a + (r.loaded ?? r.ordered), 0);
  const hoursSince = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 36e5));
  const waited = (iso: string) => { const h = hoursSince(iso); return h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`; };
  const sev = (n: number, high: DecisionItem['severity']): DecisionItem['severity'] => (n > 0 ? high : 'low');
  const todo = $derived<DecisionItem[]>([
    { key: 'ready', icon: PackageCheck, label: 'Load now', detail: ready.length ? ready.slice(0, 3).map((r) => `${r.truck} for ${r.poRef}`).join(', ') : 'No truck ready', count: ready.length, severity: sev(ready.length, 'high'), href: '#/trucks?tab=queues' },
    { key: 'queue', icon: ListOrdered, label: 'Trucks in the queue', detail: queue.length ? `First: ${queue[0].truck}, waiting ${waited(queue[0].since)}` : 'No truck waiting', count: queue.length, severity: sev(queue.length, 'medium'), href: '#/trucks?tab=queues' },
    { key: 'notruck', icon: Hourglass, label: 'Orders without a truck', detail: noTruck.length ? noTruck.slice(0, 3).map((r) => r.poRef).join(', ') : 'Every order has a truck', count: noTruck.length, severity: sev(noTruck.length, 'medium'), href: '#/trucks?tab=queues' },
  ]);
  const item = (r: Row) => ({ id: r.id, title: r.truck ? `${r.truck} · ${r.poRef}` : r.poRef, sub: `${r.loadingPoint} · ${count(r.loaded ?? r.ordered)} cases`, href: '#/trucks?tab=queues' });
  const lanes = $derived<Lane[]>([
    { key: 'none', label: 'Waiting for a truck', tone: 'warning', items: noTruck.map(item) },
    { key: 'ready', label: 'Ready to load', tone: 'info', items: ready.map(item) },
    { key: 'done', label: 'Loaded today', tone: 'success', items: done.map(item) },
  ]);
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !w.loaded && !res['loading-list' as keyof typeof res]}
  <div class="hb-sk">{#each Array(3) as _, i (i)}<div class="card"></div>{/each}</div>
{:else}
  <div class="hb-band" class:hb-busy={w.loading}>
    <div class="hb-side">
      <h3 class="hb-h">Your loading point today</h3>
      <div class="hb-stats">
        <StatCard href="#/trucks?tab=queues" tone="info" icon={PackageCheck} label="Ready to load" value={count(ready.length)} unit={per(ready.length, 'truck', 'trucks')} sub={`${count(cases(ready))} cases`} />
        <StatCard href="#/trucks?tab=queues" tone="warning" icon={Hourglass} label="Waiting for a truck" value={count(noTruck.length)} unit={per(noTruck.length, 'order', 'orders')} sub={`${count(cases(noTruck))} cases`} />
        <StatCard href="#/trucks?tab=queues" tone="warning" icon={ListOrdered} label="In the queue" value={count(queue.length)} unit={per(queue.length, 'truck', 'trucks')} sub={queue.length ? `First waiting ${waited(queue[0].since)}` : 'No truck waiting'} />
      </div>
      <div class="hb-stats two">
        <StatCard href="#/trucks?tab=queues" tone="success" icon={Truck} label="Loaded today" value={count(done.length)} unit={per(done.length, 'truck', 'trucks')} sub={`${count(cases(done))} cases`} />
        <StatCard href="#/shipments" tone="success" icon={Send} label="Left in 24 hours" value={count(left.length)} unit={per(left.length, 'truck', 'trucks')} sub={`${count(left.reduce((a, r) => a + r.cases, 0))} cases`} />
      </div>
      <!-- QA: the queue fills the left column, so the stats do not sit over an empty band -->
      <div class="hb-map">
        <TodayCard title="The queue" caption="First in line at the top" empty={!queue.length} emptyText="No truck waiting" drill={{ label: 'Open the queues', href: '#/trucks?tab=queues' }} fill>
          <ol class="q">{#each [...queue].sort((a, b) => a.position - b.position).slice(0, 8) as x (x.id)}<li><span class="pos">{x.position}</span><span class="who"><b>{x.truck}</b><small>{[x.driver, x.loadingPoint].filter(Boolean).join(' · ') || '-'}</small></span><span class="wait">{waited(x.since)}</span></li>{/each}</ol>
        </TodayCard>
      </div>
    </div>
    <div class="hb-right">
      <TodayCard title="To do" tone="attention" caption="In this order"><DecisionList items={todo} /></TodayCard>
      <Lanes title="Loading, truck by truck" link={{ label: 'Open the truck desk', href: '#/trucks?tab=queues' }} {lanes} />
    </div>
  </div>
{/if}

<style>
  .q { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .q li { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
  .q li:last-child { border-bottom: 0; }
  .pos { display: grid; place-items: center; flex: none; width: 28px; height: 28px; border-radius: var(--radius-full); background: var(--warning-subtle); color: var(--warning); font-weight: 700; font-size: 13px; font-variant-numeric: tabular-nums; }
  .who { display: flex; flex-direction: column; min-width: 0; flex: 1; } .who b { font-size: 14px; } .who small { font-size: 12.5px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wait { flex: none; font-size: 13px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
</style>
