<script lang="ts">
  // Truck desk · Costs (V3-44): the one place for transport money, for the truck follow-up officer and anyone who handles
  // it. Everything the Transport costs page did, with its words: Fees (each trip's agreed price against its payments),
  // Trips (trip financials and landing cost), Other costs (every cost line), and the totals By provider and By truck.
  // One summary strip on top (the registry figures, the same as Home · Fees). Who sees which list: rules.transportMoney.
  // Recording (agreed price, costs, payments) goes through the desk's money dialogs (MoneyDialogs), opened with `onact`.
  import { lookup, ref, type TransportFeeRow, type User } from '@btw/api';
  import * as MX from '@btw/api/metrics';
  import { canRecordPayment } from '@btw/api/access';
  import { feesConfig } from '@btw/api/money';
  import { costsByProvider, costsByTruck, type CostLine, type TruckRow } from '@btw/api/trucks';
  import { fmtNum } from '@btw/ui';
  import { SummaryStrip, DataTable, Tabs, queryFilters, readQuery, writeQuery, tableQuery, type Column, type SummaryTile } from '../page';
  import Fees from '../costs/Fees.svelte';
  import Trips from '../costs/Trips.svelte';
  import Expenses from '../costs/Expenses.svelte';
  import TripDrawer from '../costs/TripDrawer.svelte';
  import { FILTER_KEYS, providerName, providerOfTruck, routeName, tripFee, tripLoadedAt, truckReg, usdText, type CostAct, type CostsBy, type Trip } from '../costs/costs';
  import { companyLabel } from '../../lib/companies';
  import { feeTiles, infoOf, tripMoneyTiles } from '../../lib/tiles';
  import { features } from '../../lib/features';
  import { transportMoney } from '@btw/api/rules';
  let { user, fees, trips, rows, onopen, onact }: {
    user: User;
    /** the fee rows (null = loading, or no fee list for this person) */ fees: TransportFeeRow[] | null;
    /** the trips with cost lines and payments (null = loading or no access) */ trips: Trip[] | null;
    /** the board's truck rows (a By truck row opens the truck drawer) */ rows: TruckRow[];
    onopen: (x: TruckRow) => void;
    onact: (kind: CostAct, shipmentId: string) => void;
  } = $props();

  // ---- who sees what (rules.transportMoney, the same rules the server checks) ----
  const m = $derived(transportMoney(features(user)));
  const canPay = $derived(canRecordPayment(user)); // directors (and accounts); big ones wait for approval
  const cfg = feesConfig(ref().config);

  // ---- lists (?by=) ----
  const all = $derived(trips ?? []);
  const LISTS = $derived(([
    ['fees', 'Fees', m.fees, fees?.length],
    ['trips', 'Trips', m.financials, trips?.length],
    ['other', 'Other costs', m.trips, trips ? trips.reduce((a, t) => a + t.costs.length, 0) : undefined],
    ['provider', 'By provider', m.trips, trips ? costsByProvider(all, ref().trucks, ref().providers).length : undefined],
    ['truck', 'By truck', m.trips, trips ? costsByTruck(all, ref().trucks).length : undefined],
  ] as const).filter((x) => x[2]).map((x) => ({ key: x[0] as CostsBy, label: x[1], n: x[3] ?? null })));
  const pick = (k: string): CostsBy => (LISTS.find((t) => t.key === k)?.key ?? LISTS[0]?.key ?? 'fees');
  // the old Truck desk Costs links used by=trip / by=truck
  let by = $state<CostsBy>('fees');
  by = pick(readQuery('by') === 'trip' ? 'trips' : readQuery('by'));
  export function setBy(k: CostsBy, keep: Record<string, string> = {}) { by = k; writeQuery({ by: k === LISTS[0]?.key ? null : k, ...keep }); }
  export const list = () => by;

  // ---- filters (hash query, shared by the lists; `show` = the strip) ----
  const f = queryFilters(FILTER_KEYS);
  const explicit = Object.keys(FILTER_KEYS).some((k) => readQuery(k));

  // ---- summary strip: the same four figures on every list (from the metric registry) ----
  // With the fee list: the fee rows, and the tiles filter Fees. Without it (accounts, fleet, operations): the same
  // figures from the trips' cost lines and payments, and the tiles filter Trips.
  const stripBy = $derived<CostsBy>(m.fees ? 'fees' : 'trips');
  const tripFees = $derived(all.map((t) => tripFee(t)));
  const fig = $derived.by(() => {
    if (m.fees) { const k = feeTiles(fees ?? [], cfg.amberDays, cfg.redDays); return { ...k, ready: !!fees }; }
    const x = tripMoneyTiles(all);
    return { balance: x.owed, open: MX.openFees(tripFees).length, amber: MX.feesOlderThan(tripFees, cfg.amberDays).length, red: MX.feesOlderThan(tripFees, cfg.redDays).length, missing: x.missing, awaiting: x.awaiting, pending: x.pending, ready: !!trips };
  });
  const usd = (n: number) => usdText(n);
  // max 4 tiles; people who approve payments get "Waiting for your approval" instead of the amber count
  const tiles = $derived<SummaryTile[]>([
    { key: 'open', label: 'Open balance', value: fig.ready ? fig.balance : null, format: usd, sub: m.approve ? `${fig.open} trip${fig.open === 1 ? '' : 's'}, ${fig.amber} over ${cfg.amberDays} days` : `${fig.open} trip${fig.open === 1 ? '' : 's'} unpaid or part paid`, info: infoOf('transportOwed') },
    ...(m.approve ? [] : [{ key: 'amber', label: `Over ${cfg.amberDays} days`, value: fig.ready ? fig.amber : null, status: fig.amber ? 'warn' : undefined, statusLabel: fig.amber ? 'Follow up' : undefined, info: infoOf('feesAmber') }]),
    { key: 'red', label: `Over ${cfg.redDays} days`, value: fig.ready ? fig.red : null, status: fig.red ? 'bad' : undefined, statusLabel: fig.red ? 'Overdue' : undefined, info: infoOf('feesRed') },
    { key: 'missing', label: 'Price not recorded', value: fig.ready ? fig.missing : null, sub: 'record it after loading', info: infoOf('priceNotRecorded') },
    ...(m.approve ? [{ key: 'awaiting', label: 'Waiting for your approval', value: fig.ready ? fig.awaiting : null, sub: fig.awaiting ? `${usd(fig.pending)} to approve` : undefined, status: fig.awaiting ? 'warn' : 'good', statusLabel: fig.awaiting ? 'Act now' : 'None waiting', info: infoOf('feesAwaiting') }] : []),
  ] as SummaryTile[]);
  function onStrip(key: string) { if (key && key !== 'all' && by !== stripBy) setBy(stripBy); }
  // needs-action default: someone who records payments opens on the fees that need paying (over red days first), only when
  // the address carries no filter of its own and the tab opens on the list the strip filters
  let defaulted = false;
  let auto = $state('');
  $effect(() => {
    if (defaulted || !fig.ready) return;
    defaulted = true;
    if (explicit || !canPay || by !== stripBy) return;
    auto = fig.red ? 'red' : m.approve && fig.awaiting ? 'awaiting' : fig.amber ? 'amber' : '';
    if (auto) f.set('show', auto);
  });
  const stripTotal = $derived(fig.ready ? (m.fees ? fees ?? [] : all).length : null);
  const stripShown = $derived(fig.ready ? (({ open: fig.open, amber: fig.amber, red: fig.red, missing: fig.missing, awaiting: fig.awaiting }) as Record<string, number>)[f.values.show] ?? stripTotal : null);

  // ---- trip drawer (Fees, Trips, Other costs) ----
  const feeMap = $derived(new Map((fees ?? []).map((r) => [r.shipmentId, r])));
  const tripMap = $derived(new Map(all.map((t) => [t.shipment.id, t])));
  let drawer = $state(false), sel = $state('');
  function openTrip(id: string) { sel = id; drawer = true; }
  const flagLabel = (fl: TransportFeeRow['flag']) => ({ ok: { s: 'good', l: 'On time' }, amber: { s: 'warn', l: `Over ${cfg.amberDays} days` }, red: { s: 'bad', l: `Over ${cfg.redDays} days` }, none: { s: 'none', l: 'No price' } })[fl];
  function act(k: CostAct, id: string) { drawer = false; onact(k, id); }

  // ---- By provider / By truck: what each provider and truck costs and is owed (USD) ----
  const provCosts = $derived(costsByProvider(all, ref().trucks, ref().providers));
  const truckCosts = $derived(costsByTruck(all, ref().trucks));
  const provOf = (truckId: string) => lookup.truck(truckId)?.providerId ?? '';
  const tq = tableQuery(f, { search: 'q', filters: { provider: 'provider' } });
  function pickProvider(id: string) { setBy('truck', { provider: id }); f.set('provider', id); }
  const money = (label: string, key: keyof CostLine, cell?: typeof owedCell): Column<CostLine> => ({ key: String(key), label, align: 'right', sortValue: (c) => Number(c[key]), value: (c) => fmtNum(Number(c[key])), csv: (c) => Number(c[key]), cell, total: (l) => fmtNum(l.reduce((a, c) => a + Number(c[key]), 0)) });
  const amountCols: Column<CostLine>[] = [
    { key: 'trips', label: 'Trips', align: 'right', sortValue: (c) => c.trips, value: (c) => String(c.trips), total: (l) => fmtNum(l.reduce((a, c) => a + c.trips, 0)) },
    money('Agreed (USD)', 'agreed', agreedCell), money('Other costs (USD)', 'extras'), money('Paid (USD)', 'paid'), money('Waiting approval (USD)', 'pending', pendingCell), money('Balance (USD)', 'balance', owedCell),
  ];
  const provCols: Column<CostLine>[] = [
    { key: 'label', label: 'Provider', sticky: true, mobile: 'title', value: (c) => c.label, class: 'strong' },
    ...amountCols,
    { key: 'perCase', label: 'Cost per case (USD)', align: 'right', sortValue: (c) => c.perCase, value: (c) => fmtNum(c.perCase, 2), hideBelow: 1400 },
  ];
  const truckCols: Column<CostLine>[] = [
    { key: 'label', label: 'Truck', sticky: true, mobile: 'title', value: (c) => c.label, class: 'strong' },
    { key: 'provider', label: 'Provider', value: (c) => lookup.provider(provOf(c.id))?.name ?? '-', filter: 'select', filterValue: (c) => provOf(c.id), filterLabel: (id) => lookup.provider(id)?.name ?? id, class: 'small' },
    ...amountCols,
    { key: 'perCase', label: 'Cost per case (USD)', align: 'right', sortValue: (c) => c.perCase, value: (c) => (c.notRecorded === c.trips ? 'not recorded' : fmtNum(c.perCase, 2)), hideBelow: 1400 },
    { key: 'open', label: '', sortable: false, csv: false, cell: detailsCell, mobile: 'actions' },
  ];

  // ---- the header's Export: the whole list of the open tab ----
  const costHead = ['Trips', 'Agreed (USD)', 'Other costs (USD)', 'Paid (USD)', 'Waiting approval (USD)', 'Balance (USD)', 'Cases', 'Cost per case (USD)'];
  const lineRow = (c: CostLine) => [c.trips, c.agreed, c.extras, c.paid, c.pending, c.balance, c.cases, c.perCase];
  const EXPORT: Record<CostsBy, { name: string; rows: () => (string | number)[][] }> = {
    fees: { name: 'transport-fees', rows: () => [['Shipment', 'Company', 'Truck', 'Provider', 'Loaded', 'Age (days)', 'Agreed', 'Currency', 'Agreed USD', 'Paid USD', 'Waiting approval USD', 'Balance USD', 'Status', 'Flag', 'References'],
      ...(fees ?? []).map((r) => [r.ref, companyLabel(r.entityId), truckReg(r.truckId), providerName(r.providerId), r.loadedAt?.slice(0, 10) ?? '', r.ageDays, r.agreed?.amount ?? '', r.agreed?.currency ?? '', r.agreedUsd ?? '', r.paidUsd, r.pendingUsd, r.balanceUsd ?? '', r.status, flagLabel(r.flag).l, r.references.join('; ')])] },
    trips: { name: 'trip-financials', rows: () => [['Shipment', 'Truck', 'Provider', 'Route', 'Agreed (USD)', 'Paid (USD)', 'Balance (USD)', 'Goods (USD)', 'Other costs (USD)', 'Landing cost (USD)', 'Cases', 'Landing cost per case (USD)'],
      ...all.map((t) => { const l = t.shipment.legs[0]; const r2 = (n: number | undefined) => (n === undefined || n === null ? '' : Math.round(n * 100) / 100);
        return [t.shipment.ref, truckReg(l?.truckId), providerName(providerOfTruck(l?.truckId)), routeName(l?.routeId), t.transport, t.paid, t.balance, r2(t.goods), t.expenses, r2(t.landing), t.cases, r2(t.perCase)]; })] },
    other: { name: 'trip-costs', rows: () => [['Shipment', 'Company', 'Truck', 'Provider', 'Loaded', 'Cost', 'Leg', 'Document', 'Amount', 'Currency', 'USD'],
      ...all.flatMap((t) => t.costs.map((c) => [t.shipment.ref, companyLabel(t.shipment.entityId), truckReg(t.shipment.legs[0]?.truckId), providerName(providerOfTruck(t.shipment.legs[0]?.truckId)), tripLoadedAt(t)?.slice(0, 10) ?? '',
        c.item || c.kind, c.legId ? t.shipment.legs.find((l) => l.id === c.legId)?.seq ?? '' : '', c.docRef ?? '', c.amount, c.currency, c.amountUsd ?? c.amount]))] },
    provider: { name: 'costs-by-provider', rows: () => [['Provider', ...costHead], ...provCosts.map((c) => [c.label, ...lineRow(c)])] },
    truck: { name: 'costs-by-truck', rows: () => [['Truck', 'Provider', ...costHead], ...truckCosts.map((c) => [c.label, lookup.provider(provOf(c.id))?.name ?? '', ...lineRow(c)])] },
  };
  export const exportOf = () => EXPORT[by];
