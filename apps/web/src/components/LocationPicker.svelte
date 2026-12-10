<script lang="ts">
  // V3-51 (LP-1): one place picker for checkpoints, suppliers (loading point) and warehouses. The pin is optional.
  // With a Google Maps key: Places search, a draggable pin, tap the map to move it. Without one: the free map (tap to
  // pin), typed latitude and longitude, or a pasted Google Maps link. Both maps load only when the picker is shown.
  import { onDestroy, untrack } from 'svelte';
  import { parseMapLink } from '@btw/api/rules';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import { loadGoogleMaps, mapsKey } from '../lib/google-maps';

  let { lat = $bindable(null), lng = $bindable(null), radiusM, onplace, start }: {
    lat?: number | null; lng?: number | null; radiusM?: number;
    /** a place picked in the search: its name and country can fill the form */
    onplace?: (p: { name?: string; country?: string }) => void;
    /** where the map opens when there is no pin yet */
    start?: { lat: number; lng: number; zoom: number };
  } = $props();

  const has = $derived(typeof lat === 'number' && typeof lng === 'number');
  let shown = $state(untrack(() => typeof lat === 'number'));
  let google = $state(!!mapsKey());
  let failed = $state('');
  let mapEl = $state<HTMLDivElement>();
  let searchEl = $state<HTMLDivElement>();
  let link = $state(''), linkMsg = $state('');
  let tLat = $state(untrack(() => (lat ?? '') as number | '')), tLng = $state(untrack(() => (lng ?? '') as number | ''));
  const r6 = (n: number) => +n.toFixed(6);
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || 'orange';

  function setPin(a: number, b: number, zoom?: number) {
    lat = r6(a); lng = r6(b); tLat = lat; tLng = lng; draw(zoom);
  }
  function clear() { lat = null; lng = null; tLat = ''; tLng = ''; link = ''; linkMsg = ''; draw(); }
  function typed() {
    const a = tLat === '' ? null : Number(tLat), b = tLng === '' ? null : Number(tLng);
    if (a === null && b === null) { lat = null; lng = null; draw(); return; }
    if (a !== null && b !== null && Number.isFinite(a) && Number.isFinite(b)) { lat = r6(a); lng = r6(b); draw(9); }
    else { lat = a; lng = b; } // half typed: the form's check says what is missing
  }
  function readLink() {
    const p = parseMapLink(link);
    if (p === 'short') { linkMsg = 'Short links (maps.app.goo.gl) cannot be read here. Open the link, then copy the long address from the browser bar.'; return; }
    if (!p) { linkMsg = link.trim() ? 'No coordinates found in this link.' : ''; return; }
    linkMsg = 'Pin placed from the link.'; setPin(p.lat, p.lng, 13);
  }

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
    // Places search (Places API (New)): pick a place, the pin moves there and the form can take its name and country
    try {
      const { PlaceAutocompleteElement } = await maps.importLibrary('places');
      const ac = new PlaceAutocompleteElement({});
      ac.setAttribute('placeholder', 'Search a place, town or border post');
      searchEl?.replaceChildren(ac);
      const take = async (place: any) => {
        await place.fetchFields({ fields: ['displayName', 'location', 'addressComponents'] });
        if (!place.location) return;
        setPin(place.location.lat(), place.location.lng(), 15);
        const country = place.addressComponents?.find((x: any) => x.types?.includes('country'))?.longText;
        onplace?.({ name: place.displayName ?? undefined, country });
      };
      ac.addEventListener('gmp-select', (e: any) => e.placePrediction && take(e.placePrediction.toPlace()));
      ac.addEventListener('gmp-placeselect', (e: any) => e.place && take(e.place)); // older versions of the element
    } catch { /* search off, the map still works */ }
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
  onDestroy(teardown);
</script>

<div class="lp stack">
  {#if !shown}
    <p class="nopin"><MapPinOff size={16} />No location yet. Trucks are marked here by check-in or SMS until a pin is added.</p>
    <div><button type="button" class="btn btn-secondary btn-sm" onclick={() => (shown = true)}><MapPin size={16} />Add the location (optional)</button></div>
  {:else}
    {#if google}
      <div class="search" bind:this={searchEl}></div>
    {:else}
      <label class="field"><span>Paste a Google Maps link or "lat, lng"</span><input class="input" bind:value={link} oninput={readLink} placeholder="https://www.google.com/maps/@-1.2921,36.8219,15z" /></label>
      {#if linkMsg}<p class="caption" role="status">{linkMsg}</p>{/if}
    {/if}
    <div class="map" bind:this={mapEl} aria-label="Map: tap to place the pin"></div>
    <div class="row coords">
      <label class="field"><span>Latitude</span><input class="input num" type="number" step="0.000001" min="-90" max="90" bind:value={tLat} oninput={typed} /></label>
      <label class="field"><span>Longitude</span><input class="input num" type="number" step="0.000001" min="-180" max="180" bind:value={tLng} oninput={typed} /></label>
      {#if has}<button type="button" class="btn btn-ghost btn-sm" onclick={clear}><MapPinOff size={16} />Remove the pin</button>{/if}
    </div>
    {#if !has}<p class="nopin"><MapPinOff size={16} />No location yet. Trucks are marked here by check-in or SMS until a pin is added. Tap the map to place it.</p>{/if}
    {#if !google}<p class="caption">{failed || 'Google Maps search turns on once the key is set.'}</p>{/if}
  {/if}
</div>

<style>
  .lp { gap: var(--space-2); }
  .map { height: 260px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--surface-sunken); }
  .coords { gap: var(--space-3); align-items: flex-end; flex-wrap: wrap; }
  .coords .field { width: 150px; }
  .nopin { display: flex; gap: var(--space-2); align-items: flex-start; margin: 0; color: var(--text-muted); font-size: var(--fs-body-sm); }
  .nopin :global(svg) { flex: none; margin-top: 2px; color: var(--info); }
  .search :global(gmp-place-autocomplete) { width: 100%; }
</style>
