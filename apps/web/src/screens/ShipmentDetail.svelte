<script lang="ts">
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { destinationLabel } from '../lib/planning';
  import { chainModel, chainOf, journeySteps, sendOn, type ChainShipment } from '../lib/journey';
  import { router } from '@btw/ui';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import RecordFor from '../components/RecordFor.svelte';
  import { DataTable, type Column } from '../components/page';
  import { company, GROUP } from '../lib/company.svelte';
  const groupView = $derived(company.active === GROUP);
  import { watch } from '../lib/load.svelte';
  import ErrorState from '../components/ErrorState.svelte';
  import { finance, loading, lookup, ref, settings, shipments, tracking, type Acknowledgement, type Leg, type MoneySettings, type Shipment, type User } from '@btw/api';
  import { truckLimits } from '@btw/api/rules';
  import { canAcknowledge, canDispatch, canSendOn, canSplitLeg, canUpdateTrip } from '@btw/api/access';
  import { readQuery, writeQuery } from '../components/page';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import PackageMinus from '@lucide/svelte/icons/package-minus';
  import { can } from '../lib/features';
  import { describe } from '../lib/errors';
  import { Badge, CheckpointTimeline, fmtDateTime, fmtNum, hoursLabel, say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import AlertTriangle from '@lucide/svelte/icons/triangle-alert';
  import Clock from '@lucide/svelte/icons/clock';
  import Pencil from '@lucide/svelte/icons/pencil';
  import MapPinCheck from '@lucide/svelte/icons/map-pin-check';
  import MapIcon from '@lucide/svelte/icons/map';
  import { actionsFor, activeLeg, casesOn, checkIn, nextCheckin, shipmentLinks } from '../lib/shipment-actions';
  import { view as legView } from '../components/live/legs';
  import Receipt from '@lucide/svelte/icons/receipt';
  import Phone from '@lucide/svelte/icons/phone';
  import type EditShipmentDialogT from '../components/EditShipmentDialog.svelte';
  let { params, user }: { params: { id: string }; user: User } = $props();

  const r = ref();
  let sh = $state<Shipment | null>(null);
  let acks = $state<Record<string, Acknowledgement>>({});
  let poRef = $state('');
  let chain = $state<ChainShipment[]>([]);
  let chainAcks = $state<Record<string, Acknowledgement>>({});
  async function load() {
    sh = await shipments.get(params.id);
    if (!sh) return;
    const all = await shipments.list();
    chain = chainOf(all.some((x) => x.id === sh!.id) ? all : [...all, sh], sh);
    const others = chain.filter((c) => c.id !== sh!.id);
    chainAcks = Object.fromEntries((await Promise.all(others.map((c) => tracking.acks(c.id)))).flat().map((a) => [a.legId, a]));
    poRef = lookup.poRef(sh.poId);
    acks = Object.fromEntries((await tracking.acks(sh.id)).map((a) => [a.legId, a]));
    if (canMoney) { const t = (await finance.trips()).find((x) => x.shipment.id === sh!.id); agreed = t ? { recorded: t.agreedRecorded !== false, usd: t.transport } : null; landing = t?.landingLines ?? []; }
  }
  // docs/12 A-04: the agreed transport price is recorded after loading (Testfie, directors)
  const canMoney = $derived(can(user, 'truck-expenses'));
  let agreed = $state<{ recorded: boolean; usd: number } | null>(null);
  let landing = $state<{ productId: string; perCase: number }[]>([]); // V3-67: landing cost per case per product (directors)
  let apDlg = $state<HTMLDialogElement>();
  let apAmount = $state<number | ''>(''); let apCur = $state<'USD' | 'KES' | 'UGX' | 'TZS' | 'RWF'>('USD'); let apErr = $state('');
  async function saveAgreed(e: Event) {
    e.preventDefault(); apErr = '';
    if (!(Number(apAmount) > 0)) { apErr = 'Enter the agreed price (above zero)'; return; }
    try { if (await withUnusualConfirm((confirmUnusual) => finance.setAgreedPrice(sh!.id, { amount: Number(apAmount), currency: apCur, confirmUnusual }))) { apDlg?.close(); say('Agreed transport price recorded'); } } catch (err) { apErr = describe(err).message; }
  }
  const w = watch(load);

  // docs/12 §7: directors and Kabonge view trips; Testfie updates every trip; loaders dispatch at their point; the
  // re-export planner sends goods on from her warehouse.
  const myLoadingCps = $derived(r.suppliers.filter((s) => user.loadingPointIds.includes(s.id)).map((s) => s.checkpointId));
  const myWarehouseCps = $derived(r.warehouses.filter((w) => user.warehouseIds.includes(w.id)).map((w) => w.checkpointId));
  const mayAct = (leg: Leg, a: { cp: string; kind: string } | null) => !!a && (a.cp === leg.passes[0].checkpointId && a.kind === 'departed' ? canDispatch(user, leg, { myLoadingCps, myWarehouseCps }) : canUpdateTrip(user, leg));
  const tripWrite = (leg: Leg) => canUpdateTrip(user, leg) || mayAct(leg, nextAction(leg));
  const office = $derived(!!sh && sh.legs.some((l) => tripWrite(l)));
  const mayOnward = $derived(!!sh && !!sh.legs.at(-1) && canSendOn(user, r.warehouses.find((w) => w.checkpointId === sh!.legs.at(-1)!.toId)?.id ?? ''));
  const finalCp = $derived(sh ? lookup.warehouse(sh.warehouseId)?.checkpointId : undefined);
  const last = $derived(sh?.legs.at(-1));

  // V3-46 (RC-1): receive on a computer: the warehouse manager of that warehouse or a director, once the truck has left
  const receivable = (leg: Leg) => leg.status !== 'Acknowledged' && leg.status !== 'Cancelled' && leg.status !== 'Planned' && leg.status !== 'Loaded' && canAcknowledge(user, leg, myWarehouseCps);
  const toReceive = $derived(sh?.legs.find(receivable) ?? null);
  let receiving = $state<Leg | null>(null);
  const ReceiveDialog = () => import('../components/ReceiveDialog.svelte');
  // the warehouse Home's "Arrived, to sign" opens the shipment with ?receive=1
  $effect(() => { if (toReceive && readQuery('receive') === '1') { writeQuery({ receive: '' }); receiving = toReceive; } });
  async function received(good: number) {
    const at = lookup.checkpoint(receiving!.toId)?.name?.split(' (')[0] ?? '';
    receiving = null; say(`Received: ${fmtNum(good)} cases into stock at ${at}`); await w.retry();
  }

  const nextAction = nextCheckin; // V3-66: shared with the list and the map (lib/shipment-actions)
  async function act(leg: Leg, a: NonNullable<ReturnType<typeof nextAction>>) { say(await checkIn(leg, a)); }


  // V3-66 (SE-2, SE-3): actions as buttons in the header; Edit (truck, driver, route) opens its dialog on first use
  const acts = $derived(sh ? actionsFor(user, sh, { myLoadingCps, myWarehouseCps }) : null);
  // V3-76 (SC-5): the key facts at the top: where it is now, next stop, ETA, truck and driver, goods, costs, receipt
  const lv = $derived(sh ? legView(sh) : null);
  const cur = $derived(sh ? activeLeg(sh) : null);
  const curOverdue = $derived(cur && sh?.status !== 'Acknowledged' ? tracking.overdue(cur) : null);
  const shortPlace = (id?: string | null) => (id ? lookup.checkpoint(id)?.name?.split(' (')[0] ?? '' : '');
  const fromPlace = $derived(sh ? ((sh as { fromWarehouseId?: string | null }).fromWarehouseId ? destinationLabel((sh as { fromWarehouseId?: string | null }).fromWarehouseId) : shortPlace(sh.legs[0]?.fromId)) : '');
  const goods = $derived(cur ? cur.lines.filter((l) => l.loadedQty > 0).map((l) => ({ id: l.productId, name: `${lookup.product(l.productId)?.brand ?? 'Goods'} ${lookup.product(l.productId)?.pack ?? ''}`.trim(), qty: l.loadedQty })) : []);
  const lastAck = $derived(last ? acks[last.id] : undefined);
  const lastLoaded = $derived(last ? last.lines.reduce((a, l) => a + l.loadedQty, 0) : 0);
  let EditDlg = $state<typeof EditShipmentDialogT | null>(null), esd = $state<EditShipmentDialogT>();
  async function edit() {
    EditDlg ??= (await import('../components/EditShipmentDialog.svelte')).default;
    await new Promise((res) => setTimeout(res, 0));
    if (await esd!.open(sh!)) await w.retry();
  }
  // Truck issue
  let issueDlg = $state<HTMLDialogElement>();
  let issueLeg = $state<Leg | null>(null);
  let iss = $state({ checkpointId: '', place: '', reason: '', due: '' });
  let issErr = $state('');
  function openIssue(leg: Leg) {
    issueLeg = leg;
    const i = leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), 0);
    const cp = leg.passes[i].checkpointId;
    iss = { checkpointId: cp, place: lookup.checkpoint(cp)?.name ?? '', reason: '', due: '' }; issErr = '';
    issueDlg?.showModal();
  }
  async function saveIssue() {
    if (!iss.reason.trim()) { issErr = 'Give a reason, e.g. breakdown, documents, police check'; return; }
    await shipments.issue(issueLeg!.id, { at: new Date().toISOString(), checkpointId: iss.checkpointId || undefined, place: iss.place, reason: iss.reason, newDueDate: iss.due ? new Date(iss.due).toISOString() : undefined });
    issueDlg?.close(); say('Issue logged, fleet and directors notified');
  }
  // DS-02: plan where goods are unloaded and reloaded (intermediate warehouse on the route, not yet reached)
  const transferPoints = (leg: Leg) => leg.passes.slice(1, -1).filter((p) => !p.arrivedAt && lookup.checkpoint(p.checkpointId)?.kind === 'warehouse');
  async function split(leg: Leg, cp: string) { try { await tracking.splitAt(leg.id, cp); say(`Leg ${leg.seq} now ends at ${lookup.checkpoint(cp)?.name}`); } catch (e) { say((e as Error).message); } }
  async function fix(leg: Leg, id: string) { await shipments.fixIssue(leg.id, id); say('Issue marked fixed'); }

  // Transfer leg (DS-02)
  let legDlg = $state<HTMLDialogElement>();
  let nl = $state({ routeId: '', truckId: '', driverId: '' });
  // Routes from the transfer point; the ones reaching the shipment's final warehouse first
  const nextRoutes = $derived(last ? r.routes.filter((rt) => rt.stops[0].checkpointId === last.toId)
    .sort((x, y) => Number(y.stops.at(-1)!.checkpointId === finalCp) - Number(x.stops.at(-1)!.checkpointId === finalCp)) : []);
  // Chain model: any warehouse that received the goods into stock can send them on (once), e.g. Gisenyi → Goma or a
  // re-export to Juba. Older model: only an intermediate warehouse.
  const sentOn = $derived(!!sh && chain.some((c) => c.parentShipmentId === sh!.id));
  const canAddLeg = $derived(!!last && last.status === 'Acknowledged' && !sentOn && (chainModel()
    ? lookup.checkpoint(last.toId)?.kind === 'warehouse' && nextRoutes.length > 0
    : last.toId !== finalCp));
  let busyTrucks = $state<Set<string>>(new Set());
  // Cases the next leg carries (what the last leg holds); trucks that can't take it are not offered.
  const carry = $derived(last ? last.lines.reduce((a, l) => a + l.loadedQty, 0) : 0);
  // V3-72: a truck is too small only above its cases limit (Settings, or its own maximum), as at loading
  let limits = $state<Partial<MoneySettings> | undefined>(undefined);
  const overLimit = (truckId: string) => { const max = truckLimits(lookup.truck(truckId), limits).max; return max > 0 && carry > max ? max : 0; };
  const tooSmall = (truckId: string) => overLimit(truckId) > 0;
  async function openLeg() {
    // busy trucks come from every company (loading.busyTrucks), not only the shipments this person can list
    const [all, bt, ms] = await Promise.all([shipments.list(), loading.busyTrucks().catch(() => []), settings.money().catch(() => undefined)]); limits = ms;
    busyTrucks = new Set([...all.flatMap((x) => x.legs.filter((l) => !['Acknowledged', 'Cancelled'].includes(l.status)).map((l) => l.truckId)), ...bt.map((b) => b.truckId)]);
    const free = r.trucks.find((t) => !busyTrucks.has(t.id) && !tooSmall(t.id)) ?? r.trucks[0];
    nl = { routeId: nextRoutes[0]?.id ?? '', truckId: free.id, driverId: free.defaultDriverId ?? r.drivers[0].id }; legErr = '';
    legDlg?.showModal();
  }
  let legErr = $state('');
  async function addLeg() { if (!nl.routeId) { legErr = 'No route starts at this point, add one in Master data'; return; }
    if (tooSmall(nl.truckId)) { legErr = `${lookup.truck(nl.truckId)?.reg} carries at most ${overLimit(nl.truckId).toLocaleString('en-US')} cases; this shipment carries ${carry.toLocaleString('en-US')}. Pick another truck.`; return; }
    try {
      const id = await sendOn(sh!, nl); legDlg?.close();
      if (id) { say('New shipment created from the warehouse'); router.go(`/shipments/${id}`); } else say('Onward move planned');
    } catch (e) { legErr = (e as Error).message; } }
  // Journey: every shipment (or leg) from the loading point to the final warehouse
  const steps = $derived(sh ? journeySteps(chain.length ? chain : [sh], sh.id, (legId) => {
    const a = acks[legId] ?? chainAcks[legId];
    return a ? { received: a.lines.reduce((x, y) => x + y.received, 0), damaged: a.lines.reduce((x, y) => x + y.damaged, 0) } : undefined;
  }) : []);
  const atWarehouse = $derived(canAddLeg && last ? lookup.checkpoint(last.toId)?.name ?? '' : '');

  // DS-03 reconciliation
  const products = $derived(sh ? [...new Set(sh.legs.flatMap((l) => l.lines.map((x) => x.productId)))] : []);
  function rec(leg: Leg, pid: string) {
    const loaded = leg.lines.find((x) => x.productId === pid)?.loadedQty ?? 0;
    const a = acks[leg.id]?.lines.find((x) => x.productId === pid);
    return { loaded, received: a?.received, damaged: a?.damaged, short: a ? a.received - loaded : undefined, good: a ? a.received - a.damaged : undefined, loss: a ? loaded - a.received + a.damaged : undefined };
  }
  // V3-43: on the shared table (plain), in leg order
  type RecRow = ReturnType<typeof rec> & { key: string; leg: Leg; pid: string };
  const recRows = $derived<RecRow[]>(sh ? sh.legs.flatMap((leg) => products.map((pid) => ({ ...rec(leg, pid), key: `${leg.id}-${pid}`, leg, pid })).filter((x) => x.loaded)) : []);
  const place = (id: string) => lookup.checkpoint(id)?.name?.split(' (')[0];
  const n = (v: number | undefined) => (v != null ? fmtNum(v) : '-');
  const recCols: Column<RecRow>[] = [
    { key: 'leg', label: 'Leg', sortable: false, value: (x) => `${x.leg.seq} · ${place(x.leg.fromId)} → ${place(x.leg.toId)}` },
    { key: 'product', label: 'Brand · Package', sortable: false, value: (x) => `${lookup.product(x.pid)?.brand} · ${lookup.product(x.pid)?.pack}` },
    { key: 'loaded', label: 'Loaded', align: 'right', sortable: false, value: (x) => fmtNum(x.loaded) },
    { key: 'received', label: 'Received', align: 'right', sortable: false, value: (x) => n(x.received) },
    { key: 'short', label: 'Short / over', align: 'right', sortable: false, value: (x) => (x.short == null ? '-' : x.short === 0 ? '0' : (x.short > 0 ? '+' : '−') + fmtNum(Math.abs(x.short))) },
    { key: 'damaged', label: 'Damaged', align: 'right', sortable: false, value: (x) => n(x.damaged) },
    { key: 'good', label: 'Good (carried on)', align: 'right', sortable: false, value: (x) => n(x.good) },
    { key: 'loss', label: 'Loss on leg', align: 'right', sortable: false, cell: lossCell },
  ];
