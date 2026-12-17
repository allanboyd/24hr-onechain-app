<script lang="ts">
  // V3-74: the Map tab. The current trip full screen: the route, stops passed and next, the truck's last known position
  // and the phone's position when location is on. With no trip on the go it shows the last trip.
  import type { Checkpoint, Leg, LegView } from '@btw/api';
  import { Badge, fmtDateTime, fmtTime } from '@btw/ui';
  import CompanyMark from '../components/CompanyMark.svelte';
  import { mapStopsOf, truckAtOf, nextIndex, atDestination, when } from './trip';
  import { mapTrip, tripStatus, type DriverTrip } from './trips';
  import type { LocationState } from './location';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import MapIcon from '@lucide/svelte/icons/map';
  let { trip, leg: liveLeg, history, namer, me, loc, onshare }: {
    trip: LegView | null; leg: Leg | null; history: DriverTrip[] | null; namer: (cps: Map<string, Checkpoint>) => (id?: string) => string;
    me: { lat: number; lng: number } | null; loc: LocationState; onshare: () => void;
  } = $props();

  const shown = $derived(trip ?? (history ? mapTrip(history) : null));
  const leg = $derived(trip && liveLeg ? liveLeg : shown?.leg ?? null);
  const cps = $derived(new Map((shown?.checkpoints ?? []).map((c) => [c.id, c])));
  const name = $derived(namer(cps));
  const stops = $derived(leg ? mapStopsOf(leg, cps, name) : []);
  const truck = $derived(leg ? truckAtOf(leg, cps, shown?.truck?.reg, !!trip && trip.eta?.state === 'Late') : null);
  const i = $derived(leg ? nextIndex(leg) : -1);
  const at = (iso?: string) => when(iso, fmtTime, fmtDateTime);
  const loadMap = () => import('./TripMap.svelte');
</script>

<div class="mapwrap">
  {#if !shown || !leg}
    <div class="empty">{#if history}<MapIcon size={28} /><h2>No trip to show</h2>{:else}<div class="skeleton" style="width:160px;height:12px"></div>{/if}</div>
  {:else}
    {#await loadMap() then M}<M.default {stops} {truck} me={trip ? me : null} tall />{/await}
    <div class="over">
      <div class="meta"><CompanyMark entityId={shown.shipment.entityId} size={18} /><span class="ref mono">{shown.shipment.ref}</span>{#if shown.truck}<span class="mono muted">{shown.truck.reg}</span>{/if}<span class="grow"></span>
        {#if !trip}{@const st = tripStatus(leg)}<Badge tone={st.tone}>{st.label}</Badge>
        {:else if loc === 'on'}<span class="loc on"><MapPin size={14} />Location on</span>
        {:else if loc === 'ask'}<button class="btn btn-secondary btn-sm" onclick={onshare}><MapPin size={14} />Share location</button>
        {:else if loc === 'denied' || loc === 'none'}<span class="loc"><MapPinOff size={14} />Location off</span>{/if}
      </div>
      <p class="route"><span>{name(leg.fromId)}</span><ArrowRight size={16} aria-hidden="true" /><span>{name(leg.toId)}</span></p>
      {#if trip}
        {#if atDestination(leg)}<p class="caption">Arrived {at(leg.passes[i]?.arrivedAt)}</p>
        {:else if i >= 0 && leg.passes[i].arrivedAt}<p class="caption">At <strong>{name(leg.passes[i].checkpointId)}</strong> since {at(leg.passes[i].arrivedAt)}</p>
        {:else if i > 0}<p class="caption">Next: <strong>{name(leg.passes[i].checkpointId)}</strong>, expected {at(leg.passes[i].plannedAt)}</p>{/if}
      {:else}<p class="caption">Last trip</p>{/if}
      <div class="legend" aria-hidden="true"><span><i class="done"></i>Passed</span><span><i class="next"></i>Next</span><span><i class="truck"></i>Truck</span>{#if trip && me}<span><i class="me"></i>You</span>{/if}</div>
    </div>
  {/if}
</div>

<style>
  .mapwrap { position: fixed; inset: 0 0 var(--tabbar-h) 0; max-width: 560px; margin: 0 auto; background: var(--surface-sunken); }
  .over { position: absolute; z-index: 400; top: calc(env(safe-area-inset-top) + 12px); left: 12px; right: 12px; display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; background: var(--surface); border-radius: var(--radius-lg); box-shadow: var(--elevation-2, 0 4px 14px rgb(0 0 0 / .14)); }
  .meta { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-body-sm); }
  .ref { font-weight: 600; }
  .muted { color: var(--text-muted); }
  .grow { flex: 1; }
  .route { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; margin: 0; font: 700 18px/1.25 var(--ff-display); }
  .route :global(svg) { color: var(--text-muted); flex: none; }
  p.caption { margin: 0; }
  .loc { display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-caption); font-weight: 600; color: var(--text-muted); }
  .loc.on { color: var(--success); }
  .legend { display: flex; gap: var(--space-3); font-size: var(--fs-caption); color: var(--text-muted); }
  .legend span { display: inline-flex; align-items: center; gap: 4px; }
  .legend i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  .legend .done { background: var(--success); } .legend .next { background: var(--accent); } .legend .truck { background: var(--primary); border-radius: 3px; } .legend .me { background: var(--link); }
  .empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-2); color: var(--text-muted); }
  .empty h2 { color: var(--text); font-size: var(--fs-h3); margin: 0; }
</style>
