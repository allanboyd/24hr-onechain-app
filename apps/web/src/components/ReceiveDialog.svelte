<script lang="ts">
  // V3-46 (RC-1): receive goods on a computer, the same steps, API call and rules as the phone (apps/field ReceiveSheet):
  // everything OK, or something short or damaged (received, damaged, the reason and what happened per line, photos), then
  // the name and a signature (on a computer the typed name may stand for it), confirm. Only good cases go into stock.
  // Lazy chunk: opened from the shipment page and the warehouse Home.
  import { finance, lookup, reexports, shipments, type Leg, type TransferView, type User } from '@btw/api';
  import { can } from '../lib/features';
  import { ACK_REASONS } from '@btw/api/money';
  import { ackProblems, goodCases } from '@btw/api/rules';
  import { isTransfer } from '@btw/api/transfers';
  import { fmtNum, SignaturePad } from '@btw/ui';
  import { tick, untrack } from 'svelte';
  import FileDrop from './FileDrop.svelte';
  import { uploadPhoto } from '../lib/upload';
  import { describe } from '../lib/errors';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  let { leg, user, shipmentRef, fromWarehouseId = null, isFinal, ondone, onclose }: { leg: Leg; user: User; shipmentRef: string; /** V3-84: the warehouse the goods left (a transfer); null for a truck from the supplier */ fromWarehouseId?: string | null; /** the shipment ends at this warehouse */ isFinal: boolean; ondone: (good: number) => void; onclose: () => void } = $props();

  type Line = { productId: string; expected: number; received: number; damaged: number; remarks: string; reason?: string };
  let dlg = $state<HTMLDialogElement>();
  let step = $state<'check' | 'adjust' | 'sign' | 'price'>('check');
  let lines = $state<Line[]>(untrack(() => leg.lines.map((l) => ({ productId: l.productId, expected: l.loadedQty, received: l.loadedQty, damaged: 0, remarks: '' }))));
  let photos = $state<{ id: string; name: string }[]>([]);
  let name = $state(untrack(() => user.name));
  let signature = $state('');
  let error = $state(''); let busy = $state(false); let upBusy = $state(false);
  $effect(() => { dlg?.showModal(); });
  // V3-67: goods are received once the trip costs are entered; people who record costs enter them from here
  let costs = $state<{ shipmentId: string; entered: boolean } | null>(null);
  const checkCosts = () => finance.costsEntered(leg.id).then((x) => (costs = x)).catch(() => (costs = null)); // the server still checks
  $effect(() => { untrack(checkCosts); });
  const blocked = $derived(costs?.entered === false);
  const mayEnter = $derived(can(user, 'truck-expenses'));
  let sheet = $state<{ openSheet: (shipmentId?: string) => void }>();
  let sheetMod = $state<typeof import('./costs/CostSheet.svelte') | null>(null), sheetTrips = $state<Awaited<ReturnType<typeof finance.trips>> | null>(null);
  // V3-70: or mark the truck "No extra costs" (it counts as trip costs entered)
  async function noExtra() {
    error = '';
    try { await finance.setNoExtraCosts(costs!.shipmentId, true); await checkCosts(); }
    catch (err) { error = describe(err).message; }
  }
  async function enterCosts() {
    error = '';
    try { [sheetMod, sheetTrips] = await Promise.all([import('./costs/CostSheet.svelte'), finance.trips()]); await tick(); sheet?.openSheet(costs!.shipmentId); }
    catch (err) { error = describe(err).message; }
  }

  let priceMod = $state<typeof import('./transfers/TransferPrices.svelte') | null>(null), priceView = $state<TransferView | null>(null);
  const finish = () => { ondone(good); dlg?.close(); };
  const truck = $derived(lookup.truck(leg.truckId));
  const place = $derived(lookup.checkpoint(leg.toId)?.name?.split(' (')[0] ?? '');
  const expected = $derived(lines.reduce((a, l) => a + l.expected, 0));
  const good = $derived(goodCases(lines));
  const off = (l: Line) => l.received !== l.expected || l.damaged > 0;
  const issue = $derived(lines.some(off));
  // V3-78: loaded = good + damaged + short, each shown
  const damagedN = $derived(lines.reduce((a, l) => a + (+l.damaged || 0), 0));
  const splitText = $derived([`${fmtNum(damagedN)} damaged`, `${fmtNum(Math.max(0, expected - good - damagedN))} short`].join(' · '));
  const lineProblems = $derived(ackProblems(lines));
  const prod = (id: string) => { const p = lookup.product(id); return p ? `${p.brand} ${p.pack}` : id; };

  function allOk() { lines.forEach((l) => { l.received = l.expected; l.damaged = 0; l.remarks = ''; l.reason = undefined; }); error = ''; step = 'sign'; }
  async function addPhotos(e: Event) {
    const list = [...((e.currentTarget as HTMLInputElement).files ?? [])]; upBusy = true; error = '';
    for (const f of list) { try { const up = await uploadPhoto(f); photos = [...photos, { id: up.id, name: f.name }]; } catch (err) { error = `${f.name}: ${describe(err).message}`; } }
    upBusy = false;
  }
  async function confirm(e: Event) {
    e.preventDefault(); error = '';
    const p = ackProblems(lines, name); if (p.length) { error = p[0]; return; }
    busy = true;
    const out = $state.snapshot(lines).map((l) => (off(l) ? l : { ...l, reason: undefined, remarks: '' }));
    try {
      await shipments.acknowledge(leg.id, { receiverName: name.trim(), lines: out, ...(signature ? { signature } : {}), photos: photos.map((x) => x.id) });
      // V3-75 (TP-2): goods from another warehouse: the person who sets prices here is asked for them now
      // V3-84: only a transfer has prices to set (a truck from the supplier has no transfer view on the server)
      const tv = costs?.shipmentId && isTransfer({ fromWarehouseId }) && can(user, 're-export') ? await reexports.transfer(costs.shipmentId).catch(() => null) : null;
      // V3-85: asked only while some products are not priced yet (they can be priced on the way)
      if (tv?.canSetPrice && tv.lines.some((l) => !l.setHere)) { [priceMod, priceView] = [await import('./transfers/TransferPrices.svelte'), tv]; step = 'price'; return; }
      ondone(good); dlg?.close();
    } catch (err) { error = describe(err).message; } finally { busy = false; }
  }
