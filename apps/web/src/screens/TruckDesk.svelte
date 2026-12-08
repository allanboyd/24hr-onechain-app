<script lang="ts">
  // Truck desk (docs/10, docs/17 Phase 2; V3-44 clean-up): the truck planner's page, in tabs kept in the address (?tab=):
  //   Board  - every truck by lane, filters, lanes / map / table                     feature 'trucks'
  //   Queues - the loading point queues and loading                                   feature 'loading'
  //   Costs  - the one place for transport money (was also the Transport costs page)  'finance', 'transport-fees' or 'truck-expenses'
  //   Providers & trucks - only for someone who cannot open Master data
  // Who sees which tab is rules.truckDeskTabs (tested); a finance-only role opens on Costs alone, a loader on Queues alone.
  import { isDirector } from '@btw/api/access';
  import { finance, loading, ref, shipments, type Shipment, type TransportFeeRow, type User, type WaitingEntry } from '@btw/api';
  import { truckDeskTabs, transportMoney } from '@btw/api/rules';
  import { canRecordPayment } from '@btw/api/access';
  import { laneOf, sortDesk, truckDesk, type TruckRow } from '@btw/api/trucks';
  import { canEditQueue } from '@btw/api/access';
  import { PageHeader, ActionInCompany, Tabs, hashQuery, readQuery, writeQuery, takeIntent } from '../components/page';
  import ErrorState from '../components/ErrorState.svelte';
  import ExportMenu from '../components/ExportMenu.svelte';
  import Board from '../components/trucks/Board.svelte';
  import Queues from '../components/trucks/Queues.svelte';
  import Providers from '../components/trucks/Providers.svelte';
  import Costs from '../components/trucks/Costs.svelte';
  import TruckDrawer from '../components/trucks/TruckDrawer.svelte';
  import MoneyDialogs, { type Trip } from '../components/trucks/MoneyDialogs.svelte';
  import { company, GROUP } from '../lib/company.svelte';
  import { watch } from '../lib/load.svelte';
  import { canAny, features } from '../lib/features';
  import * as MX from '@btw/api/metrics';
  import ChartPie from '@lucide/svelte/icons/chart-pie';
  import { tripFee } from '../components/costs/costs';
  let { user }: { params?: any; user: User } = $props();

  // ---- tabs ----
  type Tab = 'board' | 'queues' | 'providers' | 'costs';
  const desk = $derived(truckDeskTabs(features(user)));
  const m = $derived(transportMoney(features(user)));
  const seesTrucks = $derived(desk.includes('board'));
  const seesMoney = $derived(desk.includes('costs'));
  const seesMaster = $derived(canAny(user, ['master-data', 'master-data.static', 'master-data.transport']));
  const LABEL: Record<Tab, string> = { board: 'Board', queues: 'Queues', providers: 'Providers & trucks', costs: 'Costs' };
  const keys = $derived<Tab[]>([...desk.filter((t) => t !== 'costs'), ...(seesTrucks && !seesMaster ? ['providers' as const] : []), ...(seesMoney ? ['costs' as const] : [])]);
  const pick = (k: string): Tab => (keys.find((t) => t === k) ?? keys[0] ?? 'board');
  let tab = $state<Tab>('board');
  tab = pick(readQuery('tab'));
  $effect(() => { if (readQuery('tab') === 'providers' && seesTrucks && seesMaster) location.replace('#/master?tab=providers'); });
  function setTab(t: Tab, keep: Record<string, string> = {}) {
    if (t === tab && !Object.keys(keep).length) return;
    tab = t;
    // each tab has its own filters: start clean (the tab's components remount and read the address)
    writeQuery({ tab: t === keys[0] ? null : t, show: null, state: null, provider: null, route: null, q: null, lp: null, list: null, by: null, idle: null, layout: null, status: null, flag: null, pay: null, kind: null, period: null, bal: null, entity: null, ...keep });
    if (keep.lp) qlp = keep.lp;
    else if (t === 'queues') qlp = '';
  }

  // ---- data for the board, the drawer and the costs ----
  const r = ref();
  let waiting = $state<WaitingEntry[]>([]);
  let ships = $state<Shipment[]>([]);
  let trips = $state<Trip[] | null>(null);
  let fees = $state<TransportFeeRow[] | null>(null);
  let now = $state(Date.now());
  const w = watch(async () => {
    const [wq, sh, tr, fe] = await Promise.all([
      seesTrucks || desk.includes('queues') ? loading.waiting() : Promise.resolve([]), seesTrucks || seesMoney ? shipments.list() : Promise.resolve([]),
      m.trips ? finance.trips() : Promise.resolve(null), m.fees ? finance.fees() : Promise.resolve(null),
    ]);
    waiting = wq; ships = sh; trips = tr; fees = fe; now = Date.now();
  });
  const stopsOf = (id: string) => r.routes.find((x) => x.id === id)?.stops ?? [];
  // trucks shown: active ones, plus deactivated trucks that are still on a trip / in a queue
  const rows = $derived(sortDesk(truckDesk({ trucks: ref().trucks, providers: ref().providers, drivers: ref().drivers, waiting, shipments: ships, checkpoints: r.checkpoints, suppliers: r.suppliers, stopsOf, now }))
    .filter((x) => x.truck.active !== false || x.state !== 'Idle'));

  // tab counts = what the tab shows: the trucks in the four lanes, the trucks waiting in the queues, the trips with a balance
  // (Costs: the open trips of the strip's Open balance tile, the registry rule)
  const owedTrips = $derived(m.fees ? MX.openFees(fees ?? []).length : MX.openFees((trips ?? []).map((t) => tripFee(t))).length);
  const countOf = (t: Tab): number | null => (!w.loaded ? null : t === 'board' ? rows.filter((x) => laneOf(x.state)).length : t === 'queues' ? waiting.filter((x) => x.status === 'Waiting').length : t === 'costs' ? owedTrips : null);
  const tabs = $derived(keys.map((k) => ({ key: k, label: LABEL[k], n: countOf(k) })));

  // ---- header: one line by role ----
  const lpCodes = $derived(user.loadingPointIds.map((id) => r.suppliers.find((s) => s.id === id)?.code).filter(Boolean).join(', '));
  const description = $derived(
    keys.length === 1 && keys[0] === 'queues' ? `Trucks waiting and loading${lpCodes ? ` at ${lpCodes}` : ' at your loading points'}.`
    : keys.length === 1 && keys[0] === 'costs' ? 'What transport costs and what is still owed to the transporters.'
    : seesMoney ? 'Where every truck is, the loading queues and what transport costs.'
    : 'Where every truck is and the loading queues.');

  // ---- drawer + money dialogs ----
  let drawerOpen = $state(false);
  let sel = $state<TruckRow | null>(null);
  function openTruck(x: TruckRow) { sel = x; drawerOpen = true; }
  let money = $state<MoneyDialogs>();
  let queues = $state<Queues>();
  let board = $state<Board>();
  let costs = $state<Costs>();
  let qlp = $state(readQuery('lp'));
  const canQueue = $derived(!!qlp && canEditQueue(user, qlp));
  const canPay = $derived(canRecordPayment(user));

  // Group view: the actions ask which company, switch to it and come back here with ?do= (see ActionInCompany)
  const inGroup = $derived(company.active === GROUP);
  function intentHref(name: string, extra: Record<string, string> = {}) {
    const q = hashQuery(); q.delete('co'); q.set('do', name);
    for (const [key, v] of Object.entries(extra)) q.set(key, v);
    return `#/trucks?${q}`;
  }
  let intentDone = false;
  $effect(() => {
    if (intentDone || !w.loaded || !seesMoney) return;
    intentDone = true;
    if (takeIntent('trip-expense')) { const t = readQuery('truck'); writeQuery({ truck: null }); money?.openCost(t || undefined); }
    else if (takeIntent('agreed-price')) money?.openAgreed();
    else if (takeIntent('record-payment')) money?.act('pay');
  });
  const exportName = $derived(tab === 'board' ? 'truck-desk' : '');
