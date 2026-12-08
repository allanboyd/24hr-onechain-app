<script lang="ts">
  // Truck desk · Board (V3-44): four tiles that are the four lanes (so the counts agree), one filter bar (search, loading
  // point, provider, idle trucks) with the Lanes / Map / Table switch on it, then the layout. The three layouts show the
  // same filtered trucks. Filters and the layout stay in the address (#/trucks?show=late&provider=pr-ets&layout=table).
  import { lookup, ref, type Shipment, type User } from '@btw/api';
  import { BOARD_LANES, TRUCK_STATES, laneOf, waitLabel, type TruckRow, type TruckState } from '@btw/api/trucks';
  import { Badge, ago, fmtDateTime, fmtNum, hoursLabel } from '@btw/ui';
  import { SummaryStrip, FilterBar, DataTable, queryFilters, type Column, type SummaryTile } from '../page';
  import { company, GROUP } from '../../lib/company.svelte';
  import { companyLabel } from '../../lib/companies';
  import CompanyMark from '../CompanyMark.svelte';
  import StateBoard from './StateBoard.svelte';
  import { infoOf } from '../../lib/tiles';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import Columns3 from '@lucide/svelte/icons/columns-3';
  import MapIcon from '@lucide/svelte/icons/map';
  import Table2 from '@lucide/svelte/icons/table-2';
  let { user, rows, ships, loaded, onopen }: {
    user: User; rows: TruckRow[]; ships: Shipment[]; loaded: boolean; onopen: (x: TruckRow) => void;
  } = $props();

  const r = ref();
  // `show` = a lane (wait / road / late / done); old links used road / delayed / border / waiting
  const f = queryFilters({ show: '', provider: '', lp: '', q: '', idle: '', layout: '' });
  const OLD_SHOW: Record<string, string> = { road: 'road', delayed: 'late', border: 'road', waiting: 'wait' };
  const lane = $derived(BOARD_LANES.some((l) => l.key === f.values.show) ? f.values.show : OLD_SHOW[f.values.show] ?? '');
  const layout = $derived((['map', 'table'].includes(f.values.layout) ? f.values.layout : '') as '' | 'map' | 'table');
  const group = $derived(company.active === GROUP);

  // loading points this person follows (truck follow-up officers with their own points see those; office roles all)
  const myPoints = $derived(r.suppliers.filter((s) => !user.roles.includes('truck_planner') || !user.loadingPointIds.length || user.loadingPointIds.includes(s.id) || user.roles.some((x) => ['director', 'admin', 'planner', 'fleet', 'operations'].includes(x))));
  const usedProviders = $derived(r.providers.filter((p) => rows.some((x) => x.truck.providerId === p.id)).sort((a, b) => a.name.localeCompare(b.name)));
  const atPoint = (x: TruckRow, lp: string) => x.loadingPointId === lp
    || (x.state === 'Loading' && lookup.checkpoint(r.suppliers.find((s) => s.id === lp)?.checkpointId ?? '')?.id === (x.legId ? ships.find((s) => s.id === x.shipmentId)?.legs.find((l) => l.id === x.legId)?.fromId : undefined));
  const text = (x: TruckRow) => [x.truck.reg, x.truck.trailer, x.provider?.name, x.driver?.name, x.shipmentRef, x.where, x.entityId ? companyLabel(x.entityId) : ''].join(' ').toLowerCase();
  // search, loading point and provider choose the trucks; the lane (a tile) and idle trucks on top
  const base = $derived(rows.filter((x) => { const v = f.values; const q = v.q.trim().toLowerCase(); return (!q || text(x).includes(q)) && (!v.lp || atPoint(x, v.lp)) && (!v.provider || x.truck.providerId === v.provider); }));
  const showIdle = $derived(f.values.idle === '1');
  const idleCount = $derived(base.filter((x) => x.state === 'Idle').length);
  const list = $derived(base.filter((x) => (lane ? laneOf(x.state) === lane : showIdle || x.state !== 'Idle')));
  const active = $derived((f.values.lp ? 1 : 0) + (f.values.provider ? 1 : 0) + (showIdle ? 1 : 0));
  let search = $state(f.values.q);
  $effect(() => { if (search !== f.values.q) f.set('q', search); });
  function clearAll() { search = ''; f.clear(['q', 'lp', 'provider', 'idle', 'show']); }

  // the tiles count the trucks under the same search, loading point and provider as the lanes, so the two always agree
  const inLane = (key: string) => base.filter((x) => laneOf(x.state) === key);
  const LONG_H = 24;
  const tiles = $derived<SummaryTile[]>(BOARD_LANES.map((l) => {
    const xs = inLane(l.key), n = xs.length;
    if (l.key === 'wait') { const w = xs.filter((x) => x.state === 'Waiting'), long = w.filter((x) => (x.waitingHours ?? 0) > LONG_H).length;
      return { key: l.key, label: l.label, value: loaded ? n : null, sub: `${w.length} waiting, ${n - w.length} loading`, status: long ? 'warn' : undefined, statusLabel: long ? `${long} over a day` : undefined, info: infoOf('trucksWaiting') }; }
    if (l.key === 'road') return { key: l.key, label: l.label, value: loaded ? n : null, sub: `${xs.filter((x) => x.state === 'At border').length} at a border`, info: 'Trucks that left the loading point and are moving or at a border, on time. Delayed trucks are counted under Delayed.' };
    if (l.key === 'late') { const iss = xs.reduce((a, x) => a + x.issues.length, 0);
      return { key: l.key, label: l.label, value: loaded ? n : null, status: n ? 'bad' : undefined, statusLabel: n ? 'Needs action' : undefined, sub: iss ? `${iss} open issue${iss === 1 ? '' : 's'}` : undefined, info: infoOf('delayed') }; }
    return { key: l.key, label: l.label, value: loaded ? n : null, sub: 'waiting for the receiver', info: 'Deliveries at the warehouse that are not signed for yet, even when the truck has left on a new trip.' };
  }));

  const tone = (s: TruckState) => TRUCK_STATES.find((x) => x.state === s)!.tone;
  const stateLabel = (s: TruckState) => TRUCK_STATES.find((x) => x.state === s)!.label;
  const lpName = (id?: string) => { const s = id ? lookup.supplier(id) : undefined; return s ? `${s.code} ${s.city}` : '-'; };
  const routeName = (id?: string | null) => (id ? r.routes.find((x) => x.id === id)?.name ?? id : '-');
  const showEta = (x: TruckRow) => !!x.eta && x.state !== 'Waiting' && x.state !== 'Idle';
  const etaWords = (x: TruckRow) => (x.eta ? `${x.eta.state}${x.eta.hours ? ` ${hoursLabel(x.eta.hours)}` : ''}` : '');
  const columns = $derived<Column<TruckRow>[]>([
    { key: 'truck', label: 'Truck', sticky: true, mobile: 'title', value: (x) => x.truck.reg, cell: truckCell },
    ...(group ? [{ key: 'company', label: 'Company', value: (x: TruckRow) => (x.entityId ? companyLabel(x.entityId) : '-'), cell: companyCell, hideBelow: 900 }] : []),
    { key: 'state', label: 'State', sortValue: (x) => TRUCK_STATES.findIndex((s) => s.state === x.state), value: (x) => stateLabel(x.state), cell: stateCell, mobile: 'aside' },
    { key: 'where', label: 'Where now', value: (x) => x.where, cell: whereCell, class: 'small' },
    { key: 'eta', label: 'ETA', sortValue: (x) => (showEta(x) ? x.eta!.eta : ''), value: (x) => (showEta(x) ? `${fmtDateTime(x.eta!.eta)}, ${etaWords(x)}` : '-'), cell: etaCell, class: 'small', hideBelow: 900 },
    { key: 'driver', label: 'Driver', value: (x) => x.driver?.name ?? '-', cell: driverCell, class: 'small', hideBelow: 1000 },
    { key: 'provider', label: 'Provider', value: (x) => x.provider?.name ?? '-', class: 'small', hideBelow: 1100 },
    { key: 'route', label: 'Route', value: (x) => routeName(x.routeId), class: 'small', hideBelow: 1300 },
    { key: 'issues', label: 'Issues', sortValue: (x) => x.issues.length, value: (x) => x.issues[0]?.reason ?? '-', cell: issuesCell, class: 'small' },
    { key: 'days', label: 'Days since move', align: 'right', sortValue: (x) => x.daysSinceMove ?? -1, value: (x) => (x.daysSinceMove == null ? '-' : String(x.daysSinceMove)), cell: daysCell },
  ]);
  /** The header's Export: the trucks the board shows now. */
  export const exportRows = () => [['Truck', 'Trailer', 'Company', 'Provider', 'Driver', 'State', 'Where', 'Position source', 'Last position at', 'Shipment', 'ETA', 'ETA state', 'Open issues', 'Queue', 'Queue place', 'Waiting (h)', 'Days since last move'],
    ...list.map((x) => [x.truck.reg, x.truck.trailer, x.entityId ? companyLabel(x.entityId) : '', x.provider?.name ?? '', x.driver?.name ?? '', stateLabel(x.state), x.where, x.position?.source ?? '', x.position?.at ?? '', x.shipmentRef ?? '', x.eta?.eta ?? '', etaWords(x), x.issues.map((i) => `${i.reason} (${i.place})`).join('; '), x.loadingPointId ? lpName(x.loadingPointId) : '', x.queuePosition ?? '', x.waitingHours !== undefined ? Math.round(x.waitingHours * 10) / 10 : '', x.daysSinceMove ?? '']) as (string | number)[][]];
  const LAYOUTS = [{ key: '', label: 'Lanes', icon: Columns3 }, { key: 'map', label: 'Map', icon: MapIcon }, { key: 'table', label: 'Table', icon: Table2 }] as const;
