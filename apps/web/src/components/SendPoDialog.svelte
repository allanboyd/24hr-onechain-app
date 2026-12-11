<script lang="ts">
  // V3-51 + V3-52 (MD-2): send a PO to several addresses. To starts with the supplier's main address and CC with every
  // other one (poRecipients); each can be removed and added back, more can be added for this send only. Same checks as
  // the API (recipientsErrors); the history line names To and CC.
  import { lookup, type PurchaseOrder } from '@btw/api';
  import { poRecipients, recipientsErrors, supplierEmails } from '@btw/api/static-data';
  import { say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Send from '@lucide/svelte/icons/send';
  import EmailChips from './EmailChips.svelte';
  import { poServer } from '../lib/admin';
  import { attempt } from '../lib/load.svelte';

  let dlg = $state<HTMLDialogElement>();
  let po = $state<PurchaseOrder | null>(null);
  let to = $state<string[]>([]), cc = $state<string[]>([]), withCc = $state(false);
  let busy = $state(false), err = $state('');
  let done: ((sent: boolean) => void) | null = null;
  const sup = $derived(po ? lookup.supplier(po.supplierId) : undefined);
  const known = $derived(sup ? supplierEmails(sup) : []);
  const has = (list: string[], x: string) => list.some((y) => y.toLowerCase() === x.toLowerCase());
  const removed = $derived(known.filter((x) => !has(to, x) && !(withCc && has(cc, x))));
  /** back where it was: the main address to To, the others to CC */
  function addBack(x: string) { if (x === known[0]) to = [...to, x]; else { if (!withCc) { cc = []; withCc = true; } cc = [...cc, x]; } }
  const count = $derived(to.length + (withCc ? cc.length : 0));
  const errors = $derived(recipientsErrors(to, withCc ? cc : []));

  /** Resolves true when sent. */
  export function open(p: PurchaseOrder): Promise<boolean> {
    po = p; const s = lookup.supplier(p.supplierId); const r = poRecipients(s ?? {}); to = r.to; cc = r.cc; withCc = cc.length > 0; err = '';
    dlg?.showModal();
    return new Promise((res) => { done = res; });
  }
  function finish(sent: boolean) { dlg?.close(); done?.(sent); done = null; }
  async function send(e: Event) {
    e.preventDefault();
    if (errors.length || !po) return;
    busy = true;
    const input = { to: $state.snapshot(to), cc: withCc ? $state.snapshot(cc) : [] };
    err = await attempt(() => poServer.send(po!.id, input));
    busy = false;
    if (err) return;
    const copy = input.cc.length ? `, CC ${input.cc.join(', ')}` : '';
    say(poServer.available ? `${po.ref} emailed to ${input.to.join(', ')}${copy}` : `${po.ref} recorded as sent to ${input.to.join(', ')}${copy}`);
    finish(true);
  }
</script>

<dialog class="sheet spd" bind:this={dlg} onclose={() => { done?.(false); done = null; }} aria-labelledby="spd-title">
  <form class="body stack" onsubmit={send} novalidate>
    <h3 id="spd-title">{poServer.available ? 'Email' : 'Send'} {po?.ref ?? ''} to {sup?.code ?? 'the supplier'}</h3>
    <EmailChips id="spd-to" label="To" bind:list={to} />
    {#if removed.length}<div class="back caption">Add back: {#each removed as x (x)}<button type="button" class="btn btn-ghost btn-sm" onclick={() => addBack(x)}><Plus size={14} />{x}</button>{/each}</div>{/if}
    {#if !known.length}<p class="caption">No address saved for {sup?.code ?? 'this supplier'}</p>{/if}
    {#if withCc}<EmailChips id="spd-cc" label="CC" bind:list={cc} />{:else}<div><button type="button" class="btn btn-ghost btn-sm" onclick={() => (withCc = true)}><Plus size={14} />Add CC</button></div>{/if}
    {#if errors.length}<ul class="errs" role="alert">{#each errors as x}<li>{x}</li>{/each}</ul>{/if}
    {#if err}<p class="errs" role="alert">{err}</p>{/if}
    <div class="row end"><button type="button" class="btn btn-ghost" onclick={() => finish(false)}>Cancel</button><button class="btn btn-primary" disabled={busy || errors.length > 0}><Send size={16} />{poServer.available ? `Email to ${count} address${count === 1 ? '' : 'es'}` : 'Mark as sent'}</button></div>
  </form>
</dialog>

<style>
  dialog.spd { width: min(620px, calc(100vw - 32px)); }
  .end { justify-content: flex-end; }
  .back { display: flex; flex-wrap: wrap; gap: var(--space-1); align-items: center; }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); }
  p.errs { padding-left: var(--space-3); }
</style>
