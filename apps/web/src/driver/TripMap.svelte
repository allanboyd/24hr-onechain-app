<script lang="ts" module>
  export type MapStop = { id: string; lat: number; lng: number; label: string; state: 'done' | 'here' | 'next' | 'later' };
  export type MapDot = { lat: number; lng: number; label: string; late?: boolean };
</script>
<script lang="ts">
  // V3-71: the trip on a map (the phone app's driver map, as a card): the route through the stops, stops passed in green,
  // the next one in orange, the truck at its last position, and the phone's own position when location is on.
  // Leaflet loads with this chunk only (My trip loads it on its own). With no tiles (offline) the stops still show.
  import { onDestroy } from 'svelte';
  let { stops = [], truck = null, me = null, tall = false }: { stops?: MapStop[]; truck?: MapDot | null; me?: { lat: number; lng: number } | null; /** V3-74: fills its box (Map tab) */ tall?: boolean } = $props();

  let el: HTMLDivElement;
  let L: typeof import('leaflet') | null = null;
  let map: import('leaflet').Map | null = null;
  let layer: import('leaflet').LayerGroup | null = null;
  let ready = $state(false);
  let fitted = '';
  const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  async function init() {
    const mod = await import('leaflet');
    // @ts-ignore CSS side-effect import
    await import('leaflet/dist/leaflet.css');
    if (gone) return;
    L = ((mod as { default?: typeof import('leaflet') }).default ?? mod) as typeof import('leaflet');
    map = L.map(el, { zoomControl: false, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false, zoomSnap: tall ? 0.25 : 1, attributionControl: true, scrollWheelZoom: false }).setView([-1.3, 33], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    layer = L.layerGroup().addTo(map);
    ready = true;
  }
  $effect(() => { init(); });
  // V3-74: switching tabs while the map moves threw "_leaflet_pos"; no animations, and stop before removing
  let gone = false;
  onDestroy(() => { gone = true; const m = map; map = null; ready = false; try { m?.stop(); m?.off(); m?.remove(); } catch { /* already gone */ } });

  $effect(() => {
    const pts = stops, tr = truck, my = me;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    const all: [number, number][] = pts.map((p) => [p.lat, p.lng]);
    if (all.length > 1) L.polyline(all, { color: css('--primary'), weight: 4, opacity: 0.7 }).addTo(layer);
    for (const p of pts) {
      const color = p.state === 'done' ? css('--success') : p.state === 'next' || p.state === 'here' ? css('--accent') : css('--text-subtle');
      const big = p.state === 'next' || p.state === 'here';
      L.circleMarker([p.lat, p.lng], { radius: big ? 8 : 5, color: css('--surface'), weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(p.label, { direction: 'top', permanent: p.state === 'next', className: 'trip-tip' }).addTo(layer); // where the truck is, its own label says so
    }
    if (tr) {
      const icon = L.divIcon({ className: '', html: `<div class="trip-truck${tr.late ? ' late' : ''}"><span>${tr.label.replace(/</g, '&lt;')}</span></div>`, iconSize: [0, 0] });
      L.marker([tr.lat, tr.lng], { icon, keyboard: false }).addTo(layer);
      all.push([tr.lat, tr.lng]);
    }
    if (my) {
      L.circleMarker([my.lat, my.lng], { radius: 7, color: css('--surface'), weight: 3, fillColor: css('--link'), fillOpacity: 1 }).bindTooltip('You', { direction: 'right', className: 'trip-tip' }).addTo(layer);
    }
    // fit once per set of stops (a moving dot does not re-zoom the map under the driver's finger)
    const key = pts.map((p) => p.id).join(',');
    if (key === fitted) return;
    fitted = key;
    map.invalidateSize();
    if (all.length === 1) map.setView(all[0], 10, { animate: false });
    else if (all.length) map.fitBounds(L.latLngBounds(all), tall ? { paddingTopLeft: [16, 150], paddingBottomRight: [16, 110], maxZoom: 11, animate: false } : { padding: [28, 28], maxZoom: 11, animate: false });
  });
</script>

<div class="trip-map" class:tall bind:this={el} role="img" aria-label="Map of the trip"></div>

<style>
  .trip-map { height: 200px; border-radius: var(--radius-lg); overflow: hidden; background: var(--surface-sunken); border: 1px solid var(--card-border, var(--border)); z-index: 0; }
  .trip-map.tall { height: 100%; border-radius: 0; border: 0; }
  :global(.trip-map .leaflet-control-attribution) { font-size: 10px; }
  :global(:root[data-theme='dark'] .trip-map .leaflet-tile-pane) { filter: brightness(.62) contrast(1.15) saturate(.6) hue-rotate(180deg) invert(1); }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme='light']) .trip-map .leaflet-tile-pane) { filter: brightness(.62) contrast(1.15) saturate(.6) hue-rotate(180deg) invert(1); } }
  :global(.trip-tip) { font: 600 12px var(--ff-body); border-radius: 6px; padding: 2px 6px; background: var(--surface-raised); color: var(--text); border-color: var(--border); }
  :global(.leaflet-tooltip-top.trip-tip::before) { border-top-color: var(--surface-raised); }
  :global(.leaflet-tooltip-right.trip-tip::before) { border-right-color: var(--surface-raised); }
  :global(.trip-truck) { position: absolute; transform: translate(-50%, calc(-100% - 6px)); white-space: nowrap; }
  :global(.trip-truck span) { position: relative; display: inline-flex; background: var(--primary); color: var(--text-on-primary); font: 700 12px var(--ff-body); padding: 3px 8px; border-radius: 8px; box-shadow: var(--elevation-2); }
  :global(.trip-truck.late span) { background: var(--danger-solid); color: var(--text-on-danger); }
  :global(.trip-truck span::after) { content: ''; position: absolute; left: 50%; bottom: -5px; margin-left: -5px; border: 5px solid transparent; border-bottom: 0; border-top-color: var(--primary); }
  :global(.trip-truck.late span::after) { border-top-color: var(--danger-solid); }
</style>
