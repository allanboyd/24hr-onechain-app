<script lang="ts">
  // V3-42: the truck follow-up officer's Home (Testfie). Left (60): what the trucks are doing and the map. Right (40):
  // the decisions (late, quiet, arrived, fees) and the trucks lane by lane. From the fleet board and the fee payments.
  import { dashboards, finance, reexports, shipments, type DashFilter, type DashResponse, type DashResult, type ReexportOrder, type Shipment } from '@btw/api';
  import { transferDesk, transferMoney } from '@btw/api/transfers';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import Receipt from '@lucide/svelte/icons/receipt';
  import { watch } from '../../../lib/load.svelte';
  import ErrorState from '../../../components/ErrorState.svelte';
  import './home.css';
  import TodayCard from './TodayCard.svelte';
  import TruckMap from './TruckMap.svelte';
  import StatCard from './StatCard.svelte';
  import Lanes, { type Lane } from './Lanes.svelte';
  import DecisionList, { type DecisionItem } from './DecisionList.svelte';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import Truck from '@lucide/svelte/icons/truck';
  import Flag from '@lucide/svelte/icons/flag';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import Banknote from '@lucide/svelte/icons/banknote';
  import RadioTower from '@lucide/svelte/icons/radio-tower';
  import Clock from '@lucide/svelte/icons/clock';

  let { filter, onload }: { filter: DashFilter; onload?: (options: DashResponse['options']) => void } = $props();
  type Card = { id: string; shipmentId?: string; column: 'loaded' | 'transit' | 'border' | 'delayed' | 'arrived'; title: string; group: string; where?: string; statusLabel: string; stale: boolean };
  type Fee = { shipmentId: string; truck: string; provider: string; ageDays: number; balance: number | null; status: string; flag: string };
  let res = $state<DashResponse['results']>({});
  let trips = $state<Shipment[] | null>(null);
  // V3-88: the goods transfers she runs from the Truck desk (to load, trip costs missing)
  let rx = $state<ReturnType<typeof transferDesk>['tiles'] | null>(null);
  const w = watch(async () => {
    const [r, list, orders] = await Promise.all([dashboards.get(['fleet-board', 'fee-payments'], filter), shipments.list().catch(() => [] as Shipment[]), reexports.list().catch(() => [] as ReexportOrder[])]);
    const money = orders.some((o) => o.shipmentId && o.status !== 'Delivered' && o.status !== 'Cancelled') ? await finance.trips().catch(() => null) : null;
    res = r.results; trips = list; rx = transferDesk(orders, transferMoney(money, null)).tiles; onload?.(r.options);
  }, () => JSON.stringify(filter));

  const data = <T,>(k: string) => (res[k as keyof typeof res] as DashResult<T> | undefined)?.data;
  const cards = $derived(data<{ cards?: Card[] }>('fleet-board')?.cards ?? []);
  const fees = $derived(data<{ rows?: Fee[]; balance?: number }>('fee-payments'));
  const col = (k: Card['column']) => cards.filter((c) => c.column === k);
  const loaded = $derived(col('loaded')), transit = $derived(col('transit')), border = $derived(col('border')), delayed = $derived(col('delayed')), arrived = $derived(col('arrived'));
  const quiet = $derived(cards.filter((c) => c.stale));
  const unpaid = $derived((fees?.rows ?? []).filter((f) => f.status === 'Unpaid' || f.status === 'Part paid'));
  const oldFees = $derived(unpaid.filter((f) => f.flag === 'red'));
  const noPrice = $derived((fees?.rows ?? []).filter((f) => f.status === 'Not recorded'));
  const moving = $derived((trips ?? []).filter((s) => s.status !== 'Acknowledged' && s.status !== 'Cancelled').slice(0, 12));

  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  const usd = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  /** 1 truck, 2 trucks (QA: the unit followed the number) */
  const per = (n: number | null | undefined, one: string, many: string) => (n === 1 ? one : many);
  const sev = (n: number, high: DecisionItem['severity']): DecisionItem['severity'] => (n > 0 ? high : 'low');
  const names = (xs: { title?: string; truck?: string }[]) => xs.slice(0, 3).map((x) => x.title ?? x.truck).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '');
  const decisions = $derived<DecisionItem[]>([
    { key: 'delayed', icon: TriangleAlert, label: 'Delayed trucks', detail: delayed.length ? names(delayed) : 'None delayed', count: delayed.length, severity: sev(delayed.length, 'critical'), href: '#/trucks' },
    { key: 'quiet', icon: RadioTower, label: 'No recent update', detail: quiet.length ? `Call the driver: ${names(quiet)}` : 'Every truck checked in', count: quiet.length, severity: sev(quiet.length, 'high'), href: '#/trucks' },
    { key: 'arrived', icon: CircleCheck, label: 'Arrived, not signed for', detail: arrived.length ? `Remind the warehouse: ${names(arrived)}` : 'Nothing waiting', count: arrived.length, severity: sev(arrived.length, 'medium'), href: '#/shipments' },
    { key: 'fees', icon: Banknote, label: 'Transport fees overdue', detail: oldFees.length ? `USD ${usd(oldFees.reduce((a, f) => a + Math.max(0, f.balance ?? 0), 0))} open on ${names(oldFees)}` : 'None overdue', count: oldFees.length, severity: sev(oldFees.length, 'high'), href: '#/trucks?tab=costs' },
    { key: 'transfers', icon: ArrowLeftRight, label: 'Goods transfers to load', detail: rx?.toLoad ? (rx.noTruck ? `${rx.noTruck} without a truck` : 'Every one has a truck') : 'Nothing to load', count: rx?.toLoad ?? 0, severity: sev(rx?.noTruck ?? 0, 'medium'), href: '#/trucks?tab=transfers' },
    { key: 'transfer-costs', icon: Receipt, label: 'Transfer trip costs missing', detail: rx?.costsMissing ? 'Enter them before the goods are received' : 'All entered', count: rx?.costsMissing ?? 0, severity: sev(rx?.costsMissing ?? 0, 'high'), href: '#/trucks?tab=transfers&list=costs&only=nocosts' },
    { key: 'price', icon: Clock, label: 'Agreed price not recorded', detail: noPrice.length ? names(noPrice) : 'Every trip has its price', count: noPrice.length, severity: sev(noPrice.length, 'medium'), href: '#/trucks?tab=costs' },
  ].sort((a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.severity) - ['critical', 'high', 'medium', 'low'].indexOf(b.severity)));
  const decRows = () => [['Decision', 'Count', 'Detail', 'Link'], ...decisions.map((x) => [x.label, x.count ?? '-', x.detail, x.href])];
  const item = (c: Card) => ({ id: c.id, title: c.title, sub: [c.group, c.where].filter(Boolean).join(' · ') || c.statusLabel, href: c.shipmentId ? `#/shipments/${c.shipmentId}` : '#/trucks' });
  const lanes = $derived<Lane[]>([
    { key: 'loaded', label: 'Loaded, not left', tone: 'warning', items: loaded.map(item) },
    { key: 'road', label: 'On the road', tone: 'info', items: [...transit, ...border].map(item) },
    { key: 'late', label: 'Delayed', tone: 'danger', items: delayed.map(item) },
    { key: 'arrived', label: 'Arrived', tone: 'success', items: arrived.map(item) },
  ]);
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !w.loaded && !res['fleet-board' as keyof typeof res]}
  <div class="hb-sk">{#each Array(6) as _, i (i)}<div class="card"></div>{/each}</div>
{:else}
  <div class="hb-band" class:hb-busy={w.loading}>
    <div class="hb-side">
      <h3 class="hb-h">The trucks</h3>
      <div class="hb-stats">
        <StatCard href="#/trucks" tone="warning" icon={PackageCheck} label="Loaded, not left" value={count(loaded.length)} unit={per(loaded.length, 'truck', 'trucks')} sub="Waiting to start" />
        <StatCard href="#/trucks" tone="info" icon={Truck} label="On the road" value={count(transit.length + border.length)} unit={per(transit.length + border.length, 'truck', 'trucks')} sub={border.length ? `${border.length} at a border` : 'None at a border'} />
        <StatCard href="#/trucks" tone={delayed.length ? 'danger' : 'success'} icon={TriangleAlert} label="Delayed" value={count(delayed.length)} unit={per(delayed.length, 'truck', 'trucks')} sub={quiet.length ? `${quiet.length} with no recent update` : 'All checking in'} />
      </div>
      <div class="hb-stats">
        <StatCard href="#/shipments" tone="success" icon={Flag} label="Arrived" value={count(arrived.length)} unit={per(arrived.length, 'truck', 'trucks')} sub="Waiting for the warehouse" />
        <StatCard href="#/trucks?tab=costs" tone={unpaid.length ? 'danger' : 'success'} icon={Banknote} label="Fees open" value={usd(fees?.balance ?? 0)} unit="USD" sub={unpaid.length ? `${unpaid.length} trip${unpaid.length === 1 ? '' : 's'} not fully paid` : 'All paid'} />
        <StatCard href="#/trucks" tone="info" icon={Truck} label="On the board" value={count(cards.length)} unit={per(cards.length, 'truck', 'trucks')} sub="Every unfinished trip" />
      </div>
      <div class="hb-map">
        <TodayCard title="Where the trucks are" empty={!moving.length} emptyText="No truck on the road" drill={{ label: 'Open the truck desk', href: '#/trucks' }} fill>
          <TruckMap items={moving} />
        </TodayCard>
      </div>
    </div>
    <div class="hb-right">
      <TodayCard title="Decisions" tone="attention" rows={decRows} filename="follow-up-decisions"><DecisionList items={decisions} /></TodayCard>
      <Lanes title="Trucks, stage by stage" link={{ label: 'Open the truck desk', href: '#/trucks' }} {lanes} />
    </div>
  </div>
{/if}
