<script lang="ts">
  // V3-46 (QO-1): "Add truck to queue" with a search over the trucks instead of a long dropdown. Search by registration,
  // trailer, provider, fleet number or usual driver (name, phone), spaces and case ignored. Free trucks first; a truck on
  // a trip or already in a waiting list shows why and cannot be picked (rules.busyTrucks, the server refuses it too).
  // Picking a truck fills its usual driver; the driver can be changed with the same search. Lazy chunk (Queues).
  import { loading, lookup, queue as q, ref, settings, type Driver, type MoneySettings, type Shipment, type Truck, type WaitingEntry } from '@btw/api';
  import { busyTrucks, queueAddError, TRUCK_CASES, truckLimits } from '@btw/api/rules';
  import type { BusyTruck } from '@btw/api/checks';
  import { Badge, fmtNum, say } from '@btw/ui';
  import { untrack } from 'svelte';
  import SearchList, { searchMatch } from '../page/SearchList.svelte';
  import ChipGroup from '../page/ChipGroup.svelte';
  import { scopeEntity } from '../../lib/company.svelte';
  import TruckIcon from '@lucide/svelte/icons/truck';
  let { lp, waiting, ships, onclose }: {
    /** loading point (supplier or warehouse) id */ lp: string; /** every waiting list entry */ waiting: WaitingEntry[]; ships: Shipment[]; onclose: () => void;
  } = $props();

  const r = ref();
  let dlg = $state<HTMLDialogElement>();
  $effect(() => { dlg?.showModal(); });
  let mode = $state<'known' | 'market'>('known');
  let money = $state<Partial<MoneySettings>>({});
  $effect(() => { settings.money().then((x) => (money = x)).catch(() => {}); });

  // ---- who is busy, and where ----
  const legs = $derived(ships.flatMap((sh) => sh.legs.map((l) => ({ ...l, sh }))));
  // V3-47 (UI-A1): trucks busy in another company count too (the API lists them, with only where they are)
  let elsewhere = $state<BusyTruck[]>([]);
  $effect(() => { loading.busyTrucks().then((x) => (elsewhere = x)).catch(() => {}); });
  const busy = $derived.by(() => { const b = busyTrucks(waiting, legs); for (const x of elsewhere) if (!b.has(x.truckId)) b.set(x.truckId, x.why); return b; });
  const place = (cpId: string) => lookup.checkpoint(cpId)?.name?.split(' (')[0] ?? '';
  function why(t: Truck): string {
    const b = busy.get(t.id);
    if (b === 'queued') {
      const w = waiting.find((x) => x.truckId === t.id && (x.status === 'Waiting' || x.status === 'Assigned'));
      const s = w ? lookup.supplier(w.loadingPointId) : null;
      if (!w) return elsewhere.find((x) => x.truckId === t.id)?.place ?? '';
      if (w.loadingPointId === lp) return w.status === 'Assigned' ? 'waiting to load here' : `#${w.position} in this queue`;
      return s ? `in the ${s.code} ${s.city} queue`.replace(/\s+/g, ' ') : elsewhere.find((x) => x.truckId === t.id)?.place ?? ''; // V3-93: a warehouse queue says its own place
    }
    if (b === 'trip') {
      const l = legs.find((x) => x.truckId === t.id && x.status !== 'Acknowledged' && x.status !== 'Cancelled');
      return l ? `${l.sh.ref} to ${place(l.toId)}` : elsewhere.find((x) => x.truckId === t.id)?.place ?? '';
    }
    return '';
  }

  // ---- the truck list ----
  const active = (t: Truck) => t.active !== false && r.providers.find((p) => p.id === t.providerId)?.active !== false;
  const all = $derived(r.trucks.filter(active).sort((a, b) => Number(busy.has(a.id)) - Number(busy.has(b.id))
    || (lookup.provider(a.providerId)?.name ?? '').localeCompare(lookup.provider(b.providerId)?.name ?? '') || a.reg.localeCompare(b.reg)));
  let provider = $state('');
  let showBusy = $state(false);
  let search = $state('');
  const providers = $derived([{ value: '', label: 'All' }, ...r.providers.filter((p) => p.active !== false && all.some((t) => t.providerId === p.id)).map((p) => ({ value: p.id, label: p.name.replace(/\s+(Ltd|Limited|Sacco)\b.*$/i, '') }))]);
  const inProvider = $derived(all.filter((t) => !provider || t.providerId === provider));
  const list = $derived(inProvider.filter((t) => showBusy || !busy.has(t.id)));
  const driverOf = (id?: string | null) => (id ? r.drivers.find((d) => d.id === id) : undefined);
  // a phone is found as typed in the country too: +254 727 … also as 0727 …
  const phones = (d?: Driver) => (d ? `${d.phone} ${d.phone.replace(/^\+\d{3}/, '0')} ${d.localPhone ?? ''}` : '');
  const truckText = (t: Truck) => { const d = driverOf(t.defaultDriverId); return [t.reg, t.trailer, lookup.provider(t.providerId)?.name, t.fleetNo ?? '', d?.name, phones(d)].join(' '); };
  // counts follow the search, so "3 free trucks" is what the list can offer now
  const matching = $derived(inProvider.filter((t) => searchMatch(truckText(t), search)));
  const freeN = $derived(matching.filter((t) => !busy.has(t.id)).length);
  const busyN = $derived(matching.length - freeN);
  const range = (t: Truck) => {
    const l = truckLimits(t, money);
    return l.min > 0 && l.max > 0 ? `${fmtNum(l.min)} to ${fmtNum(l.max)} cases` : l.max > 0 ? `up to ${fmtNum(l.max)} cases` : `${fmtNum(t.capacityCases)} cases`;
  };

  let truckId = $state('');
  let driverId = $state('');
  let changingDriver = $state(false);
  let driverQ = $state('');
  const truck = $derived(r.trucks.find((t) => t.id === truckId));
  const driver = $derived(driverOf(driverId));
  function pickTruck(t: Truck) { truckId = t.id; driverId = t.defaultDriverId ?? ''; changingDriver = !t.defaultDriverId; error = ''; }
  const drivers = $derived(r.drivers.filter((d) => d.active !== false).sort((a, b) => Number(b.providerId === truck?.providerId) - Number(a.providerId === truck?.providerId) || a.name.localeCompare(b.name)));

  // ---- market truck ----
  let mk = $state({ company: '', reg: '', trailer: '', capacityCases: TRUCK_CASES, driverName: '', driverPhone: '' });
  function toMarket() { mode = 'market'; if (search && !mk.reg) mk.reg = search.toUpperCase(); }

  let error = $state(''); let busyBtn = $state(false);
  async function add(e: Event) {
    e.preventDefault(); error = '';
    try {
      busyBtn = true;
      if (mode === 'known') {
        if (!truck) { error = 'Pick a truck'; return; }
        const w = queueAddError(truck, waiting, legs); if (w) { error = w; return; }
        { const b = elsewhere.find((x) => x.truckId === truck.id); if (b) { error = `${truck.reg} is busy, ${b.place}`; return; } }
        if (!driverId) { error = 'Pick the driver'; return; }
        await loading.addWaiting(lp, truck.id, driverId, scopeEntity());
        say(`${truck.reg} added to the end of the waiting list`);
      } else { await q.addMarketTruck(lp, $state.snapshot(mk)); say('Truck added to the end of the waiting list'); }
      dlg?.close();
    } catch (x) { error = (x as Error).message; } finally { busyBtn = false; }
  }
  const lpName = untrack(() => { const s = lookup.supplier(lp); return s ? `${s.name}, ${s.city}` : lookup.warehouse(lp)?.name ?? ''; }); // V3-93: or a warehouse
