<script lang="ts">
  import { ask } from '../lib/ask.svelte';
  // docs/14 B-01: warehouse expenses (roles document §9) — offloading, storage, salary, rent, utilities, damaged goods.
  // Receivers record their own warehouses' (Asie: Gisenyi + Goma, Yonas: Juba); directors see and correct all. Monthly
  // totals by category (USD at the approved month rate); the expenses feed landed cost v2 (docs/14 §4).
  // docs/17 Phase 1: work page — opens on this month's expense list with a strip from the metric registry (this month ·
  // vs last month · largest category); the monthly / category charts are on Home · Warehouse.
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { auth, ref, lookup, warehouse, type Currency, type User, type WarehouseExpense, type WarehouseExpenseCategory } from '@btw/api';
  import { fmtDate, fmtNum, say } from '@btw/ui';
  import { CURRENCIES, WAREHOUSE_EXPENSE_CATEGORIES, canEditExpense, expenseTax, expenseTotal, validateExpense } from '@btw/api/money';
  import { PageHeader, SummaryStrip, EmptyState, DataTable, Tabs, queryFilters, readQuery, tableQuery, processRows, ts, type Column, type SummaryTile } from '../components/page';
  import { expenseTiles, infoOf } from '../lib/tiles';
  import WarehouseCashTab from '../components/WarehouseCashTab.svelte';
  import ExportMenu from '../components/ExportMenu.svelte';
  import Boxes from '@lucide/svelte/icons/boxes';
  import House from '@lucide/svelte/icons/house';
  import PackageX from '@lucide/svelte/icons/package-x';
  import PencilLine from '@lucide/svelte/icons/pencil-line';
  import Truck from '@lucide/svelte/icons/truck';
  import Users from '@lucide/svelte/icons/users';
  import Zap from '@lucide/svelte/icons/zap';
  import X from '@lucide/svelte/icons/x';
  import Plus from '@lucide/svelte/icons/plus';
  import SearchX from '@lucide/svelte/icons/search-x';
  import { attempt, watch } from '../lib/load.svelte';
  import { uploadPhoto } from '../lib/upload';
  import FileDrop from '../components/FileDrop.svelte';
  import ErrorState from '../components/ErrorState.svelte';
  let { user }: { params?: any; user: User } = $props();

  const mine = $derived(ref().warehouses.filter((w) => user.roles.some((r) => r === 'director' || r === 'admin') || user.warehouseIds.includes(w.id)));
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = (n: number) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 10); };
  // filters in the address; the list opens on this month (show=month) unless a filter is given
  const hadFilter = ['show', 'wh', 'cat', 'from', 'to', 'q', 'by', 'usd'].some((k) => readQuery(k));
  const f = queryFilters({ show: '', wh: '', cat: '', from: '', to: '', q: '', by: '', usd: '' });
  // V3-12 step 4: Expenses | Cash (cash at start, cash sent to the company account)
  const view = queryFilters({ view: '' });
  const VIEWS = [{ key: 'expenses', label: 'Expenses' }, { key: 'cash', label: 'Cash' }] as const;
  // V3-8: search + Warehouse / Category / By / USD filters in the table; From / To stay (they choose the period loaded)
  const tq = tableQuery(f, { search: 'q', filters: { wh: 'wh', cat: 'cat', by: 'by', usd: ['usd', 'range'] } });
  const one = (v: string) => (v && !v.includes(',') ? v : undefined); // the server takes one warehouse / category
  if (!hadFilter) f.set('show', 'month');
  // the strip covers this month and last month in every warehouse of the person's scope (independent of the list filters)
  let recent = $state<WarehouseExpense[] | null>(null);
  let rows = $state<WarehouseExpense[] | null>(null);
  const w = watch(async () => {
    [rows, recent] = await Promise.all([
      warehouse.expenses({ warehouseId: one(f.values.wh), category: one(f.values.cat) as WarehouseExpenseCategory | undefined, from: f.values.from || monthStart(f.values.show === 'month' || f.values.show === 'top' ? 0 : f.values.show === 'last' ? 1 : 3), to: f.values.to || undefined }),
      warehouse.expenses({ from: monthStart(1) }),
    ]);
  }, () => [f.values.wh, f.values.cat, f.values.from, f.values.to, f.values.show]);
  const usd = (n: number) => `USD ${fmtNum(n)}`;
  const catList = WAREHOUSE_EXPENSE_CATEGORIES.filter((c) => c !== 'Other');
  const CAT_ICON: Record<string, typeof Truck> = { Offloading: Truck, Storage: Boxes, Salary: Users, Rent: House, Utilities: Zap, 'Damaged goods': PackageX };
  // docs/18: strip figures from the registry
  const fig = $derived(expenseTiles(recent ?? []));
  const tiles = $derived<SummaryTile[]>([
    { key: 'month', label: 'This month', value: recent ? fig.month : null, format: usd, info: infoOf('expensesMonth') },
    { key: 'last', label: 'Last month', value: recent ? fig.last : null, format: usd, sub: fig.change === null ? undefined : `${fig.change > 0 ? '+' : ''}${Math.round(fig.change * 100)}% this month vs last`, info: infoOf('expensesLastMonth') },
    { key: 'top', label: 'Largest category', value: recent ? (fig.top?.category ?? null) : null, sub: fig.top ? `${usd(fig.top.usd)} this month` : undefined, info: infoOf('expensesTop') },
  ]);
  const inMonth = (x: WarehouseExpense, n: number) => x.date >= monthStart(n) && x.date < monthStart(n - 1);
  const SHOW: Record<string, (x: WarehouseExpense) => boolean> = { month: (x) => inMonth(x, 0), last: (x) => inMonth(x, 1), top: (x) => inMonth(x, 0) && x.category === fig.top?.category };
  const shown = $derived((rows ?? []).filter((x) => !f.values.show || SHOW[f.values.show]?.(x) !== false));
  const active = $derived(['show', 'wh', 'cat', 'from', 'to', 'q', 'by', 'usd'].filter((k) => f.values[k as 'show'] && f.values[k as 'show'] !== 'all').length);
  const whName = (id: string) => lookup.warehouse(id)?.name ?? id;
  const byName = (id: string) => lookup.user(id)?.name ?? id;
  const cash = (c: string, n: number) => `${c} ${fmtNum(n, c === 'USD' ? 2 : 0)}`;
  const pct = (n?: number) => String(Math.round((n ?? 0) * 100) / 100);
  const columns: Column<WarehouseExpense>[] = [
    { key: 'date', label: 'Date', sortValue: (x) => ts(x.date), csv: (x) => x.date, cell: dateCell, class: 'nowrap small' },
    { key: 'wh', label: 'Warehouse', value: (x) => whName(x.warehouseId), filter: 'select', filterValue: (x) => x.warehouseId, filterLabel: whName },
    { key: 'cat', label: 'Category', value: (x) => x.category, cell: catCell, csv: (x) => (x.detail ? `${x.category}: ${x.detail}` : x.category), filter: 'select' },
    { key: 'amount', label: 'Amount', align: 'right', sortValue: (x) => expenseTotal(x), value: (x) => cash(x.currency, expenseTotal(x)), class: 'nowrap' },
    { key: 'tax', label: 'Tax', align: 'right', sortValue: (x) => x.taxAmount ?? 0, value: (x) => (x.taxAmount ? `${cash(x.currency, x.taxAmount)} (${pct(x.taxRate)}%)` : null), cell: taxCell, class: 'nowrap small', hideBelow: 1000 },
    { key: 'usd', label: 'USD', align: 'right', filter: 'range', sortValue: (x) => x.amountUsd, value: (x) => fmtNum(x.amountUsd, 2), total: (l) => fmtNum(l.reduce((a, x) => a + x.amountUsd, 0), 2) },
    { key: 'ref', label: 'Reference · note', value: (x) => [x.reference, x.note].filter(Boolean).join(' · ') || null, cell: refCell, class: 'small', hideBelow: 900 },
    { key: 'receipt', label: 'Receipt', value: (x) => x.receipt?.name ?? null, cell: receiptCell, class: 'small', hideBelow: 1100 },
    { key: 'by', label: 'By', value: (x) => byName(x.byUserId), class: 'small', filter: 'select', filterValue: (x) => x.byUserId, filterLabel: byName, hideBelow: 1000 },
    { key: 'act', label: '', sortable: false, csv: false, hideable: false, searchable: false, cell: actCell, class: 'nowrap', mobile: 'actions' },
  ];
  // what the table shows (also the export)
  const tableRows = $derived(processRows({ rows: shown, columns, rowKey: (x) => x.id, sort: null, search: f.values.q, filters: tq.filters.get() }).rows);

  // form (add / edit)
  type Form = { id?: string; warehouseId: string; date: string; category: WarehouseExpenseCategory; amount: number | null; taxRate: number | null; currency: Currency; reference: string; note: string; detail: string; receipt?: { id: string; url: string; name: string } | null };
  const blank = (): Form => ({ warehouseId: mine[0]?.id ?? '', date: today, category: 'Offloading', amount: null, taxRate: 0, currency: 'USD', reference: '', note: '', detail: '', receipt: null });
  let form = $state<Form | null>(null);
  let err = $state(''); let busy = $state(false);
  const problems = $derived(form ? validateExpense({ ...form, amount: form.amount ?? undefined, taxRate: form.taxRate ?? 0 }, { warehouseIds: mine.map((x) => x.id) }) : []);
  // V3-68: net as entered, tax at the rate, total with tax
  const sums = $derived(form ? expenseTax(Number(form.amount) || 0, Number(form.taxRate) || 0) : null);
  function edit(x: WarehouseExpense) { form = { id: x.id, warehouseId: x.warehouseId, date: x.date, category: x.category, amount: x.amount, taxRate: x.taxRate ?? 0, currency: x.currency, reference: x.reference ?? '', note: x.note ?? '', detail: x.detail ?? '', receipt: x.receipt ? { id: x.receipt.id, url: x.receipt.url ?? '', name: x.receipt.name } : null }; err = ''; }
  async function photo(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f || !form) return;
    busy = true; err = await attempt(async () => { form!.receipt = await uploadPhoto(f); }); busy = false;
  }
  async function save() {
    if (!form || problems.length) { err = problems.join(' · '); return; }
    busy = true;
    const input = { warehouseId: form.warehouseId, date: form.date, category: form.category, amount: Number(form.amount), taxRate: Number(form.taxRate) || 0, currency: form.currency, reference: form.reference || null, note: form.note || null, detail: form.category === 'Other' ? form.detail.trim() : null,
      receiptFileId: form.receipt?.id ?? null, receiptName: form.receipt?.name ?? null, receiptUrl: form.receipt?.url || null };
    let saved = true;
    err = await attempt(async () => { saved = !!(await withUnusualConfirm((confirmUnusual) => (form!.id ? warehouse.updateExpense(form!.id, { ...input, confirmUnusual }) : warehouse.addExpense({ ...input, confirmUnusual })))); });
    busy = false;
    if (!err && saved) { say(form.id ? 'Expense updated' : 'Expense recorded'); form = null; }
  }
  async function remove(x: WarehouseExpense) {
    if (!(await ask({ title: 'Remove the expense', message: `${x.category} ${x.currency} ${fmtNum(expenseTotal(x))} of ${fmtDate(x.date)}.`, ok: 'Remove', danger: true }))) return;
    const e = await attempt(() => warehouse.deleteExpense(x.id)); if (e) say(e); else say('Expense removed');
  }
  const me = $derived({ ...user, id: auth.me()?.id ?? user.id });
  const listRows = () => [['Date', 'Warehouse', 'Category', 'What it was', 'Net', 'Tax %', 'Tax', 'Amount', 'Currency', 'USD', 'Reference', 'Note', 'Receipt', 'Recorded by'], ...tableRows.map((x) => [x.date, lookup.warehouse(x.warehouseId)?.name ?? '', x.category, x.detail ?? '', x.amount, x.taxRate ?? 0, x.taxAmount ?? 0, expenseTotal(x), x.currency, x.amountUsd, x.reference ?? '', x.note ?? '', x.receipt?.name ?? '', lookup.user(x.byUserId)?.name ?? x.byUserId])];
