<script lang="ts">
  // V3-51 + V3-52 (MD-2): a list of email addresses as chips. Type an address and press Enter or a comma (or Add); a pasted list
  // ("a@x.com; b@y.com c@z.com") becomes one chip each. With `mainable`, the first is the main address and any other
  // can be made main ("Main" tag on the first).
  import { isEmail, splitEmails } from '@btw/api/static-data';
  import X from '@lucide/svelte/icons/x';
  let { list = $bindable([]), label, placeholder = 'name@company.com', mainable = false, id }: { list?: string[]; label: string; placeholder?: string; mainable?: boolean; id: string } = $props();
  let draft = $state('');
  function commit(text = draft) {
    const add = splitEmails(text).filter((x) => !list.some((y) => y.toLowerCase() === x.toLowerCase()));
    if (add.length) list = [...list, ...add];
    draft = '';
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); commit(); }
    else if (e.key === 'Backspace' && !draft && list.length) list = list.slice(0, -1);
  }
  function paste(e: ClipboardEvent) {
    const t = e.clipboardData?.getData('text') ?? '';
    if (/[\s,;]/.test(t.trim())) { e.preventDefault(); commit(`${draft} ${t}`); }
  }
  const remove = (i: number) => (list = list.filter((_, k) => k !== i));
  const makeMain = (i: number) => (list = [list[i], ...list.filter((_, k) => k !== i)]);
</script>

<div class="field">
  <label class="label" for={id}>{label}</label>
  <div class="chips input">
    {#each list as e, i (e)}
      <span class="chip" class:bad={!isEmail(e)} class:main={mainable && i === 0}>
        {#if mainable && i === 0}<span class="tag">Main</span>{/if}<span class="addr">{e}</span>
        {#if mainable && i > 0}<button type="button" class="mk" onclick={() => makeMain(i)} aria-label="Make {e} the main address">Make main</button>{/if}
        <button type="button" class="rm" onclick={() => remove(i)} aria-label="Remove {e}"><X size={14} /></button>
      </span>
    {/each}
    <input {id} type="email" bind:value={draft} onkeydown={key} onpaste={paste} onblur={() => commit()} placeholder={list.length ? 'Add another' : placeholder} autocomplete="off" />
  </div>
  {#if draft.trim()}<div><button type="button" class="btn btn-ghost btn-sm" onclick={() => commit()}>Add {draft.trim()}</button></div>{/if}
</div>

<style>
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-1); align-items: center; height: auto; min-height: 40px; padding: 4px 6px; cursor: text; }
  .chips input { flex: 1 1 160px; min-width: 120px; border: 0; outline: 0; background: transparent; color: inherit; font: inherit; padding: 4px; }
  .chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 2px 4px 2px 8px; border-radius: 999px; background: var(--surface-sunken); border: 1px solid var(--border); font-size: var(--fs-body-sm); }
  .chip.main { border-color: var(--primary); }
  .chip.bad { background: var(--danger-subtle); border-color: var(--danger); color: var(--danger); }
  .addr { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag { padding: 0 6px; border-radius: 999px; background: var(--primary); color: var(--text-on-primary); font-size: var(--fs-caption); font-weight: 700; }
  .mk { border: 0; background: none; color: var(--text-muted); font-size: var(--fs-caption); cursor: pointer; padding: 0 2px; text-decoration: underline; }
  .rm { display: inline-flex; border: 0; background: none; color: inherit; cursor: pointer; padding: 2px; border-radius: 999px; }
  .rm:hover, .mk:hover { color: var(--text); }
</style>
