<script lang="ts">
  // V3-52 (MD-3): goods added many at a time, like a purchase sheet. The supplier is chosen once at the top, then one row
  // per item (category, brand, size and unit, units per case, price per case, SKU suggested), the package label built
  // live. One save for all rows: all are added or none. Errors show in the cells, before sending (same rules as the API)
  // and after (the API's "rows[2].brand: ..." mapped back to the row). Loaded the first time "Add goods" is pressed.
  import { lookup, masterdata, onChange, ref, type SizeUnit } from '@btw/api';
  import { validateProductRows } from '@btw/api/static-data';
  import { packLabel } from '@btw/api/rules';
  import { say } from '@btw/ui';
  import { tick, untrack } from 'svelte';
  import LineGrid from './LineGrid.svelte';
  import SizeInput from './SizeInput.svelte';
  import type { GridColumn, GridErrors } from './line-grid';
  import { describe } from '../lib/errors';
  import { supplierChoices } from '../lib/planning';
  import { CATEGORY_OPTIONS, errorsFromMessage, newGoodsRow, parseSize, rowSkus, toGridErrors, toPayload, type GoodsRow } from '../lib/goods-rows';

  let v = $state(0);
  $effect(() => onChange(() => v++));

  let dlg = $state<HTMLDialogElement>();
  let supplierId = $state('');
  let rows = $state<GoodsRow[]>([]);
  let busy = $state(false), touched = $state(false);
  let server = $state<{ rows: GridErrors; other: string[]; for: string }>({ rows: {}, other: [], for: '' });
  // the last category and unit used carry over to new rows (and to the next time the form opens)
  let lastCat = '', lastUnit: SizeUnit = 'ml';

  export async function open(sup?: string) {
    supplierId = sup ?? ''; touched = false; busy = false; server = { rows: {}, other: [], for: '' };
    rows = [newGoodsRow(lastCat, lastUnit)];
    sq = ''; sopen = false;
    dlg?.showModal();
    await tick();
    (supplierId ? (dlg?.querySelector('[data-r="0"]') as HTMLElement | null) : supInput)?.focus();
  }
  const newRow = () => { const l = rows.at(-1); return newGoodsRow(l?.category ?? lastCat, l?.sizeUnit ?? lastUnit); };

  // ---- supplier: a search field with a list ----
  const sups = $derived.by(() => { void v; return supplierChoices(); });
  const supText = (s: (typeof sups)[number]) => `${s.code} · ${s.city}, ${s.country}`;
  const chosen = $derived(sups.find((s) => s.id === supplierId));
  let sq = $state(''), sopen = $state(false), sact = $state(0), supInput = $state<HTMLInputElement>();
  const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
  const shownSups = $derived(sups.filter((s) => words(sq).every((w) => `${s.code} ${s.name} ${s.city} ${s.country}`.toLowerCase().includes(w))));
  function pickSup(s: (typeof sups)[number]) { supplierId = s.id; sq = ''; sopen = false; }
  function supKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!sopen) { sopen = true; return; } const n = shownSups.length; if (n) sact = (sact + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; }
    else if (e.key === 'Enter') { e.preventDefault(); if (sopen && shownSups[sact]) { pickSup(shownSups[sact]); (dlg?.querySelector('[data-r="0"]') as HTMLElement | null)?.focus(); } }
    else if (e.key === 'Escape' && sopen) { e.preventDefault(); e.stopPropagation(); sopen = false; sq = ''; }
  }

  // ---- SKUs: suggested for every row that has none typed by hand; they follow the supplier and the rows ----
  $effect(() => {
    void v;
    const skus = rowSkus(rows, chosen?.code ?? '', ref().products.map((p) => p.sku));
    untrack(() => rows.forEach((r, i) => { const own = !!r.sku.trim() && r.sku !== r.auto; if (!own && (r.sku !== skus[i] || r.auto !== skus[i])) { r.sku = skus[i]; r.auto = skus[i]; } }));
  });

  // ---- checks: the API's rules on the rows as they will be sent ----
  const sent = $derived(toPayload(rows));
  const check = $derived.by(() => {
    void v;
    const r = ref();
    const res = validateProductRows({ supplierId, rows: sent.rows }, { products: r.products, supplierIds: sups.map((s) => s.id) });
    return { rows: toGridErrors(res.rows, sent.index), supplier: res.list.some((x) => x.startsWith('supplierId:')) };
  });
  const snap = () => JSON.stringify(rows) + supplierId;
  const fresh = $derived(server.for === snap()); // the server's errors stand until a cell or the supplier changes
  const errors = $derived<GridErrors>(fresh ? { ...(touched ? check.rows : {}), ...server.rows } : touched ? check.rows : {});
  const other = $derived(fresh ? server.other : []);
  const n = $derived(sent.rows.length);
  const what = (k: number) => (k === 1 ? '1 goods item' : `${k} goods`);

  async function save(e: Event) {
    e.preventDefault(); touched = true; server = { rows: {}, other: [], for: '' };
    if (!n) { server = { rows: {}, other: ['Fill in at least one row'], for: snap() }; return; }
    if (check.supplier || Object.keys(check.rows).length) { await tick(); (dlg?.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus(); return; }
    busy = true;
    const p = sent;
    try {
      const out = await masterdata.saveProducts({ supplierId, rows: $state.snapshot(p.rows) });
      const last = [...rows].reverse().find((r) => r.brand.trim()); if (last) { lastCat = last.category; lastUnit = last.sizeUnit; }
      dlg?.close(); say(`${what(out.length)} added`);
    } catch (err) {
      const d = describe(err);
      server = d.kind === 'rule' ? { ...errorsFromMessage(d.message, p.index), for: snap() } : { rows: {}, other: [d.message], for: snap() };
      await tick(); (dlg?.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus();
    } finally { busy = false; }
  }

  const columns: GridColumn<GoodsRow>[] = [
    { key: 'category', label: 'Category', kind: 'select', options: CATEGORY_OPTIONS, placeholder: '-', width: '9rem' },
    { key: 'brand', label: 'Brand', required: true },
    { key: 'sizeMl', label: 'Size', kind: 'snippet', cell: sizeCell, width: '10.5rem', required: true,
      parse: (t, row) => { const s = parseSize(t, row.sizeUnit); if (s.ml !== '') row.sizeUnit = s.unit; return s.ml; } },
    { key: 'unitsPerCase', label: 'Units per case', kind: 'number', step: 1, min: 1, width: '7.5rem', required: true },
    { key: 'pack', label: 'Package', width: '8.5rem', value: (r) => (r.unitsPerCase !== '' && r.sizeMl !== '' ? packLabel(Number(r.unitsPerCase), Number(r.sizeMl), r.sizeUnit) : '-') },
    { key: 'price', label: 'Price per case (USD)', kind: 'number', step: 0.01, min: 0, width: '9.5rem' },
    { key: 'sku', label: 'SKU', width: '8rem' },
  ];
  /** Enter in the size moves on to units per case (and never sends the form). */
  function sizeKey(e: KeyboardEvent, i: number) {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    (dlg?.querySelector(`[data-r="${i}"][data-k="unitsPerCase"]`) as HTMLElement | null)?.focus();
  }
</script>

<dialog class="sheet goods" bind:this={dlg} aria-label="Add goods">
  <form class="body stack" onsubmit={save} novalidate>
    <h3>Add goods</h3>
    <div class="field sup">
      <label for="gr-sup">Supplier</label>
      <div class="combo">
        <input id="gr-sup" class="input" bind:this={supInput} role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded={sopen} aria-controls="gr-sups"
          aria-activedescendant={sopen && shownSups[sact] ? `gr-sup-${shownSups[sact].id}` : undefined} aria-invalid={touched && check.supplier} aria-describedby={touched && check.supplier ? 'gr-sup-e' : undefined}
          placeholder="Search code, city or country" value={sopen ? sq : chosen ? supText(chosen) : ''}
          onfocus={() => { sq = ''; sact = Math.max(0, shownSups.findIndex((s) => s.id === supplierId)); sopen = true; }}
          oninput={(e) => { sq = (e.currentTarget as HTMLInputElement).value; sact = 0; sopen = true; }}
          onblur={() => { sopen = false; sq = ''; }} onkeydown={supKey} onclick={() => (sopen = true)} />
        {#if sopen}
          <ul class="opts" id="gr-sups" role="listbox" aria-label="Suppliers">
            {#each shownSups as s, k (s.id)}
              <li id="gr-sup-{s.id}" role="option" aria-selected={s.id === supplierId} class:on={k === sact} onpointerdown={(e) => { e.preventDefault(); pickSup(s); }}>
                <strong>{s.code}</strong> <span class="muted">{s.city}, {s.country}</span>
              </li>
            {:else}
              <li class="none" role="option" aria-selected="false" aria-disabled="true">No supplier matches</li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if touched && check.supplier}<span class="err" id="gr-sup-e">Pick the supplier</span>{/if}
    </div>
    <LineGrid label="Goods to add" {columns} bind:rows {newRow} {errors} min={1} max={100} addLabel="Add row" minWidth="1160px" disabled={busy} />
    {#if other.length}<p class="error" role="alert">{other.join('. ')}</p>{/if}
    <div class="row foot">
      <button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>{n ? `Add ${what(n)}` : 'Add goods'}</button>
    </div>
  </form>
</dialog>

{#snippet sizeCell(r: GoodsRow, i: number)}
  <!-- the grid moves focus to [data-r][data-k]: the wrapper passes it on to the number, and Enter moves on -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="size-cell" data-r={i} data-k="sizeMl" tabindex="-1" role="group"
    onfocus={(e) => { if (e.target === e.currentTarget) (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus(); }} onkeydown={(e) => sizeKey(e, i)}>
    <SizeInput bind:ml={r.sizeMl} bind:unit={r.sizeUnit} compact label="Size, row {i + 1}" invalid={!!errors[i]?.sizeMl} disabled={busy} />
  </div>
{/snippet}

<style>
  dialog.goods { width: min(1240px, calc(100vw - 16px)); }
  .sup { max-width: 26rem; }
  .combo { position: relative; }
  .opts { position: absolute; z-index: 5; top: calc(100% + 4px); left: 0; right: 0; margin: 0; padding: var(--space-1); list-style: none; max-height: 260px; overflow: auto;
    background: var(--surface-raised); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--elevation-2); }
  .opts li { padding: var(--space-2); border-radius: var(--radius-sm); cursor: pointer; }
  .opts li.on, .opts li:hover { background: var(--surface-sunken); }
  .opts li[aria-selected='true'] strong { color: var(--primary); }
  .opts .none { color: var(--text-muted); cursor: default; }
  .muted { color: var(--text-muted); }
  .err { color: var(--danger); font-size: var(--fs-caption); }
  .size-cell { outline: none; }
  .input[aria-invalid='true'] { border-color: var(--danger); }
  /* MD-9: the buttons stay in view while the form scrolls */
  .foot { position: sticky; bottom: calc(-1 * var(--fp, var(--space-6))); z-index: 1100; justify-content: flex-end; margin: 0 calc(-1 * var(--fp, var(--space-6))) calc(-1 * var(--fp, var(--space-6))); padding: var(--space-3) var(--fp, var(--space-6)) var(--fp, var(--space-6)); background: var(--surface-raised); border-top: 1px solid var(--border); }
  @media (max-width: 600px) { dialog.goods > .body { padding: var(--space-4); --fp: var(--space-4); } }
</style>