</script>

<!-- V3-49 (UI-A15): the actions stay beside the title on every tab, so the tabs do not move -->
<div class="desk-head">
<PageHeader title="Truck desk" {description}>
  {#snippet secondary()}
    <!-- V3-44: the analysis is one small link with the actions (Reports & analytics) -->
    {#if tab === 'board' || (tab === 'queues' && seesTrucks)}<a class="btn btn-ghost" href="#/dashboards/fleet" title="Reports · Shipments"><ChartPie size={18} aria-hidden="true" />Analysis</a>
    {:else if tab === 'costs'}<a class="btn btn-ghost" href="#/dashboards/fees" title="Reports · Fees & expenses"><ChartPie size={18} aria-hidden="true" />Analysis</a>{/if}
    {#if tab === 'board' && board}<ExportMenu name={exportName} rows={() => board!.exportRows()} />{/if}
    {#if tab === 'costs' && costs}<ExportMenu name={costs.exportOf().name} rows={() => costs!.exportOf().rows()} />{/if}
    {#if tab === 'costs' && m.record}
      <ActionInCompany label="Record agreed price" what="agreed price" variant="secondary" icon={false} intent="agreed-price" onclick={() => money?.openAgreed()} />
      {#if canPay}<ActionInCompany label="Record costs" what="truck" variant="secondary" intent="trip-expense" onclick={() => money?.openCost()} />{/if}
    {/if}
  {/snippet}
  {#snippet primary()}
    {#if tab === 'queues' && canQueue}<ActionInCompany label="Add truck to queue" what="truck" feature="loading" href={inGroup ? intentHref('add-truck', { tab: 'queues', lp: qlp }) : undefined} onclick={() => queues?.openAdd()} />
    {:else if tab === 'costs' && canPay}<ActionInCompany label="Record payment" what="payment" intent="record-payment" onclick={() => money?.act('pay')} />
    {:else if tab === 'costs' && m.record}<ActionInCompany label="Record costs" what="truck" intent="trip-expense" onclick={() => money?.openCost()} />{/if}
  {/snippet}
</PageHeader>
</div>

{#if tabs.length > 1}<Tabs label="Truck desk" {tabs} value={tab} onselect={(k) => setTab(k)} />{/if}

{#if tab !== 'queues'}<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />{/if}

<div class="body">
{#if tab === 'board'}
  <Board bind:this={board} {user} {rows} {ships} loaded={w.loaded} onopen={openTruck} />
{:else if tab === 'queues'}
  <Queues bind:this={queues} {user} bind:lp={qlp} />
{:else if tab === 'providers'}
  <Providers {user} />
{:else if tab === 'costs'}
  <Costs bind:this={costs} {user} {fees} {trips} {rows} onopen={openTruck} onact={(k, id) => money?.act(k, id)} />
{/if}
</div>

<TruckDrawer bind:open={drawerOpen} {sel} {ships} trips={m.trips ? trips : null} money={m.record} onagreed={(id) => money?.openAgreed(id)} onqueue={(lp) => setTab('queues', { lp })}
  oncosts={seesMoney ? (reg) => setTab('costs', { by: 'truck', q: reg }) : undefined}>
  {#snippet actions()}
    <!-- V3-46 (RC-1): directors receive an arrived truck on a computer (the shipment page opens Receive goods) -->
    {#if sel?.state === 'Arrived' && sel.shipmentId && isDirector(user)}<a class="btn btn-primary" href="#/shipments/{sel.shipmentId}?receive=1" onclick={() => (drawerOpen = false)}>Receive goods</a>{/if}
    {#if m.record && sel && (trips ?? []).some((t) => t.shipment.legs[0]?.truckId === sel!.truck.id)}
      {@const truckId = sel.truck.id}
      <ActionInCompany label="Record costs" what="truck" variant="secondary" icon={false} feature="truck-expenses" href={inGroup ? intentHref('trip-expense', { tab, truck: truckId }) : undefined} onclick={() => money?.openCost(truckId)} />
    {/if}
  {/snippet}
</TruckDrawer>
{#if seesMoney}<MoneyDialogs bind:this={money} {trips} {fees} />{/if}

<style>
  .body { margin-top: var(--space-4); min-width: 0; }
  .desk-head :global(.ph > div:first-child) { flex-basis: 220px; }
</style>
