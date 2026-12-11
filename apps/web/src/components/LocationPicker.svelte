<script lang="ts">
  // V3-51 (LP-1) + V3-52 (MD-1): one place picker for checkpoints, suppliers (loading point) and warehouses. The pin is
  // optional. On top a "Search a place" box (PlaceSearch: Google Places with a key, else the free search); picking a
  // place moves the pin, zooms the map and calls `onplace` so the form can fill city and country. Tap the map (or drag
  // the Google pin) to move it. Under the map the pin in words ("Pinned: Nairobi, Kenya"), never numbers. Latitude,
  // longitude and a pasted Google Maps link sit behind "Enter coordinates" (closed by default). Maps load only when
  // shown (no pin yet: after "Pick on the map" or a search).
  import { onDestroy, untrack } from 'svelte';
  import { parseMapLink } from '@btw/api/rules';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import { loadGoogleMaps, mapsKey } from '../lib/google-maps';
  import { nearestPlace, placeWords, type PlaceHit } from '../lib/places';
  import PlaceSearch from './PlaceSearch.svelte';

  let { lat = $bindable(null), lng = $bindable(null), radiusM, onplace, start }: {
    lat?: number | null; lng?: number | null; radiusM?: number;
    /** a place picked in the search: its name, city and country can fill the form (the pin is already set) */
    onplace?: (p: { name?: string; city?: string; country?: string; countryCode?: string; lat: number; lng: number }) => void;
    /** where the map opens when there is no pin yet */
    start?: { lat: number; lng: number; zoom: number };
  } = $props();

  const has = $derived(typeof lat === 'number' && typeof lng === 'number');
  let shown = $state(untrack(() => typeof lat === 'number'));
  let google = $state(!!mapsKey());
  let failed = $state('');
  let mapEl = $state<HTMLDivElement>();
  let coordsOpen = $state(false);
  let link = $state(''), linkMsg = $state('');
  let tLat = $state(untrack(() => (lat ?? '') as number | '')), tLng = $state(untrack(() => (lng ?? '') as number | ''));
  /** the pin in words: from the place picked, else the nearest place looked up */
  let words = $state<string | null>(null), near = $state(false);
  const r6 = (n: number) => +n.toFixed(6);
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || 'orange';

  function setPin(a: number, b: number, zoom?: number, name: string | null = null) {
    shown = true;
    lat = r6(a); lng = r6(b); tLat = lat; tLng = lng; draw(zoom);
    words = name; near = !name;
    if (!name) lookup();
  }
  function clear() { lat = null; lng = null; tLat = ''; tLng = ''; link = ''; linkMsg = ''; words = null; draw(); }
  function typed() {
    const a = tLat === '' ? null : Number(tLat), b = tLng === '' ? null : Number(tLng);
    if (a === null && b === null) { lat = null; lng = null; words = null; draw(); return; }
    if (a !== null && b !== null && Number.isFinite(a) && Number.isFinite(b)) { shown = true; lat = r6(a); lng = r6(b); draw(9); words = null; lookup(); }
    else { lat = a; lng = b; } // half typed: the form's check says what is missing
  }
  function readLink() {
    const p = parseMapLink(link);
    if (p === 'short') { linkMsg = 'Short links (maps.app.goo.gl) cannot be read here. Open the link, then copy the long address from the browser bar.'; return; }
    if (!p) { linkMsg = link.trim() ? 'No coordinates found in this link.' : ''; return; }
    linkMsg = 'Pin placed from the link.'; setPin(p.lat, p.lng, 13);
  }
  function picked(h: PlaceHit) {
    setPin(h.lat, h.lng, 13, placeWords(h));
    onplace?.({ name: h.name, city: h.city, country: h.country, countryCode: h.countryCode, lat: lat!, lng: lng! });
  }
  // the nearest place for a pin set on the map or by coordinates (debounced, the older lookup cancelled)
  let lookTimer: ReturnType<typeof setTimeout> | undefined, lookCtrl: AbortController | null = null;
  function lookup() {
    clearTimeout(lookTimer); lookCtrl?.abort();
    if (!has) return;
    const a = lat!, b = lng!;
    lookTimer = setTimeout(async () => {
      lookCtrl = new AbortController();
      const w = await nearestPlace(a, b, lookCtrl.signal);
      if (w && lat === a && lng === b) { words = w; near = true; }
    }, 400);
  }
  if (untrack(() => has)) lookup();

  // ---- the two maps ------------------------------------------------------------------------------------------
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let L: typeof import('leaflet') | null = null;
  let lmap: import('leaflet').Map | null = null, lpin: import('leaflet').LayerGroup | null = null;
  let gmap: any = null, gmarker: any = null, gcircle: any = null;
  const centre = () => (has ? { lat: lat!, lng: lng!, zoom: 12 } : start ?? { lat: -1.3, lng: 32.5, zoom: 5 });

  function draw(zoom?: number) {
    if (gmap) {
      const on = has;
      gmarker?.setVisible(on); gcircle?.setVisible(on && !!radiusM);
      if (on) { gmarker.setPosition({ lat, lng }); gcircle?.setCenter({ lat, lng }); gcircle?.setRadius(radiusM ?? 0); if (zoom) { gmap.setCenter({ lat, lng }); gmap.setZoom(zoom); } }
    } else if (lmap && L) {
      lpin?.clearLayers();
      if (has) {
        const c = accent();
        if (radiusM) L.circle([lat!, lng!], { radius: radiusM, color: c, weight: 2, fillOpacity: 0.15 }).addTo(lpin!);
        L.circleMarker([lat!, lng!], { radius: 6, color: c, weight: 2, fillColor: c, fillOpacity: 1 }).addTo(lpin!);
        if (zoom) lmap.setView([lat!, lng!], zoom);
      }
    }
  }
  async function openGoogle(el: HTMLDivElement) {
    const maps = await loadGoogleMaps();
    (window as any).gm_authFailure = () => { failed = 'Google Maps refused the key for this address. Using the free map.'; google = false; };
    const [{ Map, Circle }, { Marker }] = await Promise.all([maps.importLibrary('maps'), maps.importLibrary('marker')]);
    const c = centre();
    gmap = new Map(el, { center: { lat: c.lat, lng: c.lng }, zoom: c.zoom, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false });
    gmarker = new Marker({ map: gmap, position: { lat: c.lat, lng: c.lng }, draggable: true, visible: has });
    gcircle = new Circle({ map: gmap, center: { lat: c.lat, lng: c.lng }, radius: radiusM ?? 0, strokeColor: accent(), strokeWeight: 2, fillColor: accent(), fillOpacity: 0.15, clickable: false, visible: has && !!radiusM });
    gmap.addListener('click', (e: any) => setPin(e.latLng.lat(), e.latLng.lng()));
    gmarker.addListener('dragend', (e: any) => setPin(e.latLng.lat(), e.latLng.lng()));
  }
  async function openLeaflet(el: HTMLDivElement) {
    L ??= await import('leaflet');
    await import('leaflet/dist/leaflet.css');
    const c = centre();
    lmap = L.map(el, { zoomControl: true }).setView([c.lat, c.lng], c.zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 18 }).addTo(lmap);
    lpin = L.layerGroup().addTo(lmap);
    lmap.on('click', (e: import('leaflet').LeafletMouseEvent) => setPin(e.latlng.lat, e.latlng.lng));
    setTimeout(() => lmap?.invalidateSize(), 50);
  }
  function teardown() { lmap?.remove(); lmap = null; lpin = null; gmap = null; gmarker = null; gcircle = null; }
  $effect(() => {
    const el = mapEl; const g = google;
    if (!el) return;
    untrack(() => {
      teardown();
      (g ? openGoogle(el) : openLeaflet(el)).then(() => draw()).catch((err) => { failed = `${(err as Error).message} Using the free map.`; google = false; });
    });
    return teardown;
  });
  $effect(() => { void radiusM; untrack(() => draw()); });
  onDestroy(() => { teardown(); clearTimeout(lookTimer); lookCtrl?.abort(); });
