<script lang="ts">
  // V3-75 (UI-2): a new goods transfer in the wide form (V3-55): the route on the left, the goods with the stock there on
  // the right. Lazy chunk, opened from Goods transfers.
  // V3-85: each product also gets its new price at the receiving warehouse (required; it applies when the goods are
  // received), prefilled with the price there now or else the recommended one. Next to it, for information: the landing
  // at the sending warehouse, the landing at the receiving one estimated from past trips on that route, the price now.
  import { loading, lookup, ref, reexports, settings, type MoneySettings, type TransferEstimate, type User, type WarehouseStockRow } from '@btw/api';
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
  let lines = $state<{ productId: string; qty: number | null; price: number | null; typed?: boolean }[]>([]);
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
    loading.busyTrucks().then((b) => (onTrip = new Map(b.map((x) => [x.truckId, x.place])))).catch(() => {});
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
  function pickCompany(e: string) { entityId = e; lines = [{ productId: stock.find((r) => r.warehouseId === from && r.entityId === e)?.productId ?? '', qty: null, price: null }]; }
  // V3-85: the figures for pricing (estimate from past trips on the route), refreshed when the route or products change
  let est = $state<TransferEstimate | null>(null);
  const estKey = $derived(from && to && entityId ? `${from}|${to}|${entityId}|${lines.map((l) => l.productId).filter(Boolean).sort().join(',')}` : '');
  $effect(() => {
    const k = estKey; if (!k) { est = null; return; }
    const [f, t, e, ids] = k.split('|');
    reexports.estimate({ from: f, to: t, entityId: e, productIds: ids ? ids.split(',') : [] }).then((x) => { if (k === estKey) { est = x; prefill(); } }).catch(() => (est = null));
  });
  const estOf = (p: string) => est?.lines.find((x) => x.productId === p);
  const suggested = (p: string) => { const e = estOf(p); return e?.priceHere ?? e?.recommended ?? null; };
  // prefill each price the person hasn't typed (the price there now, else recommended), when the figures arrive
  function prefill() { for (const l of lines) if (!l.typed && l.productId) { const v = suggested(l.productId); if (v !== null) l.price = v; } }
  const under = (l: { productId: string; price: number | null }) => { const e = estOf(l.productId)?.estLanding; return e !== null && e !== undefined && !!l.price && l.price < e; };
  const usd = (n: number | null | undefined) => (n === null || n === undefined ? '-' : fmtNum(n, 2));
  $effect(() => { if (!from && fromWhs.length) startAt((fromWhs.find((x) => stock.some((r) => r.warehouseId === x.id)) ?? fromWhs[0]).id); });
  const unused = (i: number) => mine.filter((r) => !lines.some((l, k) => k !== i && l.productId === r.productId));

  async function submit(e: Event) {
    e.preventDefault(); err = '';
    if (!to) { err = 'Pick the warehouse the goods go to.'; return; }
    const out = lines.filter((l) => l.productId && l.qty).map((l) => ({ productId: l.productId, qty: Number(l.qty), price: Number(l.price) }));
    if (!out.length) { err = 'Add the cases to send.'; return; }
    if (out.some((l) => !(l.price > 0))) { err = `Enter the new price at ${whName(to)} for each product.`; return; }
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
              {#each lines as l, i (i)}
                {@const e = estOf(l.productId)}
                <div class="gl" data-line={l.productId}>
                  <select class="select prod" aria-label="Product {i + 1}" bind:value={l.productId} onchange={() => { l.typed = false; l.price = null; }}>{#each unused(i) as r (r.productId)}<option value={r.productId}>{pname(r.productId)}</option>{/each}</select>
                  <button type="button" class="btn btn-ghost btn-sm rm" aria-label="Remove {pname(l.productId)}" disabled={lines.length < 2} onclick={() => lines.splice(i, 1)}><Trash size={16} /></button>
                  <div class="held"><span>In stock</span><strong class="num">{fmtNum(heldOf(l.productId))}</strong></div>
                  <label class="field"><span>Cases</span><input class="input num" class:invalid={over(l)} type="number" min="1" max={heldOf(l.productId)} aria-label="Cases of {pname(l.productId)}" aria-invalid={over(l)} bind:value={l.qty} /></label>
                  <label class="field"><span>New price, USD</span><input class="input num" class:warn={under(l)} type="number" min="0.01" step="0.01" aria-label="New price of {pname(l.productId)} at {to ? whName(to) : 'the receiving warehouse'}" bind:value={l.price} oninput={() => { l.typed = true; err = ''; }} /></label>
                  {#if to && l.productId}
                    <div class="info caption" data-info>
                      <span>Landing at {whName(from)} <strong class="num">{usd(e?.base)}</strong></span>
                      <span>At {whName(to)}, estimated <strong class="num">{usd(e?.estLanding)}</strong></span>
                      <span>Price there now <strong class="num">{usd(e?.priceHere)}</strong></span>
                      {#if under(l)}<span class="low" role="status"><TriangleAlert size={14} aria-hidden="true" />Below the estimated landing</span>{/if}
                    </div>
                  {/if}
                </div>
              {/each}
              <div class="gfoot">
                <button type="button" class="btn btn-ghost btn-sm" disabled={lines.length >= mine.length} onclick={() => lines.push({ productId: unused(-1)[0]?.productId ?? '', qty: null, price: null })}><Plus size={16} aria-hidden="true" />Add a product</button>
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
  .gl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) 36px; gap: var(--space-2); align-items: end; }
  .gl + .gl { padding-top: var(--space-3); border-top: 1px dashed var(--border); }
  .gl .prod { grid-column: 1 / 4; }
  .gl .rm { grid-column: 4; grid-row: 1; }
  .held { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding-bottom: 10px; font-size: var(--fs-body-sm); color: var(--text-muted); }
  .held strong { font-weight: 600; font-variant-numeric: tabular-nums; }
  .gl .field { margin: 0; }
  .gl .field > span { font-size: var(--fs-body-sm); }
  .info { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-4); }
  .info strong { color: var(--text); font-weight: 600; }
  .low { display: inline-flex; align-items: center; gap: 4px; color: var(--warning-text, var(--warning)); font-weight: 600; }
  .warn { border-color: var(--warning); }
  .invalid { border-color: var(--danger); }
  .gfoot { display: flex; justify-content: space-between; align-items: center; padding-top: var(--space-2); border-top: 1px solid var(--border); }
  .tot { color: var(--text-muted); } .tot strong { color: var(--text); }
  .empty { margin: 0; }
  .error { color: var(--danger); margin: 0; }
</style>
