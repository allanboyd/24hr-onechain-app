<script lang="ts">
  // V3-87: the stock card, as the client's StockControl sheet. Pick a warehouse and a month: every product's beginning,
  // in, out and ending balance at the running average cost; tap one for its card (Beginning balance, each move, Ending
  // balance). Big actions for the warehouse's daily work, the month's profit, and Close month for the directors.
  // Warehouse managers open Stock here (their warehouses); directors any warehouse. Average, values and profit only for
  // the people who see the landing (managers on their own warehouses). Loaders and drivers: the API answers 403.
  import { lookup, ref, warehouse, type StockCard, type StockCardEntry, type StockCardLine, type StockProfit, type User, type WarehouseStockRow } from '@btw/api';
  import { Badge, fmtDate, fmtNum, say } from '@btw/ui';
  import { canSell, seesWarehouseStock } from '@btw/api/access';
  import { canRaiseReexport, canRecordWarehouse } from '@btw/api/money';
  import { balanceFigures as F, CARD_HEADER, cardSheetRows, monthLabel, monthOf, monthRange, profitSheetRows } from '@btw/api/stockcard';
  import { watch } from '../lib/load.svelte';
  import { can } from '../lib/features';
  import { ask } from '../lib/ask.svelte';
  import { destinationLabel } from '../lib/planning';
  import { companyLabel } from '../lib/companies';
  import { company, GROUP } from '../lib/company.svelte';
  import ErrorState from '../components/ErrorState.svelte';
  import ExportMenu from '../components/ExportMenu.svelte';
  import CountDialog, { type CountLine } from '../components/stock/CountDialog.svelte';
  import ReturnDialog from '../components/stock/ReturnDialog.svelte';
  import { PageHeader, WorkPage, DetailDrawer, EmptyState, DataTable, queryFilters, type Column } from '../components/page';
  import PackageOpen from '@lucide/svelte/icons/package-open';
  import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
  import PackageX from '@lucide/svelte/icons/package-x';
  import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
  import Receipt from '@lucide/svelte/icons/receipt';
  import Wallet from '@lucide/svelte/icons/wallet';
  import Lock from '@lucide/svelte/icons/lock';
  import List from '@lucide/svelte/icons/list';
  let { user }: { params?: any; user: User } = $props();

  const r = ref();
  const warehouses = $derived(r.warehouses.filter((w) => seesWarehouseStock(user, w.id)));
  const director = $derived(user.roles.some((x) => x === 'director' || x === 'admin'));
  const group = $derived(company.active === GROUP);
  const thisMonth = monthOf(Date.now());
  const f = queryFilters({ wh: '', month: '' });
  const wh = $derived(f.values.wh && warehouses.some((w) => w.id === f.values.wh) ? f.values.wh : (user.warehouseIds.find((id) => warehouses.some((w) => w.id === id)) ?? warehouses[0]?.id ?? ''));
  const month = $derived(/^\d{4}-\d{2}$/.test(f.values.month) && f.values.month <= thisMonth ? f.values.month : thisMonth);

  let card = $state<StockCard | null>(null);
  let profit = $state<StockProfit | null>(null);
  const w = watch(async () => {
    if (!wh) { card = null; return; }
    const [a, b] = await Promise.all([warehouse.card({ warehouseId: wh, month }), director ? warehouse.profit(month).catch(() => null) : Promise.resolve(null)]);
    card = a; profit = b;
    if (open && sel) await openLine(sel);
  }, () => [wh, month]);

  const name = (pid: string) => [lookup.product(pid)?.brand ?? pid, lookup.product(pid)?.pack].filter(Boolean).join(' · ');
  const figs = $derived(!!card?.figures);
  const usd = (n: number | null | undefined) => (n == null ? '-' : `USD ${fmtNum(n, 2)}`);
  const num = (n: number | null | undefined) => (n == null || n === 0 ? '-' : fmtNum(n));
  const avg = (n: number | null | undefined) => (n == null ? '-' : fmtNum(n, 2));
  const keyOf = (x: Pick<StockCardLine, 'entityId' | 'productId'>) => `${x.entityId}|${x.productId}`;
  const lines = $derived((card?.lines ?? []).slice().sort((a, b) => name(a.productId).localeCompare(name(b.productId)) || a.entityId.localeCompare(b.entityId)));

  type C = Column<StockCardLine>;
  const n = (get: (x: StockCardLine) => number | null, show: (v: number | null) => string = num, tot = true): Pick<C, 'align' | 'sortValue' | 'value' | 'csv' | 'total'> =>
    ({ align: 'right', sortValue: (x) => get(x) ?? 0, value: (x) => show(get(x)), csv: (x) => get(x) ?? '', total: tot ? (l) => show(l.reduce((a, x) => a + (get(x) ?? 0), 0)) : undefined });
  const columns = $derived<C[]>([
    { key: 'product', label: 'Brand · Package', sticky: true, value: (x) => name(x.productId), cell: productCell, mobile: 'title' },
    ...(group ? [{ key: 'company', label: 'Company', value: (x: StockCardLine) => companyLabel(x.entityId), hideBelow: 1100 }] : []),
    { key: 'begin', label: 'Beginning', ...n((x) => x.begin.qty) },
    { key: 'in', label: 'In', ...n((x) => x.inQty) },
    { key: 'out', label: 'Out', ...n((x) => x.outQty) },
    { key: 'end', label: 'Ending', ...n((x) => x.end.qty), cell: endCell },
    ...(figs ? [
      { key: 'avg', label: 'Average cost', ...n((x) => F(x.end).avg, avg, false) },
      { key: 'value', label: 'Value (USD)', ...n((x) => F(x.end).value, (v) => (v == null ? '-' : fmtNum(v, 2))) },
    ] : []),
  ]);

  // ---- one product's card ----
  let open = $state(false);
  let sel = $state<StockCardLine | null>(null);
  let entries = $state<StockCardEntry[] | null>(null);
  async function openLine(x: StockCardLine) {
    sel = x; open = true; entries = null;
    entries = (await warehouse.card({ warehouseId: wh, month, productId: x.productId, entityId: x.entityId }).catch(() => null))?.entries ?? [];
  }
  const selNow = $derived(sel ? lines.find((l) => keyOf(l) === keyOf(sel!)) ?? sel : null);
  const signed = (e: StockCardEntry) => (e.inQty != null ? `+${fmtNum(e.inQty)}` : `−${fmtNum(e.outQty ?? 0)}`);

  // ---- export in the sheet's columns ----
  const product = (pid: string) => ({ sku: lookup.product(pid)?.sku, name: name(pid) });
  function exportRows(): (string | number)[][] {
    const head = [['Stock control'], ['Warehouse', destinationLabel(wh), 'Month', monthLabel(month)], []];
    if (open && selNow && entries) return [...head, CARD_HEADER, ...cardSheetRows(product(selNow.productId), month, selNow.begin, entries, selNow.end)];
    const list = [['Item', 'Description', ...(group ? ['Company'] : []), 'Beginning', 'In', 'Out', 'Ending', ...(figs ? ['Average cost', 'Value'] : [])],
      ...lines.map((x) => [lookup.product(x.productId)?.sku ?? '', name(x.productId), ...(group ? [companyLabel(x.entityId)] : []), x.begin.qty, x.inQty, x.outQty, x.end.qty, ...(figs ? [F(x.end).avg ?? '', F(x.end).value ?? ''] : [])])];
    return [...head, ...list, ...(card?.profit ? [[], ['Profit for the month of', monthLabel(month)], ...profitSheetRows(card.profit)] : [])];
  }

  // ---- actions ----
  const canRec = $derived(!!wh && canRecordWarehouse(user, wh));
  const sells = $derived(!!wh && canSell(user, wh));
  const moves = $derived(!!wh && can(user, 're-export') && canRaiseReexport(user, wh));
  const money = $derived(can(user, 'warehouse-expenses'));
  let counting = $state(false);
  let countKind = $state<'count' | 'damaged'>('count');
  let held = $state<WarehouseStockRow[]>([]);
  const countLines = $derived<CountLine[]>(held.map((x) => ({ entityId: x.entityId, warehouseId: x.warehouseId, productId: x.productId, held: x.held })));
  async function count(k: 'count' | 'damaged') { countKind = k; held = await warehouse.stock({ warehouseId: wh }).catch(() => []); counting = true; }
  let returning = $state(false);
  let closing = $state(false);
  async function closeMonth(all: boolean) {
    const where = all ? 'every warehouse' : destinationLabel(wh);
    if (!(await ask({ title: `Close ${monthLabel(month)}`, message: `Close ${monthLabel(month)} for ${where}? Entries dated in it will be refused.`, ok: 'Close month' }))) return;
    closing = true;
    try { const r2 = await warehouse.closeMonth({ month, warehouseId: all ? null : wh }); say(r2.closed.length ? `${monthLabel(month)} closed for ${where}` : `${monthLabel(month)} was already closed`); }
    catch (e) { say((e as Error).message); }
    closing = false;
  }
  const months = $derived.by(() => { const out: string[] = []; let m = thisMonth; for (let i = 0; i < 24; i++) { out.push(m); m = monthOf(monthRange(m).from - 1); } return out; });
  const P = $derived(card?.profit ?? null);
  const expenseOnly = $derived(P ? P.totalExpenses : 0);
