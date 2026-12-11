<script lang="ts">
  // V3-51 (RC-3) + V3-52 (MD-8): add or edit a route. First where the trucks load and the warehouse they go to
  // (name and code are suggested from them), then the stops in between on a timeline with the planned hours.
  // The server refuses a change of stops while a truck is on the route (timings can change).
  import { lookup, masterdata, ref, type Checkpoint, type Route, type RouteStop } from '@btw/api';
  import { hasPin, suggestRouteCode, validateRoute } from '@btw/api/rules';
  import { fmtNum, say } from '@btw/ui';
  import { onDestroy, untrack } from 'svelte';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import X from '@lucide/svelte/icons/x';
  import Plus from '@lucide/svelte/icons/plus';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import { describe } from '../../lib/errors';
  import { warehouseLabel } from '../../lib/warehouses';
  import CheckpointDialog from './CheckpointDialog.svelte';
  import PlacePicker, { type PlaceOption } from './PlacePicker.svelte';
  import { hourErrors, moved, straightLineKm, suggestRouteName, tripText } from './route-logic';

  let { onsaved }: { onsaved?: (r: Route) => void } = $props();
  let dlg = $state<HTMLDialogElement>();
  let cpd = $state<CheckpointDialog>();
  let id = $state<string | null>(null);
  let fromId = $state(''), toId = $state(''), toFixed = $state(false);
  let name = $state(''), nameTouched = $state(false), code = $state(''), codeTouched = $state(false), km = $state<number | ''>('');
  type Hours = number | '';
  let fromStay = $state<Hours>(0), toHours = $state<Hours>(0);
  let mids = $state<{ checkpointId: string; plannedHours: Hours; plannedDwellHours: Hours }[]>([]);
  let touched = $state(false), busy = $state(false), serverErr = $state<{ at: 'stops' | 'code' | 'form'; text: string } | null>(null);
  let v = $state(0); // a checkpoint added from here shows at once
  const cps = $derived.by(() => { void v; return ref().checkpoints; });
  const cp = (cid: string) => { void v; return lookup.checkpoint(cid); };
  const KIND: Record<string, string> = { loading: 'Loading point', weighbridge: 'Weighbridge', town: 'Town', border: 'Border', warehouse: 'Warehouse' };
  const places = $derived({ suppliers: ref().suppliers, warehouses: ref().warehouses });
  const whOf = (cid: string) => ref().warehouses.find((w) => w.checkpointId === cid);
  const option = (c: Checkpoint): PlaceOption => {
    const w = c.kind === 'warehouse' ? whOf(c.id) : undefined;
    return { id: c.id, title: w ? warehouseLabel(w) : c.name.replace(/\s*\(loading\)/i, ''), sub: `${w ? `${w.name} · ` : ''}${KIND[c.kind]}${w ? '' : ` · ${c.country || '-'}`}${hasPin(c) ? '' : ' · no location yet'}` };
  };
  const nameOf = (cid: string) => { const c = cp(cid); return c ? option(c).title : cid; };
  // From: where trucks load (a warehouse too, for goods moved between warehouses). To: a warehouse.
  const fromOptions = $derived([...cps.filter((c) => c.kind === 'loading'), ...cps.filter((c) => c.kind !== 'loading' && (c.kind === 'warehouse' || c.id === fromId))].filter((c) => c.id !== toId).map(option));
  const toOptions = $derived(cps.filter((c) => (c.kind === 'warehouse' || c.id === toId) && c.id !== fromId).map(option));
  const stopOptions = $derived.by(() => { const on = new Set([fromId, toId, ...mids.map((s) => s.checkpointId)]); return cps.filter((c) => !on.has(c.id)).map(option); });

  const num = (h: Hours) => (h === '' || h == null ? NaN : Number(h));
  const stops = $derived<RouteStop[]>(fromId && toId ? [
    { checkpointId: fromId, plannedHours: 0, plannedDwellHours: num(fromStay) },
    ...mids.map((s) => ({ checkpointId: s.checkpointId, plannedHours: num(s.plannedHours), plannedDwellHours: num(s.plannedDwellHours) })),
    { checkpointId: toId, plannedHours: num(toHours), plannedDwellHours: 0 },
  ] : []);
  const suggestedCode = $derived(fromId && toId ? suggestRouteCode(cp(fromId), cp(toId)) : '');
  const suggestedName = $derived(suggestRouteName(cp(fromId), cp(toId), places));
  $effect(() => { const s = suggestedCode; if (!untrack(() => codeTouched)) code = s; });
  $effect(() => { const s = suggestedName; if (!untrack(() => nameTouched)) name = s; });
  const form = () => ({ name, code: code.trim().toUpperCase(), distanceKm: km === '' || km == null ? 0 : Number(km), stops: stops.map((s) => ({ ...s, plannedHours: s.plannedHours || 0, plannedDwellHours: s.plannedDwellHours || 0 })) });
  const lineKm = $derived(straightLineKm(stops.map((s) => cp(s.checkpointId))));

  // ---- errors, each next to its field -------------------------------------------------------------------------
  const rules = $derived(validateRoute({ ...form(), stops }, cps.map((c) => c.id), ref().routes, id));
  const hourErr = $derived(hourErrors(stops, nameOf));
  const err = $derived({
    from: fromId ? '' : 'Choose where the trucks load',
    to: toId ? '' : 'Choose the warehouse',
    name: name.trim() ? '' : 'Enter the route name',
    code: rules.find((e) => e.startsWith('Code')) ?? '',
    km: rules.some((e) => e.startsWith('Distance')) ? 'Enter whole km, 0 to 20,000' : '',
    other: rules.filter((e) => /^(Unknown checkpoint|A checkpoint can be)/.test(e)),
  });
  const invalid = $derived(!!(err.from || err.to || err.name || err.code || err.km || err.other.length || hourErr.some(Boolean)));
  const show = $derived(touched ? err : { from: '', to: '', name: '', code: codeTouched ? err.code : '', km: err.km, other: [] as string[] });

  export function open(r: Route | null, opts: { toId?: string } = {}) {
    id = r?.id ?? null; touched = false; serverErr = null;
    const s = r?.stops ?? [];
    fromId = s[0]?.checkpointId ?? ''; toId = s.length > 1 ? s.at(-1)!.checkpointId : opts.toId ?? ''; toFixed = !r && !!opts.toId;
    fromStay = s[0]?.plannedDwellHours ?? 0; toHours = s.length > 1 ? s.at(-1)!.plannedHours : 0;
    mids = s.slice(1, -1).map((x) => ({ ...x }));
    name = r?.name ?? ''; nameTouched = !!r; code = r?.code ?? ''; codeTouched = !!r; km = r ? r.distanceKm : '';
    dlg?.showModal();
  }
  /** The hour the truck leaves the last stop before the warehouse. */
  const leavesLast = () => { const l = stops.at(-2); return l ? (l.plannedHours || 0) + (l.plannedDwellHours || 0) : 0; };
  function add(c: { id: string }) {
    mids.push({ checkpointId: c.id, plannedHours: leavesLast(), plannedDwellHours: 0 });
    if (!((Number(toHours) || 0) >= leavesLast())) toHours = leavesLast();
  }
  function move(i: number, to: number) { mids = moved(mids, i, to); }
  function remove(i: number) { mids.splice(i, 1); }
  async function newCheckpoint() {
    const c = await cpd?.open(null);
    if (c) { v++; add(c); }
  }
  let dragging = $state<number | null>(null), over = $state<number | null>(null);
  function drop(i: number) { if (dragging !== null) move(dragging, i); dragging = over = null; }

  async function save(e: Event) {
    e.preventDefault(); touched = true;
    if (invalid) return;
    busy = true; serverErr = null;
    try {
      const x = await masterdata.saveRoute(id, form());
      say(`${x.name} ${id ? 'saved' : 'added'}`); dlg?.close(); onsaved?.(x);
    } catch (e2) {
      const d = describe(e2);
      serverErr = { at: /truck/i.test(d.message) && d.status === 409 ? 'stops' : /^Code/.test(d.message) ? 'code' : 'form', text: d.message };
    } finally { busy = false; }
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
    <h3 id="rtd-title">{id ? 'Edit route' : 'Add route'}</h3>
    <div class="ends">
      <PlacePicker label="From" options={fromOptions} bind:value={fromId} placeholder="Search a loading point" error={show.from} empty="No loading point matches" />
      <PlacePicker label="To" options={toOptions} bind:value={toId} placeholder="Search a warehouse" disabled={toFixed} error={show.to} empty="No warehouse matches" />
    </div>
    <div class="basics">
      <label class="field" class:bad={!!show.name}><span>Route name</span><input class="input" bind:value={name} oninput={() => (nameTouched = true)} placeholder={suggestedName || 'e.g. Nairobi to Juba'} maxlength="100" aria-invalid={!!show.name} />{#if show.name}<span class="error" role="alert">{show.name}</span>{/if}</label>
      <label class="field" class:bad={!!show.code || serverErr?.at === 'code'}><span>Code</span><input class="input mono" bind:value={code} oninput={() => (codeTouched = true)} placeholder={suggestedCode || 'NBO-JUB'} maxlength="12" aria-invalid={!!show.code} />{#if show.code || serverErr?.at === 'code'}<span class="error" role="alert">{show.code || serverErr?.text}</span>{/if}</label>
      <div class="field" class:bad={!!show.km}><label for="rtd-km">Distance (km)</label><input id="rtd-km" class="input num" type="number" min="0" step="1" bind:value={km} placeholder={lineKm ? String(lineKm) : ''} aria-invalid={!!show.km} />
        {#if show.km}<span class="error" role="alert">{show.km}</span>
        {:else if lineKm && km === ''}<span class="help hint">About {fmtNum(lineKm)} km in a straight line <button type="button" class="use" onclick={() => (km = lineKm ?? '')}>Use</button></span>
        {:else if lineKm}<span class="help">About {fmtNum(lineKm)} km in a straight line</span>{/if}</div>
    </div>

    {#if fromId && toId}
      <section class="stops" aria-label="Stops">
        <div class="shead caption"><span></span><span>Stop</span><span>Arrives after (h)</span><span>Stays (h)</span><span></span></div>
        {#if serverErr?.at === 'stops'}<p class="busy" role="alert"><CircleAlert size={16} />{serverErr.text}</p>{/if}
        {@render end(fromId, 0)}
        {#each mids as s, i (s.checkpointId)}
          {@const c = cp(s.checkpointId)}
          {@const e = touched ? hourErr[i + 1] : ''}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="stop mid" class:bad={!!e} class:drag={dragging === i} class:over={over === i && dragging !== null && dragging !== i} draggable="true"
            ondragstart={(ev) => { dragging = i; ev.dataTransfer?.setData('text/plain', String(i)); }} ondragover={(ev) => { ev.preventDefault(); over = i; }} ondrop={(ev) => { ev.preventDefault(); drop(i); }} ondragend={() => (dragging = over = null)}>
            <span class="rail"><span class="dot"></span></span>
            <span class="who"><span class="grip"><GripVertical size={16} /></span><span class="nm"><strong>{c?.name ?? s.checkpointId}</strong><span class="caption">{KIND[c?.kind ?? ''] ?? '-'} · {c?.country || '-'}{hasPin(c) ? '' : ' · no location yet'}</span></span></span>
            <label class="h ha"><span class="hl">Arrives after (h)</span><input class="input num" type="number" min="0" step="0.5" bind:value={s.plannedHours} aria-label="Hours to {c?.name}" aria-invalid={!!e} /></label>
            <label class="h hb"><span class="hl">Stays (h)</span><input class="input num" type="number" min="0" step="0.5" bind:value={s.plannedDwellHours} aria-label="Hours at {c?.name}" /></label>
            <span class="acts">
              <button type="button" class="btn btn-ghost btn-sm" disabled={i === 0} onclick={() => move(i, i - 1)} aria-label="Move {c?.name} up"><ArrowUp size={16} /></button>
              <button type="button" class="btn btn-ghost btn-sm" disabled={i === mids.length - 1} onclick={() => move(i, i + 1)} aria-label="Move {c?.name} down"><ArrowDown size={16} /></button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => remove(i)} aria-label="Remove {c?.name}"><X size={16} /></button>
            </span>
            {#if e}<span class="error rowerr" role="alert">{e}</span>{/if}
          </div>
        {/each}
        <div class="stop adder">
          <span class="rail"><span class="dot plus"><Plus size={12} /></span></span>
          <div class="addbox">
            <PlacePicker label="Add a stop" keep={false} options={stopOptions} placeholder="Search a town, weighbridge or border" empty="No checkpoint matches" onpick={add} />
            <button type="button" class="btn btn-secondary" onclick={newCheckpoint}><Plus size={16} />Add checkpoint</button>
          </div>
        </div>
        {@render end(toId, stops.length - 1)}
        <div class="total"><span>Total trip</span><strong class="num">{hourErr.at(-1) ? '-' : tripText(Number(toHours) || 0)}</strong></div>
      </section>
      {#if pts.length}<div class="map" bind:this={mapEl} aria-label="Map of the route"></div>{/if}
    {/if}

    {#if show.other.length}<ul class="errs" role="alert">{#each show.other as e}<li>{e}</li>{/each}</ul>{/if}
    {#if serverErr?.at === 'form'}<p class="errs" role="alert">{serverErr.text}</p>{/if}
    <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{id ? 'Save changes' : 'Add route'}</button></div>
  </form>
</dialog>
<CheckpointDialog bind:this={cpd} />

{#snippet end(cid: string, i: number)}
  {@const c = cp(cid)}
  {@const first = i === 0}
  {@const e = touched ? hourErr[i] : ''}
  <div class="stop endp" class:first class:last={!first} class:bad={!!e}>
    <span class="rail"><span class="dot big"></span></span>
    <span class="who"><span class="nm"><strong>{nameOf(cid)}</strong><span class="caption">{first ? 'From' : 'To'} · {KIND[c?.kind ?? ''] ?? '-'}{hasPin(c) ? '' : ' · no location yet'}</span></span></span>
    {#if first}
      <span class="h ha"><span class="hl">Arrives after (h)</span><span class="num zero">0</span></span>
      <label class="h hb"><span class="hl">Stays (h)</span><input class="input num" type="number" min="0" step="0.5" bind:value={fromStay} aria-label="Hours at {nameOf(cid)}" aria-invalid={!!e} /></label>
    {:else}
      <label class="h ha"><span class="hl">Arrives after (h)</span><input class="input num" type="number" min="0" step="0.5" bind:value={toHours} aria-label="Hours to {nameOf(cid)}" aria-invalid={!!e} /></label>
      <span class="h hb"><span class="hl">Stays (h)</span><span class="num zero">-</span></span>
    {/if}
    <span class="acts"></span>
    {#if e}<span class="error rowerr" role="alert">{e}</span>{/if}
  </div>
{/snippet}

<style>
  dialog.rtd { width: min(880px, calc(100vw - 32px)); max-height: calc(100vh - 32px); }
  .ends { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); }
  .basics { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-4); align-items: start; }
  /* MD-9: the buttons stay in view while the form scrolls */
  .foot { position: sticky; bottom: calc(-1 * var(--fp, var(--space-6))); z-index: 1100; justify-content: flex-end; margin: 0 calc(-1 * var(--fp, var(--space-6))) calc(-1 * var(--fp, var(--space-6))); padding: var(--space-3) var(--fp, var(--space-6)) var(--fp, var(--space-6)); background: var(--surface-raised); border-top: 1px solid var(--border); }
  .field.bad .input { border-color: var(--danger); }
  .field > label { font-size: var(--fs-label); line-height: var(--lh-label); font-weight: 600; }
  .use { border: 0; background: none; padding: 0; margin-left: var(--space-1); color: var(--link); font: inherit; font-weight: 600; cursor: pointer; }
  .use:hover { text-decoration: underline; }

  .stops { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: var(--radius-md); }
  .shead, .stop { display: grid; grid-template-columns: 20px minmax(0, 1fr) 124px 100px 112px; column-gap: var(--space-3); align-items: center; padding: 0 var(--space-3); }
  .shead { padding-block: var(--space-2); background: var(--surface-sunken); font-weight: 600; border-radius: var(--radius-md) var(--radius-md) 0 0; }
  .stop > :not(.rail) { margin-block: var(--space-2); }
  .stop.bad { background: var(--danger-subtle); }
  .stop.drag { opacity: 0.5; }
  .stop.over { box-shadow: inset 0 2px 0 var(--accent); }
  /* the line that joins the stops, and a dot per stop */
  .rail { position: relative; align-self: stretch; grid-row: 1 / span 2; }
  .rail::before { content: ''; position: absolute; left: 50%; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--border-strong); }
  .first .rail::before { top: 50%; } .last .rail::before { bottom: 50%; }
  .dot { position: absolute; left: 50%; top: 50%; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--surface-raised); border: 2px solid var(--text-muted); }
  .dot.big { width: 14px; height: 14px; margin: -7px 0 0 -7px; background: var(--accent); border-color: var(--accent); }
  .dot.plus { width: 18px; height: 18px; margin: -9px 0 0 -9px; display: grid; place-items: center; color: var(--text-muted); border-width: 1px; }
  .who { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
  .nm { display: flex; flex-direction: column; min-width: 0; }
  .grip { display: flex; color: var(--text-subtle); cursor: grab; margin-left: -4px; }
  .h .input { width: 100%; height: 34px; }
  .hl { display: none; }
  .zero { color: var(--text-subtle); padding-left: var(--space-3); }
  .acts { display: flex; gap: 2px; justify-content: flex-end; }
  .acts .btn { padding: 0 var(--space-2); }
  .rowerr { grid-column: 2 / -1; grid-row: 2; margin-top: 0 !important; }
  .addbox { grid-column: 2 / -1; display: flex; gap: var(--space-3); align-items: flex-end; flex-wrap: wrap; }
  .addbox > :global(.pp) { flex: 1 1 240px; }
  .total { display: flex; justify-content: flex-end; align-items: baseline; gap: var(--space-3); padding: var(--space-2) var(--space-3); border-top: 1px solid var(--border); background: var(--surface-sunken); border-radius: 0 0 var(--radius-md) var(--radius-md); }
  .busy { display: flex; align-items: flex-start; gap: var(--space-2); margin: 0; padding: var(--space-2) var(--space-3); background: var(--danger-subtle); color: var(--danger); }
  .busy :global(svg) { flex: none; margin-top: 2px; }
  .map { height: 200px; border-radius: var(--radius-md); border: 1px solid var(--border); }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); }
  p.errs { padding-left: var(--space-3); }
  @media (max-width: 640px) {
    dialog.rtd > .body { padding: var(--space-4); --fp: var(--space-4); }
    .ends { grid-template-columns: 1fr; }
    .basics { grid-template-columns: 1fr 1fr; } .basics > :first-child { grid-column: 1 / -1; }
    .dot { top: 30px; } .first .rail::before { top: 30px; } .last .rail::before { bottom: calc(100% - 30px); }
    .dot.plus { top: 50%; }
    .shead { display: none; }
    .stops { border-radius: var(--radius-md); }
    .stop { grid-template-columns: 20px minmax(0, 1fr) minmax(0, 1fr); }
    .stop:first-of-type { border-radius: var(--radius-md) var(--radius-md) 0 0; }
    .rail { grid-row: 1 / span 3; }
    .stop .who { grid-column: 2 / -1; grid-row: 1; padding-right: 108px; }
    .stop.endp .who { padding-right: 0; }
    .stop .acts { grid-column: 3; grid-row: 1; }
    .stop .ha { grid-column: 2; grid-row: 2; } .stop .hb { grid-column: 3; grid-row: 2; }
    .stop.endp .acts { display: none; }
    .hl { display: block; font-size: var(--fs-caption); color: var(--text-muted); }
    .zero { display: block; padding: 6px 0 0; text-align: left; }
    .rowerr { grid-row: 3; }
    .grip { display: none; }
    .addbox { grid-column: 2 / -1; }
    .addbox .btn { flex: 1 1 auto; }
  }
</style>
