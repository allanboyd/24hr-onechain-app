<script lang="ts">
  // V3-56 (GP-1 GP-2): one search select for the forms. Type to filter the options, pick one with the mouse or the keys
  // (arrows, Enter, Tab, Esc). With `allowAdd`, text that is not an option is offered last as "Add “…”". The list sits in
  // the top layer (lib/float-list.ts), so a dialog, a grid or a sticky footer never cuts it off. The input is a plain
  // `.input`. Pure parts (filtering, the add option, the goods option lists): lib/search-select.ts.
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import { tick } from 'svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { floatList } from '../lib/float-list';
  import { addLabel, canAdd, exactOption, filterOptions, type SelectOption } from '../lib/search-select';

  let {
    options, value = $bindable(''), placeholder = '', label, allowAdd = false, onadd, onpick, onenter, compact = false, invalid = false,
    id, disabled = false, describedby, empty = 'No match', listLabel, minListWidth = 0, openOnFocus = !compact, onpaste, ...rest
  }: {
    options: SelectOption[];
    /** the chosen option's value ('' for none); with `allowAdd` it may be a value that is not in `options` (shown as is) */
    value?: string;
    placeholder?: string;
    /** the accessible name, when there is no <label for={id}> */
    label?: string;
    /** offer "Add “…”" for text that is not an option */
    allowAdd?: boolean;
    /** what a new text is stored as (default: the text, trimmed) */
    onadd?: (text: string) => string | void;
    /** after a pick or an add, with the new value */
    onpick?: (value: string) => void;
    /** Enter while no option is being picked (e.g. move to the next cell); without it Enter does what it does in a form */
    onenter?: () => void;
    /** the grid cell size */
    compact?: boolean;
    invalid?: boolean;
    id?: string;
    disabled?: boolean;
    describedby?: string;
    /** the one line when nothing matches and nothing can be added */
    empty?: string;
    listLabel?: string;
    minListWidth?: number;
    /** open the list when the field gets focus (default: yes, but not in a grid cell, where Tab and Enter pass through) */
    openOnFocus?: boolean;
    onpaste?: (e: ClipboardEvent) => void;
  } & Omit<HTMLInputAttributes, 'value' | 'onpaste'> = $props();

  const uid = $props.id();
  const listId = `${uid}-list`;
  let input = $state<HTMLInputElement>();
  let open = $state(false), q = $state(''), typed = $state(false), moved = $state(false), active = $state(-1), pasted = false;

  const selected = $derived(options.find((o) => o.value === value));
  const shownText = (o: SelectOption) => (o.hint ? `${o.label} · ${o.hint}` : o.label);
  const text = $derived(selected ? shownText(selected) : allowAdd ? value : '');
  const shown = $derived(typed ? filterOptions(options, q) : options);
  const adding = $derived(allowAdd && typed && canAdd(options, q));
  const count = $derived(shown.length + (adding ? 1 : 0));
  const optId = (k: number) => `${uid}-o${k}`;

  function show() {
    if (disabled || open) return;
    q = text; typed = false; moved = false; pasted = false;
    active = selected ? options.indexOf(selected) : -1;
    open = true;
    tick().then(() => { input?.select(); scrollActive(); });
  }
  function close() { open = false; typed = false; moved = false; q = ''; pasted = false; }
  function choose(k: number) {
    if (k < shown.length) value = shown[k].value;
    else if (adding) { const t = q.trim().replace(/\s+/g, ' '); value = onadd?.(t) ?? t; }
    else return;
    const v = value;
    close();
    onpick?.(v);
  }
  /** Leaving the field: the text that names an option exactly is that option; a paste into an add field is kept; the rest goes back. */
  function settle() {
    if (!open) return;
    if (typed) {
      const hit = exactOption(options, q);
      if (hit) { value = hit.value; close(); onpick?.(hit.value); return; }
      if (allowAdd && pasted && q.trim()) { choose(shown.length); return; }
    }
    close();
  }
  function scrollActive() { if (active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' }); }
  function key(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { show(); return; }
      if (!count) return;
      active = e.key === 'ArrowDown' ? (active + 1) % count : active <= 0 ? count - 1 : active - 1;
      moved = true;
      tick().then(scrollActive);
    } else if (e.key === 'Enter') {
      if (open && (typed || moved) && active >= 0 && active < count) { e.preventDefault(); choose(active); return; }
      if (open) settle();
      if (onenter) { e.preventDefault(); onenter(); }
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); close(); }
    } else if (e.key === 'Tab') {
      if (open && (typed || moved) && active >= 0 && active < count) choose(active);
      else settle();
    }
  }
  function typing(e: Event) {
    q = (e.currentTarget as HTMLInputElement).value;
    typed = true; moved = false;
    if (!open) { open = true; }
    active = shown.length || adding ? 0 : -1;
  }
