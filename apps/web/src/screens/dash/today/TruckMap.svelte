<script lang="ts" module>
  import { lookup, ref, type Leg, type Shipment } from '@btw/api';
  import { hasPin } from '@btw/api/rules';
  import { destinationLabel } from '../../../lib/planning';

  const legNow = (sh: Shipment): Leg | undefined => sh.legs.find((l) => l.status !== 'Acknowledged' && l.status !== 'Cancelled') ?? sh.legs.at(-1);
  /** Green is on time, yellow is delayed. (V3-41: a truck may carry more than its usual capacity, so that is no longer flagged.) */
  /** From the shipment status (rules.deriveShipmentStatus), the same status every screen shows (V3-49, UI-A2). */
  export function truckStanding(sh: Shipment): 'On time' | 'Delayed' | 'Arrived' {
    return sh.status === 'Delayed' ? 'Delayed' : sh.status === 'Arrived' ? 'Arrived' : 'On time';
  }
</script>

<script lang="ts">
  // Compact map for the Overview. Shows where the trucks are now. Filters come later.
  import { onDestroy } from 'svelte';

  const TRUCK = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';

  // V3-41: `by: 'po'` labels each pin with its purchase order; a click opens the truck with the order
  let { items, by = 'truck' }: { items: Shipment[]; by?: 'truck' | 'po' } = $props();
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

  let el = $state<HTMLDivElement>();
  let L: typeof import('leaflet') | null = null;
  let map: import('leaflet').Map | null = null;
  let layer: import('leaflet').LayerGroup | null = null;

  function position(leg: Leg): [number, number] | null {
    if (leg.lastPing) return [leg.lastPing.lat, leg.lastPing.lng];
    // V3-51: the last pinned place passed (a checkpoint without a pin is left off the map)
    const cp = [...leg.passes].reverse().filter((p) => p.arrivedAt).concat(leg.passes[0] ?? []).map((p) => lookup.checkpoint(p.checkpointId)).find(hasPin);
    return cp ? [cp.lat, cp.lng] : null;
  }
  const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  /** "PO 0002, truck 3": short enough to sit on the map; the full number is on the card a click opens. */
  const shortPo = (sh: Shipment) => { const r = lookup.poRef(sh.poId); const n = r.match(/-(\d{3,})(?:-rev\d+)?$/)?.[1]; return `${n ? `PO ${n}` : r}, truck ${sh.truckNo}`; };
  /** What a click on a PO pin shows: the truck carrying that order, its driver, the goods and where it is. */
  function card(sh: Shipment, leg: Leg, standing: string) {
    const truck = lookup.truck(leg.truckId), driver = lookup.driver(leg.driverId);
    const hit = [...leg.passes].reverse().find((p) => p.arrivedAt);
    // a warehouse is named by its place ("Congo – Goma"), never by the person who runs it
    const place = (id?: string) => { if (!id) return ''; const w = ref().warehouses.find((x) => x.checkpointId === id); return w ? destinationLabel(w.id) : (lookup.checkpoint(id)?.name ?? '').split(' (')[0]; };
    const arrived = !!hit && hit.checkpointId === leg.toId;
    const where = arrived ? `Arrived at ${place(leg.toId)}` : hit ? `At ${place(hit.checkpointId)}` : 'Leaving the supplier';
    const cases = leg.lines.reduce((a, l) => a + l.loadedQty, 0).toLocaleString('en-US');
    const to = arrived ? '' : place(leg.toId);
    const tone = standing === 'Delayed' ? '--warning' : '--success';
    return `<div style="font:13px/1.45 var(--ff-body);min-width:200px;color:${css('--text')}">
      <a href="#/pos/${esc(sh.poId)}" style="font-weight:700;font-size:14px;color:${css('--link')}">${esc(lookup.poRef(sh.poId))}</a> <span style="color:${css('--text-muted')}">· truck ${sh.truckNo}</span>
      <div style="margin:6px 0 2px;font-weight:700">${esc(truck?.reg ?? 'Truck')}${truck?.trailer ? ` · ${esc(truck.trailer)}` : ''}</div>
      <div style="color:${css('--text-muted')}">${driver ? `${esc(driver.name)}${driver.phone ? ` · <a href="tel:${esc(driver.phone)}">${esc(driver.phone)}</a>` : ''}` : 'Driver not recorded'}</div>
      <div style="color:${css('--text-muted')}">${cases} cases · ${esc(where)}${to ? `, going to ${esc(to)}` : ''}</div>
      <div style="margin-top:4px;font-weight:700;color:${css(tone)}">${esc(standing)}</div>
      <a href="#/shipments/${esc(sh.id)}" style="display:inline-block;margin-top:6px;font-weight:600;color:${css('--link')}">Open the shipment</a></div>`;
  }

  function draw() {
    if (!L || !map) return;
    layer?.remove();
    layer = L.layerGroup().addTo(map);
    const ink = { 'On time': css('--success'), Arrived: css('--success'), Delayed: css('--warning-solid') };
    const pins: { at: [number, number]; reg: string; standing: string; sh: Shipment; leg: Leg }[] = [];
    for (const sh of items) {
      const leg = legNow(sh);
      const at = leg ? position(leg) : null;
      if (!leg || !at) continue;
      pins.push({ at, reg: by === 'po' ? shortPo(sh) : lookup.truck(leg.truckId)?.reg ?? 'Truck', standing: truckStanding(sh), sh, leg });
    }
    pins.sort((a, b) => a.at[1] - b.at[1]);
    const spots = pins.map((p) => p.at);
    pins.forEach((pin, i) => {
      const color = ink[pin.standing as keyof typeof ink] || ink['On time'];
      const lift = 12 + (i % 2) * 18;
      const side = i % 2 === 0 ? '-100%' : '0%';
      const reg = pin.reg.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
      const icon = L!.divIcon({
        className: '',
        iconSize: [0, 0],
        html: `<div style="position:absolute;left:0;top:0;transform:translate(${side},calc(-100% - ${lift}px));background:${css('--surface')};color:${css('--text')};border:1px solid ${css('--border')};display:inline-flex;align-items:center;gap:6px;font:700 12px/1 Inter Variable,system-ui;padding:3px 8px 3px 3px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 6px rgb(0 0 0 / .28)"><span style="display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:${color};color:${pin.standing === 'Delayed' ? css('--primary') : css('--nav-strong')}">${TRUCK}</span>${reg}</div><div style="position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;background:${color};border:2px solid ${css('--surface')}"></div>`,
      });
      const m = L!.marker(pin.at, { icon, title: `${pin.reg}, ${pin.standing}`, zIndexOffset: 500 + i, keyboard: true }).addTo(layer!);
      if (by === 'po') m.bindPopup(card(pin.sh, pin.leg, pin.standing), { closeButton: true, autoPanPadding: [24, 24], className: 'po-pop' });
    });
    if (spots.length === 1) map.setView(spots[0], 6);
    else if (spots.length) map.fitBounds(spots, { padding: [36, 48], maxZoom: 6 });
    map.invalidateSize();
  }

  $effect(() => {
    const node = el;
    if (!node) return;
    let dead = false;
    (async () => {
      const mod = await import('leaflet');
      await import('leaflet/dist/leaflet.css');
      if (dead) return;
      L = (mod as { default?: typeof import('leaflet') }).default ?? mod;
      map = L.map(node, { zoomControl: true, attributionControl: false, zoomAnimation: false }).setView([-0.8, 32.5], 6);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
      if (node.clientWidth > 40) { seenW = node.clientWidth; seenH = node.clientHeight; map.invalidateSize(); draw(); }
    })();
    let seenW = 0;
    let seenH = 0;
    const watchSize = new ResizeObserver(() => {
      if (!map) return;
      const w = node.clientWidth;
      const h = node.clientHeight;
      if (w < 40 || (w === seenW && h === seenH)) return;
      const widthChanged = w !== seenW;
      seenW = w;
      seenH = h;
      map.invalidateSize();
      if (widthChanged) draw();
    });
    watchSize.observe(node);
    return () => { dead = true; watchSize.disconnect(); };
  });
  $effect(() => { items; if (map) draw(); });
  // stop a running zoom first: removing the map in the middle of one throws
  onDestroy(() => { if (!map) return; map.stop(); map.off(); map.remove(); map = null; });
