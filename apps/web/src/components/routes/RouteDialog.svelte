<script lang="ts">
  // V3-51 (RC-3): add or edit a route: name, code (suggested), distance and the ordered checkpoints with their
  // planned hours. The server refuses a change of checkpoints while a truck is on the route (timings can change).
  import { lookup, masterdata, ref, type Checkpoint, type Route, type RouteStop } from '@btw/api';
  import { hasPin, suggestRouteCode, validateRoute } from '@btw/api/rules';
  import { say } from '@btw/ui';
  import { onDestroy, untrack } from 'svelte';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import X from '@lucide/svelte/icons/x';
  import Plus from '@lucide/svelte/icons/plus';
  import Search from '@lucide/svelte/icons/search';
  import { describe } from '../../lib/errors';
  import CheckpointDialog from './CheckpointDialog.svelte';

  let { onsaved }: { onsaved?: (r: Route) => void } = $props();
  let dlg = $state<HTMLDialogElement>();
  let cpd = $state<CheckpointDialog>();
  let id = $state<string | null>(null);
  let name = $state(''), code = $state(''), codeTouched = $state(false), km = $state<number | ''>('');
  let stops = $state<RouteStop[]>([]);
  let q = $state(''), touched = $state(false), busy = $state(false), serverErr = $state('');
  let v = $state(0); // a checkpoint added from here shows at once
  const cps = $derived.by(() => { void v; return ref().checkpoints; });
  const cp = (cid: string) => { void v; return lookup.checkpoint(cid); };
  const KIND: Record<string, string> = { loading: 'Loading point', weighbridge: 'Weighbridge', town: 'Town', border: 'Border', warehouse: 'Warehouse' };

  const suggested = $derived(stops.length > 1 ? suggestRouteCode(cp(stops[0].checkpointId), cp(stops.at(-1)!.checkpointId)) : '');
  $effect(() => { const s = suggested; if (!untrack(() => codeTouched)) code = s; });
  const form = () => ({ name, code: code.trim().toUpperCase(), distanceKm: km === '' ? 0 : Number(km), stops: stops.map((s) => ({ checkpointId: s.checkpointId, plannedHours: Number(s.plannedHours) || 0, plannedDwellHours: Number(s.plannedDwellHours) || 0 })) });
  const errors = $derived(validateRoute(form(), cps.map((c) => c.id), ref().routes, id));
  /** The stop where the hours go wrong, named, so the planner knows which row to fix. */
  const badHour = $derived(stops.findIndex((s, i) => i > 0 && (Number(s.plannedHours) || 0) < (Number(stops[i - 1].plannedHours) || 0) + (Number(stops[i - 1].plannedDwellHours) || 0)));
  const original = $state<{ ids: string[] }>({ ids: [] });
  const orderChanged = $derived(!!id && (stops.length !== original.ids.length || stops.some((s, i) => s.checkpointId !== original.ids[i])));
  const matches = $derived.by(() => {
    const t = q.trim().toLowerCase(); if (!t) return [];
    const on = new Set(stops.map((s) => s.checkpointId));
    return cps.filter((c) => !on.has(c.id) && `${c.name} ${c.code ?? ''} ${c.country} ${KIND[c.kind]}`.toLowerCase().includes(t)).slice(0, 8);
  });

  export function open(r: Route | null) {
    id = r?.id ?? null; touched = false; serverErr = ''; q = '';
    name = r?.name ?? ''; code = r?.code ?? ''; codeTouched = !!r; km = r ? r.distanceKm : '';
    stops = (r?.stops ?? []).map((s) => ({ ...s }));
    original.ids = stops.map((s) => s.checkpointId);
    dlg?.showModal();
  }
  function add(c: Checkpoint) {
    const last = stops.at(-1);
    stops.push({ checkpointId: c.id, plannedHours: last ? (Number(last.plannedHours) || 0) + (Number(last.plannedDwellHours) || 0) : 0, plannedDwellHours: 0 });
    q = '';
  }
  function move(i: number, d: -1 | 1) { const j = i + d; if (j < 0 || j >= stops.length) return; [stops[i], stops[j]] = [stops[j], stops[i]]; if (stops[0]) stops[0].plannedHours = 0; }
  function remove(i: number) { stops.splice(i, 1); if (stops[0]) stops[0].plannedHours = 0; }
  async function newCheckpoint() {
    const c = await cpd?.open(null, { name: q.trim() });
    if (c) { v++; add(c); }
  }
  async function save(e: Event) {
    e.preventDefault(); touched = true;
    if (errors.length) return;
    busy = true; serverErr = '';
    try {
      const x = await masterdata.saveRoute(id, form());
      say(`${x.name} ${id ? 'saved' : 'added'}`); dlg?.close(); onsaved?.(x);
    } catch (err) { serverErr = describe(err).message; } finally { busy = false; }
  }

  // ---- a small map of the route (free map, loaded only here) ----------------------------------------------------
  let mapEl = $state<HTMLDivElement>();
  let L: typeof import('leaflet') | null = null, map: import('leaflet').Map | null = null, layer: import('leaflet').LayerGroup | null = null;
  const pts = $derived(stops.map((s) => cp(s.checkpointId)).filter(hasPin).map((c) => [c.lat, c.lng] as [number, number]));
  async function drawMap(p: [number, number][]) {
    if (!mapEl) return;
    if (!map) {
      L ??= await import('leaflet'); await import('leaflet/dist/leaflet.css');
      if (!mapEl || map) return;
      map = L.map(mapEl, { zoomControl: false, attributionControl: true }).setView([-1.3, 32.5], 5);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 18 }).addTo(map);
      layer = L.layerGroup().addTo(map);
    }
    const c = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || 'orange';
    layer!.clearLayers(); map.invalidateSize();
    if (p.length > 1) L!.polyline(p, { color: c, weight: 3 }).addTo(layer!);
    p.forEach((x, i) => L!.circleMarker(x, { radius: i === 0 || i === p.length - 1 ? 6 : 4, color: c, weight: 2, fillColor: c, fillOpacity: 1 }).addTo(layer!));
    if (p.length > 1) map.fitBounds(L!.latLngBounds(p), { padding: [20, 20] }); else if (p.length) map.setView(p[0], 8);
  }
  $effect(() => { const p = pts; if (mapEl && p.length) untrack(() => drawMap(p)); });
  onDestroy(() => { map?.remove(); map = null; });
