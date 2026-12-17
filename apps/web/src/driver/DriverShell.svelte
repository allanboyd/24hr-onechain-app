<script lang="ts">
  // V3-69: drivers use the web app on their phone (PWA). One task on one screen: the trip, its stops, one big action.
  // No sidebar. Loaded on its own (App.svelte, dynamic import) so the office entry does not grow. Same rules as the field
  // app's driver screen; writes go through the outbox, so check-ins and problem reports are kept on the phone with no signal.
  // V3-74: a bottom tab bar (Trip, My trips, Map, Profile) with hash routes so back works; the menu sheet is gone (its
  // items are on Profile and Settings). The trip, the Undo and the location watch live here, so they go on in every tab.
  // My trips, a past trip, Map, Profile and Settings are lazy chunks.
  import { field, notifications, onChange, ref, configure, type Notification, type LegView, type User, type Driver, type DriverTrips, type Checkpoint } from '@btw/api';
  import { outbox, type OutboxState } from '@btw/api/outbox';
  import { Badge, fmtDateTime, fmtTime, hoursLabel, say, ago, router } from '@btw/ui';
  import { untrack } from 'svelte';
  import Sheet from '../components/phone/Sheet.svelte';
  import CompanyMark from '../components/CompanyMark.svelte';
  import Stops from './Stops.svelte';
  import { currentTrip, withQueued, nextIndex, atDestination as atDest, actionOf, short, when, mapStopsOf, truckAtOf, type Kind } from './trip';
  import { routeOf } from './trips';
  import { makeTracker, fenceAction, near, FENCE_AHEAD, type Fence, type Fix, type LocationState, type TrackEvent } from './location';
  import { hasPin } from '@btw/api/rules';
  import type { MapStop } from './TripMap.svelte';
  import Check from '@lucide/svelte/icons/check';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Triangle from '@lucide/svelte/icons/triangle-alert';
  import Undo from '@lucide/svelte/icons/undo-2';
  import Wrench from '@lucide/svelte/icons/wrench';
  import FileText from '@lucide/svelte/icons/file-text';
  import Siren from '@lucide/svelte/icons/siren';
  import Scale from '@lucide/svelte/icons/scale';
  import Clock from '@lucide/svelte/icons/clock';
  import Shield from '@lucide/svelte/icons/shield';
  import Wifi from '@lucide/svelte/icons/wifi';
  import WifiOff from '@lucide/svelte/icons/wifi-off';
  import Truck from '@lucide/svelte/icons/truck';
  import Navigation from '@lucide/svelte/icons/navigation';
  import History from '@lucide/svelte/icons/history';
  import MapIcon from '@lucide/svelte/icons/map';
  import UserIcon from '@lucide/svelte/icons/user-round';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import Phone from '@lucide/svelte/icons/phone';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';

  let { user, onlogout }: { user: User; onlogout: () => void } = $props();

  // A driver's trips can belong to any of the companies (the field app sends no company): no company scope here. The office
  // shell picks the first company for a user who has none, which hid trips of the other companies (e2e run, 16 Dec).
  (configure as (o: Record<string, unknown>) => void)({ entityId: null });

  const UNDO_SECONDS = 5;
  let driver = $state<Driver | null>(null);
  let trips = $state<LegView[] | null>(null);
  let failed = $state(false);
  let sync = $state<OutboxState>({ online: true, pending: [], syncing: false });
  let picked = $state<string | null>(null);
  let now = $state(Date.now());
  let problemOpen = $state(false);
  let problem = $state({ reason: '', note: '', due: '' });
  let pending = $state<{ kind: Kind; checkpointId: string; legId: string; done: string; left: number; source: 'driver' | 'geofence' } | null>(null);
  /** V3-71: Settings → Office phone ('' = no call button) */
  let officePhone = $state('');
  let timer: ReturnType<typeof setInterval> | undefined;
  /** A write is on its way: the action waits for the fresh trip, so a second tap never repeats the same check-in. */
  let busy = $state(false);

  async function load() {
    try { const w = await field.driver(); driver = w.driver; trips = w.trips; officePhone = w.officePhone ?? ''; failed = false; }
    catch { if (!trips) failed = true; /* offline: keep what we have */ }
  }
  // Fresh without a reload: on local changes, every 15 s while open, and when the phone is back online or in front.
  $effect(() => {
    const tick = () => { if (document.visibilityState === 'visible' && navigator.onLine) load(); };
    const t = setInterval(tick, 15_000), c = setInterval(() => (now = Date.now()), 30_000);
    addEventListener('online', load); document.addEventListener('visibilitychange', tick);
    const off = onChange(load);
    load();
    return () => { clearInterval(t); clearInterval(c); removeEventListener('online', load); document.removeEventListener('visibilitychange', tick); off(); };
  });
  // When check-ins kept on the phone have been sent, show the trip as the server has it.
  let waiting = 0; // plain number: read inside the subscription without making the effect depend on it
  $effect(() => outbox.subscribe((s) => { const sent = s.pending.length < waiting; waiting = s.pending.length; sync = s; if (sent) load(); }));
  // Leaving the page during the undo sends the check-in at once, never drops it (same as the field app).
  $effect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', hide); addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', flush); untrack(flush); };
  });
  // The install and update cards sit at the top on this screen, so they never cover the action.
  $effect(() => { document.body.classList.add('driver-shell'); return () => document.body.classList.remove('driver-shell'); });

  const current = $derived(trips ? currentTrip(trips, picked) : null);
  const leg = $derived(current ? withQueued(current.leg, sync.pending) : null);
  const cps = $derived(new Map((current?.checkpoints ?? []).map((c) => [c.id, c])));
  /** Destination warehouses read "Country – Town" (docs/07 §D), other stops by their short name. */
  const nameOf = (id?: string) => {
    if (!id) return '-';
    const w = ref().warehouses.find((x) => x.checkpointId === id);
    return w?.town ? w.town : short(cps.get(id)?.name ?? id);
  };
  const idx = $derived(leg ? nextIndex(leg) : -1);
  const pass = $derived(leg && idx >= 0 ? leg.passes[idx] : null);
  const arrived = $derived(!!leg && atDest(leg));
  const action = $derived(leg ? actionOf(leg, nameOf) : null);
  const openIssue = $derived(leg?.issues.find((i) => !i.fixedAt) ?? null);
  const truck = $derived(current?.truck ?? null);
  const eta = $derived(current?.eta ?? null);
  const done = $derived(leg ? leg.passes.filter((p) => p.departedAt).length : 0);
  const stopped = $derived.by(() => {
    if (!leg || !pass?.arrivedAt || arrived || idx === 0) return null;
    const stop = current?.route?.stops[idx];
    const h = Math.max(0, (now - Date.parse(pass.arrivedAt)) / 36e5);
    return { hours: h, planned: stop?.plannedDwellHours ?? 0, over: h > (stop?.plannedDwellHours ?? 0) + 2, border: cps.get(pass.checkpointId)?.kind === 'border' };
  });
  const at = (iso?: string) => when(iso, fmtTime, fmtDateTime, now);
  const since = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : hoursLabel(Math.round(h)));
  const queued = $derived(sync.pending.filter((it) => it.op !== 'positions').length);
  const offline = $derived(!sync.online || (typeof navigator !== 'undefined' && !navigator.onLine));

  function start(source: 'driver' | 'geofence' = 'driver') {
    if (!action || !leg || busy) return;
    pending = { kind: action.kind, checkpointId: action.checkpointId, legId: leg.id, done: action.done, left: UNDO_SECONDS, source };
    try { navigator.vibrate?.(source === 'geofence' ? [30, 40, 30] : 15); } catch { /* not supported */ }
    clearInterval(timer);
    timer = setInterval(() => { if (!pending) return clearInterval(timer); pending.left -= 1; if (pending.left <= 0) flush(); }, 1000);
  }
  function flush() {
    clearInterval(timer);
    const p = pending; if (!p) return;
    pending = null; send(p);
  }
  function undo() {
    clearInterval(timer);
    // a check-in by location the driver undid is not offered again for that stop (GPS drift near a stop)
    if (pending?.source === 'geofence') declined.add(`${pending.kind === 'arrived' ? 'enter' : 'exit'}:${pending.checkpointId}`);
    pending = null; say('Cancelled, nothing was recorded');
  }
  /** Sends one write through the outbox (kept on the phone with no signal), then reloads the trip at once. */
  async function write(op: 'leg.pass' | 'leg.issue' | 'issue.fix', payload: unknown, sent: string, saved: string) {
    busy = true;
    try {
      const r = await outbox.send(op, payload);
      if (!r.queued) await load();
      say(r.queued ? saved : sent);
      return true;
    } catch (e) { say((e as Error).message); return false; }
    finally { busy = false; }
  }
  function send(p: { kind: Kind; checkpointId: string; legId: string; done: string; source: 'driver' | 'geofence' }) {
    return write('leg.pass', { legId: p.legId, checkpointId: p.checkpointId, kind: p.kind, source: p.source }, p.done, 'Saved on the phone, sends when there is signal');
  }

  // ---- V3-71: location while this screen is open and the trip is on the road (a browser cannot track in the background)
  const geo = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  let perm = $state<PermissionState | 'unknown'>('unknown');
  /** the driver tapped "Share location" (the browser then asks) */
  let asked = $state(false);
  let me = $state<Fix | null>(null);
  const declined = new Set<string>();
  $effect(() => {
    if (!geo || !navigator.permissions?.query) return;
    let st: PermissionStatus | undefined;
    navigator.permissions.query({ name: 'geolocation' }).then((s) => { st = s; perm = s.state; s.onchange = () => (perm = s.state); }, () => {});
    return () => { if (st) st.onchange = null; };
  });
  const onRoad = $derived(!!leg && !['Planned', 'Loaded', 'Acknowledged', 'Cancelled'].includes(leg.status) && !arrived);
  const loc = $derived<LocationState>(!onRoad ? 'off' : !geo || perm === 'denied' ? (geo ? 'denied' : 'none') : perm === 'granted' || asked ? 'on' : 'ask');
  /** the next few stops with a place on the map (a stop without one is checked in by hand) */
  const fences = $derived<Fence[]>(leg && idx >= 0 ? leg.passes.slice(idx, idx + FENCE_AHEAD).map((p) => cps.get(p.checkpointId)).filter(hasPin).map((c) => ({ id: c.id, lat: c.lat, lng: c.lng, radiusM: c.radiusM })) : []);
  let tracker: ReturnType<typeof makeTracker> | null = null;
  const fenceKey = $derived(loc === 'on' && leg ? `${leg.id}:${idx}:${fences.map((f) => f.id).join(',')}` : '');
  $effect(() => {
    if (!fenceKey) { tracker = null; return; }
    untrack(() => {
      const here = pass?.arrivedAt && !pass.departedAt ? [pass.checkpointId] : [];
      // no ping from inside a stop not reached yet: the server would check it in with no Undo
      const quiet = (f: Fix) => fences.some((c) => near(f, c) && !leg?.passes.find((p) => p.checkpointId === c.id)?.arrivedAt);
      tracker = makeTracker({ fences, inside: here, quiet, lastPingAt: tracker?.lastPingAt });
    });
  });
  const watchKey = $derived(loc === 'on' && leg ? leg.id : '');
  $effect(() => {
    if (!watchKey) return;
    const id = navigator.geolocation.watchPosition(
      (p) => onFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy, at: p.timestamp }),
      (e) => { if (e.code === e.PERMISSION_DENIED) { perm = 'denied'; asked = false; } },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  });
  function onFix(f: Fix) {
    me = f;
    for (const e of tracker?.feed(f) ?? []) onTrack(e);
  }
  function onTrack(e: TrackEvent) {
    if (e.type === 'ping') { ping(e); return; }
    const kind = fenceAction(e, pass, declined);
    if (!kind || pending || busy || !action || action.kind !== kind || action.checkpointId !== e.checkpointId) return;
    start('geofence');
  }
  async function ping(e: Extract<TrackEvent, { type: 'ping' }>) {
    if (!leg) return;
    try {
      const r = await outbox.send('positions', { items: [{ legId: leg.id, lat: e.lat, lng: e.lng, at: e.at, accuracyM: e.accuracyM }] });
      if ((r.result as { events?: unknown[] } | undefined)?.events?.length) load();
    } catch { /* a position the server refuses is dropped */ }
  }
  const mapStops = $derived<MapStop[]>(leg ? mapStopsOf(leg, cps, nameOf) : []);
  /** the truck: the newer of its last position and its last check-in */
  const truckAt = $derived(leg ? truckAtOf(leg, cps, truck?.reg, eta?.state === 'Late') : null);
  const loadMap = () => import('./TripMap.svelte');
  const onBoard = $derived(leg ? leg.lines.reduce((a, l) => a + (l.loadedQty ?? 0), 0) : 0);
  function openProblem() { problem = { reason: arrived ? 'Waiting to offload' : '', note: '', due: '' }; problemOpen = true; }
  async function sendProblem() {
    if (!leg || !problem.reason) return;
    const issue = { at: new Date().toISOString(), checkpointId: pass?.checkpointId, place: nameOf(pass?.checkpointId), reason: problem.note.trim() ? `${problem.reason}: ${problem.note.trim()}` : problem.reason, newDueDate: problem.due ? new Date(problem.due).toISOString() : undefined };
    if (await write('leg.issue', { legId: leg.id, issue }, 'Sent, the office has been told', 'Saved. The office gets it when there is signal')) problemOpen = false;
  }
  async function moving() {
    if (!leg || !openIssue) return;
    if (openIssue.id.startsWith('queued-')) { say('Wait until the problem report is sent'); return; }
    await write('issue.fix', { legId: leg.id, issueId: openIssue.id }, 'Moving again, the office has been told', 'Saved. The office hears when there is signal');
  }
  const REASONS = [
    { reason: 'Breakdown', icon: Wrench },
    { reason: 'Border or documents', icon: FileText },
    { reason: 'Police or weighbridge', icon: Scale },
    { reason: 'Accident', icon: Siren },
  ];
  // SMS fallback (same build setting as the field app): with no number set, the SMS help is not shown.
  const SMS_NUMBER = ((import.meta.env.VITE_SMS_NUMBER as string | undefined) ?? '').trim();
  const smsText = $derived(action && truck ? `${action.kind === 'departed' ? 'DEP' : 'ARR'} ${cps.get(action.checkpointId)?.code ?? nameOf(action.checkpointId).split(' ')[0].toUpperCase()} ${truck.reg.replace(/\s/g, '')}` : '');
  const first = $derived(user.name.split(/\s+/)[0]);

  // ---- V3-74: tabs and routes (#/trip, #/trips, #/trips/<id>, #/map, #/profile, #/profile/settings)
  $effect(() => { if (!/^\/(trip|trips|map|profile)(\/|$|\?)/.test(router.path)) location.replace('#/trip'); });
  const route = $derived(routeOf(router.path));
  const tab = $derived(route.tab === 'trip-detail' ? 'trips' : route.tab === 'settings' || route.tab === 'notices' ? 'profile' : route.tab);
  const TABS = [
    { id: 'trip', href: '#/trip', label: 'Trip', icon: Navigation },
    { id: 'trips', href: '#/trips', label: 'My trips', icon: History },
    { id: 'map', href: '#/map', label: 'Map', icon: MapIcon },
    { id: 'profile', href: '#/profile', label: 'Profile', icon: UserIcon },
  ] as const;
  /** My trips: every trip this driver drove (any company), loaded when a tab needs it and kept while offline. */
  let mine = $state<DriverTrips | null>(null);
  let historyFailed = $state(false);
  async function loadHistory() {
    try { mine = await field.trips(); historyFailed = false; } catch { if (!mine) historyFailed = true; }
  }
  const needsHistory = $derived(route.tab !== 'trip' && (route.tab !== 'map' || !current));
  $effect(() => { if (needsHistory) { untrack(loadHistory); return onChange(loadHistory); } });
  /** Stop names for any trip: destination warehouses by town, other stops by their short name. */
  const namer = (list: Map<string, Checkpoint>) => (id?: string) => {
    if (!id) return '-';
    const w = ref().warehouses.find((x) => x.checkpointId === id);
    return w?.town ? w.town : short(list.get(id)?.name ?? id);
  };
  const loadTrips = () => import('./Trips.svelte');
  const loadDetail = () => import('./TripDetail.svelte');
  const loadMapTab = () => import('./MapTab.svelte');
  const loadProfile = () => import('./Profile.svelte');
  const loadSettings = () => import('./Settings.svelte');
  const loadNotices = () => import('./Notices.svelte');
  /** Notices from the office (trip given, and the like): a count on the Profile tab, the list on Profile → Notices. */
  let notices = $state<Notification[]>([]);
  const unread = $derived(notices.filter((n) => !n.read).length);
  async function loadNoticesList() { try { notices = await notifications.list(); } catch { /* offline: keep what we have */ } }
  $effect(() => { untrack(loadNoticesList); const t = setInterval(() => { if (navigator.onLine) loadNoticesList(); }, 60_000); const off = onChange(loadNoticesList); return () => { clearInterval(t); off(); }; });
  // the tabs load once the trip shows, so they open with no signal too (the app worker keeps them)
  let fetched = false;
  $effect(() => { if (trips && !fetched) { fetched = true; setTimeout(() => { for (const f of [loadTrips, loadDetail, loadMapTab, loadProfile, loadSettings, loadNotices, loadMap]) f().catch(() => { fetched = false; }); }, 0); } });
  const share = () => { asked = true; };
  // Back on a past trip or Settings: the page before when the driver came from inside the app, else its list.
  let moved = false, lastPath = router.path;
  $effect(() => { if (router.path !== lastPath) { lastPath = router.path; moved = true; } });
  const back = () => { if (moved) history.back(); else location.hash = route.tab === 'trip-detail' ? '#/trips' : '#/profile'; };
  const showAction = $derived(!!leg && (route.tab === 'trip' || route.tab === 'map' || !!pending));
  const TITLES: Record<string, string> = { trip: 'My trip', trips: 'My trips', 'trip-detail': 'Trip', profile: 'Profile', settings: 'Settings', notices: 'Notices' };
