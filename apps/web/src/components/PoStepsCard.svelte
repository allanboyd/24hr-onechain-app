<script lang="ts">
  // V3-23 (WA-31): the steps of a purchase order. Sent, supplier confirmed (stock and prices), revised, pro-forma, paid,
  // loading. Says why trucks may not be loaded yet. Orders made before the steps do not show it.
  import { lookup, pos, type PoStepsView } from '@btw/api';
  import { fmtDate, say } from '@btw/ui';
  import { watch } from '../lib/load.svelte';
  import { uploadPhoto } from '../lib/upload';
  import { describe } from '../lib/errors';
  import Check from '@lucide/svelte/icons/check';
  import Lock from '@lucide/svelte/icons/lock';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import FileDrop from './FileDrop.svelte';
  // V3-61: `onpay` opens the payment form of the supplier money card (shown next to "not fully paid")
  let { poId, onpay }: { poId: string; onpay?: () => void } = $props();
  let v = $state<PoStepsView | null>(null);
  const w = watch(async () => { v = await pos.steps(poId); }, () => poId);
  /** Reads the steps again (after a payment). */
  export function refresh() { w.retry(); }
  const today = () => new Date().toISOString().slice(0, 10);
  let cDlg = $state<HTMLDialogElement>(), oDlg = $state<HTMLDialogElement>();
  let cf = $state({ date: '', changes: '' }), doc = $state<{ id: string; name: string; url: string } | null>(null), reason = $state(''), err = $state(''), busy = $state(false);
  function openConfirm() { cf = { date: v?.confirmed?.date ?? today(), changes: v?.confirmed?.changes ?? '' }; doc = null; err = ''; cDlg?.showModal(); }
  async function pick(e: Event) { const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (!f) return; busy = true; try { doc = await uploadPhoto(f); } catch (x) { err = (x as Error).message; } busy = false; }
  async function saveConfirm(e: Event) {
    e.preventDefault(); busy = true; err = '';
    try { v = await pos.confirmSupplier(poId, { date: cf.date, changes: cf.changes.trim() || null, documentFileId: doc?.id ?? null, documentName: doc?.name ?? null, documentUrl: doc?.url ?? null }); cDlg?.close(); say('Supplier confirmation recorded'); w.retry(); } catch (x) { err = describe(x).message; }
    busy = false;
  }
  async function saveEarly(e: Event) {
    e.preventDefault(); busy = true; err = '';
    try { v = await pos.allowEarly(poId, reason); oDlg?.close(); say('This order may be loaded before payment'); w.retry(); } catch (x) { err = describe(x).message; }
    busy = false;
  }
</script>

{#if v && (v.applies || v.expectedLoad)}
<section class="card steps no-print" aria-labelledby="ps-h">
  <header class="row between"><h3 id="ps-h" class="row"><ListChecks size={18} />Steps</h3>
    <div class="row">
      {#if v.canConfirm}<button class="btn btn-secondary btn-sm" onclick={openConfirm}>{v.confirmed ? 'Change confirmation' : 'Supplier confirmed'}</button>{/if}
      {#if v.canOverride}<button class="btn btn-ghost btn-sm" onclick={() => { reason = ''; err = ''; oDlg?.showModal(); }}>Allow loading early</button>{/if}
    </div></header>
  {#if v.applies}
    <ol>
      {#each v.steps as s, i (s.key)}<li class={s.state} aria-current={s.state === 'now' ? 'step' : undefined}><span class="dot" aria-hidden="true">{#if s.state === 'done'}<Check size={14} />{:else}{i + 1}{/if}</span><span><strong>{s.label}</strong>{#if s.detail}<span class="caption block">{s.detail}</span>{/if}</span></li>{/each}
    </ol>
    {#if v.cover}<p class="small">{v.cover}</p>{/if}
    {#if v.block}<div class="blk" role="status"><Lock size={16} aria-hidden="true" /><span class="grow">{v.block}.</span>{#if onpay && /not fully paid/.test(v.block)}<button class="btn btn-primary btn-sm" type="button" onclick={onpay}>Record payment</button>{/if}</div>{/if}
    {#if v.confirmed}<p class="small">Supplier confirmed on {fmtDate(v.confirmed.date)} (recorded by {lookup.user(v.confirmed.byUserId)?.name ?? '-'}).{#if v.confirmed.changes} Changed: {v.confirmed.changes}.{/if}{#if v.confirmed.document?.url} <a href={v.confirmed.document.url} target="_blank" rel="noopener">{v.confirmed.document.name}</a>{/if}</p>{/if}
    {#if v.override}<p class="small">Loading allowed before payment by {lookup.user(v.override.byUserId)?.name ?? '-'}: {v.override.reason}</p>{/if}
  {/if}
  {#if v.expectedLoad}<p class="small">Expected to load by {fmtDate(v.expectedLoad)}{#if v.expectedArrive}, and to arrive by {fmtDate(v.expectedArrive)}{/if}.</p>{/if}
</section>
{/if}

<dialog class="sheet" bind:this={cDlg} style="width:min(520px,calc(100vw - 32px))" aria-labelledby="pc-h">
  <form class="body stack" onsubmit={saveConfirm}>
    <h3 id="pc-h">Supplier confirmed</h3>
    <label class="field"><span>Day the supplier confirmed</span><input class="input" type="date" bind:value={cf.date} max={today()} required /></label>
    <label class="field"><span>What changed (if anything)</span><textarea class="input" rows="3" maxlength="500" bind:value={cf.changes}></textarea></label>
    <div class="field"><span class="label">The supplier's document</span><FileDrop compact label="The supplier's document" names={doc ? [doc.name] : []} {busy} onchange={pick} onremove={() => (doc = null)} /></div>
    {#if err}<div class="error" role="alert">{err}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => cDlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>Save</button></div>
  </form>
</dialog>
<dialog class="sheet" bind:this={oDlg} style="width:min(480px,calc(100vw - 32px))" aria-labelledby="po-h">
  <form class="body stack" onsubmit={saveEarly}>
    <h3 id="po-h">Allow loading before payment?</h3>
    <p class="caption">The trucks of this order may be loaded although the pro-forma is not fully paid.</p>
    <label class="field"><span>Reason</span><textarea class="input" rows="3" minlength="5" maxlength="300" required bind:value={reason}></textarea></label>
    {#if err}<div class="error" role="alert">{err}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => oDlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>Allow loading</button></div>
  </form>
</dialog>

<style>
  .steps { padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); margin-bottom: var(--space-4); }
  .steps p { margin: 0; }
  ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-5); }
  li { display: flex; align-items: flex-start; gap: var(--space-2); color: var(--text-muted); }
  .dot { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--border-strong, var(--border)); font-size: 12px; flex: none; }
  li.done, li.now { color: var(--text); }
  li.done .dot { background: var(--success); border-color: var(--success); color: var(--surface); }
  li.now .dot { border: 2px solid var(--accent); font-weight: 700; }
  .block { display: block; }
  .blk { display: flex; gap: var(--space-2); align-items: center; padding: var(--space-3); border-radius: var(--radius-md); background: color-mix(in srgb, var(--warning) 10%, var(--surface)); }
  .blk :global(svg) { color: var(--warning); flex: none; }
  .blk .grow { flex: 1; }
</style>
