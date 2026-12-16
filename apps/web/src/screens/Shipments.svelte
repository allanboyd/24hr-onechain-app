<script lang="ts">
  import { fullAccess } from '@btw/api/rules';
  // Shipments work page (TR-02, docs/17 Phase 1–2): opens on the list with the fleet strip (metric registry, same numbers as
  // Home and the Truck desk), filters in the address, and a Map view toggle (replaces the separate Tracking page).
  // Needs-action default (no filter in the address): truck follow-up roles (Truck desk users) open on Delayed when any truck
  // is delayed; everyone else (receivers, planners) on the trucks on the road.
  import { destinationLabel } from '../lib/planning';
  import CompanyMark from '../components/CompanyMark.svelte';
  import { company, GROUP } from '../lib/company.svelte';
  import { companyLabel } from '../lib/companies';
  import { watch } from '../lib/load.svelte';
  import ErrorState from '../components/ErrorState.svelte';
  import { lookup, ref, shipments, tracking, type Leg, type Shipment, type User } from '@btw/api';
  import { Badge, ago, fmtDateTime, hoursLabel, router } from '@btw/ui';
  import Clock from '@lucide/svelte/icons/clock';
  import MapIcon from '@lucide/svelte/icons/map';
  import ListIcon from '@lucide/svelte/icons/list';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import X from '@lucide/svelte/icons/x';
  import Phone from '@lucide/svelte/icons/phone';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Eye from '@lucide/svelte/icons/eye';
  import Pencil from '@lucide/svelte/icons/pencil';
  import MapPinCheck from '@lucide/svelte/icons/map-pin-check';
  import Receipt from '@lucide/svelte/icons/receipt';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import { say } from '@btw/ui';
  import { ask } from '../lib/ask.svelte';
  import { describe } from '../lib/errors';
  import { actionsFor, checkIn, myCheckpoints, shipmentLinks } from '../lib/shipment-actions';
  import type EditShipmentDialogT from '../components/EditShipmentDialog.svelte';
  import ShipmentCard from '../components/live/ShipmentCard.svelte';
  import Journey from '../components/live/Journey.svelte';
  import { view as legView } from '../components/live/legs';
    import { PageHeader, SummaryStrip, Tabs, DataTable, queryFilters, readQuery, ts, tableQuery, processRows, type Column, type SummaryTile } from '../components/page';
  import { chainOf, fromLabel } from '../lib/journey';
  import { shipmentTiles, infoOf } from '../lib/tiles';
  import { can } from '../lib/features';
  const stopsOf = (id: string) => lookup.route(id)?.stops ?? [];
  let { user }: { user: User } = $props();
  const r = ref();
  let list = $state<Shipment[] | null>(null);
  async function load() { list = await shipments.list(); }
  const w = watch(load);
  const f = queryFilters({ show: '', route: '', company: '', q: '', view: '', status: '', entity: '', sh: '' });
  // V3-8: search + Status / Receiving company / Company filters in the table (same address names; ?status=, ?entity= new)
  const tq = tableQuery(f, { search: 'q', filters: { status: 'status', recv: 'company', company: 'entity' } });
  const searchExtra = (sh: Shipment) => `${sh.truckNo} ${lookup.poRef(sh.poId)} ${sh.legs.map((l) => `${lookup.truck(l.truckId)?.reg} ${lookup.driver(l.driverId)?.name}`).join(' ')}`;
  let shown = $state(0);

  const activeLeg = (sh: Shipment): Leg => sh.legs.find((l) => l.status !== 'Acknowledged') ?? sh.legs.at(-1)!;
  const scoped = $derived((list ?? []).filter((sh) => !user.roles.includes('receiver') || fullAccess(user.roles) || user.warehouseIds.includes(sh.warehouseId)));
  // docs/18: the same figures as Home and the phone (metrics registry); each tile filters the list to its figure
  const fig = $derived(shipmentTiles(scoped, stopsOf));
  const TEST: Record<string, (s: Shipment) => boolean> = { loading: (s) => s.status !== 'Acknowledged' && ['Planned', 'Loaded'].includes(activeLeg(s).status), arrived: (s) => s.status !== 'Acknowledged' && activeLeg(s).status === 'Arrived', road: (s) => fig.is.road(s), delayed: (s) => fig.is.delayed(s), border: (s) => fig.is.border(s), noCheckin: (s) => fig.is.noCheckin(s), delivered: (s) => fig.is.delivered(s) };
  const tiles = $derived<SummaryTile[]>([
    { key: 'road', label: 'On the road', value: list ? fig.onRoad : null, sub: `${fig.delivered} delivered`, info: infoOf('onRoad') },
    { key: 'delayed', label: 'Delayed', value: list ? fig.delayed : null, status: fig.delayed ? 'bad' : undefined, statusLabel: fig.delayed ? 'Needs action' : undefined, info: infoOf('delayed') },
    { key: 'border', label: 'At a border', value: list ? fig.atBorder : null, info: infoOf('atBorder') },
    { key: 'noCheckin', label: 'No check-in', value: list ? fig.noCheckin : null, status: fig.noCheckin ? 'warn' : undefined, statusLabel: fig.noCheckin ? 'Call the driver' : undefined, info: infoOf('noCheckin') },
  ]);
  // V3-66 (SE-1): the states as tabs with their counts, like Purchase orders (the address keeps ?show=)
  const TAB_LABELS = [['all', 'All'], ['loading', 'Loading'], ['road', 'On the road'], ['border', 'At a border'], ['delayed', 'Delayed'], ['noCheckin', 'No check-in'], ['arrived', 'Arrived'], ['delivered', 'Received']] as const;
  const stateTabs = $derived(TAB_LABELS.map(([key, label]) => ({ key: key as string, label, n: list ? (key === 'all' ? scoped.length : scoped.filter((s) => TEST[key](s)).length) : null })));
  // V3-66 (SE-2, SE-3): actions on each shipment; Edit opens its dialog (loaded on first use)
  const cps = $derived(myCheckpoints(user));
  let EditDlg = $state<typeof EditShipmentDialogT | null>(null), esd = $state<EditShipmentDialogT>();
  async function edit(sh: Shipment) {
    EditDlg ??= (await import('../components/EditShipmentDialog.svelte')).default;
    await new Promise((res) => setTimeout(res, 0));
    if (await esd!.open(sh)) w.retry();
  }
  async function checkin(sh: Shipment) {
    const a = actionsFor(user, sh, cps); if (!a.checkin) return;
    if (!(await ask({ title: `Check in ${lookup.truck(a.leg.truckId)?.reg ?? ''}`, message: `${a.checkin.label}, recorded by the office now.`, ok: 'Check in' }))) return;
    try { say(await checkIn(a.leg, a.checkin)); w.retry(); } catch (e) { say(describe(e).message); }
  }
  let defaulted = false;
  $effect(() => {
    if (defaulted || !list) return;
    defaulted = true;
    if (['show', 'q', 'route', 'company', 'status', 'entity'].some((k) => readQuery(k))) return;
    const pick = can(user, 'trucks') && fig.delayed ? 'delayed' : 'road';
    f.set('show', pick);
  });
  // Show (strip) and Route (any leg on the route) stay here; the table adds search + column filters
  const rows = $derived(scoped.filter((sh) => (!f.values.show || f.values.show === 'all' || TEST[f.values.show]?.(sh))
    && (!f.values.route || sh.legs.some((l) => l.routeId === f.values.route))));
  // V3-15: one page, three views kept in the address: split (cards + map, the default on a wide screen), list (the table,
  // for long searches and export), map (the map with the journey panel). Old ?view=map links still open the map.
  let wide = $state(typeof matchMedia === 'function' ? matchMedia('(min-width: 1100px)').matches : true);
  $effect(() => { const mq = matchMedia('(min-width: 1100px)'); const on = () => (wide = mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); });
  const mode = $derived<'split' | 'list' | 'map'>(f.values.view === 'map' ? 'map' : f.values.view === 'list' ? 'list' : f.values.view === 'split' || wide ? 'split' : 'list');
  const map = $derived(mode !== 'list');
  // the picked shipment is in the address too (?sh=), so a link opens the map on it
  const picked = $derived(f.values.sh || null);
  let hovered = $state<string | null>(null);
  const pick = (id: string | null) => f.set('sh', id ?? '');
  const pickedSh = $derived((list ?? []).find((x) => x.id === picked) ?? null);
  const pv = $derived(pickedSh ? legView(pickedSh) : null);
  const VIEWS = [{ key: 'split', label: 'Split', icon: Columns2 }, { key: 'list', label: 'List', icon: ListIcon }, { key: 'map', label: 'Map', icon: MapIcon }] as const;
  function clearAll() { f.clear(['show', 'route', 'company', 'q', 'status', 'entity', 'sh']); f.set('show', 'all'); }

  function where(leg: Leg) {
    const i = leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), -1);
    const at = i >= 0 ? leg.passes[i] : undefined;
    const next = leg.passes[i + 1];
    const short = (id?: string) => lookup.checkpoint(id ?? '')?.name?.split(' (')[0];
    const src: Record<string, string> = { driver: 'driver', geofence: 'geofence', 'gps-provider': 'GPS', sms: 'SMS', office: 'office' };
    return {
      cur: at ? `${at.departedAt ? 'Left' : 'At'} ${short(at.checkpointId)}` : 'At loading point',
      last: at ? `${ago(at.departedAt ?? at.arrivedAt)} · via ${src[at.source ?? 'office']}` : 'Not dispatched',
      next: next ? short(next.checkpointId) : '-',
      nextPlanned: next?.plannedAt,
    };
  }
  // the list's columns (DataTable): sort values are numbers / timestamps, the cells are the snippets below the markup
  const etaOf = (sh: Shipment) => (sh.status === 'Acknowledged' ? null : ts(shipments.eta(activeLeg(sh)).eta));
  const lastAt = (sh: Shipment) => { const l = activeLeg(sh); const p = l.passes.filter((x) => x.arrivedAt).at(-1); return ts(p?.departedAt ?? p?.arrivedAt); };
  const columns = $derived<Column<Shipment>[]>([
    ...(company.active === GROUP ? [{ key: 'company', label: 'Company', value: (sh: Shipment) => companyLabel((sh as { entityId?: string }).entityId ?? ''), cell: companyCell, hideBelow: 960, filter: 'select' as const, filterValue: (sh: Shipment) => (sh as { entityId?: string }).entityId ?? '', filterLabel: (id: string) => companyLabel(id) }] : []),
    { key: 'ref', label: 'Shipment', sticky: true, width: '240px', value: (sh) => sh.ref, cell: refCell },
    { key: 'from', label: 'From', value: (sh) => fromLabel(sh), class: 'small', hideBelow: 1200 },
    { key: 'truck', label: 'Truck', value: (sh) => lookup.truck(activeLeg(sh).truckId)?.reg, cell: truckCell },
    { key: 'route', label: 'Route · leg', value: (sh) => lookup.route(activeLeg(sh).routeId)?.name, cell: routeCell, class: 'small', hideBelow: 960 },
    { key: 'last', label: 'Last check-in', sortValue: lastAt, csv: (sh) => where(activeLeg(sh)).cur, cell: lastCell, class: 'small' },
    { key: 'next', label: 'Next checkpoint', sortValue: (sh) => ts(where(activeLeg(sh)).nextPlanned), csv: (sh) => where(activeLeg(sh)).next, cell: nextCell, class: 'small' },
    { key: 'status', label: 'Status', value: (sh) => sh.status, cell: statusCell, filter: 'select' },
    { key: 'recv', label: 'Received by', value: (sh) => r.receivingCompanies.find((c) => c.id === sh.receivingCompanyId)?.name, hidden: true, filter: 'select', filterValue: (sh) => sh.receivingCompanyId ?? '', filterLabel: (id) => r.receivingCompanies.find((c) => c.id === id)?.name ?? id },
    { key: 'eta', label: 'ETA', sortValue: etaOf, csv: (sh) => (sh.status === 'Acknowledged' ? 'Delivered' : shipments.eta(activeLeg(sh)).eta), cell: etaCell },
    { key: 'acts', label: '', sortable: false, csv: false, stickyEnd: true, cell: actsCell, mobile: 'actions', class: 'nowrap' }, // V3-66 (SE-2)
  ]);
  // the map shows the same rows as the table would (search + filters applied)
  const mapRows = $derived(map ? processRows({ rows, columns, rowKey: (sh) => sh.id, sort: null, search: f.values.q, filters: tq.filters.get(), searchExtra }).rows : []);
