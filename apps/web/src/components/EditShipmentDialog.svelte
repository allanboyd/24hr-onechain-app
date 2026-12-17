<script lang="ts">
  // V3-66: change a shipment's truck, driver or route. A route ending at another warehouse reroutes it (the new
  // warehouse receives it). Only routes through where the truck is are offered; trucks and drivers on another trip are
  // marked. The server checks the same rule (shipment-edit.ts) and its message shows here.
  // V3-72: a truck is marked only above its cases limit (Settings, or its own maximum), as at loading; not by capacity.
  import { loading, lookup, ref, settings, shipments, type ID, type MoneySettings, type Shipment } from '@btw/api';
  import { truckLimits } from '@btw/api/rules';
  import { say } from '@btw/ui';
  import Pencil from '@lucide/svelte/icons/pencil';
  import { attempt } from '../lib/load.svelte';
  import { destinationLabel } from '../lib/planning';
  import { activeLeg } from '../lib/shipment-actions';
  let dlg = $state<HTMLDialogElement>();
  let sh = $state<Shipment | null>(null);
  let truckId = $state(''), driverId = $state(''), routeId = $state('');
  let busyTrucks = $state<Map<ID, string>>(new Map()), busyDrivers = $state<Set<ID>>(new Set());
  let busy = $state(false), err = $state('');
  let limits = $state<Partial<MoneySettings> | undefined>(undefined);
  let done: ((saved: Shipment | null) => void) | null = null;
  const r = ref();
  const leg = $derived(sh ? activeLeg(sh) : null);
  const carry = $derived(leg ? leg.lines.reduce((a, l) => a + l.loadedQty, 0) : 0);
  /** where the truck is: the last checkpoint reached, or the loading point */
  const here = $derived.by(() => { if (!leg) return ''; const i = leg.passes.reduce((a, p, k) => (p.arrivedAt ? k : a), -1); return i >= 0 ? leg.passes[i].checkpointId : leg.fromId; });
  const started = $derived(!!leg?.passes.some((p) => p.arrivedAt));
  const whAt = (cp: ID) => r.warehouses.find((w) => w.checkpointId === cp && w.active !== false);
  const routes = $derived(leg ? r.routes.filter((rt) => {
    if (rt.id === leg.routeId) return true;
    const k = rt.stops.findIndex((s) => s.checkpointId === here);
    return (started ? k >= 0 : k === 0) && k < rt.stops.length - 1 && !!whAt(rt.stops.at(-1)!.checkpointId);
  }) : []);
  const newWh = $derived.by(() => { const rt = r.routes.find((x) => x.id === routeId); return rt ? whAt(rt.stops.at(-1)!.checkpointId)?.id ?? sh?.warehouseId : sh?.warehouseId; });
  const rerouted = $derived(!!sh && !!newWh && newWh !== sh.warehouseId);
  const changed = $derived(!!leg && (truckId !== leg.truckId || driverId !== leg.driverId || routeId !== leg.routeId));
  /** the cases limit the truck is over with this load, else 0 */
  const overLimit = (id: ID) => { const max = truckLimits(lookup.truck(id), limits).max; return max > 0 && carry > max ? max : 0; };

  /** Resolves with the saved shipment, or null when closed. */
  export async function open(s: Shipment): Promise<Shipment | null> {
    sh = s; const l = activeLeg(s); truckId = l.truckId; driverId = l.driverId; routeId = l.routeId; err = '';
    dlg?.showModal();
    const [bt, all, ms] = await Promise.all([loading.busyTrucks().catch(() => []), shipments.list().catch(() => []), settings.money().catch(() => undefined)]);
    limits = ms;
    busyTrucks = new Map(bt.filter((b) => b.truckId !== l.truckId).map((b) => [b.truckId, b.place]));
    busyDrivers = new Set(all.flatMap((x) => x.legs.filter((g) => g.id !== l.id && g.status !== 'Acknowledged' && g.status !== 'Cancelled').map((g) => g.driverId)));
    return new Promise((res) => { done = res; });
  }
  function finish(v: Shipment | null) { dlg?.close(); done?.(v); done = null; }
  async function save(e: Event) {
    e.preventDefault();
    if (!sh || !leg || !changed) return;
    const input = { ...(truckId !== leg.truckId ? { truckId } : {}), ...(driverId !== leg.driverId ? { driverId } : {}), ...(routeId !== leg.routeId ? { routeId } : {}) };
    busy = true; let out: Shipment | null = null;
    err = await attempt(async () => { out = await shipments.edit(sh!.id, input); });
    busy = false;
    if (err) return;
    say(rerouted ? `${sh.ref} rerouted to ${destinationLabel(newWh)}` : `${sh.ref} changed`);
    finish(out);
  }
</script>

<dialog class="sheet esd" bind:this={dlg} onclose={() => { done?.(null); done = null; }} aria-labelledby="esd-title">
  <form class="body stack" onsubmit={save} novalidate>
    <div><h3 id="esd-title">Edit shipment {sh?.ref ?? ''}</h3>{#if leg}<div class="caption">{lookup.truck(leg.truckId)?.reg} · {carry.toLocaleString('en-US')} cases · now at {lookup.checkpoint(here)?.name?.split(' (')[0] ?? '-'}</div>{/if}</div>
    <label class="field"><span>Truck</span>
      <select class="select" name="truck" bind:value={truckId} onchange={() => { const d = lookup.truck(truckId)?.defaultDriverId; if (d && !busyDrivers.has(d)) driverId = d; }}>
        {#each r.trucks.filter((t) => t.active !== false || t.id === leg?.truckId) as t (t.id)}<option value={t.id} disabled={busyTrucks.has(t.id) || (t.id !== leg?.truckId && !!overLimit(t.id))}>{t.reg} · {lookup.provider(t.providerId)?.name} · {t.capacityCases.toLocaleString('en-US')} cases{busyTrucks.has(t.id) ? ` (${busyTrucks.get(t.id)})` : t.id !== leg?.truckId && overLimit(t.id) ? ` (over the ${overLimit(t.id).toLocaleString('en-US')}-case limit)` : ''}</option>{/each}
      </select></label>
    <label class="field"><span>Driver</span>
      <select class="select" name="driver" bind:value={driverId}>
        {#each r.drivers.filter((d) => d.active !== false || d.id === leg?.driverId) as d (d.id)}<option value={d.id} disabled={busyDrivers.has(d.id)}>{d.name}{busyDrivers.has(d.id) ? ' (on another trip)' : ''}</option>{/each}
      </select></label>
    <label class="field"><span>Route</span>
      <select class="select" name="route" bind:value={routeId}>
        {#each routes as rt (rt.id)}<option value={rt.id}>{rt.name}</option>{/each}
      </select></label>
    <div class="dest" class:moved={rerouted}><span class="caption">Destination</span><strong>{destinationLabel(newWh)}</strong>{#if rerouted}<span class="caption">was {destinationLabel(sh?.warehouseId)}</span>{/if}</div>
    {#if err}<p class="errs" role="alert">{err}</p>{/if}
    <div class="row end"><button type="button" class="btn btn-ghost" onclick={() => finish(null)}>Cancel</button><button class="btn btn-primary" disabled={busy || !changed}><Pencil size={16} aria-hidden="true" />{rerouted ? 'Reroute shipment' : 'Save changes'}</button></div>
  </form>
</dialog>

<style>
  dialog.esd { width: min(560px, calc(100vw - 32px)); }
  .end { justify-content: flex-end; }
  .dest { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .dest.moved { background: var(--info-subtle); }
  .errs { margin: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); }
</style>