</script>

<div class="wrap">
  <div class="map" bind:this={el}></div>
  <ul class="key">
    <li><i class="ok"></i>On time</li>
    <li><i class="late"></i>Delayed</li>
  </ul>
</div>

<style>
  .wrap { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1; min-height: 0; height: 100%; }
  .key { display: flex; flex-wrap: wrap; gap: 12px; margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--text-muted); }
  .key li { display: inline-flex; align-items: center; gap: 6px; }
  .key i { width: 10px; height: 10px; border-radius: 50%; }
  .ok { background: var(--success); }
  .late { background: var(--warning-solid); }
  .map { width: 100%; flex: 1; min-height: 220px; height: auto; border-radius: var(--radius-md); overflow: hidden; isolation: isolate; z-index: 0; background: var(--surface-sunken); }
  .map :global(.po-pop .leaflet-popup-content-wrapper), .map :global(.po-pop .leaflet-popup-tip) { background: var(--surface); color: var(--text); box-shadow: var(--elevation-3); }
  .map :global(.leaflet-marker-icon) { cursor: pointer; }
  .map :global(.leaflet-container) { height: 100%; width: 100%; font: inherit; background: var(--surface-sunken); }
  :global([data-theme='dark'] .leaflet-tile-pane) { filter: brightness(.75) contrast(1.1) saturate(.8); }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme='light']) .leaflet-tile-pane) { filter: brightness(.75) contrast(1.1) saturate(.8); } }
</style>
