<script lang="ts">
  // V3-69: drivers use the web app on their phone (PWA). One task on one screen: the trip, its stops, one big action.
  // No sidebar. Loaded on its own (App.svelte, dynamic import) so the office entry does not grow. Same rules as the field
  // app's driver screen; writes go through the outbox, so check-ins and problem reports are kept on the phone with no signal.
  import { field, mode, demo, onChange, ref, configure, type LegView, type User, type Driver } from '@btw/api';
  import { outbox, type OutboxState } from '@btw/api/outbox';
  import { Badge, fmtDateTime, fmtTime, hoursLabel, say, ago } from '@btw/ui';
  import { untrack } from 'svelte';
  import Sheet from '../components/phone/Sheet.svelte';
  import CompanyMark from '../components/CompanyMark.svelte';
  import { theme, type Theme } from '../lib/theme.svelte';
  import { pwa, install } from '../pwa/index.svelte';
  import { currentTrip, withQueued, nextIndex, atDestination as atDest, actionOf, stopState, sourceOf, short, when, type Kind } from './trip';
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
  import Menu from '@lucide/svelte/icons/menu';
  import LogOut from '@lucide/svelte/icons/log-out';
  import Download from '@lucide/svelte/icons/download';
  import MessageSquare from '@lucide/svelte/icons/message-square';
  import Truck from '@lucide/svelte/icons/truck';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import Phone from '@lucide/svelte/icons/phone';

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
  let menu = $state(false);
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
  const mapStops = $derived<MapStop[]>(leg ? leg.passes.flatMap((p, i) => { const c = cps.get(p.checkpointId); return hasPin(c) ? [{ id: c.id, lat: c.lat, lng: c.lng, label: nameOf(c.id), state: stopState(leg, i) }] : []; }) : []);
  /** the truck: the newer of its last position and its last check-in */
  const truckAt = $derived.by(() => {
    if (!leg || !truck) return null;
    let k = -1, t = 0;
    leg.passes.forEach((p, i) => { const x = Date.parse(p.departedAt ?? p.arrivedAt ?? ''); if (p.arrivedAt && x >= t) { k = i; t = x; } });
    const pingAt = leg.lastPing && (k < 0 || Date.parse(leg.lastPing.at) > t) ? leg.lastPing : null;
    const c = leg.passes.slice(0, Math.max(0, k) + 1).reverse().map((p) => cps.get(p.checkpointId)).find(hasPin);
    const pos = pingAt ?? c;
    return pos ? { lat: pos.lat, lng: pos.lng, label: truck.reg, late: eta?.state === 'Late' } : null;
  });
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
  const opLabel: Record<string, string> = { 'leg.pass': 'Check-in', 'leg.issue': 'Problem report', 'issue.fix': 'Moving again', positions: 'Location' };
  // SMS fallback (same build setting as the field app): with no number set, the SMS help is not shown.
  const SMS_NUMBER = ((import.meta.env.VITE_SMS_NUMBER as string | undefined) ?? '').trim();
  const smsText = $derived(action && truck ? `${action.kind === 'departed' ? 'DEP' : 'ARR'} ${cps.get(action.checkpointId)?.code ?? nameOf(action.checkpointId).split(' ')[0].toUpperCase()} ${truck.reg.replace(/\s/g, '')}` : '');
  const first = $derived(user.name.split(/\s+/)[0]);
  const initial = $derived(user.name.slice(0, 1).toUpperCase());
  const themes: { v: Theme; label: string }[] = [{ v: 'light', label: 'Light' }, { v: 'dark', label: 'Dark' }, { v: '', label: 'Phone' }];
</script>