</script>

<dialog class="sheet atd" bind:this={dlg} aria-labelledby="atd-t" {onclose}>
  <form class="body" onsubmit={add}>
    <header>
      <h3 id="atd-t">Add truck to queue</h3>
      <div class="caption">{lpName}. The truck goes to the end of the line.</div>
    </header>
    <div class="sel-seg two" role="radiogroup" aria-label="Which truck">
      <button type="button" role="radio" aria-checked={mode === 'known'} onclick={() => (mode = 'known')}>Regular / known truck</button>
      <button type="button" role="radio" aria-checked={mode === 'market'} onclick={toMarket}>New market truck</button>
    </div>

    {#if mode === 'known'}
      <div class="filters"><ChipGroup label="Provider" options={providers} bind:value={provider} allowEmpty={false} /></div>
      <div class="countrow">
        <span class="caption" aria-live="polite">{freeN} free {freeN === 1 ? 'truck' : 'trucks'}{busyN ? ` · ${busyN} busy${showBusy ? '' : ', hidden'}` : ''}</span>
        <button type="button" class="sel-chip" aria-pressed={showBusy} onclick={() => (showBusy = !showBusy)}>Show busy trucks</button>
      </div>
      <div class="trucks">
        <SearchList items={list} key={(t) => t.id} text={truckText} disabled={(t) => busy.has(t.id)} bind:value={truckId} bind:q={search} autofocus
          label="Trucks" placeholder="Search truck, trailer, provider or driver" maxHeight="100%" onpick={pickTruck}>
          {#snippet row(t)}
            {@const d = driverOf(t.defaultDriverId)}
            {@const b = busy.get(t.id)}
            <div class="tr">
              <div class="l1"><strong>{t.reg}</strong>{#if t.trailer}<span class="muted"> / {t.trailer}</span>{/if}{#if t.fleetNo}<span class="muted"> · No. {t.fleetNo}</span>{/if}
                <span class="chip">{#if b === 'trip'}<Badge tone="info">On a trip</Badge>{:else if b === 'queued'}<Badge tone="neutral">Already queued</Badge>{:else}<Badge tone="success">Free</Badge>{/if}</span></div>
              <div class="l2 caption">{lookup.provider(t.providerId)?.name ?? '-'} · {range(t)} · {d ? `${d.name}${d.hasApp ? '' : ' (no app)'}` : 'no usual driver'}</div>
              {#if b}<div class="l2 caption">{why(t)}</div>{/if}
            </div>
          {/snippet}
          {#snippet empty(qq)}
            {#if qq && busyN && !showBusy}<p>{busyN} busy {busyN === 1 ? 'truck matches' : 'trucks match'} “{qq}”. <button type="button" class="link" onclick={() => (showBusy = true)}>Show busy trucks</button></p>
            {:else}<p>No truck matches “{qq}”.</p>{/if}
            <button type="button" class="btn btn-secondary btn-sm" onclick={toMarket}><TruckIcon size={16} aria-hidden="true" />New market truck</button>
          {/snippet}
        </SearchList>
      </div>

      <div class="drv">
        <div class="row between"><span class="label">Driver</span>{#if truck && !changingDriver}<button type="button" class="link" onclick={() => { changingDriver = true; driverQ = ''; }}>Change</button>{/if}</div>
        {#if !truck}
          <p class="caption">Pick a truck first</p>
        {:else if !changingDriver && driver}
          <div class="picked"><strong>{driver.name}</strong> <span class="muted">· {driver.phone}</span>{#if !driver.hasApp}<Badge tone="warning">no app</Badge>{/if}{#if driver.id === truck.defaultDriverId}<span class="caption"> · usual driver of {truck.reg}</span>{/if}</div>
        {:else}
          <SearchList items={drivers} key={(d) => d.id} text={(d: Driver) => `${d.name} ${phones(d)}`} bind:value={driverId} bind:q={driverQ} autofocus
            label="Drivers" placeholder="Search driver name or phone" maxHeight="200px" onpick={() => (changingDriver = false)}>
            {#snippet row(d)}<div><strong>{d.name}</strong> <span class="caption">{d.phone}{d.hasApp ? '' : ' · no app'}{d.providerId === truck.providerId ? ` · ${lookup.provider(d.providerId)?.name}` : ''}</span></div>{/snippet}
          </SearchList>
        {/if}
      </div>
    {:else}
      <div class="form-grid">
        <label class="field"><span>Transport company</span><input class="input" bind:value={mk.company} placeholder="e.g. Company Y" /></label>
        <label class="field"><span>Capacity (cases)</span><input class="input num" type="number" min="0" bind:value={mk.capacityCases} /></label>
        <label class="field"><span>Truck registration</span><input class="input" bind:value={mk.reg} placeholder="KDC 123X" /></label>
        <label class="field"><span>Trailer</span><input class="input" bind:value={mk.trailer} placeholder="ZF 0000" /></label>
        <label class="field"><span>Driver name</span><input class="input" bind:value={mk.driverName} /></label>
        <label class="field"><span>Driver phone</span><input class="input" type="tel" bind:value={mk.driverPhone} placeholder="+254…" /></label>
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <footer>
      <span class="caption grow">{#if mode === 'known' && truck}{truck.reg}{driver ? ` with ${driver.name}` : ''}{/if}</span>
      <button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button>
      <button class="btn btn-primary" disabled={busyBtn || (mode === 'known' && (!truck || !driverId))}>Add to queue</button>
    </footer>
  </form>
</dialog>

<style>
  .atd { width: min(720px, calc(100vw - 32px)); }
  .atd > .body { display: flex; flex-direction: column; gap: var(--space-3); max-height: min(860px, calc(100dvh - 48px)); }
  .atd > .body > :global(*) { flex: none; }
  .atd > .body > .trucks { flex: 1 1 auto; }
  header h3 { margin: 0; }
  .error { color: var(--danger); font-weight: 600; margin: 0; }
  .two { display: flex; } .two > button { flex: 1; min-width: 0; white-space: normal; text-align: center; line-height: 1.2; }
  /* provider chips on one line, scrolled sideways when there are many */
  .filters { overflow-x: auto; scrollbar-width: thin; padding-bottom: 2px; }
  .filters :global(.chips) { flex-wrap: nowrap; }
  .countrow { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
  .trucks { flex: 1 1 auto; min-height: 220px; max-height: 420px; display: flex; flex-direction: column; }
  .trucks :global(.sl) { flex: 1; min-height: 0; }
  .tr .l1 { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .tr .chip { margin-left: auto; }
  .muted { color: var(--text-muted); }
  .drv { display: flex; flex-direction: column; gap: var(--space-2); }
  .between { justify-content: space-between; }
  .label { font-weight: 600; }
  .picked { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: var(--space-2) var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); }
  .link { border: 0; background: none; color: var(--primary); font: 600 14px var(--ff-body); cursor: pointer; padding: 0; }
  footer { display: flex; gap: var(--space-2); align-items: center; justify-content: flex-end; }
  .grow { flex: 1; }
  /* a phone: a full-height sheet, a big search field and tall rows */
  @media (max-width: 600px) {
    .atd { width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; border-radius: 0; }
    .atd > .body { height: 100%; max-height: none; padding: var(--space-4); }
    .trucks { max-height: none; }
    .atd :global(.search .input) { height: 52px; font-size: 17px; }
    .atd :global(.list li) { min-height: 60px; }
    footer .grow { display: none; }
  }
</style>
