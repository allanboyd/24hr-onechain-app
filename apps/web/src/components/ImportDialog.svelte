<script lang="ts">
  // V3-54 (IM-1 IM-2): import from Excel on Master data (companies, suppliers, goods, received by). Step 1: the template
  // and the file (.xlsx or .csv). Step 2: every row checked with the forms' rules, errors in the row; rows can be left
  // out. Step 3: one request for all rows, saved all or none. Loaded the first time "Import from Excel" is pressed; the
  // Excel reader and writer load only when a file is read or the template downloaded (web entry budget).
  import { masterdata, onChange, ref } from '@btw/api';
  import { Badge, fmtNum, say } from '@btw/ui';
  import { tick } from 'svelte';
  import Download from '@lucide/svelte/icons/download';
  import X from '@lucide/svelte/icons/x';
  import FileDrop from './FileDrop.svelte';
  import FormSelect from './FormSelect.svelte';
  import { describe } from '../lib/errors';
  import { supplierChoices } from '../lib/planning';
  import { checkRows, countOf, goodsPack, parseCsv, readImport, sendRows, templateRows, TEMPLATES, type ImportCtx, type ImportKind, type ImportRow } from '../lib/import-sheet';

  let v = $state(0);
  $effect(() => onChange(() => v++));

  let dlg = $state<HTMLDialogElement>();
  let kind = $state<ImportKind>('supplier');
  let step = $state<'file' | 'preview'>('file');
  let fileName = $state(''), sheet = $state<unknown[][]>([]);
  let rows = $state<ImportRow[]>([]), other = $state<string[]>([]);
  let fileErr = $state(''), busy = $state(false), reading = $state(false);
  let supplierId = $state('');

  const T = $derived(TEMPLATES[kind]);
  const title = $derived(`Import ${T.many}`);
  const sups = $derived.by(() => { void v; return supplierChoices(); });
  const ctx = (): ImportCtx => { const r = ref(); return { suppliers: r.suppliers, entities: r.entities, receivingCompanies: r.receivingCompanies, products: r.products, supplierId: supplierId || undefined }; };

  export function open(k: ImportKind) {
    kind = k; step = 'file'; fileName = ''; sheet = []; rows = []; other = []; fileErr = ''; busy = false; reading = false; supplierId = '';
    dlg?.showModal();
  }

  // ---- step 1: the template and the file ----
  async function template() {
    try {
      const { default: write } = await import('write-excel-file/browser');
      const [head, example] = templateRows(kind);
      await write([head.map((h) => ({ value: h, fontWeight: 'bold' as const })), example.map((x) => (x === '' ? null : x))], { columns: head.map((h) => ({ width: Math.max(12, String(h).length + 4) })) }).toFile(T.file);
    } catch (err) { say(describe(err).message); }
  }
  async function pick(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    fileErr = ''; reading = true;
    try {
      if (/\.xls$/i.test(f.name)) { fileErr = 'Save the file as .xlsx in Excel and choose it again'; return; }
      if (/\.csv$/i.test(f.name) || f.type === 'text/csv') sheet = parseCsv(await f.text());
      else { const { readSheet } = await import('read-excel-file/browser'); sheet = (await readSheet(f)) as unknown[][]; }
      fileName = f.name;
      read();
    } catch { fileErr = 'This file cannot be read. Use the template, saved as .xlsx or .csv'; }
    finally { reading = false; }
  }
  function read() {
    const res = readImport(kind, sheet, ctx());
    if (res.missing.length) { fileErr = `Columns missing: ${res.missing.join(', ')}. Use the template`; return; }
    if (!res.rows.length) { fileErr = 'The file has no rows under the header'; return; }
    rows = res.rows; other = res.other; step = 'preview';
  }
  // the supplier for goods rows without a code: the rows are read again with it
  $effect(() => { void supplierId; if (kind === 'product' && step === 'preview' && sheet.length) read(); });

  // ---- step 2: the preview ----
  const bad = $derived(rows.filter((r) => Object.keys(r.errors).length).length);
  const ready = $derived(rows.length - bad);
  function remove(i: number) {
    rows = rows.filter((_, k) => k !== i);
    const res = checkRows(kind, rows, ctx()); rows = res.rows; other = res.other;
    if (!rows.length) { step = 'file'; fileName = ''; sheet = []; }
  }
  function leaveOutErrors() {
    rows = rows.filter((r) => !Object.keys(r.errors).length);
    const res = checkRows(kind, rows, ctx()); rows = res.rows; other = res.other;
  }
  const cols = $derived(kind === 'product'
    ? [{ key: 'supplier', label: 'Supplier' }, { key: 'category', label: 'Category' }, { key: 'brand', label: 'Brand' }, { key: 'size', label: 'Size' }, { key: 'unitsPerCase', label: 'Units per case', right: true }, { key: 'pack', label: 'Package' }, { key: 'price', label: 'Price per case (USD)', right: true }, { key: 'sku', label: 'SKU' }]
    : T.columns.map((c) => ({ key: c.key, label: c.label, right: false })));
  const shown = (r: ImportRow, k: string) => {
    if (kind === 'product') {
      if (k === 'pack') return goodsPack(r.payload);
      if (k === 'supplier') return r.cells.supplier || (supplierId ? sups.find((s) => s.id === supplierId)?.code ?? '' : '') || '-';
      if (k === 'size') return [r.cells.size, r.cells.unit].filter(Boolean).join(' ') || '-';
      if (k === 'sku') return r.cells.sku || (r.errors.supplier ? '-' : r.auto ?? '-');
    }
    return r.cells[k] || '-';
  };

  // ---- step 3: import, all or none ----
  async function save() {
    if (busy || bad || other.length || !rows.length) return;
    busy = true;
    const input = { rows: sendRows($state.snapshot(rows) as ImportRow[]) };
    try {
      const n = kind === 'supplier' ? (await masterdata.saveSuppliers(input as never)).length
        : kind === 'entity' ? (await masterdata.saveEntities(input as never)).length
        : kind === 'receiving-company' ? (await masterdata.saveReceivingCompanies(input as never)).length
        : (await masterdata.saveProducts(input as never)).length;
      dlg?.close(); say(`${countOf(kind, n)} imported`);
    } catch (err) {
      const d = describe(err), rest: string[] = [];
      const errs = rows.map((r) => ({ ...r.errors }));
      for (const part of d.message.split(/;\s*/).map((s) => s.trim()).filter(Boolean)) {
        const m = /^rows\[(\d+)\]\.(\w+):\s*(.+)$/.exec(part);
        if (m && errs[Number(m[1])]) errs[Number(m[1])][m[2] === 'supplierId' ? 'supplier' : m[2] === 'sizeMl' ? 'size' : m[2]] = m[3];
        else rest.push(part.replace(/^(rows|supplierId):\s*/, ''));
      }
      rows = rows.map((r, i) => ({ ...r, errors: errs[i] })); other = rest;
      await tick(); dlg?.querySelector('.bad-row, [role="alert"]')?.scrollIntoView({ block: 'nearest' });
    } finally { busy = false; }
  }
