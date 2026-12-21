<script lang="ts">
  // V3-85: the truck and driver of an open goods transfer, before loading. The same list as the other truck pickers: trucks
  // on a trip and trucks over their cases limit (their own, else Settings) can't be picked. Lazy chunk.
  import { loading, lookup, ref, reexports, settings, type MoneySettings, type ReexportOrder } from '@btw/api';
  import { transferTruckError } from '@btw/api/money';
  import { fmtNum, say } from '@btw/ui';
  import { attempt } from '../../lib/load.svelte';
  let { order, onclose, ondone }: { order: ReexportOrder; onclose: () => void; ondone: () => void } = $props();

  let dlg = $state<HTMLDialogElement>();
  $effect(() => { dlg?.showModal(); });
  // svelte-ignore state_referenced_locally
  const start = order;
  const cases = start.lines.reduce((a, l) => a + l.qty, 0);
  let truckId = $state(start.truckId ?? ''); let driverId = $state(start.driverId ?? '');
  let busy = $state<Map<string, string>>(new Map()); let limits = $state<Partial<MoneySettings> | undefined>(undefined);
  let err = $state(''); let saving = $state(false);
  $effect(() => {
    loading.busyTrucks().then((b) => (busy = new Map(b.filter((x) => x.why === 'trip').map((x) => [x.truckId, x.place])))).catch(() => {});
    settings.money().then((m) => (limits = m)).catch(() => {});
  });
  const trucks = ref().trucks.filter((t) => t.active !== false);
  const drivers = ref().drivers.filter((d) => d.active !== false);
  const why = (id: string) => { const t = lookup.truck(id); return t ? transferTruckError(t, cases, busy.has(id), limits) : undefined; };
  function pickTruck(id: string) { truckId = id; const d = lookup.truck(id)?.defaultDriverId; if (d) driverId = d; }

  async function submit(e: Event) {
    e.preventDefault(); err = '';
    if (!truckId || !driverId) { err = 'Pick the truck and the driver.'; return; }
    const w = why(truckId); if (w) { err = `${w}.`; return; }
    saving = true; err = await attempt(() => reexports.truck(order.id, { truckId, driverId })); saving = false;
    if (!err) { say(`${lookup.truck(truckId)?.reg ?? 'Truck'} assigned to ${order.ref}`); ondone(); dlg?.close(); }
  }
</script>

<dialog class="sheet at" bind:this={dlg} aria-labelledby="at-t" {onclose} style="width:min(520px,calc(100vw - 32px))">
  <form class="body stack" onsubmit={submit}>
    <div><h3 id="at-t">Assign truck</h3><span class="caption">{order.ref} · {fmtNum(cases)} cases</span></div>
    <label class="field"><span>Truck</span>
      <select class="select" value={truckId} onchange={(e) => pickTruck(e.currentTarget.value)}>
        <option value="">Pick the truck</option>
        {#each trucks as t (t.id)}{@const w = t.id !== start.truckId ? why(t.id) : undefined}<option value={t.id} disabled={!!w}>{t.reg} · {lookup.provider(t.providerId)?.name ?? '-'}{busy.has(t.id) ? ` (${busy.get(t.id)})` : w ? ' (over its cases limit)' : ''}</option>{/each}
      </select>
    </label>
    <label class="field"><span>Driver</span>
      <select class="select" bind:value={driverId}><option value="">Pick the driver</option>{#each drivers as d (d.id)}<option value={d.id}>{d.name}</option>{/each}</select>
    </label>
    {#if err}<p class="error small" role="alert">{err}</p>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={saving}>Assign truck</button></div>
  </form>
</dialog>

<style>
  .error { color: var(--danger); margin: 0; }
  h3 { margin: 0; }
</style>