</script>

<WorkPage>
  {#snippet header()}
    <PageHeader overline="Warehouse" title="Stock card">
      {#snippet secondary()}
        {#if can(user, 'inventory') || can(user, 'warehouse-stock')}<a class="btn btn-secondary" href="#/stock?view=list"><List size={18} aria-hidden="true" />Stock list</a>{/if}
        <ExportMenu name="stock-card" rows={exportRows} />
      {/snippet}
      {#snippet primary()}{#if card?.canClose}<button class="btn btn-primary" disabled={closing} onclick={() => closeMonth(false)}><Lock size={18} aria-hidden="true" />Close month</button>{/if}{/snippet}
    </PageHeader>
  {/snippet}
  {#snippet filters()}
    <div class="bar" role="group" aria-label="Warehouse and month">
      {#if warehouses.length > 1}
        <select class="select" aria-label="Warehouse" value={wh} onchange={(e) => f.set('wh', e.currentTarget.value)}>{#each warehouses as x (x.id)}<option value={x.id}>{destinationLabel(x.id)}</option>{/each}</select>
      {:else if wh}<strong class="one">{destinationLabel(wh)}</strong>{/if}
      <select class="select" aria-label="Month" value={month} onchange={(e) => f.set('month', e.currentTarget.value === thisMonth ? '' : e.currentTarget.value)}>{#each months as m (m)}<option value={m}>{monthLabel(m)}</option>{/each}</select>
      {#if card?.closed}<Badge tone="neutral"><Lock size={14} aria-hidden="true" /> Closed{card.closedAt ? ` ${fmtDate(card.closedAt)}` : ''}</Badge>{/if}
    </div>
  {/snippet}

  <ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

  <div class="acts" role="group" aria-label="Warehouse work">
    {#if canRec}<a class="act" href="#/shipments"><PackageOpen size={22} aria-hidden="true" /><span>Receive</span></a>{/if}
    {#if sells}<a class="act" href="#/sales?do=new-sale"><ShoppingCart size={22} aria-hidden="true" /><span>Record sale</span></a>{/if}
    {#if canRec}<button class="act" onclick={() => count('damaged')}><PackageX size={22} aria-hidden="true" /><span>Damaged</span></button>{/if}
    {#if moves}<a class="act" href="#/re-exports"><ArrowRightLeft size={22} aria-hidden="true" /><span>Transfer</span></a>{/if}
    {#if sells}<button class="act" onclick={() => (returning = true)}><Undo2 size={22} aria-hidden="true" /><span>Return</span></button>{/if}
    {#if canRec}<button class="act" onclick={() => count('count')}><ClipboardCheck size={22} aria-hidden="true" /><span>Count / adjust</span></button>{/if}
    {#if money}<a class="act" href="#/warehouse-expenses"><Receipt size={22} aria-hidden="true" /><span>Expenses</span></a>{/if}
    {#if money}<a class="act" href="#/warehouse-expenses?view=cash"><Wallet size={22} aria-hidden="true" /><span>Cash</span></a>{/if}
  </div>

  {#if P}
    <section class="sum" aria-label="Month summary">
      <div class="card st"><span class="lbl">Gross sales</span><b>{usd(P.grossSales)}</b></div>
      <div class="card st"><span class="lbl">Cost of goods sold</span><b>{usd(P.cogs)}</b></div>
      <div class="card st"><span class="lbl">Gross profit</span><b class:neg={P.grossProfit < 0}>{usd(P.grossProfit)}</b></div>
      <div class="card st"><span class="lbl">Expenses</span><b>{usd(expenseOnly)}</b>{#if P.expenses.length}<span class="caption">{P.expenses.map((x) => `${x.category} ${fmtNum(x.total, 2)}`).join(' · ')}</span>{/if}</div>
      <div class="card st"><span class="lbl">Net profit</span><b class:neg={P.netProfit < 0} class:pos={P.netProfit > 0}>{usd(P.netProfit)}</b></div>
    </section>
  {/if}

  <DataTable id="stock-card" label="Stock card" noun="products" rows={card ? lines : null} {columns} rowKey={keyOf} onrowclick={openLine} selected={open && sel ? keyOf(sel) : null}
    loading={!card && !w.error} filename="stock-card" empty={emptyTable} card={phoneCard} />

  {#if director && profit && profit.rows.length > 1}
    <section class="card flush prof" aria-label="Profit by warehouse">
      <header><h3>Profit by warehouse · {monthLabel(month)}</h3></header>
      <div class="scroll"><table class="table">
        <thead><tr><th>Warehouse</th><th class="r">Gross sales</th><th class="r">Cost of goods sold</th><th class="r">Gross profit</th><th class="r">Expenses</th><th class="r">Net profit</th></tr></thead>
        <tbody>
          {#each profit.rows as x (x.warehouseId)}<tr class:on={x.warehouseId === wh}><td><button class="link" onclick={() => f.set('wh', x.warehouseId)}>{destinationLabel(x.warehouseId)}</button></td><td class="r">{fmtNum(x.grossSales, 2)}</td><td class="r">{fmtNum(x.cogs, 2)}</td><td class="r">{fmtNum(x.grossProfit, 2)}</td><td class="r">{fmtNum(x.totalExpenses, 2)}</td><td class="r" class:neg={x.netProfit < 0}>{fmtNum(x.netProfit, 2)}</td></tr>{/each}
        </tbody>
        {#if profit.total}{@const t = profit.total}<tfoot><tr><th>Total</th><th class="r">{fmtNum(t.grossSales, 2)}</th><th class="r">{fmtNum(t.cogs, 2)}</th><th class="r">{fmtNum(t.grossProfit, 2)}</th><th class="r">{fmtNum(t.totalExpenses, 2)}</th><th class="r" class:neg={t.netProfit < 0}>{fmtNum(t.netProfit, 2)}</th></tr></tfoot>{/if}
      </table></div>
      {#if card?.canClose}<footer><button class="btn btn-secondary btn-sm" disabled={closing} onclick={() => closeMonth(true)}><Lock size={16} aria-hidden="true" />Close {monthLabel(month)} for every warehouse</button></footer>{/if}
    </section>
  {/if}

  {#snippet drawer()}
    <DetailDrawer bind:open title={selNow ? name(selNow.productId) : ''} subtitle={selNow ? `${destinationLabel(wh)} · ${monthLabel(month)}${group ? ` · ${companyLabel(selNow.entityId)}` : ''}` : ''} width={760}>
      {#if selNow}
        <div class="sc">
          <table class="table sheet">
            <thead><tr><th>Date</th><th>Reason</th><th class="r">In</th>{#if figs}<th class="r">Land price</th>{/if}<th class="r">Out</th>{#if figs}<th class="r">Price</th>{/if}<th class="r">Balance</th>{#if figs}<th class="r">Average</th><th class="r">Value</th><th>Credit / Cash</th><th class="r">Selling price</th><th class="r">Sales value</th>{/if}</tr></thead>
            <tbody>
              <tr class="bal"><td>{fmtDate(monthRange(month).from + 12 * 36e5)}</td><td>Beginning balance</td><td></td>{#if figs}<td></td>{/if}<td></td>{#if figs}<td></td>{/if}<td class="r">{fmtNum(selNow.begin.qty)}</td>{#if figs}<td class="r">{avg(F(selNow.begin).avg)}</td><td class="r">{avg(F(selNow.begin).value)}</td><td></td><td></td><td></td>{/if}</tr>
              {#if !entries}<tr><td colspan="12"><div class="skeleton"></div></td></tr>{/if}
              {#each entries ?? [] as e, i (i)}
                <tr>
                  <td class="nowrap">{fmtDate(e.at)}</td><td><span class="nowrap">{e.reason}</span>{#if e.ref && e.ref !== 'Opening balance'}<span class="caption block">{e.note && e.reason === 'Return' ? e.note : e.ref}</span>{/if}</td>
                  <td class="r">{e.inQty != null ? fmtNum(e.inQty) : ''}</td>{#if figs}<td class="r">{e.inCost != null ? fmtNum(e.inCost, 2) : ''}</td>{/if}
                  <td class="r">{e.outQty != null ? fmtNum(e.outQty) : ''}</td>{#if figs}<td class="r">{e.outCost != null ? fmtNum(e.outCost, 2) : ''}</td>{/if}
                  <td class="r"><strong>{fmtNum(e.qty)}</strong></td>
                  {#if figs}<td class="r">{avg(F(e).avg)}</td><td class="r">{avg(F(e).value)}</td><td>{e.sale?.kind ?? ''}</td><td class="r">{e.sale?.price != null ? fmtNum(e.sale.price, 2) : ''}</td><td class="r" class:neg={(e.sale?.value ?? 0) < 0}>{e.sale?.value != null ? fmtNum(e.sale.value, 2) : ''}</td>{/if}
                </tr>
              {/each}
              <tr class="bal"><td>{fmtDate(Math.min(Date.now(), monthRange(month).to - 12 * 36e5))}</td><td>Ending balance</td><td></td>{#if figs}<td></td>{/if}<td></td>{#if figs}<td></td>{/if}<td class="r"><strong>{fmtNum(selNow.end.qty)}</strong></td>{#if figs}<td class="r">{avg(F(selNow.end).avg)}</td><td class="r">{avg(F(selNow.end).value)}</td><td></td><td></td><td></td>{/if}</tr>
            </tbody>
          </table>
        </div>
        {#if entries && !entries.length}<p class="caption">No movements in {monthLabel(month)}</p>{/if}
      {/if}
      {#snippet footer()}
        <button class="btn btn-secondary" onclick={() => (open = false)}>Close</button>
        {#if selNow}<ExportMenu name="stock-card-{lookup.product(selNow.productId)?.sku ?? 'product'}" rows={exportRows} />{/if}
      {/snippet}
    </DetailDrawer>
    <CountDialog bind:open={counting} lines={countLines} warehouseIds={canRec ? [wh] : []} startKind={countKind} />
    <ReturnDialog bind:open={returning} warehouseId={wh} />
  {/snippet}
</WorkPage>

{#snippet productCell(x: StockCardLine)}<span class="nowrap">{lookup.product(x.productId)?.brand}</span> <span class="muted small nowrap">{lookup.product(x.productId)?.pack}</span>{/snippet}
{#snippet endCell(x: StockCardLine)}<strong>{fmtNum(x.end.qty)}</strong>{/snippet}
{#snippet phoneCard(x: StockCardLine)}
  <span class="row between"><strong>{name(x.productId)}</strong><strong>{fmtNum(x.end.qty)}</strong></span>
  {#if group}<span class="caption">{companyLabel(x.entityId)}</span>{/if}
  <span class="small figs"><span>Beginning {fmtNum(x.begin.qty)}</span><span>In {num(x.inQty)}</span><span>Out {num(x.outQty)}</span>{#if figs}<span>Average {avg(F(x.end).avg)}</span><span>{usd(F(x.end).value)}</span>{/if}</span>
{/snippet}
{#snippet emptyTable()}<EmptyState title={`No stock at ${wh ? destinationLabel(wh) : 'this warehouse'} in ${monthLabel(month)}`} compact />{/snippet}

<style>
  .bar { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin-bottom: var(--space-4); }
  .bar .select { width: auto; min-width: 180px; }
  .one { font-size: var(--fs-body); }
  .acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: var(--space-2); margin-bottom: var(--space-4); }
  .act { all: unset; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 76px; padding: var(--space-3); border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--surface); color: var(--text); font-weight: 600; font-size: 14px; text-align: center; cursor: pointer; }
  .act:hover { border-color: var(--primary); color: var(--primary); }
  .act:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .sum { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--space-2); margin-bottom: var(--space-4); }
  .st { display: flex; flex-direction: column; gap: 4px; padding: var(--space-3) var(--space-4); }
  .st .lbl { font-size: var(--fs-label); color: var(--text-muted); font-weight: 600; }
  .st b { font: 800 20px/1.25 var(--ff-display); font-variant-numeric: tabular-nums; }
  .neg { color: var(--danger); } .pos { color: var(--success); }
  .prof { margin-top: var(--space-4); }
  .prof header, .prof footer { padding: var(--space-3) var(--space-4); }
  .prof h3 { margin: 0; font-size: var(--fs-body); }
  .scroll, .sc { overflow-x: auto; }
  .table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
  .table th, .table td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
  .table th { color: var(--text-muted); font-weight: 600; font-size: 12px; white-space: nowrap; }
  .table .r { text-align: right; }
  .table tr.on td { background: var(--primary-subtle); }
  .table tfoot th { color: var(--text); }
  .sheet tr.bal td { background: var(--surface-sunken); font-weight: 600; }
  .link { all: unset; cursor: pointer; color: var(--primary); font-weight: 600; }
  .nowrap { white-space: nowrap; }
  .block { display: block; }
  .figs { display: flex; flex-wrap: wrap; gap: 2px var(--space-3); }
  @media (max-width: 900px) { .sum { grid-template-columns: repeat(2, minmax(0, 1fr)); } .sum .st:last-child { grid-column: 1 / -1; } }
  @media (max-width: 520px) { .bar .select { flex: 1; min-width: 0; } .st b { font-size: 16px; } .acts { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; } .act { min-height: 64px; padding: var(--space-2) 4px; font-size: 12px; gap: 4px; } }
</style>