</script>

<div class="ss" class:compact>
  <input bind:this={input} {...rest} {id} class="input" type="text" role="combobox" autocomplete="off" aria-autocomplete="list" aria-haspopup="listbox"
    aria-label={label} aria-expanded={open} aria-controls={listId} aria-activedescendant={open && active >= 0 && active < count ? optId(active) : undefined}
    aria-invalid={invalid || undefined} aria-describedby={describedby} {placeholder} {disabled}
    value={open ? q : text} onfocus={() => (openOnFocus ? show() : input?.select())} onclick={show} oninput={typing} onkeydown={key} onblur={settle}
    onpaste={(e) => { onpaste?.(e); if (!e.defaultPrevented) pasted = true; }} />
  <span class="chev" aria-hidden="true"><ChevronDown size={16} /></span>
  {#if open}
    <ul class="ss-list" id={listId} role="listbox" aria-label={listLabel ?? label} use:floatList={{ anchor: input, minWidth: minListWidth, key: count }}>
      {#each shown as o, k (o.value)}
        <li id={optId(k)} role="option" aria-selected={o.value === value} class:on={k === active}
          onpointerdown={(e) => { e.preventDefault(); choose(k); }} onpointerenter={() => (active = k)}>
          <span class="lbl" class:code={!!o.hint}>{o.label}</span>{#if o.hint}<span class="hint">{o.hint}</span>{/if}
        </li>
      {/each}
      {#if adding}
        <li id={optId(shown.length)} role="option" aria-selected="false" class="add" class:on={active === shown.length}
          onpointerdown={(e) => { e.preventDefault(); choose(shown.length); }} onpointerenter={() => (active = shown.length)}>{addLabel(q)}</li>
      {/if}
      {#if !count}<li class="none" role="option" aria-selected="false" aria-disabled="true">{empty}</li>{/if}
    </ul>
  {/if}
</div>

<style>
  .ss { position: relative; min-width: 0; }
  .ss .input { padding-right: 32px; text-overflow: ellipsis; }
  .ss.compact .input { height: var(--control-sm); padding-left: var(--space-2); padding-right: 26px; }
  .chev { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); display: inline-flex; color: var(--text-muted); pointer-events: none; }
  .compact .chev { right: 6px; }
  .input[aria-invalid='true'] { border-color: var(--danger); }
  .ss-list { margin: 0; padding: var(--space-1); list-style: none; color: var(--text); font: inherit; font-size: var(--fs-body-sm, inherit);
    background: var(--surface-raised); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--elevation-2); }
  .ss-list li { display: flex; align-items: baseline; gap: var(--space-2); padding: var(--space-2); border-radius: var(--radius-sm); cursor: pointer; }
  .ss-list li.on { background: var(--surface-sunken); }
  .ss-list li[aria-selected='true'] .lbl { color: var(--primary); font-weight: 600; }
  .ss-list .code { font-weight: 600; }
  .ss-list .hint { color: var(--text-muted); }
  .ss-list .add { color: var(--primary); font-weight: 600; }
  .ss-list .none { color: var(--text-muted); cursor: default; }
</style>
