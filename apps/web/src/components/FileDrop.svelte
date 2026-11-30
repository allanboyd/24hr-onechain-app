<script lang="ts">
  // FX-17: one file upload for the whole office app. Click, or drop files on it; what is attached shows as a list.
  import CloudUpload from '@lucide/svelte/icons/cloud-upload';
  import FileText from '@lucide/svelte/icons/file-text';
  import ImageIcon from '@lucide/svelte/icons/image';
  import X from '@lucide/svelte/icons/x';
  let { label, hint = 'Photo or PDF', accept = 'image/*,application/pdf', multiple = false, names = [], busy = false, compact = false, onchange, onremove }: {
    label: string; hint?: string; accept?: string; multiple?: boolean; /** what is attached now */ names?: string[]; busy?: boolean;
    /** one line high (inside a form row) */ compact?: boolean; /** the input's change event: read currentTarget.files */ onchange: (e: Event) => void; onremove?: (index: number) => void;
  } = $props();
  let input = $state<HTMLInputElement>(), over = $state(false), bad = $state('');
  const fits = (f: File) => accept.split(',').some((a) => { const t = a.trim(); return t.endsWith('/*') ? f.type.startsWith(t.slice(0, -1)) : f.type === t; });
  function change(e: Event) { bad = ''; onchange(e); if (input) input.value = ''; }
  function drop(e: DragEvent) {
    e.preventDefault(); over = false; bad = '';
    const ok = [...(e.dataTransfer?.files ?? [])].filter(fits).slice(0, multiple ? 20 : 1);
    if (!ok.length) { bad = `This file cannot be used here. ${hint}.`; return; }
    const dt = new DataTransfer(); for (const f of ok) dt.items.add(f);
    input!.files = dt.files; input!.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const full = $derived(!multiple && names.length > 0);
</script>

<div class="fd" class:compact>
  {#if names.length}<ul>
    {#each names as n, i (i + n)}<li>{#if /\.pdf$/i.test(n)}<FileText size={16} aria-hidden="true" />{:else}<ImageIcon size={16} aria-hidden="true" />{/if}<span class="n" title={n}>{n}</span>
      {#if onremove}<button type="button" aria-label="Remove {n}" onclick={() => onremove(i)}><X size={16} aria-hidden="true" /></button>{/if}</li>{/each}
  </ul>{/if}
  <label class="zone" class:over class:hide={full && !!onremove} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)} ondrop={drop}>
    <CloudUpload size={compact ? 18 : 22} aria-hidden="true" />
    <span class="t">{#if busy}Uploading{:else}<strong>{full ? 'Change the file' : 'Choose a file'}</strong> <span class="or">or drop it here</span>{/if}{#if !compact}<small>{hint}</small>{/if}</span>
    <input bind:this={input} type="file" {accept} {multiple} disabled={busy} aria-label={label} onchange={change} />
  </label>
  {#if bad}<p class="bad" role="alert">{bad}</p>{/if}
</div>

<style>
  .fd { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .zone { position: relative; display: flex; align-items: center; justify-content: center; gap: var(--space-3); min-height: 76px; padding: var(--space-3); border: 1.5px dashed var(--border-strong); border-radius: var(--radius-md); background: var(--surface-sunken); color: var(--text-muted); cursor: pointer; text-align: left; transition: background .15s, border-color .15s; }
  .zone :global(svg) { flex: none; color: var(--link); }
  .zone:hover, .zone.over { border-color: var(--primary); background: var(--primary-subtle); }
  .zone:has(input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .zone.hide { display: none; }
  .zone input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .t { min-width: 0; font-size: 14px; } .t strong { color: var(--link); } .t small { display: block; margin-top: 2px; font-size: var(--fs-caption); }
  .compact .zone { min-height: var(--control-md); padding: 0 var(--space-3); justify-content: flex-start; background: var(--surface); gap: var(--space-2); } .compact .or { display: none; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-1); }
  li { display: flex; align-items: center; gap: var(--space-2); min-height: var(--control-md); padding: 0 var(--space-1) 0 var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); font-size: 14px; }
  li :global(svg) { flex: none; color: var(--text-muted); }
  .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li button { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: var(--radius-md); background: none; cursor: pointer; } li button:hover { background: var(--surface-sunken); }
  .bad { margin: 0; font-size: var(--fs-caption); color: var(--danger); }
  @media (hover: none) { .or { display: none; } }
</style>