</script>

<div class="lp stack">
  <PlaceSearch onpick={picked} provider={google ? 'auto' : 'free'} near={has ? { lat: lat!, lng: lng! } : start ?? null} placeholder="Search a place, town or border post" />
  {#if shown}<div class="map" bind:this={mapEl} aria-label="Map: tap to place the pin"></div>{/if}
  <div class="row status">
    {#if has}
      <p class="pinned" role="status"><MapPin size={16} />{words ? `Pinned${near ? ' near' : ':'} ${words}` : 'Pinned on the map'}</p>
      <button type="button" class="btn btn-ghost btn-sm" onclick={clear}><MapPinOff size={16} />Remove the pin</button>
    {:else}
      <p class="nopin"><MapPinOff size={16} />No location yet. Trucks are marked here by check-in or SMS until a pin is added.{shown ? ' Search a place or tap the map.' : ''}</p>
      {#if !shown}<button type="button" class="btn btn-ghost btn-sm" onclick={() => (shown = true)}><MapPin size={16} />Pick on the map</button>{/if}
    {/if}
  </div>
  <div><button type="button" class="linkbtn" aria-expanded={coordsOpen} onclick={() => (coordsOpen = !coordsOpen)}>{coordsOpen ? 'Hide coordinates' : 'Enter coordinates'}</button></div>
  {#if coordsOpen}
    <div class="coords stack">
      <label class="field"><span>Paste a Google Maps link or "lat, lng"</span><input class="input" bind:value={link} oninput={readLink} placeholder="https://www.google.com/maps/@-1.2921,36.8219,15z" /></label>
      {#if linkMsg}<p class="caption" role="status">{linkMsg}</p>{/if}
      <div class="row pair">
        <label class="field"><span>Latitude</span><input class="input num" type="number" step="0.000001" min="-90" max="90" bind:value={tLat} oninput={typed} /></label>
        <label class="field"><span>Longitude</span><input class="input num" type="number" step="0.000001" min="-180" max="180" bind:value={tLng} oninput={typed} /></label>
      </div>
    </div>
  {/if}
  {#if failed}<p class="caption">{failed}</p>{/if}
</div>

<style>
  .lp { gap: var(--space-2); }
  .map { height: 260px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--surface-sunken); }
  .status { gap: var(--space-2) var(--space-3); align-items: center; flex-wrap: wrap; justify-content: space-between; }
  .pinned { display: flex; gap: var(--space-2); align-items: flex-start; margin: 0; font-size: var(--fs-body-sm); }
  .pinned :global(svg) { flex: none; margin-top: 2px; color: var(--accent); }
  .coords { gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .pair { gap: var(--space-3); flex-wrap: wrap; }
  .pair .field { width: 150px; }
  .linkbtn { border: 0; background: none; padding: 0; color: var(--link); font: inherit; font-size: var(--fs-body-sm); cursor: pointer; }
  .linkbtn:hover { text-decoration: underline; }
  .nopin { display: flex; gap: var(--space-2); align-items: flex-start; margin: 0; color: var(--text-muted); font-size: var(--fs-body-sm); }
  .nopin :global(svg) { flex: none; margin-top: 2px; color: var(--info); }
</style>
