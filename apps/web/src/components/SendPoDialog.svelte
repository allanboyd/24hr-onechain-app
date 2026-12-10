<script lang="ts">
  // V3-51: send a PO to several addresses. To starts with every address of the supplier (each can be removed and added
  // back), more can be added for this send only, and a copy (CC) is optional. Same checks as the API (recipientsErrors).
  import { lookup, type PurchaseOrder } from '@btw/api';
  import { recipientsErrors, supplierEmails } from '@btw/api/static-data';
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
  const removed = $derived(known.filter((x) => !to.some((y) => y.toLowerCase() === x.toLowerCase())));
  const errors = $derived(recipientsErrors(to, withCc ? cc : []));

  /** Resolves true when sent. */
  export function open(p: PurchaseOrder): Promise<boolean> {
    po = p; const s = lookup.supplier(p.supplierId); to = s ? supplierEmails(s) : []; cc = []; withCc = false; err = '';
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
    say(poServer.available ? `${po.ref} emailed to ${input.to.join(', ')}` : `${po.ref} recorded as sent to ${input.to.join(', ')}`);
    finish(true);
  }
</script>

<dialog class="sheet spd" bind:this={dlg} onclose={() => { done?.(false); done = null; }} aria-labelledby="spd-title">
  <form class="body stack" onsubmit={send} novalidate>
    <div>
      <h3 id="spd-title">{poServer.available ? 'Email' : 'Send'} {po?.ref ?? ''} to {sup?.code ?? 'the supplier'}</h3>
      <p class="caption">{poServer.available ? 'One email with the PO letter attached goes to every address below.' : 'Demo: the addresses are checked and recorded, no email leaves the browser.'}</p>
    </div>
    <EmailChips id="spd-to" label="To" bind:list={to} />
    {#if removed.length}<div class="back caption">Add back: {#each removed as x (x)}<button type="button" class="btn btn-ghost btn-sm" onclick={() => (to = [...to, x])}><Plus size={14} />{x}</button>{/each}</div>{/if}
    {#if !known.length}<p class="caption">{sup?.code ?? 'This supplier'} has no address saved yet. Add one here, and in Master data, Suppliers for next time.</p>{/if}
    {#if withCc}<EmailChips id="spd-cc" label="Copy to (CC)" bind:list={cc} />{:else}<div><button type="button" class="btn btn-ghost btn-sm" onclick={() => (withCc = true)}><Plus size={14} />Add a copy (CC)</button></div>{/if}
    {#if errors.length}<ul class="errs" role="alert">{#each errors as x}<li>{x}</li>{/each}</ul>{/if}
    {#if err}<p class="errs" role="alert">{err}</p>{/if}
    <div class="row end"><button type="button" class="btn btn-ghost" onclick={() => finish(false)}>Cancel</button><button class="btn btn-primary" disabled={busy || errors.length > 0}><Send size={16} />{poServer.available ? `Email to ${to.length} address${to.length === 1 ? '' : 'es'}` : 'Mark as sent'}</button></div>
  </form>
</dialog>

<style>
  dialog.spd { width: min(620px, calc(100vw - 32px)); }
  .end { justify-content: flex-end; }
  .back { display: flex; flex-wrap: wrap; gap: var(--space-1); align-items: center; }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); }
  p.errs { padding-left: var(--space-3); }
</style>
