<script lang="ts" module>
  /** Lower case, letters and digits only: "SSD 883S" and "ssd883" meet. */
  export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  /** Every word of the search is in the text (spaces and case ignored), or the whole search without spaces is. */
  export function searchMatch(text: string, q: string): boolean {
    const t = norm(text), words = q.split(/\s+/).map(norm).filter(Boolean);
    return !words.length || words.every((w) => t.includes(w)) || t.includes(norm(q));
  }
</script>

<script lang="ts" generics="T">
  // V3-46: a search field over a list of rows that stays open (not a dropdown), for long pickers in a dialog:
  // type to filter (spaces and case ignored), arrows to move, Enter to pick. Rows the caller marks unavailable are
  // shown greyed and cannot be picked. Rows are drawn by the caller (`row`); the list adds the selection tick.
  // Import it directly (components/page/SearchList.svelte) so it stays in the lazy chunk that uses it.
  import type { Snippet } from 'svelte';
  import Search from '@lucide/svelte/icons/search';
  import Check from '@lucide/svelte/icons/check';
  let { items, key, text, disabled = () => false, value = $bindable(''), q = $bindable(''), label, placeholder = 'Search', autofocus = false,
    maxHeight = '360px', row, empty, onpick }: {
    items: T[]; key: (x: T) => string; /** what the search looks in */ text: (x: T) => string; disabled?: (x: T) => boolean;
    value?: string; q?: string; /** accessible name of the list */ label: string; placeholder?: string; autofocus?: boolean; maxHeight?: string;
    row: Snippet<[T, { selected: boolean; disabled: boolean }]>; empty?: Snippet<[string]>; onpick?: (x: T) => void;
  } = $props();

  const uid = `sl-${Math.random().toString(36).slice(2, 8)}`;
  const shown = $derived(items.filter((x) => searchMatch(text(x), q)));
  let active = $state(-1);
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLUListElement>();
  $effect(() => { if (autofocus) queueMicrotask(() => input?.focus()); });
  // the highlighted row follows the search: the chosen row if it is shown, otherwise the first one that can be picked
  $effect(() => { void q; const i = shown.findIndex((x) => key(x) === value && !disabled(x)); active = i >= 0 ? i : shown.findIndex((x) => !disabled(x)); });
  function move(d: 1 | -1) {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n++) { i = (i + d + shown.length) % shown.length; if (!disabled(shown[i])) { active = i; break; } }
    list?.querySelector(`#${uid}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }
  function pick(x: T) { if (disabled(x)) return; value = key(x); onpick?.(x); }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); const x = shown[active]; if (x) pick(x); }
  }
</script>

<div class="sl">
  <label class="search">
    <Search size={18} aria-hidden="true" />
    <input bind:this={input} class="input" type="search" bind:value={q} {placeholder} autocomplete="off" spellcheck="false"
      role="combobox" aria-expanded="true" aria-controls="{uid}-list" aria-autocomplete="list" aria-label={placeholder}
      aria-activedescendant={active >= 0 ? `${uid}-${active}` : undefined} onkeydown={keydown} />
  </label>
  {#if shown.length}
    <ul class="list" role="listbox" id="{uid}-list" aria-label={label} bind:this={list} style:max-height={maxHeight}>
      {#each shown as x, i (key(x))}
        {@const off = disabled(x)}
        {@const sel = key(x) === value}
        <li id="{uid}-{i}" role="option" aria-selected={sel} aria-disabled={off} class:active={i === active} class:off class:sel
          onclick={() => pick(x)} onmousemove={() => { if (!off) active = i; }} onkeydown={() => {}}>
          <span class="tick" aria-hidden="true">{#if sel}<Check size={16} />{/if}</span>
          <div class="grow">{@render row(x, { selected: sel, disabled: off })}</div>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="none" role="status">{#if empty}{@render empty(q)}{:else}Nothing matches “{q}”{/if}</div>
  {/if}
</div>

<style>
  .sl { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
  .search { position: relative; display: block; }
  .search :global(svg) { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--text-muted); pointer-events: none; }
  .search .input { padding-left: 38px; width: 100%; }
  .list { list-style: none; margin: 0; padding: 0; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); }
  .list li { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border); cursor: pointer; }
  .list li:last-child { border-bottom: 0; }
  .list li.active { background: var(--primary-subtle); }
  .list li.sel { background: var(--primary-subtle); box-shadow: inset 0 0 0 2px var(--primary); }
  .list li.off { cursor: not-allowed; color: var(--text-muted); background: var(--surface-sunken); }
  .tick { width: 16px; flex: none; color: var(--primary); margin-top: 2px; }
  .grow { flex: 1; min-width: 0; }
  .none { padding: var(--space-4) var(--space-3); border: 1px dashed var(--border); border-radius: var(--radius-md); color: var(--text-muted); text-align: center; }
</style>