</script>

{#snippet agreedCell(c: CostLine)}{fmtNum(c.agreed)}{#if c.notRecorded}<div class="caption nr">{c.notRecorded} not recorded</div>{/if}{/snippet}
{#snippet pendingCell(c: CostLine)}{c.pending ? fmtNum(c.pending) : '-'}{/snippet}
{#snippet owedCell(c: CostLine)}<strong class:owed={c.balance > 0}>{fmtNum(c.balance)}</strong>{/snippet}
{#snippet detailsCell(c: CostLine)}{@const row = rows.find((x) => x.truck.id === c.id)}{#if row}<button class="btn btn-ghost btn-sm" onclick={(e) => { e.stopPropagation(); onopen(row); }}>Details</button>{/if}{/snippet}

<SummaryStrip {tiles} bind:value={f.values.show} param="show" label="Transport costs summary" onchange={onStrip} allValue="all" total={stripTotal} shown={stripShown} {auto} labels={{ amber: `Over ${cfg.amberDays} days` }} />

{#if LISTS.length > 1}<div class="sub"><Tabs label="Transport costs lists" tabs={LISTS} value={by} onselect={(k) => setBy(k)} /></div>{/if}

{#if by === 'fees'}
  <Fees rows={fees} {f} amberDays={cfg.amberDays} redDays={cfg.redDays} {flagLabel} canExpense={m.record} {canPay} onopen={openTrip} onact={act} />
{:else if by === 'trips'}
  <Trips {trips} {f} stripFilters={!m.fees} amberDays={cfg.amberDays} redDays={cfg.redDays} {canPay} onopen={openTrip} onact={act} />
{:else if by === 'other'}
  <Expenses {trips} {f} onopen={openTrip} />
{:else if by === 'provider'}
  <p class="hint caption">Amounts in USD at the approved month-average rate. Pick a provider to see its trucks.</p>
  <DataTable id="truck-costs-providers" label="Costs by provider" noun="providers" rows={trips ? provCosts : null} columns={provCols} rowKey={(c) => c.id}
    onrowclick={(c) => pickProvider(c.id)} initialSort={{ key: 'balance', dir: 'desc' }} tools={false} emptyTitle="No trips yet" />
{:else}
  <p class="hint caption">Amounts in USD at the approved month-average rate. Trips count for the truck that loaded them.</p>
  <DataTable id="truck-costs-trucks" label="Costs by truck" noun="trucks" rows={trips ? truckCosts : null} columns={truckCols} rowKey={(c) => c.id} initialSort={{ key: 'balance', dir: 'desc' }} onclear={() => f.clear(['q', 'provider'])}
    searchable searchPlaceholder="Truck or provider" bind:search={tq.search.get, tq.search.set} bind:filters={tq.filters.get, tq.filters.set} emptyTitle="No trips" />
{/if}

<TripDrawer bind:open={drawer} fee={feeMap.get(sel) ?? null} trip={tripMap.get(sel) ?? null} {flagLabel} canApprove={m.approve} {canPay} canExpense={m.record} onact={act} />

<style>
  .sub { margin-bottom: var(--space-3); }
  .hint { margin: 0 0 var(--space-2); }
  .owed { color: var(--danger); }
  .nr { color: var(--warning); font-weight: 600; }
</style>