</script>

<PageHeader overline="Stock & sales" title="Warehouse expenses" analysis="warehouse">
  {#snippet secondary()}{#if view.values.view !== 'cash'}<ExportMenu name="warehouse-expenses" rows={listRows} />{/if}{/snippet}
  {#snippet primary()}{#if mine.length && view.values.view !== 'cash'}<button class="btn btn-primary" onclick={() => { form = blank(); err = ''; }}><Plus size={16} aria-hidden="true" />Record an expense</button>{/if}{/snippet}
</PageHeader>

<Tabs label="Warehouse expenses" tabs={VIEWS} value={view.values.view === 'cash' ? 'cash' : 'expenses'} onselect={(k) => view.set('view', k === 'expenses' ? '' : k)} />
{#if view.values.view === 'cash'}
  <WarehouseCashTab />
{:else}
{#if form}
  <section class="card form-card" aria-label={form.id ? 'Edit expense' : 'New expense'}>
    <header class="fh"><h2>{form.id ? 'Edit expense' : 'New expense'}</h2><button type="button" class="btn btn-ghost btn-sm" aria-label="Close" onclick={() => (form = null)}><X size={18} aria-hidden="true" /></button></header>
    <fieldset class="cats"><legend>What was it for?</legend>
      {#each catList as c (c)}{@const Icon = CAT_ICON[c]}
        <label class="cat" class:on={form.category === c}><input type="radio" name="wh-exp-cat" value={c} bind:group={form.category} /><Icon size={18} aria-hidden="true" /><span>{c}</span></label>
      {/each}
      {#if form.category === 'Other'}
        <!-- svelte-ignore a11y_autofocus -->
        <span class="cat on typed"><PencilLine size={18} aria-hidden="true" /><input bind:value={form.detail} maxlength="80" aria-label="Type the expense" placeholder="Type the expense" autocomplete="off" autofocus /></span>
      {:else}
        <label class="cat"><input type="radio" name="wh-exp-cat" value="Other" bind:group={form.category} /><PencilLine size={18} aria-hidden="true" /><span>Other</span></label>
      {/if}
    </fieldset>
    <div class="grid">
      <div class="field"><label class="label" for="wh-exp-amount">Amount</label>
        <div class="money"><input id="wh-exp-amount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" bind:value={form.amount} /><select aria-label="Currency" bind:value={form.currency}>{#each CURRENCIES as c}<option value={c}>{c}</option>{/each}</select></div></div>
      <label class="field"><span>Tax %</span><input class="input" type="number" min="0" max="100" step="0.01" inputmode="decimal" placeholder="0" bind:value={form.taxRate} /></label>
      <label class="field"><span>Warehouse</span><select class="select" bind:value={form.warehouseId}>{#each mine as x (x.id)}<option value={x.id}>{lookup.warehouse(x.id)?.name}</option>{/each}</select></label>
      <label class="field"><span>Date</span><input class="input" type="date" max={today} bind:value={form.date} /></label>
      <label class="field"><span>Reference</span><input class="input" bind:value={form.reference} maxlength="200" placeholder="Invoice or receipt no." autocomplete="off" /></label>
      <label class="field wide"><span>Note</span><input class="input" bind:value={form.note} maxlength="1000" placeholder="Anything to remember" autocomplete="off" /></label>
      <div class="field"><span class="label">Receipt</span>
        <FileDrop compact label="Receipt" names={form.receipt ? [form.receipt.name] : []} {busy} onchange={photo} onremove={() => (form!.receipt = null)} /></div>
    </div>
    {#if sums}<dl class="sums" aria-label="Total with tax"><div><dt>Net</dt><dd>{cash(form.currency, sums.net)}</dd></div><div><dt>Tax</dt><dd>{cash(form.currency, sums.taxAmount)}</dd></div><div class="tot"><dt>Total</dt><dd>{cash(form.currency, sums.total)}</dd></div></dl>{/if}
    {#if err}<p class="error small" role="alert">{err}</p>{/if}
    <footer class="ff"><button type="button" class="btn btn-ghost" onclick={() => (form = null)}>Cancel</button><button type="button" class="btn btn-primary" disabled={busy} onclick={save}>{form.id ? 'Save changes' : 'Record expense'}</button></footer>
  </section>
{/if}

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<SummaryStrip {tiles} bind:value={f.values.show} param="show" label="Warehouse expenses summary" allValue="all" noun="expenses" shown={rows ? shown.length : null} />


<DataTable id="wh-expenses" label="Warehouse expenses" noun="expenses" rows={rows ? shown : null} {columns} rowKey={(x) => x.id} initialSort={{ key: 'date', dir: 'desc' }} filename="warehouse-expenses-list"
  searchable searchPlaceholder="Category, reference, note, who…" bind:search={tq.search.get, tq.search.set} bind:filters={tq.filters.get, tq.filters.set}>
  {#snippet toolbar()}
    <label class="dt-date"><span class="caption">From</span><input class="input" type="date" value={f.values.from} onchange={(e) => f.set('from', e.currentTarget.value)} /></label>
    <label class="dt-date"><span class="caption">To</span><input class="input" type="date" value={f.values.to} onchange={(e) => f.set('to', e.currentTarget.value)} /></label>
  {/snippet}
  {#snippet empty()}<EmptyState title={active ? 'No expenses match these filters' : 'No expenses recorded yet'} icon={SearchX} compact>{#if active}<button class="btn btn-secondary btn-sm" onclick={() => f.clear()}>Clear filters</button>{/if}</EmptyState>{/snippet}
</DataTable>

{/if}

{#snippet catCell(x: WarehouseExpense)}{#if x.detail}{x.detail}<div class="caption">{x.category}</div>{:else}{x.category}{/if}{/snippet}
{#snippet taxCell(x: WarehouseExpense)}{#if x.taxAmount}{cash(x.currency, x.taxAmount)}<div class="caption">{pct(x.taxRate)}%</div>{:else}<span class="caption">-</span>{/if}{/snippet}
{#snippet dateCell(x: WarehouseExpense)}{fmtDate(x.date)}{/snippet}
{#snippet refCell(x: WarehouseExpense)}{x.reference ?? ''}{#if x.note}<div class="caption">{x.note}</div>{/if}{/snippet}
{#snippet receiptCell(x: WarehouseExpense)}{#if x.receipt}{#if x.receipt.url}<a href={x.receipt.url} target="_blank" rel="noopener">{x.receipt.name}</a>{:else}{x.receipt.name}{/if}{:else}<span class="caption">-</span>{/if}{/snippet}
{#snippet actCell(x: WarehouseExpense)}{#if canEditExpense(me, x)}<button class="btn btn-ghost btn-sm" onclick={() => edit(x)}>Edit</button><button class="btn btn-ghost btn-sm" onclick={() => remove(x)}>Remove</button>{/if}{/snippet}

<style>
  .form-card { margin-bottom: var(--space-4); display: grid; gap: var(--space-5); }
  .fh { display: flex; align-items: center; justify-content: space-between; } .fh h2 { font-size: var(--fs-h4); margin: 0; }
  .cats { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: var(--space-2); }
  .cats legend { padding: 0; margin-bottom: var(--space-2); font-size: var(--fs-label); font-weight: 600; }
  .cat { display: flex; align-items: center; gap: var(--space-2); min-height: 48px; padding: 0 var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); font-weight: 600; cursor: pointer; min-width: 0; position: relative; }
  .cat :global(svg) { flex: none; color: var(--text-muted); }
  .cat:hover { background: var(--surface-sunken); }
  .cat.on { border-color: var(--primary); background: var(--primary-subtle); box-shadow: inset 0 0 0 1px var(--primary); } .cat.on :global(svg) { color: var(--link); }
  .cat input[type='radio'] { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .cat:has(input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .cat:last-child { grid-column: span 2; }
  .cat span { line-height: 1.2; }
  .typed { cursor: text; } .typed input { flex: 1; min-width: 0; height: 46px; border: 0; background: none; color: var(--text); font: inherit; outline: none; }
  .typed input::placeholder { color: var(--text-muted); font-weight: 400; }
  .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-4); }
  .wide { grid-column: span 2; }
  .sums { display: flex; flex-wrap: wrap; gap: var(--space-5); margin: 0; font-variant-numeric: tabular-nums; }
  .sums div { display: flex; gap: var(--space-2); align-items: baseline; } .sums dt { color: var(--text-muted); } .sums dd { margin: 0; font-weight: 600; } .sums .tot dd { font-weight: 700; }
  .money { display: flex; height: var(--control-md); border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); overflow: hidden; }
  .money:focus-within { outline: 2px solid var(--focus-ring); border-color: transparent; }
  .money input { flex: 1; min-width: 0; border: 0; padding: 0 var(--space-3); background: none; color: var(--text); font: inherit; font-weight: 700; font-variant-numeric: tabular-nums; outline: none; }
  .money select { flex: none; border: 0; border-left: 1px solid var(--border); padding: 0 var(--space-2); background: var(--surface-sunken); color: var(--text); font: inherit; font-weight: 600; outline: none; cursor: pointer; }
  .ff { display: flex; justify-content: flex-end; gap: var(--space-2); padding-top: var(--space-4); border-top: 1px solid var(--border); }
  .error { color: var(--danger); }
  .dt-date { display: inline-flex; align-items: center; gap: 6px; }
  .dt-date .input { height: var(--control-sm); width: auto; border-radius: 999px; }
  @media (max-width: 1300px) { .cats { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  @media (max-width: 1000px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .wide { grid-column: auto; } }
  @media (max-width: 640px) { .grid { grid-template-columns: minmax(0, 1fr); } .cats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ff > * { flex: 1; justify-content: center; } }
</style>