</script>

<PageHeader overline="Logistics" title="Shipments" analysis="fleet">
  {#snippet secondary()}
    <div class="vsw" role="group" aria-label="View">
      {#each VIEWS as x (x.key)}{@const I = x.icon}<button type="button" class:on={mode === x.key} aria-pressed={mode === x.key} onclick={() => f.set('view', x.key === 'split' && wide ? '' : x.key)}><I size={16} aria-hidden="true" />{x.label}</button>{/each}
    </div>
  {/snippet}
</PageHeader>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if EditDlg}<EditDlg bind:this={esd} />{/if}
<SummaryStrip tiles={tiles.map((t) => ({ ...t, filter: false }))} sync={false} label="Shipments summary" />
<Tabs label="Shipments by state" tabs={stateTabs} value={f.values.show || 'all'} onselect={(k) => f.set('show', k)} />


{#if map}
  <div class="live" class:maponly={mode === 'map'}>
    {#if mode === 'split'}
      <section class="cards" aria-label="Shipments">
        <label class="search"><input class="input" type="search" placeholder="Truck, shipment, PO or driver" value={f.values.q} oninput={(e) => tq.search.set(e.currentTarget.value)} /></label>
        <div class="count caption">{mapRows.length} {mapRows.length === 1 ? 'shipment' : 'shipments'}</div>
        <div class="scroll">
          {#each mapRows as sh (sh.id)}<ShipmentCard {sh} selected={picked === sh.id} onselect={(id) => pick(picked === id ? null : id)} onhover={(id) => (hovered = id)} />
          {:else}<p class="empty caption">No shipment matches. Pick another figure above, or clear the search.</p>{/each}
        </div>
      </section>
    {/if}
    <section class="mapcard" aria-label="Map">
      {#await import('../components/live/LiveMap.svelte') then M}<M.default items={mapRows} selected={picked} hover={hovered} onselect={(id) => pick(id)} padRight={wide ? 380 : 0} />{/await}
      {#if pickedSh && pv}
        {@const leg = pickedSh.legs.find((l) => l.status !== 'Acknowledged') ?? pickedSh.legs.at(-1)!}
        {@const drv = lookup.driver(leg.driverId)}
        {@const pa = actionsFor(user, pickedSh, cps)}{@const pl = shipmentLinks(pickedSh)}
        <aside class="panel" aria-label="Journey of {lookup.truck(leg.truckId)?.reg}">
          <header>
            <div><strong class="reg">{lookup.truck(leg.truckId)?.reg}</strong> <Badge status={pickedSh.status} />
              <div class="caption mono">{pickedSh.ref}{lookup.poRef(pickedSh.poId) !== '-' ? ` · PO ${lookup.poRef(pickedSh.poId)}` : ''}</div></div>
            <button class="btn btn-ghost btn-sm" aria-label="Close" onclick={() => pick(null)}><X size={16} /></button>
          </header>
          <div class="facts">
            <div><span class="caption">Route</span><strong>{lookup.route(leg.routeId)?.name}</strong></div>
            <div><span class="caption">Driver</span><strong>{drv?.name ?? '-'}</strong>{#if drv?.phone}<a class="call" href="tel:{drv.phone}"><Phone size={13} />{drv.phone}</a>{/if}</div>
            <div><span class="caption">Cases</span><strong>{leg.lines.reduce((a, l) => a + l.loadedQty, 0).toLocaleString('en-US')}</strong></div>
          </div>
          <div class="pacts" role="group" aria-label="Actions on {pickedSh.ref}">
            <a class="btn btn-primary btn-sm" href={pl.open}>Open shipment <ArrowRight size={14} /></a>
            {#if pa.receive}<a class="btn btn-accent btn-sm" href={pl.receive}><PackageCheck size={16} aria-hidden="true" />Receive</a>{/if}
            {#if pa.checkin}<button class="btn btn-secondary btn-sm" title={pa.checkin.label} onclick={() => checkin(pickedSh)}><MapPinCheck size={16} aria-hidden="true" />Check in</button>{/if}
            {#if pa.edit}<button class="btn btn-secondary btn-sm" onclick={() => edit(pickedSh)}><Pencil size={16} aria-hidden="true" />Edit</button>{/if}
            {#if pa.costs}<a class="btn btn-ghost btn-sm" href={pl.costs}><Receipt size={16} aria-hidden="true" />Trip costs</a>{/if}
          </div>
          {#if pv.problem}<p class="prob">{pv.problem}</p>{/if}
          <Journey v={pv} />
        </aside>
      {/if}
    </section>
  </div>
{:else}
<DataTable id="shipments" label="Shipments" noun="shipments" rows={list ? rows : null} {columns} rowKey={(sh) => sh.id} onrowclick={(sh) => router.go(`/shipments/${sh.id}`)}
  initialSort={{ key: 'eta', dir: 'asc' }} filename="shipments" onclear={clearAll} card={phoneCard}
  searchable searchPlaceholder="Shipment, PO, truck or driver" {searchExtra} bind:search={tq.search.get, tq.search.set} bind:filters={tq.filters.get, tq.filters.set} bind:shown>
  {#snippet toolbar()}
    <select class="select tsel" aria-label="Route" value={f.values.route} onchange={(e) => f.set('route', e.currentTarget.value)}><option value="">All routes</option>{#each r.routes as rt}<option value={rt.id}>{rt.name}</option>{/each}</select>
  {/snippet}
</DataTable>
{/if}

{#snippet actsCell(sh: Shipment)}{@const a = actionsFor(user, sh, cps)}{@const L = shipmentLinks(sh)}
  <div class="acts" role="group" aria-label="Actions on {sh.ref}">
    {#if a.receive}<a class="btn btn-accent btn-sm" href={L.receive} onclick={(e) => e.stopPropagation()}><PackageCheck size={14} aria-hidden="true" />Receive</a>
    {:else if a.checkin}<button class="btn btn-secondary btn-sm" title={a.checkin.label} onclick={(e) => { e.stopPropagation(); checkin(sh); }}><MapPinCheck size={14} aria-hidden="true" />Check in</button>{/if}
    <a class="btn btn-ghost btn-sm icon" href={L.open} title="Open" aria-label="Open {sh.ref}" onclick={(e) => e.stopPropagation()}><Eye size={16} aria-hidden="true" /></a>
    {#if a.edit}<button class="btn btn-ghost btn-sm icon" title="Edit truck, driver or route" aria-label="Edit {sh.ref}" onclick={(e) => { e.stopPropagation(); edit(sh); }}><Pencil size={16} aria-hidden="true" /></button>{/if}
    <a class="btn btn-ghost btn-sm icon" href={L.map} title="Show on the map" aria-label="Show {sh.ref} on the map" onclick={(e) => e.stopPropagation()}><MapIcon size={16} aria-hidden="true" /></a>
    {#if a.costs}<a class="btn btn-ghost btn-sm icon" href={L.costs} title="Trip costs" aria-label="Trip costs of {sh.ref}" onclick={(e) => e.stopPropagation()}><Receipt size={16} aria-hidden="true" /></a>{/if}
  </div>
{/snippet}
{#snippet companyCell(sh: Shipment)}{@const id = (sh as { entityId?: string }).entityId}<span class="cc"><CompanyMark entityId={id ?? null} size={18} />{id ? companyLabel(id) : '-'}</span>{/snippet}
{#snippet refCell(sh: Shipment)}
  {@const chain = chainOf(list ?? [], sh)}
  <a class="mono" href="#/shipments/{sh.id}">{sh.ref}</a><div class="caption">PO <span class="mono">{lookup.poRef(sh.poId)}</span> · Truck {sh.truckNo}</div><div class="caption">→ {destinationLabel(sh.warehouseId)}</div>
  {#if chain.length > 1}<Badge tone="info">Shipment {chain.findIndex((c) => c.id === sh.id) + 1} of {chain.length}</Badge>{/if}
{/snippet}
{#snippet truckCell(sh: Shipment)}{@const leg = activeLeg(sh)}<strong class="nowrap">{lookup.truck(leg.truckId)?.reg}</strong><div class="caption">{lookup.driver(leg.driverId)?.name}</div>{/snippet}
{#snippet routeCell(sh: Shipment)}{@const leg = activeLeg(sh)}{lookup.route(leg.routeId)?.name}<div class="caption">Leg {leg.seq} of {sh.legs.length}</div>{/snippet}
{#snippet lastCell(sh: Shipment)}
  {@const leg = activeLeg(sh)}{@const w = where(leg)}{@const dw = tracking.dwell(leg)}
  {w.cur}<div class="caption">{w.last}</div>
  {#if dw}<Badge tone={dw.over ? 'warning' : 'neutral'}><Clock size={12} />{hoursLabel(dw.hours)} here · plan {hoursLabel(dw.plannedDwellHours)}</Badge>{/if}
{/snippet}
{#snippet nextCell(sh: Shipment)}
  {@const leg = activeLeg(sh)}{@const w = where(leg)}{@const od = tracking.overdue(leg)}
  {w.next}{#if od}<div><Badge tone="danger">No check-in · {hoursLabel(od.hours)} overdue</Badge></div>{:else if w.nextPlanned && sh.status !== 'Acknowledged'}<div class="caption">planned {fmtDateTime(w.nextPlanned)}</div>{/if}
{/snippet}
{#snippet statusCell(sh: Shipment)}<Badge status={sh.status} />{/snippet}
{#snippet etaCell(sh: Shipment)}
  {@const eta = shipments.eta(activeLeg(sh))}
  {#if sh.status !== 'Acknowledged'}<Badge status={eta.state}>{eta.state}{eta.state !== 'On time' ? ` ${hoursLabel(eta.hours)}` : ''}</Badge><div class="caption nowrap">{fmtDateTime(eta.eta)}</div>{:else}<span class="caption">Delivered</span>{/if}
{/snippet}
<!-- Phone layout: one card per truck -->
{#snippet phoneCard(sh: Shipment)}
  {@const leg = activeLeg(sh)}{@const eta = shipments.eta(leg)}{@const w = where(leg)}{@const od = tracking.overdue(leg)}
  <div class="row between"><strong>{lookup.truck(leg.truckId)?.reg}</strong><Badge status={sh.status} /></div>
  <div class="small">{lookup.route(leg.routeId)?.name} · leg {leg.seq}/{sh.legs.length}</div>
  <div class="caption"><a class="mono" href="#/shipments/{sh.id}">{sh.ref}</a> · {w.cur} · {w.last}</div>
  <div class="row between">
    {#if sh.status !== 'Acknowledged'}<Badge status={eta.state}>{eta.state}{eta.state !== 'On time' ? ` ${hoursLabel(eta.hours)}` : ''}</Badge><span class="caption">ETA {fmtDateTime(eta.eta)}</span>{:else}<span class="caption">Delivered</span>{/if}
  </div>
  {#if od}<Badge tone="danger">No check-in at {w.next} · {hoursLabel(od.hours)} overdue</Badge>{/if}
{/snippet}

<style>
  .nowrap, .mono { white-space: nowrap; }
  .cc { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 13px; }
  .vsw { display: inline-flex; padding: 3px; gap: 2px; border-radius: 10px; background: var(--surface-sunken); }
  .vsw button { display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; padding: 6px 12px; border-radius: 8px; font: inherit; font-size: 13.5px; color: var(--text-muted); cursor: pointer; }
  .vsw button.on { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: 0 1px 2px rgb(0 0 0 / .08); }
  .live { display: grid; grid-template-columns: 380px minmax(0, 1fr); gap: var(--space-4); height: calc(100vh - 300px); min-height: 520px; }
  .live.maponly { grid-template-columns: minmax(0, 1fr); }
  .cards { display: flex; flex-direction: column; min-height: 0; gap: 8px; }
  .cards .search .input { width: 100%; }
  .cards .count { padding: 0 2px; }
  .scroll { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; padding: 2px 4px 8px 2px; min-height: 0; }
  .mapcard { position: relative; border-radius: 14px; overflow: hidden; border: 1px solid var(--border); background: var(--surface); min-height: 0; }
  .panel { position: absolute; top: 12px; right: 12px; bottom: 12px; width: min(360px, calc(100% - 24px)); z-index: 500; overflow-y: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; box-shadow: 0 12px 32px rgb(0 0 0 / .18); padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; animation: slidein .25s var(--motion-easing, ease); }
  .panel header { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .panel .reg { font-size: 17px; }
  .facts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; }
  .facts div { display: flex; flex-direction: column; font-size: 13.5px; } .facts div:first-child { grid-column: 1 / -1; }
  .call { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; }
  .prob { margin: 0; padding: 8px 10px; border-radius: 10px; background: var(--danger-subtle); color: var(--danger); font-weight: 600; font-size: 13px; }
  .pacts { display: flex; flex-wrap: wrap; gap: 6px; }
  .acts { display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
  .acts .icon { width: 32px; padding: 0; justify-content: center; }
  .empty { padding: var(--space-5); text-align: center; }
  @keyframes slidein { from { transform: translateX(16px); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  @media (max-width: 1099px) { .live { grid-template-columns: minmax(0, 1fr); height: auto; } .mapcard { height: 70vh; } .panel { position: absolute; top: auto; left: 8px; right: 8px; bottom: 8px; width: auto; max-height: 60%; } }
</style>