</script>

{#snippet noChunk()}
  <div class="card empty"><WifiOff size={28} /><h2>No connection</h2><p class="muted">This page opens when the phone is online.</p><button class="btn btn-secondary btn-lg" onclick={() => location.reload()}>Try again</button></div>
{/snippet}

<div class="drv" class:mapview={route.tab === 'map'}>
  {#if route.tab !== 'map'}
    <header class="top">
      {#if route.tab === 'trip-detail' || route.tab === 'settings' || route.tab === 'notices'}
        <button class="ibtn" onclick={back} aria-label="Back"><ArrowLeft size={20} /></button>
      {/if}
      <div class="hello">{#if route.tab === 'trip'}<span class="caption">Hi {first}</span>{/if}<h1>{TITLES[route.tab]}</h1></div>
      <a class="sync" class:off={offline} class:wait={!offline && queued} href="#/profile/settings"><span class="pill" role="status" aria-live="polite">
        {#if offline}<WifiOff size={16} />Offline{#if queued}{' · '}{queued} saved{/if}
        {:else if queued}<Clock size={16} />Sending {queued}
        {:else}<Wifi size={16} />Online{/if}
      </span></a>
    </header>
  {/if}

  {#if route.tab === 'trip'}
  {#if trips && trips.length > 1}
    <div class="tabs" role="tablist" aria-label="Trips">
      {#each trips as t (t.leg.id)}
        <button role="tab" aria-selected={t.leg.id === current?.leg.id} onclick={() => (picked = t.leg.id)}>{t.shipment.ref}</button>
      {/each}
    </div>
  {/if}

  <main class="body">
    {#if !trips}
      {#if failed}
        <div class="card empty"><WifiOff size={28} /><h2>No connection</h2><p class="muted">Your trip shows when the phone is online.</p><button class="btn btn-secondary btn-lg" onclick={load}>Try again</button></div>
      {:else}
        <div class="skeleton" style="height:120px"></div><div class="skeleton" style="height:240px"></div>
      {/if}
    {:else if !driver}
      <div class="card empty"><Truck size={28} /><h2>Phone not linked</h2><p class="muted">Ask the office to add your phone number to your driver record.</p></div>
    {:else if !current || !leg}
      <div class="card empty"><Check size={28} /><h2>No trip right now</h2><p class="muted">You're all clear.</p><a class="btn btn-secondary" href="#/trips">My trips</a></div>
    {:else}
      <section class="card trip" aria-label="Trip">
        <div class="meta">
          <CompanyMark entityId={current.shipment.entityId} size={22} />
          <span class="ref mono">{current.shipment.ref}</span>
          {#if truck}<span class="dot" aria-hidden="true"></span><span class="mono">{truck.reg}</span>{/if}
          {#if onBoard}<span class="dot" aria-hidden="true"></span><span>{onBoard.toLocaleString('en-US')} cases</span>{/if}
        </div>
        <p class="route"><span>{nameOf(leg.fromId)}</span><ArrowRight size={20} aria-hidden="true" /><span>{nameOf(leg.toId)}</span></p>
        <div class="eta">
          {#if arrived}<Badge tone="success">Arrived</Badge><span class="caption">{at(pass?.arrivedAt)}</span>
          {:else if eta}<Badge status={eta.state}>{eta.state}{eta.state !== 'On time' ? ` ${hoursLabel(eta.hours)}` : ''}</Badge><span class="caption">Arrives {at(eta.eta)}</span>{/if}
          {#if loc === 'on'}<span class="loc on" role="status"><MapPin size={16} />Location on</span>
          {:else if loc === 'denied' || loc === 'none'}<a class="loc" href="#/profile/settings"><MapPinOff size={16} />Location off</a>
          {:else if loc === 'ask'}<button class="btn btn-secondary btn-sm loc-ask" onclick={share}><MapPin size={16} />Share location</button>{/if}
        </div>
      </section>

      {#if openIssue}
        <div class="note warn" role="status"><Triangle size={18} /><span>Problem reported: {openIssue.reason} · {ago(openIssue.at)}</span></div>
      {:else if arrived}
        <div class="note ok"><Check size={18} /><span>At {nameOf(leg.toId)}. Waiting for the receiver to sign.</span></div>
      {:else if stopped}
        <div class="note" class:late={stopped.over}>{#if stopped.border}<Shield size={18} />{:else}<Clock size={18} />{/if}<span>{stopped.border ? 'At the border' : `At ${nameOf(pass?.checkpointId)}`} for <strong>{since(stopped.hours)}</strong>{#if stopped.planned}{' · '}usually {hoursLabel(stopped.planned)}{/if}</span></div>
      {:else if pass && idx > 0}
        <div class="note"><Clock size={18} /><span>Next: <strong>{nameOf(pass.checkpointId)}</strong>, expected {at(pass.plannedAt)}</span></div>
      {/if}

      {#if mapStops.length}
        <a class="mapcard" href="#/map" aria-label="Open the map">{#await loadMap() then M}<M.default stops={mapStops} truck={truckAt} me={loc === 'on' && me ? { lat: me.lat, lng: me.lng } : null} />{/await}</a>
      {/if}

      <Stops {leg} {cps} name={nameOf} {at} />
    {/if}
  </main>
  {:else if route.tab === 'map'}
    {#await loadMapTab() then M}
      <M.default trip={current ?? null} {leg} history={mine?.trips ?? null} {namer} me={loc === 'on' && me ? { lat: me.lat, lng: me.lng } : null} {loc} onshare={share} />
    {:catch}<main class="body">{@render noChunk()}</main>
    {/await}
  {:else}
    <main class="body">
      {#if route.tab === 'trips' || route.tab === 'trip-detail' || route.tab === 'profile'}
        {#if !mine}
          {#if historyFailed}<div class="card empty"><WifiOff size={28} /><h2>No connection</h2><p class="muted">Your trips show when the phone is online.</p><button class="btn btn-secondary btn-lg" onclick={loadHistory}>Try again</button></div>
          {:else}<div class="skeleton" style="height:96px"></div><div class="skeleton" style="height:96px"></div><div class="skeleton" style="height:96px"></div>{/if}
        {:else if route.tab === 'trips'}
          {#await loadTrips() then M}<M.default trips={mine.trips} {namer} />{:catch}{@render noChunk()}{/await}
        {:else if route.tab === 'trip-detail'}
          {@const legId = route.legId}
          {@const t = mine.trips.find((x) => x.leg.id === legId)}
          {#if t}{#await loadDetail() then M}<M.default trip={t} {namer} />{:catch}{@render noChunk()}{/await}
          {:else}<div class="card empty"><History size={28} /><h2>Trip not found</h2><a class="btn btn-secondary" href="#/trips">My trips</a></div>{/if}
        {:else}
          {#await loadProfile() then M}<M.default {user} driver={mine.driver ?? driver} trips={mine.trips} {officePhone} {unread} {onlogout} />{:catch}{@render noChunk()}{/await}
        {/if}
      {:else if route.tab === 'notices'}
        {#await loadNotices() then M}<M.default list={notices} onread={loadNoticesList} />{:catch}{@render noChunk()}{/await}
      {:else if route.tab === 'settings'}
        {#await loadSettings() then M}<M.default {sync} {offline} {officePhone} {loc} {perm} {geo} onshare={share} sms={SMS_NUMBER && smsText ? { number: SMS_NUMBER, text: smsText } : null} />{:catch}{@render noChunk()}{/await}
      {/if}
    </main>
  {/if}

  {#if showAction && leg}
    <footer class="act" class:float={route.tab === 'map'}>
      {#if openIssue}
        <button class="btn btn-primary btn-lg btn-block big" onclick={moving} disabled={busy}>{arrived ? 'Sorted, the problem is fixed' : 'Fixed, moving again'}</button>
      {:else if pending}
        <div class="undo" role="status" aria-live="polite">
          <div class="bar"><span style:width="{(pending.left / UNDO_SECONDS) * 100}%"></span></div>
          <p><strong>{pending.done}</strong>{pending.source === 'geofence' ? ' by location' : ''} · sending in {pending.left} s</p>
          <button class="btn btn-secondary btn-lg btn-block big" onclick={undo}><Undo size={20} />Undo</button>
        </div>
      {:else if action}
        <button class="btn btn-primary btn-lg btn-block big" onclick={() => start()} disabled={busy}>{action.label}</button>
      {/if}
      {#if !openIssue && !pending && route.tab === 'trip'}
        <button class="btn btn-ghost btn-block problem" onclick={openProblem}><Triangle size={18} />{arrived ? 'Waiting to offload' : 'Report a problem'}</button>
      {/if}
    </footer>
  {/if}

  <nav class="tabbar" aria-label="Driver">
    {#each TABS as t (t.id)}{@const I = t.icon}{@const on = tab === t.id}
      <a href={t.href} class:on aria-current={on ? 'page' : undefined}><span class="ic"><I size={21} aria-hidden="true" />{#if t.id === 'trip' && leg && !arrived}<span class="pip" aria-hidden="true"></span>{:else if t.id === 'profile' && unread}<span class="count" aria-label="{unread} new">{unread > 9 ? '9+' : unread}</span>{/if}</span><span class="lb">{t.label}</span></a>
    {/each}
  </nav>
</div>

<Sheet bind:open={problemOpen} label="Report a problem">
  <div class="sheet">
    <h2>What's the problem?</h2>
    <div class="reasons">
      {#each arrived ? [{ reason: 'Waiting to offload', icon: Clock }, ...REASONS] : REASONS as r (r.reason)}
        {@const Icon = r.icon}
        <button class="reason" aria-pressed={problem.reason === r.reason} onclick={() => (problem.reason = r.reason)}><Icon size={24} /><span>{r.reason}</span></button>
      {/each}
    </div>
    <label class="field"><span>Note (optional)</span><input class="input" bind:value={problem.note} placeholder="e.g. waiting for a mechanic" /></label>
    <label class="field"><span>New arrival time (optional)</span><input class="input" type="datetime-local" bind:value={problem.due} /></label>
    <button class="btn btn-primary btn-lg btn-block big" disabled={!problem.reason || busy} onclick={sendProblem}>Tell the office</button>
    {#if officePhone}<a class="btn btn-ghost btn-block call" href="tel:{officePhone}"><Phone size={18} />Call the office</a>{/if}
  </div>
</Sheet>

<style>
  .drv { --tabbar-h: calc(64px + env(safe-area-inset-bottom)); min-height: 100dvh; display: flex; flex-direction: column; background: var(--bg); max-width: 560px; margin: 0 auto; padding-bottom: var(--tabbar-h); }
  .top { display: flex; align-items: center; gap: var(--space-3); padding: calc(env(safe-area-inset-top) + 14px) var(--space-4) var(--space-2); }
  .hello { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .hello h1 { font: 700 var(--fs-h2) / var(--lh-h2) var(--ff-display); margin: 0; }
  .ibtn { flex: none; width: 40px; height: 40px; margin-left: -8px; display: grid; place-items: center; border: 0; border-radius: 50%; background: transparent; color: var(--text); cursor: pointer; }
  .ibtn:hover { background: var(--surface-sunken); }
  .sync { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-caption); font-weight: 600; color: var(--success); background: var(--success-subtle); border-radius: var(--radius-full); padding: 4px 10px; white-space: nowrap; text-decoration: none; }
  .pill { display: contents; }
  .sync.off, .sync.wait { color: var(--warning); background: var(--warning-subtle); }
  .tabs { display: flex; gap: var(--space-2); padding: 0 var(--space-4) var(--space-2); overflow-x: auto; }
  .tabs button { flex: none; border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: var(--radius-full); padding: 6px 12px; font: 600 var(--fs-body-sm) var(--ff-mono); cursor: pointer; }
  .tabs button[aria-selected='true'] { background: var(--primary); color: var(--text-on-primary); border-color: var(--primary); }
  .body { flex: 1; display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-2) var(--space-4) var(--space-4); }
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); }
  .empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: var(--space-2); padding: var(--space-8) var(--space-4); color: var(--text-muted); }
  .empty h2 { color: var(--text); font-size: var(--fs-h3); margin: 0; }
  .empty p { margin: 0; }
  .trip { display: flex; flex-direction: column; gap: var(--space-2); }
  .meta { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); color: var(--text-muted); font-size: var(--fs-body-sm); }
  .meta .ref { color: var(--text); font-weight: 600; }
  .meta .dot { width: 4px; height: 4px; border-radius: 50%; background: var(--text-subtle, var(--text-muted)); }
  .route { display: flex; align-items: center; flex-wrap: wrap; gap: 6px var(--space-2); margin: 0; font: 700 22px/1.2 var(--ff-display); text-wrap: balance; }
  .route :global(svg) { color: var(--text-muted); flex: none; }
  .eta { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
  .loc { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-caption); font-weight: 600; color: var(--text-muted); text-decoration: none; }
  .loc.on { color: var(--success); }
  .loc-ask { margin-left: auto; gap: 6px; }
  .call { gap: 8px; }
  .note { display: flex; align-items: center; gap: var(--space-2); padding: 12px 14px; border-radius: var(--radius-md); background: var(--surface-sunken); color: var(--text); font-size: 15px; }
  .note :global(svg) { flex: none; color: var(--text-muted); }
  .note.late { background: var(--danger-subtle); } .note.late :global(svg) { color: var(--danger); }
  .note.warn { background: var(--warning-subtle); } .note.warn :global(svg) { color: var(--warning); }
  .note.ok { background: var(--success-subtle); } .note.ok :global(svg) { color: var(--success); }
  .mapcard { display: block; color: inherit; text-decoration: none; border-radius: var(--radius-lg); }
  .act { position: sticky; bottom: var(--tabbar-h); z-index: 5; display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-3) var(--space-4); background: var(--bg); border-top: 1px solid var(--border); }
  .act.float { position: fixed; left: 0; right: 0; max-width: 560px; margin: 0 auto; z-index: 500; border-top: 0; background: transparent; padding-bottom: var(--space-3); }
  .act.float .big:not(.btn-secondary) { box-shadow: var(--elevation-3, 0 6px 20px rgb(0 0 0 / .2)); }
  .act.float .undo { background: var(--surface); border-radius: var(--radius-lg); padding: var(--space-3); box-shadow: var(--elevation-3, 0 6px 20px rgb(0 0 0 / .2)); }
  .big { min-height: 56px; font-size: 17px; }
  .problem { color: var(--danger); gap: 8px; }
  .undo { display: flex; flex-direction: column; gap: var(--space-2); }
  .undo p { margin: 0; text-align: center; }
  .bar { height: 6px; border-radius: 3px; background: var(--surface-sunken); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--accent); transition: width 1s linear; }
  .sheet { display: flex; flex-direction: column; gap: var(--space-3); padding-bottom: var(--space-2); }
  .sheet h2 { font-size: var(--fs-h3); margin: 0; }
  .reasons { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
  .reason { min-height: 88px; border-radius: var(--radius-lg); border: 2px solid var(--border); background: var(--surface); color: var(--text); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font: 600 15px var(--ff-body); cursor: pointer; text-align: center; padding: 8px; }
  .reason[aria-pressed='true'] { border-color: var(--sel-line); background: var(--sel-bg); color: var(--sel-ink, var(--text)); }
  .tabbar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 60; max-width: 560px; margin: 0 auto; display: grid; grid-template-columns: repeat(4, 1fr); padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); background: var(--surface); border-top: 1px solid var(--border); box-shadow: 0 -4px 16px rgb(0 0 0 / .06); }
  .tabbar a { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px 0; border-radius: 12px; color: var(--text-muted); text-decoration: none; -webkit-tap-highlight-color: transparent; }
  .tabbar .ic { position: relative; display: grid; place-items: center; width: 56px; height: 30px; border-radius: 99px; transition: background .15s; }
  .tabbar .on { color: var(--primary); } .tabbar .on .ic { background: var(--primary-subtle); }
  .tabbar .lb { font-size: 11px; font-weight: 600; letter-spacing: .01em; }
  .tabbar .pip { position: absolute; top: 3px; right: 14px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); border: 2px solid var(--surface); }
  .tabbar .count { position: absolute; top: -2px; right: 8px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; display: grid; place-items: center; background: var(--danger-solid, var(--danger)); color: var(--text-on-danger, #fff); font: 700 10px/1 var(--ff-body); border: 2px solid var(--surface); }
  .tabbar a:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
  /* messages sit above the action bar and the tabs, never on the button */
  :global(body.driver-shell .toast) { bottom: calc(env(safe-area-inset-bottom) + 196px); }
  :global(body.driver-shell .pwa) { top: calc(env(safe-area-inset-top) + 12px); bottom: auto; left: 16px; right: 16px; width: auto; }
</style>