<div class="drv">
  <header class="top">
    <div class="hello"><span class="caption">Hi {first}</span><h1>My trip</h1></div>
    <span class="sync" class:off={offline} role="status" aria-live="polite">
      {#if offline}<WifiOff size={16} />Offline{#if queued}{' · '}{queued} saved{/if}
      {:else if queued}<Clock size={16} />Sending {queued}
      {:else}<Wifi size={16} />Online{/if}
    </span>
    <button class="av" onclick={() => (menu = true)} aria-label="Menu"><span aria-hidden="true">{initial}</span><Menu size={16} /></button>
  </header>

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
      <div class="card empty"><Check size={28} /><h2>No trip right now</h2><p class="muted">You're all clear.</p></div>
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
          {:else if loc === 'denied' || loc === 'none'}<span class="loc" role="status"><MapPinOff size={16} />Location off</span>
          {:else if loc === 'ask'}<button class="btn btn-secondary btn-sm loc-ask" onclick={() => (asked = true)}><MapPin size={16} />Share location</button>{/if}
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
        {#await loadMap() then M}<M.default stops={mapStops} truck={truckAt} me={loc === 'on' && me ? { lat: me.lat, lng: me.lng } : null} />{/await}
      {/if}

      <section class="card stops" aria-label="Stops">
        <div class="head"><h2>Stops</h2><span class="caption">{done} of {leg.passes.length} done</span></div>
        <ol>
          {#each leg.passes as p, i (p.checkpointId)}
            {@const st = stopState(leg, i)}
            {@const c = cps.get(p.checkpointId)}
            <li class={st} data-cp={p.checkpointId} data-lat={hasPin(c) ? c.lat : undefined} data-lng={hasPin(c) ? c.lng : undefined}>
              <span class="mark" aria-hidden="true">{#if st === 'done'}<Check size={14} strokeWidth={3} />{/if}</span>
              <div class="grow">
                <div class="nm">{nameOf(p.checkpointId)}{#if st === 'next'}<span class="tag">Next</span>{:else if st === 'here'}<span class="tag here">Here</span>{/if}</div>
                <div class="caption">
                  {#if p.arrivedAt}In {at(p.arrivedAt)}{#if p.departedAt}{' · '}Out {at(p.departedAt)}{/if}{' · '}{sourceOf(p)}
                  {:else if p.departedAt}Out {at(p.departedAt)}{' · '}{sourceOf(p)}
                  {:else}Expected {at(p.plannedAt)}{/if}
                </div>
              </div>
            </li>
          {/each}
        </ol>
      </section>
    {/if}
  </main>

  {#if leg}
    <footer class="act">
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
      {#if !openIssue && !pending}
        <button class="btn btn-ghost btn-block problem" onclick={openProblem}><Triangle size={18} />{arrived ? 'Waiting to offload' : 'Report a problem'}</button>
      {/if}
    </footer>
  {/if}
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

<Sheet bind:open={menu} label="Menu">
  <div class="sheet">
    <div class="me"><span class="avatar" aria-hidden="true">{initial}</span><div class="grow"><strong>{user.name}</strong><div class="caption">Driver{user.phone ? ` · ${user.phone}` : ''}</div></div></div>
    {#if officePhone}<a class="btn btn-primary btn-block call" href="tel:{officePhone}"><Phone size={18} />Call the office</a>{/if}

    <section class="block">
      <div class="row"><h3>Waiting to send</h3>{#if sync.lastSync}<span class="caption">Sent {ago(sync.lastSync)}</span>{/if}</div>
      {#if sync.pending.length}
        <ul class="queue">{#each sync.pending as it (it.idempotencyKey)}<li><span>{opLabel[it.op] ?? it.op}</span><span class="caption">{ago(it.createdAt)}{#if it.error}{' · '}<span class="err">{it.error}</span>{/if}</span></li>{/each}</ul>
        <button class="btn btn-secondary btn-block" onclick={() => outbox.flush()} disabled={offline || sync.syncing}>{offline ? 'Waiting for signal' : 'Send now'}</button>
      {:else}<p class="muted small">Nothing waiting</p>{/if}
    </section>

    {#if smsText && SMS_NUMBER}
      <section class="block"><h3><MessageSquare size={16} /> No data?</h3><p class="small">SMS <a href="sms:{SMS_NUMBER}?body={encodeURIComponent(smsText)}"><strong>{SMS_NUMBER}</strong></a>:</p><code>{smsText}</code></section>
    {/if}

    <section class="block">
      <div class="row"><h3>Theme</h3>
        <div class="seg" role="radiogroup" aria-label="Theme">{#each themes as t (t.v)}<button role="radio" aria-checked={theme.value === t.v} onclick={() => (theme.value = t.v)}>{t.label}</button>{/each}</div>
      </div>
    </section>

    {#if pwa.canInstall}<button class="btn btn-secondary btn-block" onclick={install}><Download size={18} />Install the app</button>{/if}
    <button class="btn btn-secondary btn-block" onclick={onlogout}><LogOut size={18} />Sign out</button>
    {#if mode === 'mock'}<button class="btn btn-ghost btn-sm" onclick={() => { demo.reset(); say('Demo data reset'); menu = false; }}>Reset demo data</button>{/if}
  </div>
</Sheet>

<style>
  .drv { min-height: 100dvh; display: flex; flex-direction: column; background: var(--bg); max-width: 560px; margin: 0 auto; }
  .top { display: flex; align-items: center; gap: var(--space-3); padding: calc(env(safe-area-inset-top) + 14px) var(--space-4) var(--space-2); }
  .hello { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .hello h1 { font: 700 var(--fs-h2) / var(--lh-h2) var(--ff-display); margin: 0; }
  .sync { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-caption); font-weight: 600; color: var(--success); background: var(--success-subtle); border-radius: var(--radius-full); padding: 4px 10px; white-space: nowrap; }
  .sync.off { color: var(--warning); background: var(--warning-subtle); }
  .av { display: inline-flex; align-items: center; gap: 4px; height: 40px; padding: 0 10px 0 4px; border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface); color: var(--text); cursor: pointer; }
  .av span { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: var(--primary); color: var(--text-on-primary); font: 700 15px var(--ff-display); }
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
  .loc { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-caption); font-weight: 600; color: var(--text-muted); }
  .loc.on { color: var(--success); }
  .loc-ask { margin-left: auto; gap: 6px; }
  .call { gap: 8px; }
  .note { display: flex; align-items: center; gap: var(--space-2); padding: 12px 14px; border-radius: var(--radius-md); background: var(--surface-sunken); color: var(--text); font-size: 15px; }
  .note :global(svg) { flex: none; color: var(--text-muted); }
  .note.late { background: var(--danger-subtle); } .note.late :global(svg) { color: var(--danger); }
  .note.warn { background: var(--warning-subtle); } .note.warn :global(svg) { color: var(--warning); }
  .note.ok { background: var(--success-subtle); } .note.ok :global(svg) { color: var(--success); }
  .stops .head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: var(--space-2); }
  .stops h2 { font-size: var(--fs-h4); margin: 0; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { position: relative; display: flex; gap: var(--space-3); padding: 8px 0; }
  li:not(:last-child)::before { content: ''; position: absolute; left: 11px; top: 32px; bottom: -6px; width: 2px; background: var(--border); }
  li.done:not(:last-child)::before { background: var(--success); }
  .mark { flex: none; width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--border-strong, var(--border)); background: var(--surface); display: grid; place-items: center; color: var(--text-on-primary); }
  li.done .mark { background: var(--success); border-color: var(--success); }
  li.here .mark { border-color: var(--accent); background: var(--accent); box-shadow: 0 0 0 4px var(--accent-subtle); }
  li.next .mark { border-color: var(--accent); }
  .nm { font-weight: 600; display: flex; align-items: center; gap: var(--space-2); }
  li.later .nm { color: var(--text-muted); font-weight: 500; }
  .tag { font-size: var(--fs-caption); font-weight: 700; color: var(--accent-text, var(--accent)); background: var(--accent-subtle); border-radius: var(--radius-full); padding: 1px 8px; }
  .grow { flex: 1; min-width: 0; }
  .act { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-3) var(--space-4) calc(env(safe-area-inset-bottom) + var(--space-3)); background: var(--bg); border-top: 1px solid var(--border); }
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
  .me { display: flex; align-items: center; gap: var(--space-3); }
  .avatar { width: 44px; height: 44px; border-radius: 50%; background: var(--primary); color: var(--text-on-primary); display: grid; place-items: center; font: 700 18px var(--ff-display); }
  .block { display: flex; flex-direction: column; gap: var(--space-2); padding-top: var(--space-3); border-top: 1px solid var(--border); }
  .block h3 { font-size: var(--fs-h4); margin: 0; display: flex; align-items: center; gap: 6px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
  .queue { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .queue li { display: flex; justify-content: space-between; padding: 0; }
  .queue li::before { display: none; }
  .err { color: var(--danger); }
  code { display: block; font: 700 17px var(--ff-mono); background: var(--surface-sunken); padding: 10px 12px; border-radius: var(--radius-md); }
  .seg { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius-full); overflow: hidden; }
  .seg button { border: 0; background: transparent; color: var(--text); padding: 6px 12px; font: 600 var(--fs-body-sm) var(--ff-body); cursor: pointer; }
  .seg button[aria-checked='true'] { background: var(--primary); color: var(--text-on-primary); }
  /* messages sit above the action bar, never on the button */
  :global(body.driver-shell .toast) { bottom: calc(env(safe-area-inset-bottom) + 132px); }
  :global(body.driver-shell .pwa) { top: calc(env(safe-area-inset-top) + 12px); bottom: auto; left: 16px; right: 16px; width: auto; }
</style>