</script>

<SummaryStrip {tiles} bind:value={f.values.show} param="show" label="Trucks by lane" />

<FilterBar bind:search placeholder="Truck, driver, provider, place" {active} onclear={clearAll}>
  <label class="field"><span>Loading point</span><select class="select" value={f.values.lp} onchange={(e) => f.set('lp', e.currentTarget.value)}>
    <option value="" selected={!f.values.lp}>All</option>{#each myPoints as s (s.id)}<option value={s.id} selected={f.values.lp === s.id}>{s.code} {s.city}</option>{/each}</select></label>
  <label class="field"><span>Provider</span><select class="select" value={f.values.provider} onchange={(e) => f.set('provider', e.currentTarget.value)}>
    <option value="" selected={!f.values.provider}>All</option>{#each usedProviders as p (p.id)}<option value={p.id} selected={f.values.provider === p.id}>{p.name}</option>{/each}</select></label>
  <label class="idle"><input type="checkbox" checked={showIdle} onchange={(e) => f.set('idle', e.currentTarget.checked ? '1' : '')} />{loaded ? `Show idle trucks (${idleCount})` : 'Show idle trucks'}</label>
  {#snippet end()}
    <div class="lay" role="group" aria-label="Board layout">
      {#each LAYOUTS as l (l.key)}{@const I = l.icon}<button type="button" class:on={layout === l.key} aria-pressed={layout === l.key} onclick={() => f.set('layout', l.key)}><I size={16} aria-hidden="true" />{l.label}</button>{/each}
    </div>
  {/snippet}
</FilterBar>

{#if layout === 'table'}
  <DataTable id="truck-board" label="Trucks" noun="trucks" rows={loaded ? list : null} {columns} rowKey={(x) => x.truck.id} onrowclick={onopen} initialSort={{ key: 'state', dir: 'asc' }} onclear={clearAll}
    emptyTitle={idleCount && !showIdle ? 'Only idle trucks here' : 'No truck matches these filters'} />
{:else if loaded}
  <StateBoard rows={list} {ships} withMap={layout === 'map'} only={lane} idle={showIdle && !lane} {group} onopen={onopen} />
{:else}<div class="card"><div class="skeleton" style="height:240px"></div></div>{/if}

{#snippet truckCell(x: TruckRow)}<strong>{x.truck.reg}</strong><div class="caption">{x.truck.trailer || '-'} · {fmtNum(x.truck.capacityCases)} cases</div>{/snippet}
{#snippet companyCell(x: TruckRow)}{#if x.entityId}<span class="cc"><CompanyMark entityId={x.entityId} size={18} />{companyLabel(x.entityId)}</span>{:else}-{/if}{/snippet}
{#snippet stateCell(x: TruckRow)}<Badge tone={tone(x.state)}>{stateLabel(x.state)}</Badge>{#if x.state === 'Waiting'}<div class="caption">{`#${x.queuePosition} · ${waitLabel(x.waitingHours)}`}</div>{/if}{/snippet}
{#snippet whereCell(x: TruckRow)}{x.where}{#if x.position}<div class="caption">{x.position.source === 'gps' ? 'GPS' : x.position.source === 'checkpoint' ? 'last check-in' : 'loading point'}{x.position.at ? ` · ${ago(x.position.at)}` : ''}</div>{/if}{/snippet}
{#snippet etaCell(x: TruckRow)}{#if showEta(x)}{fmtDateTime(x.eta!.eta)}<div class="caption" class:late={x.eta!.state === 'Late'}>{`${etaWords(x)} · to ${lookup.checkpoint(x.toId ?? '')?.name ?? ''}`}</div>{:else}-{/if}{/snippet}
{#snippet driverCell(x: TruckRow)}{x.driver?.name ?? '-'}{#if x.driver && !x.driver.hasApp}<div class="caption">SMS</div>{/if}{/snippet}
{#snippet issuesCell(x: TruckRow)}{#if x.issues.length}<span class="issue"><TriangleAlert size={14} />{x.issues[0].reason}</span>{#if x.issues.length > 1}<div class="caption">+{x.issues.length - 1} more</div>{/if}{:else}-{/if}{/snippet}
{#snippet daysCell(x: TruckRow)}<span class:stale={(x.daysSinceMove ?? 0) >= 7}>{x.daysSinceMove ?? '-'}</span>{/snippet}

<style>
  .late { color: var(--danger); font-weight: 600; }
  .stale { color: var(--warning); font-weight: 600; }
  .issue { display: inline-flex; align-items: center; gap: 4px; color: var(--danger); font-weight: 600; }
  .cc { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 13px; }
  .idle { display: inline-flex; align-items: center; gap: 6px; height: 40px; font-size: var(--fs-body-sm); color: var(--text); white-space: nowrap; cursor: pointer; }
  .lay { display: inline-flex; gap: 2px; padding: 3px; border-radius: 10px; background: var(--surface-sunken); }
  .lay button { display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; padding: 6px 10px; border-radius: 8px; font: inherit; font-size: 13.5px; color: var(--text-muted); cursor: pointer; }
  .lay button.on { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: 0 1px 2px rgb(0 0 0 / .08); }
  .lay button:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
</style>
