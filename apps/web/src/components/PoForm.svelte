<script lang="ts">
  // V3-41: the purchase order form, shown in a modal. Left (3 of 12): the order details; right (9): the trucks and goods.
  // mode 'all' = create (everything), 'details' = update the order details only, 'lines' = update the trucks and goods only.
  // docs/09 §4: create is issued at once (or waits for a director when approval is on); an update saves the next
  // revision <ref>-rev00N with a reason, and the original and every version stay.
  import RecordFor from './RecordFor.svelte';
  import ErrorState from './ErrorState.svelte';
  import CompanyMark from './CompanyMark.svelte';
  import ProductPicker from './ProductPicker.svelte';
  import { DataTable, type Column } from './page';
  import { amount, lookup, plans, pos, ref, settings, type Currency, type PlanLine, type PoDetail, type User } from '@btw/api';
  import { diffPoLines, lineChangeText, truckCasesError } from '@btw/api/rules';
  import { Badge, fmtDate, fmtNum, router } from '@btw/ui';
  import Trash from '@lucide/svelte/icons/trash-2';
  import Plus from '@lucide/svelte/icons/plus';
  import Layers from '@lucide/svelte/icons/layers';
  import Lock from '@lucide/svelte/icons/lock';
  import X from '@lucide/svelte/icons/x';
  import { tell } from '../lib/ask.svelte';
  import { untrack } from 'svelte';
  import { company, GROUP } from '../lib/company.svelte';
  import { companyBrand } from '../lib/companies';
  import { poApprovals, prefillLeft, revTag, takePrefill } from '../lib/orders';
  import { destinationLabel, lineWarehouseId, supplierChoices, supplierName, planContext, type LineContext } from '../lib/planning';
  import { describe } from '../lib/errors';
  let { poId, mode = 'all', user, onclose }: { poId?: string; mode?: 'all' | 'details' | 'lines'; user: User; onclose: () => void } = $props();

  const r = ref();
  const INSTRUCTION = 'Kindly process and avail stock for loading.';
  const editing = untrack(() => !!poId);
  const detailsRO = untrack(() => mode === 'lines'), linesRO = untrack(() => mode === 'details');
  const approvals = poApprovals();
  const today = new Date().toISOString().slice(0, 10);
  type Form = { supplierId: string; title: string; date: string; requiredBy: string; currency: Currency; instruction: string; lines: PlanLine[] };
  let form = $state<Form | null>(null);
  let detail = $state<PoDetail | null | undefined>(editing ? undefined : null);
  let loadError = $state<unknown>(null);
  let tried = $state(false);
  let busy = $state(false);
  let error = $state('');
  let dialog = $state<HTMLDialogElement>();
  let reason = $state('');
  let queued = $state(0);

  // ---- who orders from whom (create): the active company; a planner only for their buyer–supplier pairs ----
  const entityId = $derived(editing ? detail?.po.entityId ?? '' : company.active === GROUP ? '' : company.active);
  const co = $derived(entityId ? companyBrand(entityId) : null);
  const director = $derived(user.roles.some((x) => x === "director" || x === "admin"));
  // FX-20: every active supplier is shown; one the person may not order from (pairs in Users & access) cannot be picked
  const allowedSup = (id: string) => director || !user.pairs?.length || user.pairs.some((p) => p.entityId === entityId && p.supplierId === id);
  const choices = $derived(supplierChoices().filter((s) => allowedSup(s.id)));
  const canEdit = $derived(user.roles.some((x) => x === "planner" || x === "director" || x === "admin"));

  let maxCases = $state(0); // V3-41: the most cases a truck may carry (0 = no limit)
  let minCases = $state(0); // V3-46 (TF-1): the fewest, so the load does not move (0 = none)
  async function load() {
    try {
      settings.money().then((x) => { maxCases = x.maxTruckCases || 0; minCases = x.minTruckCases || 0; }).catch(() => {});
      if (editing) {
        const d = await pos.get(poId!);
        const eff = d && d.effectiveId !== d.po.id ? await pos.get(d.effectiveId) : d; // always edit the version in force
        detail = eff;
        if (eff) form = { supplierId: eff.po.supplierId, title: eff.plan.title, date: eff.plan.date, requiredBy: eff.plan.requiredBy, currency: eff.plan.currency, instruction: eff.po.instruction, lines: structuredClone($state.snapshot(eff.plan.lines)) as PlanLine[] };
        if (eff?.plan.id) ctx = await planContext(eff.plan.id).catch(() => []);
      } else {
        const sup = choices[0]?.id ?? '';
        form = { supplierId: sup, title: '', date: today, requiredBy: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), currency: 'USD', instruction: INSTRUCTION, lines: [] };
        if (router.query.get('prefill')) applyPrefill();
      }
    } catch (e) { loadError = e; }
  }
  $effect(() => { untrack(load); });
  /** "Order this" from a report: one supplier's trucks, prefilled (nothing is created until Create). */
  function applyPrefill() {
    const { next, left } = takePrefill();
    queued = left;
    if (!next || !form) return;
    form.supplierId = next.supplierId; form.title = next.title;
    let n = 0;
    form.lines = next.items.flatMap((it) => Array.from({ length: it.trucks }, () => {
      const l = freshLine(++n);
      return { ...l, productId: it.productId, qty: it.capacity, price: lookup.price(it.productId), deliveredToId: lookup.warehouse(it.warehouseId)?.receivingCompanyId ?? l.deliveredToId, routeId: it.routeIds[0] ?? l.routeId };
    }));
  }

  const supplier = $derived(form ? lookup.supplier(form.supplierId) : undefined);
  const products = $derived(form ? r.products.filter((p) => p.supplierId === form!.supplierId && p.active !== false) : []);
  const routes = $derived.by(() => { const own = r.routes.filter((rt) => rt.stops[0].checkpointId === supplier?.checkpointId); if (own.length) return own;
    // a supplier without its own route yet: loading routes of its country, never a transfer between our warehouses
    const from = (rt: (typeof r.routes)[number]) => lookup.checkpoint(rt.stops[0].checkpointId); const load = r.routes.filter((rt) => from(rt)?.kind === 'loading');
    const near = load.filter((rt) => from(rt)?.country === lookup.checkpoint(supplier?.checkpointId ?? '')?.country); return near.length ? near : load; });
  const money = $derived(!detail?.po.pricesHidden && !detail?.plan.pricesHidden);
  const trucks = $derived(form ? [...new Set(form.lines.map((l) => l.truckNo))].sort((a, b) => a - b) : []);
  // ---- loaded trucks are locked (update): no line below what was loaded, no product / route / destination change ----
  const original = $derived(detail?.plan.lines ?? []);
  const loadedTrucks = $derived(new Set(original.filter((l) => detail?.loaded[l.id] !== undefined).map((l) => l.truckNo)));
  const loadedQty = (id: string) => detail?.loaded[id];
  const lockedLine = (l: PlanLine) => linesRO || (editing && original.some((o) => o.id === l.id && loadedTrucks.has(o.truckNo)));
  const totalQty = $derived((form?.lines ?? []).reduce((a, l) => a + (Number(l.qty) || 0), 0));
  const totalAmt = $derived((form?.lines ?? []).reduce((a, l) => a + amount(Number(l.qty) || 0, l.price ?? 0), 0));
  const changes = $derived(editing && form ? diffPoLines(original, form.lines.map((l) => ({ ...l, qty: Math.round(Number(l.qty) || 0) })), 'updated') : []);
  const headerChanged = $derived(editing && !!form && !!detail && (form.title !== detail.plan.title || form.requiredBy !== detail.plan.requiredBy || form.currency !== detail.plan.currency || form.instruction !== detail.po.instruction));
  const problems = $derived.by(() => {
    const out: string[] = [];
    if (!form) return out;
    if (!form.title.trim()) out.push('Add a title, e.g. “October ’26 Order”.');
    if (!form.lines.length) out.push('Add at least one truck.');
    if (form.lines.some((l) => !(Number(l.qty) > 0))) out.push('Every line needs a quantity above zero.');
    { const e = truckCasesError(form.lines, maxCases, editing ? original : undefined, minCases); if (e) out.push(...e.split('; ').map((x) => `${x}.`)); }
    for (const l of form.lines) { const got = loadedQty(l.id); if (got !== undefined && Number(l.qty) < got) out.push(`Truck ${l.truckNo} already loaded ${fmtNum(got)} cases on ${lookup.product(l.productId)?.brand}, the quantity can't go below that.`); }
    if (editing && !changes.length && !headerChanged) out.push('Nothing changed yet.');
    return out;
  });
  const nextRev = $derived(editing && detail ? Math.max(0, ...detail.versions.map((v) => v.revision), ...(detail.revisions ?? []).map((x) => x.revision ?? 0)) + 1 : 0);
  const baseRef = $derived(detail ? detail.versions[0]?.ref ?? detail.po.ref : '');

  // ---- against the period plan (information only) — update mode, from the saved version; "this PO" follows the edits ----
  let ctx = $state<LineContext[]>([]);
  const vsPlan = $derived.by(() => {
    const m = new Map<string, { productId: string; planRef?: string; planned: number; before: number; thisPo: number; known: boolean }>();
    for (const l of form?.lines ?? []) {
      const c = ctx.find((x) => original.find((y) => y.id === x.lineId)?.productId === l.productId);
      const row = m.get(l.productId) ?? { productId: l.productId, planRef: c?.periodPlanRef, planned: c?.planned ?? 0, before: c?.orderedBefore ?? 0, thisPo: 0, known: !!c };
      row.thisPo += Number(l.qty) || 0; m.set(l.productId, row);
    }
    return [...m.values()].map((x) => ({ ...x, remaining: x.planned - x.before - x.thisPo }));
  });

  // ---- lines ----
  function companyForRoute(routeId: string) { const end = lookup.route(routeId)?.stops.at(-1)?.checkpointId; return r.warehouses.find((w) => w.checkpointId === end)?.receivingCompanyId; }
  function freshLine(no: number): PlanLine {
    const l = plans.newLine({ supplierId: form!.supplierId }, no);
    if (!routes.some((rt) => rt.id === l.routeId) && routes[0]) l.routeId = routes[0].id;
    l.deliveredToId = companyForRoute(l.routeId) ?? l.deliveredToId;
    return { ...l, qty: 0 };
  }
  function addTruck() { const no = (trucks.at(-1) ?? 0) + 1; form!.lines.push(freshLine(no)); }
  function addLine(truckNo: number) {
    const prev = form!.lines.findLast((l) => l.truckNo === truckNo)!;
    const used = new Set(form!.lines.filter((l) => l.truckNo === truckNo).map((l) => l.productId));
    const next = products.find((p) => !used.has(p.id)) ?? products[0];
    form!.lines.push({ ...freshLine(truckNo), productId: next.id, price: lookup.price(next.id), deliveredToId: prev.deliveredToId, routeId: prev.routeId });
  }
  function remove(id: string) { form!.lines = form!.lines.filter((l) => l.id !== id); }
  function changeProduct(l: PlanLine) { const o = original.find((x) => x.id === l.id); l.price = o && o.productId === l.productId ? o.price : lookup.price(l.productId); }
  /** FX-9: the warehouses this supplier's routes end at; picking one also picks a route that goes there */
  const routeEnd = (id: string) => lookup.route(id)?.stops.at(-1)?.checkpointId;
  const deliverTo = $derived(r.warehouses.filter((w) => routes.some((rt) => rt.stops.at(-1)?.checkpointId === w.checkpointId)));
  function changeWarehouse(l: PlanLine, id: string) {
    const w = lookup.warehouse(id); if (!w) return;
    l.deliveredToId = w.receivingCompanyId;
    if (routeEnd(l.routeId) !== w.checkpointId) l.routeId = routes.find((rt) => rt.stops.at(-1)?.checkpointId === w.checkpointId)?.id ?? l.routeId;
  }
  function changeRoute(l: PlanLine) { l.deliveredToId = companyForRoute(l.routeId) ?? l.deliveredToId; }
  function changeSupplier() { if (form) form.lines = []; }
  const input = () => {
    const f = $state.snapshot(form!) as Form;
    return { title: f.title.trim(), requiredBy: f.requiredBy, currency: f.currency, instruction: f.instruction, lines: f.lines.map((l) => ({ ...l, qty: Math.round(Number(l.qty)), id: editing && original.some((o) => o.id === l.id) ? l.id : undefined })) };
  };

  async function create() {
    tried = true; error = '';
    if (problems.length) { tell({ tone: 'error', title: 'Before saving', items: problems }); return; }
    busy = true;
    try {
      const po = await pos.create({ ...input(), entityId, supplierId: form!.supplierId, date: form!.date });
      busy = false;
      const more = prefillLeft();
      await tell({ tone: 'success', title: `Purchase order ${po.ref} created`, message: po.status === 'Awaiting approval' ? 'It waits for a director before it goes to the supplier.' : more ? 'The next prefilled order opens now.' : `${trucks.length} ${trucks.length === 1 ? 'truck' : 'trucks'} · ${fmtNum(totalQty)} cases.`, ok: more ? 'Next order' : 'Open the order' });
      if (more) { form = null; tried = false; await load(); } else { onclose(); router.go(`/pos/${po.id}`); }
    } catch (e) { tell({ tone: 'error', title: 'The order was not created', message: describe(e).message }); }
    busy = false;
  }
  function askReason() { tried = true; error = ''; if (problems.length) { tell({ tone: 'error', title: 'Before saving', items: problems }); return; } reason = ''; dialog?.showModal(); }
  async function update() {
    if (!reason.trim()) { error = 'Give a reason for the update. It is kept with the revision'; return; }
    busy = true; error = '';
    try {
      const next = await pos.update(detail!.effectiveId, { ...input(), reason: reason.trim() });
      dialog?.close(); busy = false;
      await tell({ tone: 'success', title: `Saved as ${next.ref}`, message: 'The earlier version is kept in the history.', ok: 'Open the order' });
      onclose(); router.go(`/pos/${next.id}`);
    } catch (e) { error = describe(e).message; }
    busy = false;
  }
  // V3-43: the trucks and goods on the shared table (plain: no tools, no paging). One row per line, grouped by truck; the
  // key is the line id, so typing in a quantity never re-creates the row (focus stays in the field).
  type LRow = { l: PlanLine; no: number; i: number; n: number };
  const lineRows = $derived<LRow[]>(form ? trucks.flatMap((no) => { const ls = form!.lines.filter((l) => l.truckNo === no); return ls.map((l, i) => ({ l, no, i, n: ls.length })); }) : []);
  const wasLine = (l: PlanLine) => original.find((o) => o.id === l.id);
  const lineClass = (x: LRow) => { const was = wasLine(x.l), l = x.l;
    return `${x.i === 0 ? 'first' : ''} ${editing && !linesRO && (!was || was.qty !== Number(l.qty) || was.productId !== l.productId || was.routeId !== l.routeId || was.deliveredToId !== l.deliveredToId) ? 'changed' : ''}`; };
  const lineCols = $derived<Column<LRow>[]>([
    { key: 'truck', label: 'Truck', align: 'right', sortable: false, cell: truckCell },
    { key: 'product', label: 'Brand · Package', sortable: false, class: 'c-prod', cell: productCell, total: () => `Total · ${trucks.length} truck${trucks.length === 1 ? '' : 's'}` },
    { key: 'route', label: 'Route', sortable: false, class: 'c-route', cell: routeCell },
    { key: 'to', label: 'Delivered to', sortable: false, cell: toCell },
    { key: 'qty', label: 'Cases', align: 'right', sortable: false, cell: qtyCell, total: () => fmtNum(totalQty) },
    ...(money ? [
      { key: 'price', label: 'Price', align: 'right' as const, sortable: false, value: (x: LRow) => fmtNum(x.l.price ?? 0, 2) },
      { key: 'amount', label: 'Amount', align: 'right' as const, sortable: false, value: (x: LRow) => fmtNum(amount(Number(x.l.qty) || 0, x.l.price ?? 0), 2), total: () => fmtNum(totalAmt, 2) },
    ] : []),
    { key: 'actions', label: '', sortable: false, cell: actCell },
  ]);
  type VRow = (typeof vsPlan)[number];
  const vsCols: Column<VRow>[] = [
    { key: 'product', label: 'Brand · Package', value: (x) => pname(x.productId) },
    { key: 'plan', label: 'Period plan', class: 'small mono', value: (x) => x.planRef ?? '-' },
    { key: 'planned', label: 'Planned', align: 'right', sortValue: (x) => x.planned, value: (x) => (x.planned ? fmtNum(x.planned) : '-') },
    { key: 'before', label: 'Already ordered', align: 'right', sortValue: (x) => x.before, value: (x) => (x.planned ? fmtNum(x.before) : '-') },
    { key: 'this', label: 'This PO', align: 'right', sortValue: (x) => x.thisPo, value: (x) => fmtNum(x.thisPo) },
    { key: 'left', label: 'Remaining', align: 'right', sortValue: (x) => x.remaining, cell: leftCell },
  ];
  const truckCases = (no: number) => (form?.lines ?? []).filter((l) => l.truckNo === no).reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const pname = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} ${p.pack}` : id; };
</script>

{#snippet truckCell(x: LRow)}{#if x.i === 0}<strong>{x.no}</strong>{#if editing && loadedTrucks.has(x.no)}<div class="caption"><Lock size={11} /> loaded</div>{/if}{#if maxCases && truckCases(x.no) > maxCases}<div class="caption over">above {fmtNum(maxCases)}</div>{:else if minCases && truckCases(x.no) < minCases}<div class="caption over">{fmtNum(truckCases(x.no))} of {fmtNum(minCases)} min</div>{/if}{/if}{/snippet}
{#snippet productCell(x: LRow)}{#if lockedLine(x.l)}{pname(x.l.productId)}{:else}<ProductPicker products={products} bind:value={x.l.productId} label="Brand and package, truck {x.no}" onchange={() => changeProduct(x.l)} />{/if}{/snippet}
{#snippet routeCell(x: LRow)}{#if lockedLine(x.l)}<span class="small">{lookup.route(x.l.routeId)?.name}</span>{:else}<select class="select" aria-label="Route, truck {x.no}" bind:value={x.l.routeId} onchange={() => changeRoute(x.l)}>{#each routes as rt}<option value={rt.id}>{rt.name}</option>{/each}</select>{/if}{/snippet}
{#snippet toCell(x: LRow)}{#if lockedLine(x.l)}<span class="small">{destinationLabel(lineWarehouseId(x.l))}</span>{:else}<select class="select" style="min-width:150px" aria-label="Delivered to, truck {x.no}" value={lineWarehouseId(x.l) ?? ''} onchange={(e) => changeWarehouse(x.l, e.currentTarget.value)}>{#each deliverTo as w (w.id)}<option value={w.id}>{destinationLabel(w.id)}</option>{/each}</select>{/if}{/snippet}
{#snippet qtyCell(x: LRow)}{@const was = wasLine(x.l)}{#if linesRO}{fmtNum(Number(x.l.qty) || 0)}{:else}<input class="input num qty" type="number" min={loadedQty(x.l.id) ?? 0} step="1" aria-label="Quantity, truck {x.no}" bind:value={x.l.qty} aria-invalid={tried && (!(Number(x.l.qty) > 0) || (loadedQty(x.l.id) ?? 0) > Number(x.l.qty))} />{/if}
  {#if was && editing && was.qty !== Number(x.l.qty)}<div class="caption">was {fmtNum(was.qty)}</div>{/if}
  {#if loadedQty(x.l.id) !== undefined}<div class="caption">loaded {fmtNum(loadedQty(x.l.id) ?? 0)}</div>{/if}{/snippet}
{#snippet actCell(x: LRow)}{#if !linesRO}<div class="row" style="flex-wrap:nowrap;gap:0">
  {#if x.i === x.n - 1 && !(editing && loadedTrucks.has(x.no))}<button class="btn btn-ghost btn-sm" title="Add another brand to truck {x.no}" aria-label="Add brand to truck {x.no}" onclick={() => addLine(x.no)}><Layers size={16} /></button>{/if}
  {#if !lockedLine(x.l)}<button class="btn btn-ghost btn-sm" title="Remove line" aria-label="Remove line" onclick={() => remove(x.l.id)}><Trash size={16} /></button>{/if}</div>{/if}{/snippet}
{#snippet leftCell(x: VRow)}<span class:neg={x.planned && x.remaining < 0}>{x.planned ? fmtNum(x.remaining) : '-'}</span>{/snippet}

<div class="pof">
  <header class="top">
    <div class="tt"><h2 id="pof-h">{editing ? (mode === 'details' ? 'Edit order details' : mode === 'lines' ? 'Edit trucks and goods' : 'Update purchase order') : 'Create purchase order'}</h2>
      {#if editing && detail}<span class="mono ref">{detail.po.ref}</span><Badge tone="accent">saves as {revTag(nextRev)}</Badge>{:else if !editing && approvals}<span class="caption">It waits for a director before it goes to the supplier.</span>{/if}</div>
    <div class="row">
      <button type="button" class="btn btn-ghost cancel" onclick={onclose}>Cancel</button>
      {#if canEdit && form && !editing && company.active === GROUP}
        <!-- V3-49 (UI-A13): the company is chosen once, under Ordering company -->
        <button class="btn btn-primary" disabled title="Choose the ordering company first">Create purchase order</button>
      {:else if canEdit && form && !(editing && detail && !detail.actions.update)}
        <RecordFor entityId={entityId || undefined} what="a purchase order" cue={false}>
          {#if editing}<button class="btn btn-primary" onclick={askReason} disabled={busy}>Save update</button>
          {:else}<button class="btn btn-primary" onclick={create} disabled={busy || !entityId || !form.supplierId}>{busy ? 'Creating' : 'Create purchase order'}</button>{/if}
        </RecordFor>
      {/if}
      <button type="button" class="btn btn-ghost btn-sm x" aria-label="Close" onclick={onclose}><X size={18} aria-hidden="true" /></button>
    </div>
  </header>

  {#if loadError}
    <ErrorState error={loadError} onretry={() => { loadError = null; load(); }} />
  {:else if (editing && detail === undefined) || !form}
    {#if editing && detail === null}<p class="pad">Purchase order not found.</p>{:else}<div class="pad stack"><div class="skeleton" style="height:160px"></div></div>{/if}
  {:else if editing && detail && !detail.actions.update}
    <div class="pad"><div class="card flag-warning note" role="alert"><Lock size={16} /> {detail.actions.updateBlocked ?? 'You can view this purchase order but not change it.'}</div></div>
  {:else}
    {#if !canEdit}<p class="error pad" role="alert">Only planners and directors {editing ? 'update' : 'create'} purchase orders.</p>{/if}
    {#if queued}<div class="flag-info note small pad">{queued} more prefilled order{queued === 1 ? '' : 's'} after this one.</div>{/if}

    <div class="cols">
      <aside class="details" aria-label="Order details" class:ro={detailsRO}>
        <h3>Order details{#if detailsRO}<Lock size={13} aria-hidden="true" />{/if}</h3>
        <div class="field"><span>Ordering company</span>{#if co}<div class="co"><CompanyMark entityId={entityId} size={24} /><strong>{co.name}</strong></div>{:else}<RecordFor what="a purchase order"><span></span></RecordFor>{/if}</div>
        <label class="field"><span>Supplier</span>
          {#if editing}<div class="val">{supplier?.code} · {supplier?.city}, {supplier?.country}</div>
          {:else}<select class="select" bind:value={form.supplierId} onchange={changeSupplier}>{#if !choices.length}<option value="" disabled>No supplier on your profile for this company</option>{/if}{#each supplierChoices() as s (s.id)}<option value={s.id} disabled={!allowedSup(s.id)}>{supplierName(s.id)}{allowedSup(s.id) ? '' : ' (not on your profile)'}</option>{/each}</select>{/if}</label>
        <label class="field"><span>Order name</span>{#if detailsRO}<div class="val">{form.title}</div>{:else}<input class="input" bind:value={form.title} placeholder="e.g. October '26 Order" aria-invalid={tried && !form.title.trim()} />{/if}</label>
        <div class="two">
          <label class="field"><span>Order date</span>{#if editing}<div class="val">{fmtDate(form.date)}</div>{:else}<input class="input" type="date" bind:value={form.date} />{/if}</label>
          <label class="field"><span>Needed by</span>{#if detailsRO}<div class="val">{fmtDate(form.requiredBy)}</div>{:else}<input class="input" type="date" bind:value={form.requiredBy} />{/if}</label>
        </div>
        <label class="field"><span>Currency</span>{#if detailsRO}<div class="val">{form.currency}</div>{:else}<select class="select" bind:value={form.currency}><option>USD</option><option>KES</option></select>{/if}</label>
        <label class="field"><span>Note to the supplier</span>{#if detailsRO}<div class="val">{form.instruction}</div>{:else}<textarea class="textarea" rows="3" bind:value={form.instruction}></textarea>{/if}</label>
        {#if !editing && !choices.length}<p class="error small">None of your buyer-supplier pairs is for this company.</p>{/if}
        <dl class="sum">
          <div><dt>Trucks</dt><dd>{trucks.length}</dd></div>
          <div><dt>Cases</dt><dd>{fmtNum(totalQty)}</dd></div>
          {#if minCases || maxCases}<div><dt>Per truck</dt><dd>{minCases && maxCases ? `${fmtNum(minCases)} to ${fmtNum(maxCases)}` : minCases ? `at least ${fmtNum(minCases)}` : `at most ${fmtNum(maxCases)}`}</dd></div>{/if}
          {#if money}<div><dt>Amount</dt><dd>{fmtNum(totalAmt, 2)} {form.currency}</dd></div>{/if}
          {#if editing}<div><dt>Changed lines</dt><dd>{changes.length}</dd></div>{/if}
        </dl>
      </aside>

      <section class="lines-col" aria-label="Trucks and goods">
        <div class="lh"><h3>Trucks and goods{#if linesRO}<Lock size={13} aria-hidden="true" />{/if}</h3>
          {#if !linesRO}<button class="btn btn-secondary btn-sm" onclick={addTruck} disabled={!form.supplierId}><Plus size={16} />Add truck</button>{/if}</div>
        {#if editing && loadedTrucks.size && !linesRO}<p class="caption"><Lock size={12} /> Truck {[...loadedTrucks].sort().join(', ')} already loaded: kept at what was loaded.</p>{/if}
        <!-- V3-49 (UI-A10): no empty table wider than a phone; the lines scroll sideways inside their own box -->
        <div class="lines">
          {#if lineRows.length}
          <DataTable plain label="Trucks and goods" noun="lines" rows={lineRows} columns={lineCols} rowKey={(x) => x.l.id} rowClass={lineClass} totalLabel="" />
          {:else}<div class="empty-lines">No trucks yet. {#if !linesRO}<button class="btn btn-secondary btn-sm" onclick={addTruck} disabled={!form?.supplierId}><Plus size={16} />Add the first truck</button>{/if}</div>{/if}
        </div>

        {#if editing && vsPlan.length}
          <h3 class="vs">Against the period plan</h3>
          <DataTable plain label="Against the period plan" noun="products" rows={vsPlan} columns={vsCols} rowKey={(x) => x.productId} />
        {/if}
      </section>
    </div>

    <dialog class="sheet" bind:this={dialog} aria-labelledby="upd-title">
      <div class="body stack">
        <h3 id="upd-title">Save as <span class="mono">{baseRef}-{revTag(nextRev)}</span></h3>
        <p class="muted small">The current version stays in the history; the supplier gets the revised letter when you send it.</p>
        <div class="card flag-info changes">
          <strong>{changes.length} line change{changes.length === 1 ? '' : 's'}{headerChanged ? ' + order details' : ''}</strong>
          <ul class="small">{#each changes as c}<li><Badge tone={c.kind === 'added' ? 'success' : c.kind === 'removed' ? 'danger' : 'info'}>{c.kind}</Badge> {lineChangeText(c, pname)}</li>{/each}</ul>
        </div>
        <label class="field"><span>Reason for the update</span><textarea class="textarea" bind:value={reason} placeholder="e.g. Supplier short on Tusker cans, truck 4 reduced" aria-invalid={!!error && !reason.trim()}></textarea></label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick={() => dialog?.close()}>Cancel</button><button class="btn btn-primary" onclick={update} disabled={busy || !reason.trim()}>{busy ? 'Saving' : `Save as ${revTag(nextRev)}`}</button></div>
      </div>
    </dialog>
  {/if}
</div>

<style>
  .pof { display: flex; flex-direction: column; min-height: 0; height: 100%; }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-4) var(--space-5); border-bottom: 1px solid var(--border); background: var(--surface-raised); position: sticky; top: 0; z-index: 2; }
  .tt { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2) var(--space-3); } .tt h2 { margin: 0; font-size: 20px; } .tt .ref { font-size: 13px; color: var(--text-muted); }
  .top .row { gap: var(--space-2); } .x { width: 36px; padding: 0; justify-content: center; }
  .pad { padding: var(--space-4) var(--space-5) 0; margin: 0; }
  .note { padding: var(--space-3) var(--space-4); display: flex; gap: var(--space-2); align-items: center; border-radius: var(--radius-md); }
  /* 3 | 9 */
  .cols { display: grid; grid-template-columns: minmax(260px, 3fr) minmax(0, 9fr); gap: 0; flex: 1; min-height: 0; }
  .details { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-5); border-right: 1px solid var(--border); background: var(--surface-sunken); min-width: 0; overflow: auto; }
  .details h3, .lh h3, .vs { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 15px; }
  .details .field > span { font-size: 12.5px; } .val { min-height: 24px; font-weight: 600; overflow-wrap: anywhere; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
  .co { display: flex; gap: var(--space-2); align-items: center; font-size: 14px; }
  .sum { margin: var(--space-2) 0 0; padding-top: var(--space-3); border-top: 1px solid var(--border); display: grid; gap: 6px; }
  .sum div { display: flex; justify-content: space-between; } .sum dt { color: var(--text-muted); font-size: 13px; } .sum dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
  .lines-col { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-5); min-width: 0; overflow: auto; }
  .lh { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); } .vs { margin-top: var(--space-4); }
  .neg, .over { color: var(--danger); font-weight: 600; }
  .lines :global(.select) { min-width: 120px; } .lines :global(td.c-prod .pp) { min-width: 210px; } .lines :global(td.c-route .select) { min-width: 165px; }
  .lines :global(td) { padding-left: var(--space-2); padding-right: var(--space-2); } .lines :global(.qty) { width: 90px; }
  .lines :global(tr.first:not(:first-child) td) { border-top: 2px solid var(--border); }
  .lines :global(tr.changed td) { background: var(--warning-subtle); }
  .changes { padding: var(--space-3) var(--space-4); } .changes ul { margin: var(--space-2) 0 0; padding-left: var(--space-4); display: flex; flex-direction: column; gap: var(--space-1); }
  .error { color: var(--danger); }
  .lines { max-width: 100%; overflow-x: auto; }
  .empty-lines { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--space-2); padding: var(--space-6, 32px) var(--space-3); border: 1px dashed var(--border); border-radius: var(--radius-md); color: var(--text-muted); text-align: center; }
  @media (max-width: 700px) { .top { padding: var(--space-3) var(--space-4); } .top .row { flex: 1; justify-content: flex-end; } .cancel { display: none; } }
  @media (max-width: 900px) { .cols { grid-template-columns: minmax(0, 1fr); } .details { border-right: 0; border-bottom: 1px solid var(--border); } }
</style>
