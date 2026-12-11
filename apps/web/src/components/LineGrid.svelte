<script lang="ts" generics="T extends GridRow">
  // V3-52: an editable rows grid, like a purchase sheet. One row per item, a + to add a row (or Enter in the last cell
  // of the last row), a remove button per row (not below `min`), row numbers, computed read-only cells (`value`) and a
  // totals row (`total`), errors per cell from `errors[row][key]`. Several lines copied from Excel and pasted into a
  // cell become rows (tab separated → the editable columns from that cell on). Generic: goods now, PO and period plan
  // lines later. Types and the paste logic: ./line-grid.ts.
  import { tick, untrack, type Snippet } from 'svelte';
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import { editable, isGridPaste, pasteRows, type GridColumn, type GridErrors, type GridRow } from './line-grid';

  let {
    columns, rows = $bindable([]), newRow, errors = {}, min = 1, max = 100, label, addLabel = 'Add a row', minWidth = '720px', footer, disabled = false,
  }: {
    columns: GridColumn<T>[];
    /** the lines; the grid adds, removes and edits them in place */
    rows?: T[];
    /** a new empty line (the + button, Enter at the end, a paste longer than the grid) */
    newRow: () => T;
    errors?: GridErrors;
    /** rows that cannot be removed (the grid starts with this many) */
    min?: number;
    max?: number;
    /** what the grid is, for screen readers ("Goods to add") */
    label: string;
    addLabel?: string;
    /** the table's narrowest width before it scrolls sideways */
    minWidth?: string;
    /** under the grid, next to the add button (e.g. totals in words) */
    footer?: Snippet<[T[]]>;
    disabled?: boolean;
  } = $props();

  let tableEl = $state<HTMLTableElement>();
  const uid = $props.id();
  const edCols = $derived(columns.filter(editable));
  const hasTotals = $derived(columns.some((c) => c.total));
  const cellId = (r: number, k: string) => `${uid}-${r}-${k}`;
  const errOf = (r: number, k: string) => errors?.[r]?.[k];

  // the grid always has `min` rows
  $effect.pre(() => { const n = rows.length, m = min; if (n < m) untrack(() => (rows = [...rows, ...Array.from({ length: m - n }, () => newRow())])); });

  async function focusCell(r: number, k?: string) {
    await tick();
    const key = k ?? edCols[0]?.key;
    (tableEl?.querySelector(`[data-r="${r}"][data-k="${key}"]`) as HTMLElement | null)?.focus();
  }
  async function add(focus = true) {
    if (disabled || rows.length >= max) return;
    rows = [...rows, newRow()];
    if (focus) await focusCell(rows.length - 1);
  }
  async function remove(i: number) {
    if (disabled || rows.length <= min) return;
    rows = rows.filter((_, k) => k !== i);
    await focusCell(Math.min(i, rows.length - 1));
  }
  const set = (i: number, k: string, v: unknown) => { (rows[i] as GridRow)[k] = v; };
  function onNumber(i: number, k: string, e: Event) { const t = e.currentTarget as HTMLInputElement; set(i, k, t.value === '' ? '' : t.valueAsNumber); }

  /** Enter moves to the next cell; at the last cell of the last row it adds a row. It never submits the form. */
  function onKey(e: KeyboardEvent, i: number, k: string) {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const at = edCols.findIndex((c) => c.key === k);
    if (at < edCols.length - 1) focusCell(i, edCols[at + 1].key);
    else if (i < rows.length - 1) focusCell(i + 1);
    else add();
  }
  function onPaste(e: ClipboardEvent, i: number, k: string) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!isGridPaste(text)) return; // one value: the browser pastes it into the cell
    e.preventDefault();
    rows = pasteRows(rows, columns, i, k, text, newRow, max);
  }
</script>

