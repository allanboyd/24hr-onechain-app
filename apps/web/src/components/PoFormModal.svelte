<script lang="ts">
  // V3-41: the purchase order form in a large modal. Esc or Close asks nothing and closes; the form saves itself.
  import type { User } from '@btw/api';
  import PoForm from './PoForm.svelte';
  let { open = $bindable(false), poId, mode = 'all', user, onclosed }: { open?: boolean; poId?: string; mode?: 'all' | 'details' | 'lines'; user: User; onclosed?: () => void } = $props();
  let dlg = $state<HTMLDialogElement>();
  $effect(() => { if (!dlg) return; if (open && !dlg.open) { dlg.showModal(); (document.activeElement as HTMLElement | null)?.blur(); /* V3-49 (UI-A13): no focus ring on Cancel when it opens */ } else if (!open && dlg.open) dlg.close(); });
  function close() { open = false; onclosed?.(); }
</script>

<dialog class="pofm" bind:this={dlg} aria-labelledby="pof-h" onclose={() => { if (open) close(); }}>
  {#if open}<PoForm {poId} {mode} {user} onclose={close} />{/if}
</dialog>

<style>
  .pofm { width: min(1440px, calc(100vw - 32px)); height: min(900px, calc(100vh - 32px)); max-width: none; max-height: none; padding: 0; border: 0; border-radius: var(--radius-xl); background: var(--surface-raised); color: var(--text); box-shadow: var(--elevation-3); overflow: hidden; }
  .pofm::backdrop { background: rgb(4 21 43 / .5); }
  @media (max-width: 700px) { .pofm { width: 100vw; height: 100dvh; border-radius: 0; } }
</style>