</script>

<dialog class="sheet rtd" bind:this={dlg} aria-labelledby="rtd-title">
  <form class="body stack" onsubmit={save} novalidate>
    <div><h3 id="rtd-title">{id ? 'Edit route' : 'New route'}</h3><p class="caption">The checkpoints a truck passes, in order, and the planned hours from the start. Purchase orders offer routes that start at the supplier's loading point.</p></div>
    <div class="form-grid">
      <label class="field wide"><span>Route name</span><input class="input" bind:value={name} placeholder="e.g. Nairobi to Kampala" maxlength="100" /></label>
      <label class="field"><span>Code</span><input class="input mono" bind:value={code} oninput={() => (codeTouched = true)} placeholder={suggested || 'NBO-KLA'} maxlength="12" /></label>
      <label class="field"><span>Distance (km)</span><input class="input num" type="number" min="0" step="1" bind:value={km} /></label>
    </div>

    <div class="stops">
      <div class="shead caption"><span>#</span><span>Checkpoint</span><span>Arrives after (h)</span><span>Stays (h)</span><span></span></div>
      {#each stops as s, i (s.checkpointId)}
        {@const c = cp(s.checkpointId)}
        <div class="stop" class:bad={touched && i === badHour}>
          <span class="n num">{i + 1}</span>
          <span class="who"><strong>{c?.name ?? s.checkpointId}</strong><span class="caption">{KIND[c?.kind ?? ''] ?? '-'} · {c?.country || '-'}{hasPin(c) ? '' : ' · no location yet'}</span></span>
          <label class="h ha"><span class="sr">Arrives after, hours</span>{#if i === 0}<span class="num zero">0</span>{:else}<input class="input num" type="number" min="0" step="0.5" bind:value={s.plannedHours} aria-label="Hours to {c?.name}" />{/if}</label>
          <label class="h hb"><span class="sr">Stays, hours</span>{#if i === stops.length - 1}<span class="num zero">-</span>{:else}<input class="input num" type="number" min="0" step="0.5" bind:value={s.plannedDwellHours} aria-label="Hours at {c?.name}" />{/if}</label>
          <span class="acts">
            <button type="button" class="btn btn-ghost btn-sm" disabled={i === 0} onclick={() => move(i, -1)} aria-label="Move {c?.name} up"><ArrowUp size={16} /></button>
            <button type="button" class="btn btn-ghost btn-sm" disabled={i === stops.length - 1} onclick={() => move(i, 1)} aria-label="Move {c?.name} down"><ArrowDown size={16} /></button>
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => remove(i)} aria-label="Remove {c?.name}"><X size={16} /></button>
          </span>
        </div>
      {:else}
        <p class="caption empty">No checkpoints yet. Search below and add the first one, where the trucks load.</p>
      {/each}
    </div>

    <div class="adder">
      <label class="field grow"><span>Add a checkpoint to the route</span>
        <span class="searchbox"><Search size={16} /><input class="input" bind:value={q} placeholder="Search name, code or country" aria-controls="rtd-matches" autocomplete="off" /></span></label>
      <button type="button" class="btn btn-secondary" onclick={newCheckpoint}><Plus size={16} />New checkpoint</button>
    </div>
    {#if q.trim()}
      <ul class="matches" id="rtd-matches">
        {#each matches as c (c.id)}<li><button type="button" class="match" onclick={() => add(c)}><strong>{c.name}</strong><span class="caption">{KIND[c.kind]} · {c.country}{hasPin(c) ? '' : ' · no location yet'}</span></button></li>
        {:else}<li class="caption nomatch">No checkpoint matches. Use New checkpoint to add it.</li>{/each}
      </ul>
    {/if}

    {#if pts.length}<div class="map" bind:this={mapEl} aria-label="Map of the route"></div>{/if}
    {#if orderChanged}<p class="note caption">The checkpoints changed. This is refused while a truck is on the route; the timings can always change.</p>{/if}
    {#if touched && errors.length}<ul class="errs" role="alert">{#each errors as e}<li>{e}</li>{/each}{#if badHour > 0}<li>Check the hours at {cp(stops[badHour].checkpointId)?.name}: the truck arrives before it can leave {cp(stops[badHour - 1].checkpointId)?.name}.</li>{/if}</ul>{/if}
    {#if serverErr}<p class="errs" role="alert">{serverErr}</p>{/if}
    <div class="row end"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{id ? 'Save route' : 'Add route'}</button></div>
  </form>
</dialog>
<CheckpointDialog bind:this={cpd} />

<style>
  dialog.rtd { width: min(880px, calc(100vw - 32px)); max-height: calc(100vh - 32px); }
  .wide { grid-column: span 2; }
  .end { justify-content: flex-end; }
  .stops { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: var(--radius-md); overflow: hidden; }
  .shead, .stop { display: grid; grid-template-columns: 28px minmax(0, 1fr) 120px 100px 120px; gap: var(--space-3); align-items: center; padding: var(--space-2) var(--space-3); }
  .shead { background: var(--surface-sunken); font-weight: 600; }
  .stop + .stop, .shead + .stop { border-top: 1px solid var(--border); }
  .stop.bad { background: var(--danger-subtle); }
  .who { display: flex; flex-direction: column; min-width: 0; }
  .h .input { width: 100%; height: 34px; }
  .zero { color: var(--text-subtle); padding-left: var(--space-2); }
  .acts { display: flex; gap: 2px; justify-content: flex-end; }
  .n { color: var(--text-subtle); text-align: right; }
  .empty { margin: 0; padding: var(--space-4); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .adder { display: flex; gap: var(--space-3); align-items: flex-end; flex-wrap: wrap; }
  .grow { flex: 1 1 260px; }
  .searchbox { position: relative; display: block; }
  .searchbox :global(svg) { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--text-subtle); }
  .searchbox .input { padding-left: 34px; width: 100%; }
  .matches { list-style: none; margin: 0; padding: var(--space-1); border: 1px solid var(--border); border-radius: var(--radius-md); max-height: 240px; overflow: auto; }
  .match { display: flex; flex-direction: column; align-items: flex-start; width: 100%; padding: var(--space-2) var(--space-3); border: 0; background: none; color: inherit; text-align: left; border-radius: var(--radius-sm, 6px); cursor: pointer; }
  .match:hover, .match:focus-visible { background: var(--surface-sunken); }
  .nomatch { padding: var(--space-2) var(--space-3); }
  .map { height: 200px; border-radius: var(--radius-md); border: 1px solid var(--border); }
  .note { margin: 0; color: var(--text-muted); }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); }
  p.errs { padding-left: var(--space-3); }
  @media (max-width: 640px) {
    .wide { grid-column: auto; }
    .shead { display: none; }
    .stop { grid-template-columns: 20px minmax(0, 1fr) minmax(0, 1fr); row-gap: var(--space-2); }
    .stop .n { grid-column: 1; grid-row: 1; } .stop .who { grid-column: 2; grid-row: 1; } .stop .acts { grid-column: 3; grid-row: 1; }
    .stop .ha { grid-column: 2; grid-row: 2; } .stop .hb { grid-column: 3; grid-row: 2; }
    .stop .h .sr { position: static; width: auto; height: auto; clip: auto; font-size: var(--fs-caption); color: var(--text-muted); display: block; }
  }
</style>
