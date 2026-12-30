<script lang="ts">
  // V3-95 (user, 30 Dec): the role reports' filter row looks like the other report tabs (dash/Filters.svelte): a card with
  // small labels and 32 px fields in one row, Clear at the end; on a phone one Filters button that opens a bottom sheet.
  import type { Snippet } from 'svelte';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import Sheet from '../../phone/Sheet.svelte';
  let { count = 0, caption = '', onclear, children }: {
    /** filters changed from the defaults (the number on the phone button) */ count?: number; /** the phone line next to the button */ caption?: string;
    /** shown when set: puts every filter back */ onclear?: () => void; children: Snippet;
  } = $props();
  const mq = matchMedia('(max-width: 600px)');
  let phone = $state(mq.matches), open = $state(false);
  $effect(() => { const on = () => (phone = mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); });
</script>

{#if phone}
  <div class="pbar">
    <button type="button" class="btn btn-secondary" aria-haspopup="dialog" onclick={() => (open = true)}><SlidersHorizontal size={18} aria-hidden="true" />Filters{#if count}<span class="cnt">{count}</span>{/if}</button>
    {#if caption}<span class="caption">{caption}</span>{/if}
  </div>
  <!-- the fields stay mounted while the sheet is closed: they set the starting period (ReportFilters) -->
  {#if !open}<div class="fbar" hidden>{@render children()}</div>{/if}
  <Sheet bind:open label="Filters">
    <div class="fbar sheet" role="group" aria-label="Report filters">
      {@render children()}
      {#if onclear}<button class="btn btn-ghost" type="button" onclick={onclear}>Clear</button>{/if}
    </div>
  </Sheet>
{:else}
  <div class="fbar card" role="group" aria-label="Report filters">
    {@render children()}
    {#if onclear}<button class="btn btn-ghost btn-sm" type="button" onclick={onclear}>Clear</button>{/if}
  </div>
{/if}

<style>
  .pbar { display: flex; align-items: center; gap: var(--space-3); margin: var(--space-2) 0 var(--space-4); }
  .pbar .caption { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cnt { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: var(--radius-full); background: var(--primary); color: var(--text-on-primary); font: 700 12px/1 var(--ff-body); }
  /* the dash bar (dash/Filters.svelte): fields share the row and wrap when it gets narrow */
  .fbar.card { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 14px; padding: 10px 14px; margin: var(--space-4) 0 18px; min-width: 0; }
  .fbar.fbar :global(.filters) { display: contents; }
  .fbar.fbar :global(label.field) { display: flex; flex-direction: column; justify-content: space-between; gap: 2px; flex: 1 1 150px; min-width: 128px; max-width: 240px; height: 48px; margin: 0; }
  .fbar.fbar :global(label.field.dt) { flex: 1 1 140px; }
  .fbar.fbar :global(label.field > span) { font-size: 11px; font-weight: 600; color: var(--text-muted); line-height: 1.2; }
  .fbar.fbar :global(.select), .fbar.fbar :global(.input) { width: 100%; min-width: 0; max-width: none; height: 32px; font-size: 13px; padding-top: 0; padding-bottom: 0; }
  .fbar.fbar :global(input[type='date']) { padding-right: 8px; }
  .fbar > .btn { align-self: flex-end; flex: none; }
  /* phone sheet: one field per line, 44 px to tap */
  .fbar.sheet { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); padding-bottom: var(--space-3); }
  .fbar.sheet.sheet :global(label.field) { height: auto; max-width: none; }
  .fbar.sheet.sheet :global(label.field > span) { font-size: 12px; }
  .fbar.sheet.sheet :global(.select), .fbar.sheet.sheet :global(.input) { height: 44px; font-size: 15px; }
</style>
