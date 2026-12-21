<script lang="ts">
  // V3-75 (UI-2): a new goods transfer in the wide form (V3-55): the route on the left, the goods with the stock there on
  // the right. Lazy chunk, opened from Goods transfers.
  import { loading, lookup, ref, reexports, settings, type MoneySettings, type User, type WarehouseStockRow } from '@btw/api';
  import { fmtNum, say } from '@btw/ui';
  import { ESTIMATED_ROUTES, canRaiseReexport, transferRoute, transferTruckError } from '@btw/api/money';
  import { attempt } from '../../lib/load.svelte';
  import { companyLabel } from '../../lib/companies';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash from '@lucide/svelte/icons/trash-2';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Route from '@lucide/svelte/icons/route';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  let { user, stock, onclose, ondone }: { user: User; stock: WarehouseStockRow[]; onclose: () => void; ondone: (id: string) => void } = $props();

  let dlg = $state<HTMLDialogElement>();
  $effect(() => { dlg?.showModal(); });
  const whs = ref().warehouses;
  const fromWhs = $derived(whs.filter((w) => canRaiseReexport(user, w.id)));
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} · ${p.pack}` : id; };

  let from = $state(''); let to = $state(''); let entityId = $state(''); let note = $state('');
  let lines = $state<{ productId: string; qty: number | null }[]>([]);
  let err = $state(''); let busy = $state(false);
  const here = $derived(stock.filter((r) => r.warehouseId === from));
  const companies = $derived([...new Set(here.map((r) => r.entityId))]);
  const mine = $derived(here.filter((r) => r.entityId === entityId));
  const heldOf = (p: string) => mine.find((r) => r.productId === p)?.held ?? 0;
  const road = $derived.by(() => { const a = whs.find((x) => x.id === from), b = whs.find((x) => x.id === to); return a && b ? transferRoute(ref().routes, a, b) ?? null : undefined; });
  const total = $derived(lines.reduce((a, l) => a + (Number(l.qty) || 0), 0));
  const over = (l: { productId: string; qty: number | null }) => !!l.qty && l.qty > heldOf(l.productId);
  // V3-85: the truck and driver now, or later from the transfer's steps (same rules as the other truck pickers)
  let truckId = $state(''); let driverId = $state('');
  let onTrip = $state<Map<string, string>>(new Map()); let limits = $state<Partial<MoneySettings> | undefined>(undefined);
  $effect(() => {
    loading.busyTrucks().then((b) => (onTrip = new Map(b.filter((x) => x.why === 'trip').map((x) => [x.truckId, x.place])))).catch(() => {});
    settings.money().then((m) => (limits = m)).catch(() => {});
  });
  const trucks = ref().trucks.filter((t) => t.active !== false), drivers = ref().drivers.filter((d) => d.active !== false);
  const truckWhy = (id: string) => { const t = lookup.truck(id); return t ? transferTruckError(t, total, onTrip.has(id), limits) : undefined; };
  function pickTruck(id: string) { truckId = id; const d = lookup.truck(id)?.defaultDriverId; if (d) driverId = d; else if (!id) driverId = ''; }

  function startAt(w: string) {
    from = w; if (to === w) to = '';
    entityId = stock.find((r) => r.warehouseId === w)?.entityId ?? '';
    pickCompany(entityId);
  }
  function pickCompany(e: string) { entityId = e; lines = [{ productId: stock.find((r) => r.warehouseId === from && r.entityId === e)?.productId ?? '', qty: null }]; }
  $effect(() => { if (!from && fromWhs.length) startAt((fromWhs.find((x) => stock.some((r) => r.warehouseId === x.id)) ?? fromWhs[0]).id); });
  const unused = (i: number) => mine.filter((r) => !lines.some((l, k) => k !== i && l.productId === r.productId));

  async function submit(e: Event) {
    e.preventDefault(); err = '';
    if (!to) { err = 'Pick the warehouse the goods go to.'; return; }
    const out = lines.filter((l) => l.productId && l.qty).map((l) => ({ productId: l.productId, qty: Number(l.qty) }));
    if (!out.length) { err = 'Add the cases to send.'; return; }
    if (lines.some(over)) { err = 'Some products have fewer cases in stock.'; return; }
    if (truckId && !driverId) { err = 'Pick the driver of the truck.'; return; }
    if (truckId && truckWhy(truckId)) { err = `${truckWhy(truckId)}.`; return; }
    busy = true; let id = '';
    err = await attempt(async () => { id = (await reexports.create({ fromWarehouseId: from, toWarehouseId: to, entityId, lines: out, note: note.trim() || undefined, ...(truckId ? { truckId, driverId } : {}) })).id; });
    busy = false;
    if (!err) { say(truckId ? 'Goods transfer raised. Load it when the truck is there' : 'Goods transfer raised. Assign the truck, then load it'); ondone(id); dlg?.close(); }
  }
</script>

<dialog class="sheet form-wide nt" bind:this={dlg} aria-labelledby="nt-t" {onclose}>
  <form onsubmit={submit}>
    <div class="fw-head"><h3 id="nt-t">New goods transfer</h3>{#if total}<span class="caption">{fmtNum(total)} cases</span>{/if}</div>
    <div class="fw-body">
      <div class="fw-cols">
        <div class="fw-col">
          <section class="fw-sec" aria-label="Route">
            <h4>Route</h4>
            <label class="field full"><span>From</span><select class="select" value={from} onchange={(e) => startAt(e.currentTarget.value)}>{#each fromWhs as x (x.id)}<option value={x.id}>{whName(x.id)}</option>{/each}</select></label>
            <label class="field full"><span>To</span><select class="select" bind:value={to}><option value="">Pick the warehouse</option>{#each whs.filter((x) => x.id !== from && x.active !== false) as x (x.id)}<option value={x.id}>{whName(x.id)}</option>{/each}</select></label>
            {#if from && to}
              <div class="road full" class:bad={road === null}>
                {#if road === null}<TriangleAlert size={16} aria-hidden="true" /><span>No route between these warehouses yet. Add it in Master data, Routes & checkpoints.</span>
                {:else if road}<Route size={16} aria-hidden="true" /><span><strong>{whName(from)}</strong> <ArrowRight size={14} aria-hidden="true" /> <strong>{whName(to)}</strong><span class="caption">{road.name} · about {Math.round(road.stops.at(-1)!.plannedHours)} hours{ESTIMATED_ROUTES.includes(road.id) ? ', estimated' : ''}</span></span>{/if}
              </div>
            {/if}
          </section>
          <section class="fw-sec" aria-label="Details">
            <h4>Details</h4>
            <label class="field full"><span>Whose stock</span><select class="select" value={entityId} onchange={(e) => pickCompany(e.currentTarget.value)}>{#each companies as c (c)}<option value={c}>{companyLabel(c)}</option>{/each}</select></label>
            <label class="field full"><span>Note</span><input class="input" bind:value={note} maxlength="500" placeholder="What it is for" /></label>
          </section>
          <section class="fw-sec" aria-label="Truck">
            <h4>Truck</h4>
            <label class="field"><span>Truck</span><select class="select" value={truckId} onchange={(e) => pickTruck(e.currentTarget.value)}><option value="">Later</option>{#each trucks as t (t.id)}{@const w = truckWhy(t.id)}<option value={t.id} disabled={!!w}>{t.reg} · {lookup.provider(t.providerId)?.name ?? '-'}{onTrip.has(t.id) ? ` (${onTrip.get(t.id)})` : w ? ' (over its cases limit)' : ''}</option>{/each}</select></label>
            <label class="field"><span>Driver</span><select class="select" bind:value={driverId} disabled={!truckId}><option value="">{truckId ? 'Pick the driver' : 'Later'}</option>{#each drivers as d (d.id)}<option value={d.id}>{d.name}</option>{/each}</select></label>
          </section>
        </div>
        <div class="fw-col">
          <section class="goods" aria-label="Goods">
            <h4>Goods</h4>
            {#if !mine.length}<p class="caption empty">Nothing in stock at {whName(from)}.</p>
            {:else}
              <div class="gl hd" aria-hidden="true"><span>Product</span><span>In stock</span><span>Cases</span><span></span></div>
              {#each lines as l, i (i)}
                <div class="gl">
                  <select class="select" aria-label="Product {i + 1}" bind:value={l.productId}>{#each unused(i) as r (r.productId)}<option value={r.productId}>{pname(r.productId)}</option>{/each}</select>
                  <span class="num held">{fmtNum(heldOf(l.productId))}</span>
                  <input class="input num" class:invalid={over(l)} type="number" min="1" max={heldOf(l.productId)} aria-label="Cases of {pname(l.productId)}" aria-invalid={over(l)} bind:value={l.qty} />
                  <button type="button" class="btn btn-ghost btn-sm" aria-label="Remove {pname(l.productId)}" disabled={lines.length < 2} onclick={() => lines.splice(i, 1)}><Trash size={16} /></button>
                </div>
              {/each}
              <div class="gfoot">
                <button type="button" class="btn btn-ghost btn-sm" disabled={lines.length >= mine.length} onclick={() => lines.push({ productId: unused(-1)[0]?.productId ?? '', qty: null })}><Plus size={16} aria-hidden="true" />Add a product</button>
                <span class="tot">Total <strong class="num">{fmtNum(total)}</strong> cases</span>
              </div>
            {/if}
          </section>
        </div>
      </div>
      {#if err}<p class="error small" role="alert">{err}</p>{/if}
    </div>
    <div class="fw-foot"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy || !mine.length || road === null}>Raise transfer</button></div>
  </form>
</dialog>

<style>
  h4 { margin: 0; padding-bottom: var(--space-2); border-bottom: 1px solid var(--border); font-size: var(--fs-body); }
  .road { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-md); background: var(--surface-sunken); color: var(--text-muted); }
  .road > :global(svg) { flex: none; margin-top: 2px; color: var(--primary); }
  .road strong { color: var(--text); }
  .road .caption { display: block; margin-top: 2px; }
  .road :global(svg) { vertical-align: -2px; }
  .road.bad { background: var(--danger-subtle); color: var(--text); }
  .road.bad > :global(svg) { color: var(--danger); }
  .goods { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .gl { display: grid; grid-template-columns: minmax(0, 1fr) 72px 96px 36px; gap: var(--space-2); align-items: center; }
  .gl.hd { font-size: var(--fs-body-sm); color: var(--text-muted); font-weight: 600; }
  .gl.hd span:nth-child(2), .gl.hd span:nth-child(3), .held { text-align: right; }
  .held { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .invalid { border-color: var(--danger); }
  .gfoot { display: flex; justify-content: space-between; align-items: center; padding-top: var(--space-2); border-top: 1px solid var(--border); }
  .tot { color: var(--text-muted); } .tot strong { color: var(--text); }
  .empty { margin: 0; }
  .error { color: var(--danger); margin: 0; }
</style>