</script>

{#snippet supPick()}
  <FormSelect label="Supplier" bind:value={supplierId} placeholder="Supplier code in the file" options={sups.map((s) => ({ value: s.id, label: `${s.code} · ${s.city}, ${s.country}` }))} />
{/snippet}

<dialog class="sheet imp" bind:this={dlg} aria-label={title}>
  <div class="body stack">
    <h3>{title}</h3>
    {#if step === 'file'}
      <div class="row tpl"><button type="button" class="btn btn-secondary" onclick={template}><Download size={18} />Download template</button></div>
      {#if kind === 'product'}<label class="field sup"><span>Supplier</span>{@render supPick()}</label>{/if}
      <FileDrop label="Excel or CSV file" hint="Excel (.xlsx) or CSV" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" busy={reading} onchange={pick} />
      {#if fileErr}<p class="error" role="alert">{fileErr}</p>{/if}
      <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button></div>
    {:else}
      <div class="row head">
        <span class="file">{fileName}</span>
        <span class="counts"><Badge tone="success">{fmtNum(ready)} ready</Badge>{#if bad}<Badge tone="danger">{fmtNum(bad)} with errors</Badge>{/if}</span>
        {#if kind === 'product'}<label class="field sup2"><span>Supplier</span>{@render supPick()}</label>{/if}
      </div>
      {#if other.length}<p class="error" role="alert">{other.join('. ')}</p>{/if}
      <div class="wrap">
        <table class="tbl">
          <thead><tr><th class="num">Row</th><th>Status</th>{#each cols as c (c.key)}<th class:num={c.right}>{c.label}</th>{/each}<th><span class="sr">Leave out</span></th></tr></thead>
          <tbody>
            {#each rows as r, i (r.line)}
              {@const errs = Object.entries(r.errors)}
              <tr class:bad-row={errs.length}>
                <td class="num muted">{r.line}</td>
                <td>{#if errs.length}<Badge tone="danger">Error</Badge>{:else}<Badge tone="info">New</Badge>{/if}</td>
                {#each cols as c (c.key)}<td class:num={c.right} class:bad={!!r.errors[c.key] || (c.key === 'size' && !!r.errors.unit)} class:auto={c.key === 'sku' && !r.cells.sku}>{shown(r, c.key)}</td>{/each}
                <td class="x"><button type="button" class="icon" aria-label="Leave out row {r.line}" disabled={busy} onclick={() => remove(i)}><X size={16} /></button></td>
              </tr>
              {#if errs.length}<tr class="msg"><td></td><td colspan={cols.length + 2}>{#each errs as [k, m] (k)}<span>{m}</span>{/each}</td></tr>{/if}
            {/each}
          </tbody>
        </table>
      </div>
      <div class="row foot">
        <button type="button" class="btn btn-ghost" disabled={busy} onclick={() => { step = 'file'; fileName = ''; sheet = []; rows = []; other = []; }}>Choose another file</button>
        <span class="grow"></span>
        {#if bad && ready}<button type="button" class="btn btn-secondary" disabled={busy} onclick={leaveOutErrors}>Leave out rows with errors</button>{/if}
        <button type="button" class="btn btn-primary" disabled={busy || !!bad || !!other.length || !rows.length} onclick={save}>Import {countOf(kind, rows.length)}</button>
      </div>
    {/if}
  </div>
</dialog>

<style>
  dialog.imp { width: min(1240px, calc(100vw - 16px)); }
  .tpl { justify-content: flex-start; }
  .sup { max-width: 26rem; }
  .head { flex-wrap: wrap; align-items: center; gap: var(--space-3); }
  .file { font-weight: 600; overflow-wrap: anywhere; }
  .counts { display: inline-flex; gap: var(--space-2); }
  .sup2 { margin-left: auto; min-width: 16rem; }
  .wrap { overflow: auto; max-height: min(56vh, 560px); border: 1px solid var(--border); border-radius: var(--radius-md); }
  .tbl { width: 100%; border-collapse: collapse; font-size: 14px; }
  .tbl th { position: sticky; top: 0; z-index: 1; background: var(--surface-sunken); text-align: left; font-weight: 600; font-size: var(--fs-caption); color: var(--text-muted); white-space: nowrap; }
  .tbl th, .tbl td { padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border); white-space: nowrap; }
  .tbl .num { text-align: right; font-variant-numeric: tabular-nums; }
  .tbl td.bad { color: var(--danger); font-weight: 600; background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .tbl td.auto { color: var(--text-muted); }
  .tbl tr.bad-row td { border-bottom: 0; }
  .tbl tr.msg td { padding-top: 0; color: var(--danger); font-size: var(--fs-caption); white-space: normal; }
  .tbl tr.msg span { display: block; }
  .muted { color: var(--text-muted); }
  .x { width: 1%; }
  .icon { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: var(--radius-md); background: none; color: var(--text-muted); cursor: pointer; }
  .icon:hover { background: var(--surface-sunken); color: var(--text); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .grow { flex: 1; }
  .foot { position: sticky; bottom: calc(-1 * var(--fp, var(--space-6))); z-index: 2; justify-content: flex-end; flex-wrap: wrap; margin: 0 calc(-1 * var(--fp, var(--space-6))) calc(-1 * var(--fp, var(--space-6))); padding: var(--space-3) var(--fp, var(--space-6)) var(--fp, var(--space-6)); background: var(--surface-raised); border-top: 1px solid var(--border); }
  @media (max-width: 600px) { dialog.imp > .body { padding: var(--space-4); --fp: var(--space-4); } .sup2 { margin-left: 0; width: 100%; } .grow { display: none; } }
</style>
