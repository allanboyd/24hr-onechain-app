<script lang="ts">
  // V3-42: the loader's Home (Eric, Moses, Joel) on the web. Their work is on the phone; here: what waits at their
  // loading point, what is loading, what left. A short to-do instead of a decisions list. Quantities only, no prices.
  import { dashboards, loading, lookup, pos, type DashFilter, type DashResponse, type DashResult, type Loading, type PurchaseOrder, type WaitingEntry } from '@btw/api';
  import { loadingBoard } from '@btw/api/metrics';
  import { loadBlockShort } from '@btw/api/po-steps';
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
  // V3-83: the truck lines come from the same loadings, orders and helper (loadingBoard) as the Truck desk, so Home and the
  // desk agree. Before, Home called a line "ready" only when a truck was already on it, but the loader picks the truck
  // from the queue at Record loading, so every line read "Waiting for a truck" and "No truck ready".
  type Left = { id: string; ref: string; truck: string; from: string; to: string; at: string; cases: number };
  let res = $state<DashResponse['results']>({});
  let loads = $state<Loading[]>([]), orders = $state<PurchaseOrder[] | null>(null), waiting = $state<WaitingEntry[]>([]);
  const w = watch(async () => {
    const [r, l, o, q] = await Promise.all([dashboards.get(['dispatched-today'], filter), loading.list(), pos.list().catch(() => null), loading.waiting()]);
    res = r.results; loads = l; orders = o; waiting = q; onload?.(r.options);
  }, () => JSON.stringify(filter));
  const data = <T,>(k: string) => (res[k as keyof typeof res] as DashResult<T> | undefined)?.data;
  const left = $derived(data<{ rows?: Left[] }>('dispatched-today')?.rows ?? []);
  const board = $derived(loadingBoard(loads, orders));
  const ready = $derived(board.ready), notReady = $derived(board.notReady), done = $derived(board.loadedToday);
  const queue = $derived(waiting.filter((x) => x.status === 'Waiting').sort((a, b) => a.loadingPointId.localeCompare(b.loadingPointId) || a.position - b.position));
  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  /** 1 truck, 2 trucks (QA: the unit followed the number) */
  const per = (n: number | null | undefined, one: string, many: string) => (n === 1 ? one : many);
  const qty = (l: Loading) => l.lines.reduce((a, x) => a + (l.status === 'Loaded' ? x.loadedQty : x.orderedQty), 0);
  const cases = (xs: Loading[]) => xs.reduce((a, l) => a + qty(l), 0);
  const truckOf = (id: string) => lookup.truck(id)?.reg ?? '-';
  const lpOf = (id: string) => lookup.supplier(id)?.code ?? lookup.warehouse(id)?.name ?? '-'; // V3-93: or a warehouse
  const refOf = (l: Loading) => l.poRef || orders?.find((p) => p.id === l.poId)?.ref || '-';
  const hoursSince = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 36e5));
  const waited = (iso: string) => { const h = hoursSince(iso); return h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`; };
  const sev = (n: number, high: DecisionItem['severity']): DecisionItem['severity'] => (n > 0 ? high : 'low');
  const refs = (xs: Loading[]) => [...new Set(xs.map(refOf))].slice(0, 3).join(', ');
  const todo = $derived<DecisionItem[]>([
    { key: 'ready', icon: PackageCheck, label: 'Load now', detail: ready.length ? (queue.length ? `${truckOf(queue[0].truckId)} first in the queue · ${refs(ready)}` : `No truck in the queue · ${refs(ready)}`) : 'Nothing ready to load', count: ready.length, severity: sev(ready.length, 'high'), href: '#/trucks?tab=queues' },
    { key: 'queue', icon: ListOrdered, label: 'Trucks in the queue', detail: queue.length ? `First: ${truckOf(queue[0].truckId)}, waiting ${waited(queue[0].arrivedAt)}` : 'No truck waiting', count: queue.length, severity: sev(queue.length, 'medium'), href: '#/trucks?tab=queues' },
    { key: 'notready', icon: Hourglass, label: 'Not ready yet', detail: notReady.length ? [...new Set(notReady.map((l) => `${refOf(l)}: ${loadBlockShort(l.blocked!).toLowerCase()}`))].slice(0, 3).join(', ') : 'Every truck line can load', count: notReady.length, severity: sev(notReady.length, 'medium'), href: '#/trucks?tab=queues' },
  ]);
  const item = (l: Loading) => ({ id: l.id, title: l.status === 'Loaded' ? `${truckOf(l.truckId)} · ${refOf(l)}` : `${refOf(l)} · truck ${l.truckNo}`, sub: `${lpOf(l.loadingPointId)} · ${count(qty(l))} cases${l.blocked ? ` · ${loadBlockShort(l.blocked).toLowerCase()}` : ''}`, href: '#/trucks?tab=queues' });
  const lanes = $derived<Lane[]>([
    { key: 'ready', label: 'Ready to load', tone: 'info', items: ready.map(item) },
    { key: 'none', label: 'Not ready yet', tone: 'warning', items: notReady.map(item) },
    { key: 'done', label: 'Loaded today', tone: 'success', items: done.map(item) },
  ]);
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !w.loaded}
  <div class="hb-sk">{#each Array(3) as _, i (i)}<div class="card"></div>{/each}</div>
{:else}
  <div class="hb-band" class:hb-busy={w.loading}>
    <div class="hb-side">
      <h3 class="hb-h">Your loading point today</h3>
      <div class="hb-stats">
        <StatCard href="#/trucks?tab=queues" tone="info" icon={PackageCheck} label="Ready to load" value={count(ready.length)} unit={per(ready.length, 'truck', 'trucks')} sub={`${count(cases(ready))} cases`} />
        <StatCard href="#/trucks?tab=queues" tone="warning" icon={Hourglass} label="Not ready yet" value={count(notReady.length)} unit={per(notReady.length, 'truck', 'trucks')} sub={`${count(cases(notReady))} cases`} />
        <StatCard href="#/trucks?tab=queues" tone="warning" icon={ListOrdered} label="In the queue" value={count(queue.length)} unit={per(queue.length, 'truck', 'trucks')} sub={queue.length ? `First waiting ${waited(queue[0].arrivedAt)}` : 'No truck waiting'} />
      </div>
      <div class="hb-stats two">
        <StatCard href="#/trucks?tab=queues" tone="success" icon={Truck} label="Loaded today" value={count(done.length)} unit={per(done.length, 'truck', 'trucks')} sub={`${count(cases(done))} cases`} />
        <StatCard href="#/shipments" tone="success" icon={Send} label="Left in 24 hours" value={count(left.length)} unit={per(left.length, 'truck', 'trucks')} sub={`${count(left.reduce((a, r) => a + r.cases, 0))} cases`} />
      </div>
      <!-- QA: the queue fills the left column, so the stats do not sit over an empty band -->
      <div class="hb-map">
        <TodayCard title="The queue" empty={!queue.length} emptyText="No truck waiting" drill={{ label: 'Open the queues', href: '#/trucks?tab=queues' }} fill>
          <ol class="q">{#each queue.slice(0, 8) as x (x.id)}<li><span class="pos">{x.position}</span><span class="who"><b>{truckOf(x.truckId)}</b><small>{[lookup.driver(x.driverId)?.name, lpOf(x.loadingPointId)].filter(Boolean).join(' · ') || '-'}</small></span><span class="wait">{waited(x.arrivedAt)}</span></li>{/each}</ol>
        </TodayCard>
      </div>
    </div>
    <div class="hb-right">
      <TodayCard title="To do" tone="attention"><DecisionList items={todo} /></TodayCard>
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