<div class="lg-wrap" role="region" aria-label={label}>
  <table class="lg" bind:this={tableEl} style:min-width={minWidth}>
    <colgroup>
      <col style:width="2.5rem" />
      {#each columns as c (c.key)}<col style:width={c.width} />{/each}
      <col style:width="2.75rem" />
    </colgroup>
    <thead>
      <tr>
        <th scope="col" class="num-col" aria-label="Row">#</th>
        {#each columns as c (c.key)}<th scope="col" class:right={c.align === 'right' || c.kind === 'number'}>{c.label}{#if c.required}<span class="req" aria-hidden="true">*</span>{/if}</th>{/each}
        <th scope="col"><span class="sr-only">Remove</span></th>
      </tr>
    </thead>
    <tbody>
      {#each rows as row, i (row)}
        <tr class:bad={!!errors?.[i]}>
          <td class="num-col">{i + 1}</td>
          {#each columns as c (c.key)}
            {@const err = errOf(i, c.key)}
            {@const name = `${c.label}, row ${i + 1}`}
            <td class:right={c.align === 'right' || c.kind === 'number'}>
              {#if c.value}
                <span class="calc" aria-label={name}>{c.value(row, i)}</span>
              {:else if c.kind === 'snippet' && c.cell}
                {@render c.cell(row, i)}
              {:else if c.kind === 'select'}
                <select class="input" id={cellId(i, c.key)} data-r={i} data-k={c.key} aria-label={name} aria-invalid={!!err} aria-describedby={err ? `${cellId(i, c.key)}-e` : undefined}
                  value={String(row[c.key] ?? '')} onchange={(e) => set(i, c.key, (e.currentTarget as HTMLSelectElement).value)} onkeydown={(e) => onKey(e, i, c.key)} disabled={disabled || c.readonly}>
                  {#if c.placeholder}<option value="">{c.placeholder}</option>{/if}
                  {#each c.options ?? [] as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
                </select>
              {:else if c.kind === 'number'}
                <input class="input num" type="number" id={cellId(i, c.key)} data-r={i} data-k={c.key} aria-label={name} aria-invalid={!!err} aria-describedby={err ? `${cellId(i, c.key)}-e` : undefined}
                  value={row[c.key] ?? ''} oninput={(e) => onNumber(i, c.key, e)} onkeydown={(e) => onKey(e, i, c.key)} onpaste={(e) => onPaste(e, i, c.key)}
                  step={c.step ?? 'any'} min={c.min} max={c.max} placeholder={c.placeholder} readonly={c.readonly} {disabled} inputmode="decimal" />
              {:else}
                <input class="input" id={cellId(i, c.key)} data-r={i} data-k={c.key} aria-label={name} aria-invalid={!!err} aria-describedby={err ? `${cellId(i, c.key)}-e` : undefined}
                  value={String(row[c.key] ?? '')} oninput={(e) => set(i, c.key, (e.currentTarget as HTMLInputElement).value)} onkeydown={(e) => onKey(e, i, c.key)} onpaste={(e) => onPaste(e, i, c.key)}
                  placeholder={c.placeholder} readonly={c.readonly} {disabled} autocomplete="off" />
              {/if}
              {#if err}<div class="err" id="{cellId(i, c.key)}-e">{err}</div>{/if}
            </td>
          {/each}
          <td class="rm-col">
            {#if rows.length > min}<button type="button" class="btn btn-ghost btn-sm rm" onclick={() => remove(i)} aria-label="Remove row {i + 1}" {disabled}><X size={16} /></button>{/if}
          </td>
        </tr>
      {/each}
    </tbody>
    {#if hasTotals}
      <tfoot>
        <tr>
          <th scope="row" class="num-col"><span class="sr-only">Total</span></th>
          {#each columns as c, ci (c.key)}<td class:right={c.align === 'right' || c.kind === 'number'}>{#if c.total}<strong>{c.total(rows)}</strong>{:else if ci === 0}<span class="muted">Total</span>{/if}</td>{/each}
          <td></td>
        </tr>
      </tfoot>
    {/if}
  </table>
</div>
<div class="lg-foot">
  <button type="button" class="btn btn-secondary btn-sm" onclick={() => add()} disabled={disabled || rows.length >= max}><Plus size={16} />{addLabel}</button>
  <span class="caption">{rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>
  {#if footer}<div class="lg-extra">{@render footer(rows)}</div>{/if}
</div>

<style>
  .lg-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); }
  .lg { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .lg th { text-align: left; font-size: var(--fs-label); font-weight: 600; color: var(--text-muted); padding: var(--space-2); background: var(--surface-sunken); border-bottom: 1px solid var(--border); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lg td { padding: var(--space-1) var(--space-1); vertical-align: top; border-bottom: 1px solid var(--border); }
  .lg tbody tr:last-child td { border-bottom: 0; }
  .lg tfoot td, .lg tfoot th { border-top: 1px solid var(--border-strong); border-bottom: 0; background: var(--surface-sunken); padding: var(--space-2); }
  .lg .right { text-align: right; }
  .lg .input { height: var(--control-sm); padding: 0 var(--space-2); }
  .lg select.input { padding-right: 28px; background-position: calc(100% - 15px) 52%, calc(100% - 10px) 52%; } /* MD-9: the two strokes of the arrow */
  .lg .input[aria-invalid='true'] { border-color: var(--danger); }
  .num-col { text-align: right; color: var(--text-subtle); font-size: var(--fs-caption); padding-top: 10px !important; font-variant-numeric: tabular-nums; }
  .calc { display: block; padding: 6px var(--space-2) 0; font-variant-numeric: tabular-nums; }
  .err { color: var(--danger); font-size: var(--fs-caption); line-height: 1.3; padding: 2px 2px 0; }
  .req { color: var(--danger); margin-left: 2px; }
  .rm-col { text-align: center; }
  .rm { padding: 0; width: var(--control-sm); height: var(--control-sm); justify-content: center; color: var(--text-muted); }
  .rm:hover { color: var(--danger); }
  .lg-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); margin-top: var(--space-2); }
  .lg-extra { margin-left: auto; }
  .muted { color: var(--text-muted); }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>
