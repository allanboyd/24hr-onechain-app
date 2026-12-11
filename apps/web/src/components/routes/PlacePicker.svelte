<script lang="ts">
  // V3-52 (MD-8): a searchable picker for the route form: type to narrow, arrows and Enter or a click to choose.
  // With `value` it keeps the choice (From, To); without, it only reports the pick (add a stop).
  import Search from '@lucide/svelte/icons/search';
  import Check from '@lucide/svelte/icons/check';
  import { floatList } from '../../lib/float-list';
  export interface PlaceOption { id: string; title: string; sub?: string }
  let { label, options, value = $bindable(''), placeholder = 'Search', disabled = false, error = '', empty = 'Nothing matches', keep = true, onpick }: {
    label: string; options: PlaceOption[]; value?: string; placeholder?: string; disabled?: boolean; error?: string; empty?: string; /** false = report the pick only (add a stop) */ keep?: boolean;
    onpick?: (o: PlaceOption) => void;
  } = $props();
  const uid = $props.id();
  let q = $state(''), open = $state(false), active = $state(0), input = $state<HTMLInputElement>();
  const chosen = $derived(options.find((o) => o.id === value));
  const shown = $derived.by(() => {
    const t = q.trim().toLowerCase();
    return (t ? options.filter((o) => `${o.title} ${o.sub ?? ''}`.toLowerCase().includes(t)) : options).slice(0, 30);
  });
  function pick(o: PlaceOption) { if (keep) value = o.id; q = ''; open = false; onpick?.(o); }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); open = true; active = Math.min(active + 1, shown.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); }
    else if (e.key === 'Enter') { if (open && shown[active]) { e.preventDefault(); pick(shown[active]); } else if (open) e.preventDefault(); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); open = false; q = ''; }
  }
</script>

<div class="pp" class:bad={!!error}>
  <span class="lbl" id="{uid}-l">{label}</span>
  <span class="box">
    <Search size={16} />
    <input bind:this={input} class="input" role="combobox" aria-labelledby="{uid}-l" aria-expanded={open} aria-controls="{uid}-m" aria-autocomplete="list" aria-invalid={!!error} aria-describedby={error ? `${uid}-e` : undefined}
      autocomplete="off" {disabled} placeholder={chosen ? chosen.title : placeholder} class:has={!!chosen && !open}
      value={open ? q : chosen?.title ?? q}
      oninput={(e) => { q = e.currentTarget.value; open = true; active = 0; }}
      onfocus={(e) => e.currentTarget.select()} onclick={() => { if (!open) { q = ''; active = 0; open = true; } }} onblur={() => { open = false; q = ''; }} onkeydown={key} />
    {#if open && !disabled}
      <!-- V3-56 (GP-1): in the top layer, placed at the input, so the route form never cuts it off -->
      <ul class="menu" id="{uid}-m" role="listbox" aria-labelledby="{uid}-l" use:floatList={{ anchor: input, maxHeight: 260, key: shown.length }}>
        {#each shown as o, i (o.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li role="option" aria-selected={o.id === value} class:active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => pick(o)} onmouseenter={() => (active = i)}>
            <span class="t"><strong>{o.title}</strong>{#if o.sub}<span class="caption">{o.sub}</span>{/if}</span>
            {#if o.id === value}<Check size={16} />{/if}
          </li>
        {:else}<li class="caption none">{empty}</li>{/each}
      </ul>
    {/if}
  </span>
  {#if chosen?.sub && !open}<span class="caption sub">{chosen.sub}</span>{/if}
  {#if error}<span class="err" id="{uid}-e" role="alert">{error}</span>{/if}
</div>

<style>
  .pp { position: relative; display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
  .lbl { font-size: var(--fs-label); line-height: var(--lh-label); font-weight: 600; }
  .box { position: relative; display: block; }
  .box > :global(svg) { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--text-subtle); pointer-events: none; }
  .box .input { padding-left: 34px; }
  .box .input.has { font-weight: 600; }
  .box .input:not(.has)::placeholder { color: var(--text-subtle); }
  .bad .input { border-color: var(--danger); }
  .sub { color: var(--text-muted); }
  .menu { color: var(--text); list-style: none; margin: 0; padding: var(--space-1); max-height: 260px; overflow: auto; background: var(--surface-raised); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--elevation-2); }
  .menu li[role='option'] { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); cursor: pointer; }
  .menu li.active { background: var(--surface-sunken); }
  .menu li :global(svg) { flex: none; color: var(--accent); }
  .t { display: flex; flex-direction: column; min-width: 0; }
  .none { padding: var(--space-2) var(--space-3); }
  .err { font-size: var(--fs-caption); color: var(--danger); }
</style>
