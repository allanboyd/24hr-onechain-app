<script lang="ts">
  // Truck desk · Queues: record a loading against a PO truck line (quantities within the ± allowance, optional
  // alternatives, automatic PO revision when it differs). Open with `open(loading, queue)` (bind:this).
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { loading, lookup, ref, settings, type Loading, type LoadingAlternative, type WaitingEntry } from '@btw/api';
  import { defaultConfig, loadingCheck, truckLimits, truckRangeText } from '@btw/api/rules';
  import { PART_LOAD_REASONS } from '@btw/api/checks';
  import type { MoneySettings } from '@btw/api';
  import { Badge, fmtNum, say, router } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Minus from '@lucide/svelte/icons/minus';
  import X from '@lucide/svelte/icons/x';
  import FileDrop from '../FileDrop.svelte';
  import { DataTable, type Column } from '../page';
  let { lp, poRef, priceAtLoading }: {
    lp: string;
    poRef: (poId: string) => string;
    /** the agreed transport price may be given here (truck follow-up officer, never a loader) */ priceAtLoading: boolean;
  } = $props();

  const r = ref();
  let recDlg = $state<HTMLDialogElement>();
  let cur = $state<Loading | null>(null);
  let queue = $state<WaitingEntry[]>([]);
  let truckId = $state(''); let driverId = $state('');
  let qty = $state<Record<string, number>>({});
  // Loading against the PO (config.toml [loading]): ± allowance on the truck total, optional alternatives, auto PO revision.
  const cfg = r.config?.loading ?? defaultConfig.loading;
  // V3-41: Settings & alerts → Thresholds; V3-46 (TF-1): the truck's own minimum and maximum win over the defaults
  let money = $state<Partial<MoneySettings>>({});
  $effect(() => { settings.money().then((x) => (money = x)).catch(() => {}); });
  const lim = $derived(truckLimits(lookup.truck(truckId), money));
  let alts = $state<LoadingAlternative[]>([]);
  let altOpen = $state(false);
  let altProduct = $state(''); let altQty = $state(0); let altFor = $state('');
  const supplierProducts = $derived(cur ? r.products.filter((p) => p.supplierId === cur!.loadingPointId) : []);
  // V3-47 (QA-14): below the truck minimum loads once the loader says why; the planner is told
  let partReason = $state('');
  const check = $derived(cur ? loadingCheck(cur.lines, qty, alts, lookup.truck(truckId)?.capacityCases ?? 0, cfg, { supplierId: cur.loadingPointId, products: r.products, maxCases: lim.max, minCases: lim.min, partLoadReason: partReason || undefined }) : null);
  const step = (id: string, d: number) => { qty[id] = Math.max(0, (+qty[id] || 0) + d); };
  function addAlt() {
    if (!altProduct || !(altQty > 0)) return;
    alts.push({ productId: altProduct, qty: Math.round(altQty), ...(altFor ? { replacesPlanLineId: altFor } : {}) });
    if (altFor && !(+qty[altFor] > 0)) qty[altFor] = 0;
    altOpen = false; altProduct = ''; altQty = 0; altFor = '';
  }
  let transport = $state<number | ''>('');
  let transportCurrency = $state<'USD' | 'KES' | 'UGX' | 'TZS' | 'RWF'>('USD');
  let docs = $state<Record<string, string>>({ 'Delivery note': '', Invoice: '', 'Gate pass': '' });
  let busy = $state(false);
  let recErr = $state('');
  // V3-47 (QA-9): a truck still on a trip (any company) cannot be loaded; the list says so and does not offer it first
  let onTrip = $state(new Set<string>());
  export function open(l: Loading, waiting: WaitingEntry[]) {
    cur = l; queue = waiting;
    const top = waiting[0];
    truckId = top?.truckId ?? r.trucks[0].id;
    loading.busyTrucks().then((b) => { onTrip = new Set(b.filter((x) => x.why === 'trip').map((x) => x.truckId)); if (!top && onTrip.has(truckId)) { const t = r.trucks.find((x) => !onTrip.has(x.id)); if (t) { truckId = t.id; driverId = t.defaultDriverId ?? driverId; } } }).catch(() => {});
    driverId = top?.driverId ?? lookup.truck(truckId)?.defaultDriverId ?? r.drivers[0].id;
    qty = Object.fromEntries(l.lines.map((x) => [x.planLineId, x.orderedQty]));
    alts = []; altOpen = false; altProduct = ''; altQty = 0; altFor = '';
    recErr = ''; partReason = ''; transport = ''; transportCurrency = 'USD'; docs = { 'Delivery note': '', Invoice: '', 'Gate pass': '' };
    recDlg?.showModal();
  }
  const total = $derived(check?.loaded ?? 0);
  const cap = $derived(lookup.truck(truckId)?.capacityCases ?? 0);
  // V3-43: the quantities on the shared table (plain). Rows: the PO lines, the alternatives, then the total. Keys stay the
  // same while typing (line id / alternative place), so the field keeps focus.
  type QRow = { key: string; kind: 'line'; x: Loading['lines'][number] } | { key: string; kind: 'alt'; a: LoadingAlternative; i: number } | { key: string; kind: 'total' };
  const qtyRows = $derived<QRow[]>(cur ? [...cur.lines.map((x) => ({ key: `l-${x.planLineId}`, kind: 'line' as const, x })), ...alts.map((a, i) => ({ key: `a-${i}`, kind: 'alt' as const, a, i })), { key: 'total', kind: 'total' as const }] : []);
  const qtyCols: Column<QRow>[] = [
    { key: 'product', label: 'Brand · Package', sortable: false, cell: productCell },
    { key: 'ordered', label: 'Ordered', align: 'right', sortable: false, cell: orderedCell, hideBelow: 440 }, // V3-78: on a phone, under the goods
    { key: 'loaded', label: 'Loaded', align: 'right', sortable: false, cell: loadedCell },
    { key: 'variance', label: 'Variance', align: 'right', sortable: false, cell: varianceCell, hideBelow: 440 },
  ];
  async function confirm() {
    recErr = '';
    if (check?.error) { recErr = check.error; return; }
    busy = true;
    try {
      const sh = await withUnusualConfirm((confirmUnusual) => loading.confirm(cur!.id, { truckId, driverId, loadedQty: $state.snapshot(qty), alternatives: $state.snapshot(alts), ...(check?.underMin && partReason ? { partLoadReason: partReason } : {}), ...(priceAtLoading && Number(transport) > 0 ? { agreedTransport: Number(transport), transportCurrency, confirmUnusual } : {}), documents: Object.entries(docs).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`) }));
      if (!sh) return;
      recDlg?.close(); say(`Loading confirmed, ${sh.ref} created${check?.deviates && cur?.nextRevisionRef ? ` · PO revised → ${cur.nextRevisionRef}` : ''}`); router.go(`/shipments/${sh.id}`);
    } catch (e) { recErr = (e as Error).message; } finally { busy = false; }
  }
</script>

{#snippet productCell(r: QRow)}
  {#if r.kind === 'line'}{@const v = (+qty[r.x.planLineId] || 0) - r.x.orderedQty}{lookup.product(r.x.productId)?.brand} · {lookup.product(r.x.productId)?.pack}<div class="caption phone">Ordered {fmtNum(r.x.orderedQty)}{#if v} · <span class:warn={v < 0}>{v > 0 ? '+' : ''}{fmtNum(v)}</span>{/if}</div>
  {:else if r.kind === 'alt'}{lookup.product(r.a.productId)?.brand} · {lookup.product(r.a.productId)?.pack} <Badge tone="accent">alternative</Badge>{#if r.a.replacesPlanLineId}<div class="caption">instead of {lookup.product(cur?.lines.find((x) => x.planLineId === r.a.replacesPlanLineId)?.productId ?? '')?.brand}</div>{/if}
  {:else}Total {#if cap && total > cap}<Badge tone="warning">Above the usual {fmtNum(cap)} cases</Badge>{/if}{/if}
{/snippet}
{#snippet orderedCell(r: QRow)}{#if r.kind === 'line'}{fmtNum(r.x.orderedQty)}{:else if r.kind === 'alt'}-{:else}{fmtNum((cur?.lines ?? []).reduce((a, x) => a + x.orderedQty, 0))}{/if}{/snippet}
{#snippet loadedCell(r: QRow)}
  {#if r.kind === 'line'}{@const x = r.x}<div class="stepper">
      <button class="btn btn-ghost btn-sm" aria-label="10 fewer cases" onclick={() => step(x.planLineId, -10)}><Minus size={14} /></button>
      <input class="input num" type="number" min="0" aria-label="Loaded cases of {lookup.product(x.productId)?.brand}" bind:value={qty[x.planLineId]} />
      <button class="btn btn-ghost btn-sm" aria-label="10 more cases" onclick={() => step(x.planLineId, 10)}><Plus size={14} /></button></div>
  {:else if r.kind === 'alt'}<input class="input num qin" type="number" min="1" aria-label="Alternative cases" bind:value={r.a.qty} />
  {:else}{fmtNum(total)}{/if}
{/snippet}
{#snippet varianceCell(r: QRow)}
  {#if r.kind === 'line'}{@const v = (+qty[r.x.planLineId] || 0) - r.x.orderedQty}{#if v}<Badge tone={v < 0 ? 'warning' : 'info'}>{v > 0 ? '+' : ''}{fmtNum(v)}</Badge>{:else}<span class="caption">-</span>{/if}
  {:else if r.kind === 'alt'}{@const i = r.i}<button class="btn btn-ghost btn-sm" aria-label="Remove alternative" onclick={() => alts.splice(i, 1)}><X size={14} /></button>{/if}
{/snippet}

<dialog class="sheet wide" bind:this={recDlg}>
  {#if cur}
    <div class="body stack">
      <div><h3>Record loading</h3><div class="caption"><span class="mono">{poRef(cur.poId)}</span> · Truck No. {cur.truckNo} · {lookup.supplier(lp)?.name}</div></div>
      <div class="form-grid">
        <label class="field"><span>Truck</span>
          <select class="select" bind:value={truckId} onchange={() => (driverId = lookup.truck(truckId)?.defaultDriverId ?? driverId)}>
            {#each queue as w}<option value={w.truckId}>#{w.position} in the queue, {lookup.truck(w.truckId)?.reg}</option>{/each}
            <optgroup label="Other trucks">{#each r.trucks.filter((t) => !queue.some((w) => w.truckId === t.id)) as t}<option value={t.id} disabled={onTrip.has(t.id)}>{t.reg}{onTrip.has(t.id) ? ', on a trip' : ''}</option>{/each}</optgroup>
          </select></label>
        <label class="field"><span>Driver</span><select class="select" bind:value={driverId}>{#each r.drivers as d}<option value={d.id}>{d.name}</option>{/each}</select></label>
      </div>
      <DataTable plain label="Loaded quantities" noun="lines" rows={qtyRows} columns={qtyCols} rowKey={(x) => x.key} rowClass={(x) => (x.kind === 'total' ? 'subtotal' : '')} />
      {#if cfg.allowAlternatives}
        {#if altOpen}
          <div class="alt card stack-sm">
            <strong class="small">Load an alternative from {lookup.supplier(cur.loadingPointId)?.code}'s price list</strong>
            <div class="form-grid">
              <label class="field"><span>Product</span><select class="select" bind:value={altProduct}><option value="">Choose…</option>{#each supplierProducts as p (p.id)}<option value={p.id}>{p.brand} · {p.pack}</option>{/each}</select></label>
              <label class="field"><span>Cases</span><input class="input num" type="number" min="1" bind:value={altQty} /></label>
              <label class="field"><span>Replaces (optional)</span><select class="select" bind:value={altFor}><option value="">Nothing, an extra item</option>{#each cur.lines as x}<option value={x.planLineId}>{lookup.product(x.productId)?.brand} · {lookup.product(x.productId)?.pack}</option>{/each}</select></label>
            </div>
            <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" onclick={() => (altOpen = false)}>Cancel</button><button class="btn btn-secondary btn-sm" disabled={!altProduct || !(altQty > 0)} onclick={addAlt}>Add alternative</button></div>
          </div>
        {:else}<button class="btn btn-ghost btn-sm" style="align-self:flex-start" onclick={() => (altOpen = true)}><Plus size={14} />Item missing? Load an alternative</button>{/if}
      {/if}
      {#if check}
        {@const span = Math.max(check.max * 1.15, check.capacity, check.loaded, check.truckMin * 1.05, 1)}
        <div class="meter" class:bad={!!check.error} role="group" aria-label="Loading allowance">
          <div class="row between small"><span>Ordered <strong class="num">{fmtNum(check.ordered)}</strong> · loading <strong class="num">{fmtNum(check.loaded)}</strong> ({check.diffPct > 0 ? '+' : ''}{check.diffPct}%)</span><span>Allowed ±{check.allowancePct}%: {fmtNum(check.min)}–{fmtNum(check.max)} · capacity {fmtNum(check.capacity)}</span></div>
          {#if truckRangeText(lim)}<p class="small range"><strong>{truckRangeText(lim)}</strong>{lim.minFrom === 'truck' || lim.maxFrom === 'truck' ? ' (its own limits)' : ''}. Fill the truck so the load does not move.</p>{/if}
          <div class="bar" aria-hidden="true">
            <span class="band" style:left="{(check.lo / span) * 100}%" style:width="{(Math.max(0, Math.min(check.hi, check.capacity || check.hi) - check.lo) / span) * 100}%"></span>
            {#if check.capacity}<span class="capmark" style:left="{(check.capacity / span) * 100}%"></span>{/if}
            <span class="fill" style:width="{Math.min(100, (check.loaded / span) * 100)}%"></span>
          </div>
          {#if check.error}<p class="small err">{check.error}</p>
          {:else if check.deviates}<p class="small">Differs from the PO, so this creates <strong class="mono">{cur.nextRevisionRef ?? 'a PO revision'}</strong> (no approval needed).</p>
          {:else}<p class="small muted">Exactly as ordered, no PO revision.</p>{/if}
          {#if check.underMin && (check.needsReason || check.partLoadReason)}
            <label class="field"><span>Why does it load less?</span><select class="select" bind:value={partReason} aria-invalid={!partReason}><option value="">Pick the reason</option>{#each PART_LOAD_REASONS as x}<option value={x}>{x}</option>{/each}</select><span class="help">Below the truck minimum</span></label>
          {/if}
        </div>
      {/if}
      {#if priceAtLoading}
        <div class="form-grid">
          <label class="field"><span>Agreed transport price (optional)</span><input class="input num" type="number" min="0" step="0.01" bind:value={transport} /></label>
          <label class="field"><span>Currency</span><select class="select" bind:value={transportCurrency}>{#each ['USD', 'KES', 'UGX', 'TZS', 'RWF'] as c}<option>{c}</option>{/each}</select></label>
        </div>
      {/if}
      <div class="stack-sm">
        <span class="label">Supplier documents</span>
        {#each Object.keys(docs) as k}
          <div class="row small docrow"><span>{k}</span><div class="grow"><FileDrop compact label={k} names={docs[k] ? [docs[k]] : []} onchange={(e) => (docs[k] = (e.currentTarget as HTMLInputElement).files?.[0]?.name ?? '')} onremove={() => (docs[k] = '')} /></div></div>
        {/each}
      </div>
      {#if recErr}<p class="alert-err" role="alert">{recErr}</p>{/if}
      <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick={() => recDlg?.close()}>Cancel</button><button class="btn btn-accent" disabled={busy || !!check?.error} onclick={confirm}>Confirm loading</button></div>
    </div>
  {/if}
</dialog>

<style>
  .docrow { flex-wrap: nowrap; } .docrow > span { flex: none; width: 110px; } .docrow > .grow { min-width: 0; }
  .alert-err { margin: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); font-weight: 600; }
  .mono { white-space: nowrap; }
  dialog.wide { width: min(720px, calc(100vw - 32px)); }
  /* V3-44: the stepper ends at the cell edge, under the right-aligned Loaded header */
  .stepper { display: flex; justify-content: flex-end; align-items: center; gap: 2px; margin-right: -6px; }
  .stepper .input, .qin { width: 96px; }
  .caption.phone { display: none; } .caption.phone .warn { color: var(--warning); font-weight: 600; }
  /* V3-78: on a phone the table keeps goods and loaded cases; ordered and the difference go under the goods */
  @media (max-width: 519px) { .caption.phone { display: block; } .stepper .input, .qin { width: 64px; padding-inline: 6px; appearance: textfield; } .stepper .input::-webkit-inner-spin-button, .qin::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; } .stepper .btn { padding-inline: 4px; } }
  .alt { padding: var(--space-3) var(--space-4); background: var(--surface-sunken); }
  .meter { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .meter p { margin: 0; }
  .meter.bad { background: var(--danger-subtle); }
  .meter .err { color: var(--danger); font-weight: 600; }
  .bar { position: relative; height: 10px; border-radius: 5px; background: var(--border); overflow: hidden; }
  .bar .band { position: absolute; top: 0; bottom: 0; background: var(--success-subtle, #cdebd6); }
  .bar .fill { position: absolute; left: 0; top: 3px; height: 4px; background: var(--primary); border-radius: 2px; }
  .meter.bad .bar .fill { background: var(--danger); }
  .bar .capmark { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--danger); }
  .range { margin: var(--space-1) 0; }
</style>