</script>

{#snippet lossCell(x: RecRow)}{#if x.loss == null}<span class="caption">Not yet received</span>{:else if x.loss > 0}<Badge tone="danger">{fmtNum(x.loss)} cases</Badge>{:else}<Badge tone="success">None</Badge>{/if}{/snippet}

{#if !sh}
  {#if w.error}<ErrorState error={w.error} onretry={w.retry} />
  {:else if w.loaded}<div class="empty"><h2>Shipment not found</h2><a href="#/shipments">Back to shipments</a></div>
  {:else}<div class="skeleton" style="height:40px;width:40%"></div>{/if}
{:else}
  <ErrorState error={w.error} onretry={w.retry} compact />
  <div class="page-head">
    <div>
      <div class="overline crumb"><a href="#/shipments">Shipments</a></div>
      <h1 class="row"><span class="mono">{sh.ref}</span> <Badge status={sh.status}>{sh.status === 'Acknowledged' ? 'Received' : sh.status}</Badge></h1>
      <div class="muted small">{fromPlace} → {destinationLabel(sh.warehouseId)} · PO <a class="mono" href="#/pos/{sh.poId}">{poRef}</a> · truck {sh.truckNo}{sh.legs.length > 1 ? ` · ${sh.legs.length} legs` : ''}</div>
    </div>
    <div class="row hacts" role="group" aria-label="Actions on {sh.ref}">
      <a class="btn btn-ghost" href={shipmentLinks(sh).map}><MapIcon size={18} aria-hidden="true" />Map</a>
      {#if acts?.costs && sh.fromWarehouseId}{#await import('../components/transfers/TripCostsButton.svelte') then m}<m.default shipmentId={sh.id} cls="btn btn-ghost" onsaved={w.retry} />{/await}<!-- V3-85: a transfer's truck opens its cost sheet here -->
      {:else if acts?.costs}<a class="btn btn-ghost" href={shipmentLinks(sh).costs}><Receipt size={18} aria-hidden="true" />Trip costs</a>{/if}
      {#if acts?.edit}<button class="btn btn-secondary" onclick={edit}><Pencil size={18} aria-hidden="true" />Edit</button>{/if}
      {#if acts?.checkin && mayAct(acts.leg, acts.checkin)}<button class="btn {toReceive || (canAddLeg && mayOnward) ? 'btn-secondary' : 'btn-primary'}" title={acts.checkin.label} onclick={() => act(acts.leg, acts.checkin!)}><MapPinCheck size={18} aria-hidden="true" />Check in</button>{/if}
      {#if toReceive}<button class="btn btn-primary" onclick={() => (receiving = toReceive)}><PackageCheck size={18} aria-hidden="true" />Receive goods</button>{/if}
      {#if canAddLeg && mayOnward}<RecordFor entityId={(sh as { entityId?: string }).entityId} cue={false}><button class="btn btn-primary" onclick={openLeg}><Plus size={16} />Send on as a new shipment</button></RecordFor>{/if}
    </div>
  </div>

  {#if lv && cur}
    {@const t = lookup.truck(cur.truckId)}{@const d = lookup.driver(cur.driverId)}
    <section class="card facts" aria-label="Shipment facts">
      <div class="fact"><span class="caption">Now</span><strong>{lv.where}</strong><span class="caption">{lv.last}</span>{#if lv.problem}<span class="prob">{lv.problem}</span>{/if}</div>
      <div class="fact"><span class="caption">Next stop</span>{#if lv.delivered || !lv.next}<strong>-</strong>{:else}<strong>{lv.next}</strong>{#if curOverdue}<Badge tone="danger">{hoursLabel(curOverdue.hours)} overdue</Badge>{:else if lv.nextPlanned}<span class="caption">Planned {fmtDateTime(lv.nextPlanned)}</span>{/if}{/if}</div>
      <div class="fact"><span class="caption">ETA</span>{#if lv.delivered}<strong>Delivered</strong><span class="caption">{fmtDateTime(cur.passes.at(-1)?.arrivedAt ?? lastAck?.at)}</span>{:else}<strong>{fmtDateTime(lv.eta.eta)}</strong><span><Badge status={lv.eta.state}>{lv.eta.state}{lv.eta.state !== 'On time' ? ` ${hoursLabel(lv.eta.hours)}` : ''}</Badge></span>{/if}</div>
      <div class="fact"><span class="caption">Truck · driver</span><strong>{t?.reg ?? '-'}</strong><span class="caption">{d?.name ?? '-'}</span>{#if d?.phone}<a class="call caption" href="tel:{d.phone}"><Phone size={12} aria-hidden="true" />{d.phone}</a>{/if}</div>
      <div class="fact"><span class="caption">Goods</span><strong>{fmtNum(casesOn(sh))} cases</strong>{#each goods as g (g.id)}<span class="caption">{g.name}{goods.length > 1 ? ` (${fmtNum(g.qty)})` : ''}</span>{:else}<span class="caption">-</span>{/each}</div>
      {#if canMoney}
        <div class="fact"><span class="caption">Costs</span>
          {#if !agreed}<strong>-</strong>
          {:else if agreed.recorded}<strong>Agreed transport USD {fmtNum(agreed.usd, 2)}</strong>
          {:else}<span><Badge tone="warning">Agreed price: not recorded yet</Badge></span><button class="btn btn-secondary btn-sm" onclick={() => { apAmount = ''; apErr = ''; apDlg?.showModal(); }}>Record agreed price</button>{/if}
          {#if landing.length}<span class="caption">Landing cost per case: {landing.map((x) => `${lookup.product(x.productId)?.brand ?? 'Goods'} ${lookup.product(x.productId)?.pack ?? ''} USD ${fmtNum(x.perCase, 2)}`.replace(/\s+/g, ' ')).join(' · ')}</span>{/if}
        </div>
      {/if}
      <div class="fact"><span class="caption">Receipt</span>
        {#if lastAck}{@const got = lastAck.lines.reduce((a, x) => a + x.received, 0)}{@const dmg = lastAck.lines.reduce((a, x) => a + x.damaged, 0)}
          <strong>{fmtNum(got)} of {fmtNum(lastLoaded)} received</strong>
          <span class="caption">{lastAck.receiverName} · {fmtDateTime(lastAck.at)}{dmg ? ` · ${fmtNum(dmg)} damaged` : ''}</span>
          <span>{#if lastAck.hasDiscrepancy}<Badge tone="warning">Discrepancy</Badge>{:else}<Badge tone="success">Clean</Badge>{/if}</span>
        {:else if last?.status === 'Arrived'}<strong>Waiting for the receiver</strong><span class="caption">{shortPlace(last.toId)}</span>
        {:else}<strong>Not received yet</strong>{/if}
      </div>
    </section>
  {/if}
  {#if sh.notLoaded}
    <div class="alert warning" role="status"><PackageMinus size={18} aria-hidden="true" /><div><strong>{fmtNum(sh.notLoaded)} cases not loaded</strong>. This truck took less than its order lines; the planner was told and decides whether to order them again.</div></div>
  {/if}
  {#if toReceive}
    <div class="alert info" role="status"><PackageCheck size={18} aria-hidden="true" /><div><strong>{toReceive.status === 'Arrived' ? `Arrived at ${lookup.checkpoint(toReceive.toId)?.name?.split(' (')[0]}, waiting for the receiver` : `On the way to ${lookup.checkpoint(toReceive.toId)?.name?.split(' (')[0]}`}</strong>. Count the cases and receive them here when the truck is in.</div></div>
  {/if}
  <section class="card journey" aria-label="Journey">
    <header><h3>Journey</h3><span class="caption">{steps.length > 1 ? `${steps.length} ${chainModel() || chain.length > 1 ? 'shipments' : 'legs'}` : 'Direct to the final warehouse'}</span></header>
    <ol class="steps">
      <li class="end"><span class="dot"></span><div><div class="caption">Loaded at</div><strong>{steps[0]?.from}</strong></div></li>
      {#each steps as st (st.key)}
        <li class:current={st.current}>
          <span class="dot"></span>
          <div class="grow">
            <div class="row between"><span>{#if st.current}<strong class="mono">{st.ref}</strong>{:else}<a class="mono" href="#/shipments/{st.shipmentId}">{st.ref}</a>{/if} <Badge status={st.status} /></span>
              <span class="caption">{st.truck} · {st.driver}</span></div>
            <div class="caption">{st.from} <ArrowRight size={12} /> {st.to} · loaded {fmtNum(st.loaded)}{#if st.received != null} · received {fmtNum(st.received)}{#if st.damaged} · {fmtNum(st.damaged)} damaged{/if}{#if st.received !== st.loaded} · <span class="loss">{fmtNum(st.received - st.loaded)}</span>{/if}{/if}</div>
          </div>
        </li>
      {/each}
      <li class="end"><span class="dot"></span><div><div class="caption">Final warehouse</div><strong>{destinationLabel(sh.warehouseId)}</strong></div></li>
    </ol>
    {#if atWarehouse && mayOnward}<p class="small note">Goods are in stock at <strong>{atWarehouse}</strong>.</p>{/if}
  </section>

  <div class="stack">
    {#each sh.legs as leg (leg.id)}
      {@const t = lookup.truck(leg.truckId)}
      {@const eta = shipments.eta(leg)}
      {@const a = nextAction(leg)}
      {@const dw = tracking.dwell(leg)}
      {@const od = tracking.overdue(leg)}
      <section class="card">
        <header>
          <div>
            <div class="overline">Leg {leg.seq} · {lookup.route(leg.routeId)?.name}</div>
            <h3 class="row">{t?.reg} <span class="caption">/ {t?.trailer}</span> <Badge status={leg.status} /></h3>
            <div class="small muted">{lookup.driver(leg.driverId)?.name} · {lookup.driver(leg.driverId)?.phone} · {t ? lookup.provider(t.providerId)?.name : ''}</div>
          </div>
          <div style="text-align:right">
            {#if leg.status !== 'Acknowledged' && leg.status !== 'Arrived'}<Badge status={eta.state}>{eta.state}{eta.state !== 'On time' ? ` ${hoursLabel(eta.hours)}` : ''}</Badge>{/if}
            <div class="caption">{leg.status === 'Acknowledged' || leg.status === 'Arrived' ? 'Arrived' : 'ETA'} {fmtDateTime(leg.status === 'Arrived' ? leg.passes.at(-1)?.arrivedAt ?? eta.eta : eta.eta)}</div>
            <div class="caption">Planned {fmtDateTime(leg.plannedArrival)}</div>
          </div>
        </header>
        {#if od}
          <div class="alert danger" role="status"><AlertTriangle size={18} /><div><strong>No check-in at {lookup.checkpoint(od.checkpointId)?.name}</strong>: expected {fmtDateTime(od.expectedAt)}, now {hoursLabel(od.hours)} overdue. Call the driver ({lookup.driver(leg.driverId)?.phone}) or record the position below.</div></div>
        {:else if dw}
          <div class="alert {dw.over ? 'warning' : 'info'}" role="status"><Clock size={18} /><div><strong>At {lookup.checkpoint(dw.checkpointId)?.name} for {hoursLabel(dw.hours)}</strong>: planned stop {hoursLabel(dw.plannedDwellHours)}{dw.over ? `, ${hoursLabel(dw.hours - dw.plannedDwellHours)} longer than planned` : ''}.</div></div>
        {/if}
        <div class="leg-grid">
          <CheckpointTimeline {leg} />
          <div class="stack">
            {#if tripWrite(leg) && (a || leg.status !== 'Acknowledged') && groupView}
              <div class="stack-sm"><div class="overline">Office actions</div><RecordFor entityId={(sh as { entityId?: string }).entityId} cue={false}><span></span></RecordFor></div>
            {:else if tripWrite(leg) && (a || leg.status !== 'Acknowledged')}
              <div class="stack-sm">
                <div class="overline">Office actions</div>
                {#if a && mayAct(leg, a)}<button class="btn {leg.status === 'Planned' || leg.status === 'Loaded' ? 'btn-primary' : 'btn-secondary'} btn-block wrap" onclick={() => act(leg, a)}>{a.label}</button>{/if}
                {#each canSplitLeg(user) ? transferPoints(leg) : [] as tp}<button class="btn btn-secondary btn-block wrap" onclick={() => split(leg, tp.checkpointId)}>Unload & transfer at {lookup.checkpoint(tp.checkpointId)?.name}</button>{/each}
                {#if leg.status !== 'Acknowledged' && canUpdateTrip(user, leg)}<button class="btn btn-ghost btn-block wrap" onclick={() => openIssue(leg)}><AlertTriangle size={16} />Log truck issue</button>{/if}
              </div>
            {/if}
            {#if leg.issues.length}
              <div class="stack-sm">
                <div class="overline">Truck issues</div>
                {#each leg.issues as i}
                  <div class="card {i.fixedAt ? '' : 'flag-danger'}" style="padding:var(--space-3)">
                    <div class="row between"><strong class="small">{i.reason}</strong>{#if i.fixedAt}<Badge tone="success">Fixed</Badge>{:else}<Badge tone="danger">Open</Badge>{/if}</div>
                    <div class="caption">{i.place} · since {fmtDateTime(i.at)}{#if i.newDueDate} · new due {fmtDateTime(i.newDueDate)}{/if}{#if i.fixedAt} · fixed {fmtDateTime(i.fixedAt)}{/if}</div>
                    {#if !i.fixedAt && canUpdateTrip(user, leg)}<button class="btn btn-ghost btn-sm" onclick={() => fix(leg, i.id)}>Mark fixed</button>{/if}
                  </div>
                {/each}
              </div>
            {/if}
            {#if acks[leg.id]}
              {@const k = acks[leg.id]}
              <div class="card {k.hasDiscrepancy ? 'flag-warning' : ''}" style="padding:var(--space-3)">
                <div class="row between"><span class="overline">Acknowledgement</span>{#if k.hasDiscrepancy}<Badge tone="warning">Discrepancy</Badge>{:else}<Badge tone="success">Clean</Badge>{/if}</div>
                <div class="small">{k.receiverName} · {fmtDateTime(k.at)}</div>
                <div class="caption">{destinationLabel(k.warehouseId)}{k.signature ? ' · signed' : ''}{k.photos.length ? ` · ${k.photos.length} photo(s)` : ''}</div>
                {#each k.lines.filter((x) => x.remarks || x.reason) as x}<div class="caption">{#if x.reason}<strong>{x.reason}</strong>{x.remarks ? ' · ' : ''}{/if}{#if x.remarks}“{x.remarks}”{/if}</div>{/each}
              </div>
            {/if}
          </div>
        </div>
      </section>
    {/each}

    <section class="card flush">
      <header><h3>Quantity reconciliation</h3></header>
      <DataTable plain label="Quantity reconciliation" noun="lines" rows={recRows} columns={recCols} rowKey={(x) => x.key} />
    </section>
  </div>

  {#if EditDlg}<EditDlg bind:this={esd} />{/if}
  {#if receiving}
    {#await ReceiveDialog() then m}<m.default leg={receiving} {user} shipmentRef={sh.ref} fromWarehouseId={sh.fromWarehouseId ?? null} isFinal={lookup.warehouse(sh.warehouseId)?.checkpointId === receiving.toId} ondone={received} onclose={() => (receiving = null)} />{/await}
  {/if}
  <dialog class="sheet" bind:this={issueDlg}>
    <div class="body stack">
      <h3>Log truck issue</h3>
      <p class="caption">{issueLeg ? lookup.truck(issueLeg.truckId)?.reg : ''}</p>
      {#if issueLeg}
        <label class="field"><span>Checkpoint</span><select class="select" bind:value={iss.checkpointId} onchange={() => (iss.place = lookup.checkpoint(iss.checkpointId)?.name ?? iss.place)}><option value="">Between checkpoints</option>{#each issueLeg.passes as p}<option value={p.checkpointId}>{lookup.checkpoint(p.checkpointId)?.name}</option>{/each}</select></label>
      {/if}
      <label class="field"><span>Place</span><input class="input" bind:value={iss.place} /></label>
      <label class="field"><span>Reason</span><input class="input" bind:value={iss.reason} aria-invalid={!!issErr} placeholder="e.g. Breakdown, gearbox; documents pending" />{#if issErr}<span class="error">{issErr}</span>{/if}</label>
      <div class="row" style="gap:var(--space-2)">{#each ['Breakdown', 'Clearing documents pending', 'Border queue', 'Police / weighbridge', 'Accident', 'Driver rest'] as q}<button type="button" class="badge tone-neutral chip" onclick={() => (iss.reason = q)}>{q}</button>{/each}</div>
      <label class="field"><span>New due date at destination</span><input class="input" type="datetime-local" bind:value={iss.due} /></label>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick={() => issueDlg?.close()}>Cancel</button><button class="btn btn-primary" onclick={saveIssue}>Log issue</button></div>
    </div>
  </dialog>

  <dialog class="sheet" bind:this={legDlg}>
    <div class="body stack">
      <h3>Send on as a new shipment from {atWarehouse || 'this warehouse'}</h3>
      {#if legErr}<p class="error">{legErr}</p>{/if}
      <label class="field"><span>Route</span><select class="select" bind:value={nl.routeId}>{#each nextRoutes as rt}<option value={rt.id}>{rt.name}{rt.stops.at(-1)!.checkpointId === finalCp ? ', to final destination' : ''}</option>{:else}<option value="">No route starts here</option>{/each}</select></label>
      <label class="field"><span>Truck</span><select class="select" bind:value={nl.truckId} onchange={() => (nl.driverId = lookup.truck(nl.truckId)?.defaultDriverId ?? nl.driverId)}>{#each r.trucks as t}<option value={t.id} disabled={busyTrucks.has(t.id) || tooSmall(t.id)}>{t.reg} · {lookup.provider(t.providerId)?.name} · {t.capacityCases} cases{busyTrucks.has(t.id) ? ' (on the road)' : tooSmall(t.id) ? ` (over the ${overLimit(t.id).toLocaleString('en-US')}-case limit)` : ''}</option>{/each}</select><span class="help">This leg carries {carry} cases.</span></label>
      <label class="field"><span>Driver</span><select class="select" bind:value={nl.driverId}>{#each r.drivers as d}<option value={d.id}>{d.name}</option>{/each}</select></label>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick={() => legDlg?.close()}>Cancel</button><button class="btn btn-primary" onclick={addLeg}>Create shipment</button></div>
    </div>
  </dialog>
  <dialog class="sheet" bind:this={apDlg} aria-labelledby="ap-t">
    <form class="body stack" onsubmit={saveAgreed}>
      <div><h3 id="ap-t">Agreed transport price · {sh.ref}</h3><div class="caption">{lookup.truck(sh.legs[0]?.truckId ?? '')?.reg}</div></div>
      <label class="field"><span>Agreed price</span><span class="row"><select class="select" style="width:90px" bind:value={apCur} aria-label="Currency">{#each ['USD', 'KES', 'UGX', 'TZS', 'RWF'] as c}<option>{c}</option>{/each}</select><input class="input num" type="number" min="0" step="0.01" bind:value={apAmount} aria-label="Agreed price" /></span></label>
      {#if apErr}<p class="error" role="alert">{apErr}</p>{/if}
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => apDlg?.close()}>Cancel</button><button class="btn btn-primary">Record price</button></div>
    </form>
  </dialog>
{/if}

<style>
  .journey { margin-bottom: var(--space-4); }
  .hacts { flex-wrap: wrap; justify-content: flex-end; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: var(--space-4) var(--space-5); margin-bottom: var(--space-4); }
  .fact { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
  .fact strong { font-size: 15px; }
  .fact .caption { overflow-wrap: anywhere; }
  .fact .btn { margin-top: var(--space-1); }
  .call { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
  .prob { margin-top: 2px; padding: 2px 8px; border-radius: var(--radius-sm); background: var(--danger-subtle); color: var(--danger); font-weight: 600; font-size: 12.5px; }
  @media (max-width: 640px) { .facts { grid-template-columns: 1fr 1fr; gap: var(--space-3); } .hacts { justify-content: flex-start; } }
  .steps { list-style: none; margin: 0; padding: 0 var(--space-1); }
  .steps li { position: relative; display: flex; gap: var(--space-3); padding: 0 0 var(--space-3) var(--space-1); }
  .steps li::before { content: ""; position: absolute; left: 10px; top: 14px; bottom: 0; width: 2px; background: var(--border); }
  .steps li:last-child::before { display: none; }
  .steps .dot { width: 14px; height: 14px; margin-top: 3px; border-radius: 50%; background: var(--surface); border: 2px solid var(--border-strong); flex: none; z-index: 1; }
  .steps li.end .dot { background: var(--primary); border-color: var(--primary); }
  .steps li.current .dot { background: var(--accent); border-color: var(--accent); }
  .steps li.current > .grow { background: var(--primary-subtle); border-radius: var(--radius-md); padding: var(--space-1) var(--space-2); margin: calc(-1 * var(--space-1)) 0; }
  .loss { color: var(--danger); }
  .note { margin: var(--space-2) 0 0; padding: var(--space-2) var(--space-3); background: var(--info-subtle); color: var(--info); border-radius: var(--radius-md); }
  .chip { border: 0; cursor: pointer; }
  .alert { display: flex; gap: var(--space-3); align-items: flex-start; padding: var(--space-3) var(--space-4); border-radius: var(--radius-md); margin-bottom: var(--space-4); font-size: var(--fs-body); }
  .alert.danger { background: var(--danger-subtle); color: var(--danger); }
  .alert.warning { background: var(--warning-subtle); color: var(--warning); }
  .alert.info { background: var(--info-subtle); color: var(--info); }
  .alert :global(svg) { flex: none; margin-top: 1px; }
  .btn.wrap { white-space: normal; height: auto; min-height: var(--control-md); padding-top: var(--space-2); padding-bottom: var(--space-2); line-height: 1.25; text-align: center; }
  .leg-grid { display: grid; grid-template-columns: 1fr 300px; gap: var(--space-6); }
  @media (max-width: 900px) { .leg-grid { grid-template-columns: 1fr; } }
</style>