</script>

<dialog class="sheet rcv" bind:this={dlg} aria-labelledby="rcv-t" onclose={onclose}>
  <form class="body stack" onsubmit={confirm}>
    <div>
      <h3 id="rcv-t">{step === 'price' ? `Set prices at ${lookup.warehouse(priceView?.toWarehouseId ?? '')?.name ?? place}` : step === 'sign' ? 'Confirm and sign' : `Receive ${truck?.reg ?? 'the truck'}`}</h3>
      <div class="caption">{shipmentRef} · {fmtNum(expected)} cases expected at {place}</div>
    </div>

    {#if step === 'check'}
      {#if blocked}
        <div class="gate" role="alert"><TriangleAlert size={18} aria-hidden="true" /><div><strong>Trip costs are not entered yet.</strong> {mayEnter ? 'Enter them before the goods are received.' : 'Ask the truck follow-up officer to enter them.'}</div></div>
      {:else}<p class="small">Count the cases, then say how they arrived.</p>{/if}
      <ul class="cargo">{#each lines as l (l.productId)}<li><span>{prod(l.productId)}</span><strong>{fmtNum(l.expected)}</strong></li>{/each}</ul>
      <div class="row end">
        {#if blocked && mayEnter}<button type="button" class="btn btn-secondary" onclick={noExtra}>No extra costs</button><button type="button" class="btn btn-primary" onclick={enterCosts}>Enter trip costs</button>{/if}
        <button type="button" class="btn btn-secondary" disabled={blocked} onclick={() => { error = ''; step = 'adjust'; }}>Something is short or damaged</button>
        <button type="button" class="btn {blocked ? 'btn-secondary' : 'btn-primary'}" disabled={blocked} onclick={allOk}><CircleCheck size={18} aria-hidden="true" />Everything arrived OK</button>
      </div>
    {:else if step === 'adjust'}
      <p class="small">For each brand: cases received and cases damaged. A line that is short or damaged needs the reason and what happened.</p>
      {#each lines as l, i (l.productId)}
        <section class="adj" class:off={off(l)}>
          <div class="row between"><strong>{prod(l.productId)}</strong><span class="caption">expected {fmtNum(l.expected)}</span></div>
          <div class="grid2">
            <label class="field"><span>Received</span><input class="input num" type="number" min="0" step="1" bind:value={lines[i].received} /></label>
            <label class="field"><span>Damaged</span><input class="input num" type="number" min="0" max={l.received} step="1" bind:value={lines[i].damaged} /></label>
          </div>
          {#if off(l)}
            <div class="grid2">
              <label class="field"><span>Why?</span><select class="select" bind:value={lines[i].reason} aria-invalid={!l.reason}><option value={undefined}>Pick the reason</option>{#each ACK_REASONS as r (r)}<option value={r}>{r}</option>{/each}</select></label>
              <label class="field"><span>What happened?</span><input class="input" bind:value={lines[i].remarks} placeholder="e.g. 6 crates crushed" aria-invalid={!l.remarks.trim()} /></label>
            </div>
          {/if}
        </section>
      {/each}
      <div class="field"><span class="label">Photos of the damage</span><FileDrop multiple label="Add photos" hint="Photos" accept="image/*" names={photos.map((x) => x.name)} busy={upBusy} onchange={addPhotos} onremove={(k) => (photos = photos.filter((_, j) => j !== k))} /></div>
      <div class="row end">
        <button type="button" class="btn btn-ghost" onclick={() => (step = 'check')}>Back</button>
        <button type="button" class="btn btn-primary" disabled={lineProblems.length > 0} onclick={() => (step = 'sign')}>{lineProblems[0] ?? 'Next'}</button>
      </div>
    {:else if step === 'price'}
      <div class="summary"><CircleCheck size={18} aria-hidden="true" /><div><strong>{fmtNum(good)} cases received</strong></div></div>
      {#if priceMod && priceView}<priceMod.default view={priceView} onsaved={finish} oncancel={finish} />{/if}
    {:else}
      <div class="summary" class:issue>
        {#if issue}<TriangleAlert size={18} aria-hidden="true" />{:else}<CircleCheck size={18} aria-hidden="true" />{/if}
        <div>
          <strong>{fmtNum(good)} cases in good condition</strong>
          <div class="small">{issue ? splitText : 'Matches what was loaded'}</div>
          <div class="small">{isFinal ? 'Goes into stock now' : 'Goes into stock here, sent on later as a new shipment'}</div>
        </div>
      </div>
      {#if !issue}<div class="field"><span class="label">Photo (optional)</span><FileDrop compact label="Add photo" hint="Photos" accept="image/*" names={photos.map((x) => x.name)} busy={upBusy} onchange={addPhotos} onremove={(k) => (photos = photos.filter((_, j) => j !== k))} /></div>{/if}
      <label class="field"><span>Your name</span><input class="input" bind:value={name} autocomplete="name" /></label>
      <div class="field"><span class="label">Signature</span><SignaturePad bind:value={signature} height={140} /></div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="row end">
        <button type="button" class="btn btn-ghost" onclick={() => (step = issue ? 'adjust' : 'check')}>Back</button>
        <button class="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Confirm receipt'}</button>
      </div>
    {/if}
    {#if error && step !== 'sign'}<p class="error" role="alert">{error}</p>{/if}
  </form>
</dialog>
{#if sheetMod}<sheetMod.default bind:this={sheet} trips={sheetTrips} onsaved={checkCosts} />{/if}

<style>
  .rcv { width: min(640px, 96vw); }
  .rcv:has(:global(.tp)) { width: min(760px, 96vw); }
  .cargo { list-style: none; margin: 0; padding: 0; }
  .cargo li { display: flex; justify-content: space-between; padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
  .cargo strong { font-variant-numeric: tabular-nums; }
  .end { justify-content: flex-end; gap: var(--space-2); flex-wrap: wrap; }
  .between { justify-content: space-between; align-items: baseline; }
  .adj { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-lg); border: 1px solid var(--border); }
  .adj.off { border-color: var(--warning-solid); background: var(--warning-subtle); }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
  .summary { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-3); border-radius: var(--radius-lg); background: var(--success-subtle); }
  .summary :global(svg) { color: var(--success); flex: none; margin-top: 3px; }
  .summary strong { font: 800 18px var(--ff-display); }
  .summary.issue { background: var(--warning-subtle); }
  .summary.issue :global(svg) { color: var(--warning); }
  .gate { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-3); border-radius: var(--radius-lg); background: var(--danger-subtle); }
  .gate :global(svg) { color: var(--danger); flex: none; margin-top: 2px; }
</style>
