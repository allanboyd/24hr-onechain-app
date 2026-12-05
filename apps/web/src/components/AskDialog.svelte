<script lang="ts">
  // The modal behind lib/ask: title, message, Cancel and the action. Esc or a click outside cancels; Enter confirms.
  import { asking, answer } from '../lib/ask.svelte';
  import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  let dlg = $state<HTMLDialogElement>();
  let okBtn = $state<HTMLButtonElement>();
  $effect(() => { if (!dlg) return; if (asking.open && !dlg.open) { dlg.showModal(); queueMicrotask(() => okBtn?.focus()); } else if (!asking.open && dlg.open) dlg.close(); });
</script>

<dialog class="sheet ask" bind:this={dlg} aria-labelledby="ask-h" aria-describedby="ask-m" onclose={() => asking.open && answer(false)} onclick={(e) => { if (e.target === dlg) answer(false); }}>
  <form class="body" method="dialog" onsubmit={(e) => { e.preventDefault(); answer(true); }}>
    <div class="hd"><span class="ic" class:danger={asking.opts.danger}>{#if asking.opts.danger}<TriangleAlert size={20} aria-hidden="true" />{:else}<CircleQuestionMark size={20} aria-hidden="true" />{/if}</span>
      <div><h3 id="ask-h">{asking.opts.title ?? 'Are you sure?'}</h3><p id="ask-m">{asking.opts.message}</p></div></div>
    <div class="ft"><button type="button" class="btn btn-ghost" onclick={() => answer(false)}>{asking.opts.cancel ?? 'Cancel'}</button>
      <button bind:this={okBtn} class="btn {asking.opts.danger ? 'btn-danger' : 'btn-primary'}">{asking.opts.ok ?? 'Yes'}</button></div>
  </form>
</dialog>

<style>
  dialog.ask { width: min(440px, calc(100vw - 32px)); }
  .hd { display: flex; gap: var(--space-3); align-items: flex-start; }
  .ic { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-full); background: var(--info-subtle); color: var(--info); }
  .ic.danger { background: var(--danger-subtle); color: var(--danger); }
  h3 { margin: 0; font-size: 17px; } p { margin: 4px 0 0; color: var(--text-muted); line-height: 1.45; overflow-wrap: anywhere; }
  .ft { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-5); }
</style>
