<script lang="ts">
  // The modal behind lib/ask: title, message, Cancel and the action. Esc or a click outside cancels; Enter confirms.
  import { asking, answer } from '../lib/ask.svelte';
  import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import X from '@lucide/svelte/icons/x';
  const tone = $derived(asking.opts.tone ?? (asking.opts.danger ? 'danger' : 'question'));
  let dlg = $state<HTMLDialogElement>();
  let okBtn = $state<HTMLButtonElement>();
  $effect(() => { if (!dlg) return; if (asking.open && !dlg.open) { dlg.showModal(); queueMicrotask(() => okBtn?.focus()); } else if (!asking.open && dlg.open) dlg.close(); });
</script>

<dialog class="sheet ask" bind:this={dlg} aria-labelledby="ask-h" aria-describedby="ask-m" onclose={() => asking.open && answer(false)} onclick={(e) => { if (e.target === dlg) answer(false); }}>
  <form class="body" method="dialog" onsubmit={(e) => { e.preventDefault(); answer(true); }}>
    <button type="button" class="btn btn-ghost btn-sm x" aria-label="Close" onclick={() => answer(false)}><X size={18} aria-hidden="true" /></button>
    <div class="hd"><span class="ic {tone}">{#if tone === 'danger'}<TriangleAlert size={20} aria-hidden="true" />{:else if tone === 'error'}<CircleAlert size={20} aria-hidden="true" />{:else if tone === 'success'}<CircleCheck size={20} aria-hidden="true" />{:else}<CircleQuestionMark size={20} aria-hidden="true" />{/if}</span>
      <div><h3 id="ask-h">{asking.opts.title ?? 'Are you sure?'}</h3>{#if asking.opts.message}<p id="ask-m">{asking.opts.message}</p>{/if}
        {#if asking.opts.items?.length}<ul>{#each asking.opts.items as it}<li>{it}</li>{/each}</ul>{/if}</div></div>
    <div class="ft">{#if asking.opts.cancel !== false}<button type="button" class="btn btn-ghost" onclick={() => answer(false)}>{asking.opts.cancel ?? 'Cancel'}</button>{/if}
      <button bind:this={okBtn} class="btn {tone === 'danger' ? 'btn-danger' : 'btn-primary'}">{asking.opts.ok ?? 'Yes'}</button></div>
  </form>
</dialog>

<style>
  dialog.ask { width: min(440px, calc(100vw - 32px)); }
  .hd { display: flex; gap: var(--space-3); align-items: flex-start; }
  .ic { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-full); background: var(--info-subtle); color: var(--info); }
  .ic.danger, .ic.error { background: var(--danger-subtle); color: var(--danger); }
  .ic.success { background: var(--success-subtle); color: var(--success); }
  form { position: relative; } .x { position: absolute; top: 10px; right: 10px; width: 32px; padding: 0; justify-content: center; }
  .hd > div { padding-right: 28px; }
  ul { margin: var(--space-2) 0 0; padding-left: var(--space-5); color: var(--text); line-height: 1.5; }
  h3 { margin: 0; font-size: 17px; } p { margin: 4px 0 0; color: var(--text-muted); line-height: 1.45; overflow-wrap: anywhere; }
  .ft { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-5); }
</style>
