<script lang="ts">
  import { belowSuggested, fullAccess, sellsOwnOnly } from '@btw/api/rules';
  // Sales work page (docs/17 Phase 1): opens on the sales list (latest first) with a strip of the registry's sales figures
  // (same numbers as Home · Sales and Today), filters in the address and one "New sale" action. Charts: Home · Sales.
  // No needs-action default: people come here to record and look up sales; overdue balances are one click (the strip) and
  // on the directors' Today view.
  import { destinationLabel } from '../lib/planning';
  import CompanyMark from '../components/CompanyMark.svelte';
  import { company, GROUP } from '../lib/company.svelte';
  import { scopeEntity } from '../lib/company.svelte';
  import { companyLabel } from '../lib/companies';
  import { watch } from '../lib/load.svelte';
  import ErrorState from '../components/ErrorState.svelte';
  import { amount, clients, inventory, type ClientPayment, type ClientPaymentMethod, lookup, pricing, ref, reports, sales, type Client, type Sale, type SalesReport, type SellingPrice, type StockRow, type User } from '@btw/api';
  import { salesTiles, infoOf } from '../lib/tiles';
  import { PageHeader, SummaryStrip, ActionInCompany, DataTable, Tabs, queryFilters, takeIntent, intentGate, ts, tableQuery, processRows, type Column, type SummaryTile } from '../components/page';
  import { TERMS_DAYS, termsOf } from '@btw/api/metrics';
  import ClientsTab from '../components/ClientsTab.svelte';
  import { sellingPriceAny } from '@btw/api/money';
  import { Badge, fmtDateTime, fmtMoney, fmtNum, say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash from '@lucide/svelte/icons/trash-2';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import ExportMenu from '../components/ExportMenu.svelte';
  import ReturnDialog from '../components/stock/ReturnDialog.svelte';
  import { canSell } from '@btw/api/access';
  let { user }: { params?: any; user: User } = $props();
  const r = ref();
  // V3-24: a warehouse manager sells from their own warehouses at the directors' price; figures come from their own list
  const own = $derived(sellsOwnOnly(user.roles));
  const scoped = $derived(fullAccess(user.roles) || !user.warehouseIds.length ? null : user.warehouseIds);
  const warehouses = $derived(r.warehouses.filter((w) => !scoped || scoped.includes(w.id)));

  let list = $state<Sale[] | null>(null);
  let stock = $state<StockRow[]>([]);
  const f = queryFilters({ show: '', wh: '', status: '', kind: '', cust: '', amount: '', entity: '' });
  // V3-12: Sales | Clients (its own query key, so clearing the sales filters keeps the tab)
  const view = queryFilters({ view: '' });
  const VIEWS = [{ key: 'sales', label: 'Sales' }, { key: 'clients', label: 'Clients' }] as const;
  // V3-8: search (?cust=, kept for old links) + Warehouse / Type / Payment / Amount / Company filters in the table
  const tq = tableQuery(f, { search: 'cust', filters: { wh: 'wh', kind: 'kind', status: 'status', amount: ['amount', 'range'], company: 'entity' } });
  let shown = $state(0);
  // docs/14 B-05: new sale lines start from the directors' selling price (warehouse price, else company price)
  let prices = $state<SellingPrice[]>([]);
  // docs/18: the tiles come from the sales report over every sale (the list holds the latest ones only) — same figures as Home
  let rep = $state<SalesReport | null>(null);
  const DAY = 864e5;
  const monthStart = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); })();
  // WA-26: what was sold in a day, week, month or year, or between two dates. Days are UTC, as in every report.
  type Span = 'day' | 'week' | 'month' | 'year' | 'custom';
  const SPANS: { key: Span; label: string }[] = [{ key: 'day', label: 'Day' }, { key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }, { key: 'year', label: 'Year' }, { key: 'custom', label: 'Custom' }];
  const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const day0 = (s: string) => Date.parse(`${s}T00:00:00Z`);
  let span = $state<Span>('week'), on = $state(ymd(Date.now())), till = $state(ymd(Date.now()));
  const range = $derived.by<[number, number]>(() => {
    const a = day0(on || ymd(Date.now())), d = new Date(a), y = d.getUTCFullYear(), m = d.getUTCMonth();
    if (span === 'week') { const mon = a - ((d.getUTCDay() + 6) % 7) * DAY; return [mon, mon + 7 * DAY]; }
    if (span === 'month') return [Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1)];
    if (span === 'year') return [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)];
    if (span === 'custom') { const b = day0(till || on); return [Math.min(a, b), Math.max(a, b) + DAY]; }
    return [a, a + DAY];
  });
  const dm = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const spanLabel = $derived(range[1] - range[0] === DAY ? (on === ymd(Date.now()) && span === 'day' ? 'today' : dm(range[0])) : span === 'month' ? new Date(range[0]).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : span === 'year' ? String(new Date(range[0]).getUTCFullYear()) : `${dm(range[0])} to ${dm(range[1] - DAY)}`);
  let sold = $state<SalesReport | null>(null), soldErr = $state(false);
  let seq = 0;
  $effect(() => {
    const [a, b] = range; list; const n = ++seq; sold = null; soldErr = false;
    if (own) return;
    reports.sales({ from: new Date(a).toISOString(), to: new Date(b).toISOString() }).then((x) => { if (n === seq) sold = x; }, () => { if (n === seq) soldErr = true; });
  });
  const stillHere = intentGate();
  async function load() {
    // this month to now: the same period as the Today view's Sales card
    [list, stock, prices, clientList, rep] = await Promise.all([sales.list(), inventory.stock(), pricing.list().catch(() => [] as SellingPrice[]), clients.list().catch(() => [] as Client[]), own ? null : reports.sales({ from: new Date(monthStart).toISOString(), to: new Date(Date.now() + DAY).toISOString() }).catch(() => null)]);
    // The screen that is leaving also reloads when the company changes. Only the one still on screen may take the intent.
    if (stillHere() && takeIntent('new-sale')) { view.set('view', ''); openNew(); }
  }
  const w = watch(load);
  const open = (s: Sale) => s.status !== 'Paid' && total(s) - s.paid > 0.005;
  const SHOW: Record<string, (s: Sale) => boolean> = { month: (s) => Date.parse(s.at) >= monthStart, sold: (s) => Date.parse(s.at) >= range[0] && Date.parse(s.at) < range[1], owed: open, overdue: (s) => open(s) && Date.now() - Date.parse(s.at) > termsOf(s) * DAY };
  // the strip (Show) stays here; the table applies search + filters on top. `tableRows` = what the table shows (balances, export)
  // V3-49 (UI-A14): the Day / Week / Month / Year bar chooses the sales in the table too; Owed, Overdue and This month
  // (the strip) look over every date, as their figures do.
  const ALL_DATES = ['owed', 'overdue', 'month'];
  const byDate = $derived(!ALL_DATES.includes(f.values.show));
  const mine = $derived((list ?? []).filter((s) => (!scoped || scoped.includes(s.warehouseId)) && (!byDate || SHOW.sold(s))));
  const rows = $derived(mine.filter((s) => !f.values.show || SHOW[f.values.show]?.(s) !== false));
  const inScope = $derived(mine.length);
  /** the list holds the latest sales only (the API returns at most LIST_CAP); say so when the period reaches past them */
  const LIST_CAP = 200;
  const capped = $derived(!!list && list.length >= LIST_CAP && (!byDate || range[0] < Math.min(...list.map((s) => Date.parse(s.at)))));
  const total = (s: Sale) => s.lines.reduce((a, l) => a + amount(l.qty, l.price), 0);
  const balances = $derived.by(() => {
    const m = new Map<string, number>();
    for (const s of tableRows) { const b = total(s) - s.paid; if (b > 0.005) m.set(s.customer, (m.get(s.customer) ?? 0) + b); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  });

  // docs/18: figures from the sales report over every sale (USD, intercompany removed in the Group view) — same as Home
  const fig = $derived(rep ? salesTiles(rep) : null);
  const usd0 = (n: number) => `USD ${fmtNum(Math.round(n))}`;
  const mineFig = $derived.by(() => {
    const xs = (list ?? []).filter((s) => !scoped || scoped.includes(s.warehouseId));
    const sum = (ys: Sale[]) => ({ v: ys.reduce((a, s) => a + total(s), 0), n: ys.length, c: ys.reduce((a, s) => a + qtyOf(s), 0) });
    const bal = (ys: Sale[]) => ys.reduce((a, s) => a + Math.max(0, total(s) - s.paid), 0);
    return { sold: sum(xs.filter(SHOW.sold)), month: sum(xs.filter(SHOW.month)), owed: bal(xs.filter(SHOW.owed)), overdue: bal(xs.filter(SHOW.overdue)) };
  });
  const tiles = $derived<SummaryTile[]>(own ? [
    { key: 'sold', label: `Sold ${spanLabel === 'today' ? 'today' : ''}`.trim(), value: list ? mineFig.sold.v : null, format: usd0, sub: `${spanLabel === 'today' ? '' : `${spanLabel} · `}${fmtNum(mineFig.sold.n)} sales · ${fmtNum(mineFig.sold.c)} cases` },
    { key: 'month', label: 'Sales this month', value: list ? mineFig.month.v : null, format: usd0, sub: `${fmtNum(mineFig.month.n)} sales · ${fmtNum(mineFig.month.c)} cases` },
    { key: 'owed', label: 'Owed by customers', value: list ? mineFig.owed : null, format: usd0, sub: 'of your sales' },
    { key: 'overdue', label: 'Overdue', value: list ? mineFig.overdue : null, format: usd0, status: mineFig.overdue ? 'warn' : undefined, statusLabel: mineFig.overdue ? 'Chase' : undefined, sub: 'past each client\'s credit days' },
  ] : [
    { key: 'sold', label: `Sold ${spanLabel === 'today' ? 'today' : ''}`.trim(), value: sold ? sold.totals.revenue : null, format: usd0, sub: sold ? `${spanLabel === 'today' ? '' : `${spanLabel} · `}${fmtNum(sold.totals.orders)} sales · ${fmtNum(sold.totals.cases)} cases` : soldErr ? 'Could not be read' : undefined, info: infoOf('sales') },
    { key: 'month', label: 'Sales this month', value: fig?.sales ?? null, format: usd0, sub: rep ? `${fmtNum(rep.totals.orders)} sales · ${fmtNum(rep.totals.cases)} cases` : undefined, info: infoOf('sales') },
    { key: 'owed', label: 'Owed by customers', value: fig?.owed ?? null, format: usd0, sub: balances.length ? `${balances.length} customers in this list` : undefined, info: infoOf('owed') },
    { key: 'overdue', label: 'Overdue', value: fig?.overdue ?? null, format: usd0, status: fig?.overdue ? 'warn' : undefined, statusLabel: fig?.overdue ? 'Chase' : undefined, sub: 'past each client\'s credit days', info: infoOf('overdue') },
  ]);
  function clearAll() { f.clear(); }
  const exportRows = () => [['Sale No.', 'Date', 'Warehouse', 'Customer', 'Type', 'SKU', 'Qty (cases)', 'Price (USD)', 'Amount (USD)', 'Paid (USD)', 'Status'],
    ...tableRows.flatMap((s) => s.lines.map((l) => [s.ref, s.at.slice(0, 10), lookup.warehouse(s.warehouseId)!.name, s.customer, s.kind, lookup.product(l.productId)!.sku, l.qty, l.price, amount(l.qty, l.price), s.paid, s.status]))];

  const kindTone = (k: Sale['kind']) => (k === 'Credit' ? 'warning' : k === 'Batch' ? 'info' : 'neutral');
  const qtyOf = (s: Sale) => s.lines.reduce((a, l) => a + l.qty, 0);
  const columns = $derived<Column<Sale>[]>([
    ...(company.active === GROUP ? [{ key: 'company', label: 'Company', value: (s: Sale) => companyLabel(s.entityId), cell: companyCell, hideBelow: 760, mobile: false as const, filter: 'select' as const, filterValue: (s: Sale) => s.entityId, filterLabel: (id: string) => companyLabel(id) }] : []),
    { key: 'ref', label: 'Sale No.', sticky: true, value: (s) => s.ref, class: 'mono small nowrap' },
    { key: 'at', label: 'Date', sortValue: (s) => ts(s.at), csv: (s) => s.at.slice(0, 16).replace('T', ' '), cell: dateCell, class: 'small nowrap' },
    { key: 'wh', label: 'Warehouse', value: (s) => destinationLabel(s.warehouseId), class: 'small', hideBelow: 1000, filter: 'select', filterValue: (s) => s.warehouseId, filterLabel: (id) => destinationLabel(id) },
    { key: 'customer', label: 'Client', value: (s) => s.customer },
    { key: 'kind', label: 'Type', value: (s) => s.kind, cell: kindCell, filter: 'select' },
    { key: 'lines', label: 'Brand · Package', sortable: false, csv: (s) => s.lines.map((l) => `${lookup.product(l.productId)?.brand} ${lookup.product(l.productId)?.pack}`).join('; '), cell: linesCell, class: 'small', hideBelow: 1300 },
    { key: 'qty', label: 'Qty', align: 'right', sortValue: qtyOf, value: (s) => fmtNum(qtyOf(s)), csv: qtyOf, total: (l) => fmtNum(l.reduce((a, s) => a + qtyOf(s), 0)) },
    { key: 'amount', label: 'Amount (USD)', align: 'right', filter: 'range', sortValue: total, value: (s) => fmtNum(total(s), 2), csv: (s) => Math.round(total(s) * 100) / 100, total: (l) => fmtNum(l.reduce((a, s) => a + total(s), 0), 2) },
    { key: 'paid', label: 'Paid', align: 'right', hideBelow: 1000, sortValue: (s) => s.paid, value: (s) => fmtNum(s.paid, 2), csv: (s) => s.paid, total: (l) => fmtNum(l.reduce((a, s) => a + s.paid, 0), 2) },
    { key: 'status', label: 'Payment', value: (s) => s.status, cell: statusCell, mobile: 'aside', filter: 'select' },
    { key: 'pay', label: '', sortable: false, csv: false, stickyEnd: true, cell: payCell, mobile: 'actions' }, // V3-49 (UI-A3)
  ]);
  const tableRows = $derived(processRows({ rows, columns, rowKey: (s) => s.id, sort: null, search: f.values.cust, filters: tq.filters.get() }).rows);

  // New sale dialog
  let dialog = $state<HTMLDialogElement>();
  let wh = $state('');
  let customer = $state('Walk-in');
  let clientList = $state<Client[]>([]);
  // V3-12: the client is picked from the company's clients; a new name is added as a client when the sale is saved
  const saleEntity = $derived(scopeEntity());
  const pickable = $derived(clientList.filter((c) => c.active && (!saleEntity || c.entityId === saleEntity)));
  const key = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase();
  const picked = $derived(pickable.find((c) => key(c.name) === key(customer)) ?? null);
  const offDuty = $derived(clientList.find((c) => !c.active && (!saleEntity || c.entityId === saleEntity) && key(c.name) === key(customer)) ?? null);
  let kind = $state<Sale['kind']>('Cash');
  let lines = $state<{ productId: string; qty: number; price: number }[]>([]);
  let paid = $state(0);
  let payMethod = $state<ClientPaymentMethod>('Cash');
  let override = $state(false);
  let error = $state('');
  let busy = $state(false);
  const avail = (pid: string) => stock.find((x) => x.warehouseId === wh && x.productId === pid)?.closing ?? 0;
  const inStock = $derived(stock.filter((x) => x.warehouseId === wh && x.closing > 0 && (!own || x.entityId === scopeEntity())));
  const saleTotal = $derived(lines.reduce((a, l) => a + amount(l.qty || 0, l.price || 0), 0));
  const markup = 1.35; // fallback when no selling price is set yet: supplier price × 1.35
  const sellPrice = (pid: string) => (own ? sellingPriceAny(prices, [scopeEntity() ?? ''], wh, pid) ?? 0 : sellingPriceAny(prices, stock.filter((x) => x.warehouseId === wh && x.productId === pid).map((x) => x.entityId), wh, pid) ?? Math.round(lookup.price(pid) * markup * 100) / 100);
  // V3-67: the price to suggest from the landing cost at this warehouse (landing ÷ (1 − target margin)); prices stay as set
  const suggested = (pid: string) => stock.find((x) => x.warehouseId === wh && x.productId === pid && (!own || x.entityId === scopeEntity()) && x.suggestedPrice)?.suggestedPrice ?? null;
  // V3-83: a line priced under the suggested price is flagged; Save asks once, listing those lines (the sale is not refused)
  const under = (l: { productId: string; price: number }) => belowSuggested(l.price, suggested(l.productId));
  const underLines = $derived(lines.filter((l) => l.qty > 0 && under(l)));
  const underKey = $derived(underLines.map((l) => `${l.productId}:${l.price}`).join('|'));
  let confirmedUnder = $state('');
  function addLine() { const p = inStock.find((x) => !lines.some((l) => l.productId === x.productId)) ?? inStock[0]; if (p) lines.push({ productId: p.productId, qty: 0, price: sellPrice(p.productId) }); }
  function openNew() { wh = warehouses[0]?.id ?? ''; customer = 'Walk-in'; kind = 'Cash'; lines = []; paid = 0; payMethod = 'Cash'; override = false; error = ''; confirmedUnder = ''; addLine(); dialog?.showModal(); }
  function changeWh() { lines = []; addLine(); }
  $effect(() => { if (kind === 'Cash') paid = saleTotal; });
  // V3-12 step 2: Record payment on a sale that still owes money (paid amount and status follow; Cash counts it on its date)
  const METHODS: ClientPaymentMethod[] = ['Cash', 'Mobile money', 'Bank'];
  // V3-43: the payment history and the new sale lines on DataTable (plain)
  const payCols: Column<ClientPayment>[] = [
    { key: 'at', label: 'Paid before', sortValue: (x) => ts(x.at), value: (x) => fmtDateTime(x.at), class: 'small' },
    { key: 'how', label: 'How', value: (x) => [x.method ?? '-', x.reference].filter(Boolean).join(' · '), class: 'small' },
    { key: 'usd', label: 'USD', align: 'right', sortValue: (x) => x.amount, value: (x) => fmtNum(x.amount, 2), class: 'small' },
  ];
  type Line = (typeof lines)[number];
  const lineIds = new WeakMap<Line, string>();
  let lineN = 0;
  const lineKey = (l: Line) => { let k = lineIds.get(l); if (!k) lineIds.set(l, (k = String(++lineN))); return k; };
  const lineCols: Column<Line>[] = [
    { key: 'product', class: 'c-product', label: 'Brand · Package', sortable: false, cell: lineProduct },
    { key: 'avail', class: 'c-avail', label: 'Available', align: 'right', sortable: false, cell: lineAvail },
    { key: 'qty', class: 'c-qty', label: 'Qty', align: 'right', sortable: false, cell: lineQty },
    { key: 'price', class: 'c-price', label: 'Price', align: 'right', sortable: false, cell: linePrice },
    { key: 'amount', class: 'c-amount', label: 'Amount', align: 'right', sortable: false, value: (l) => fmtNum(amount(l.qty || 0, l.price || 0), 2), total: () => fmtNum(saleTotal, 2) },
    { key: 'remove', class: 'c-remove', label: '', sortable: false, cell: lineRemove },
  ];
  const balanceOf = (s: Sale) => Math.max(0, Math.round((total(s) - s.paid) * 100) / 100);
  const canPay = (s: Sale) => open(s) && user.roles.some((r) => r === 'director' || r === 'accounts' || r === 'sales' || r === 'admin' || (r === 'receiver' && user.warehouseIds.includes(s.warehouseId)));
  let payDialog = $state<HTMLDialogElement>();
  // V3-87: goods a client brings back (the people who sell at that warehouse)
  const canReturn = (s: Sale) => !s.counterpartyEntityId && s.lines.some((l) => l.qty > 0) && canSell(user, s.warehouseId);
  let returning = $state(false);
  let retSale = $state<Sale | null>(null);
  function openReturn(s: Sale) { retSale = s; returning = true; }
  let paying = $state<Sale | null>(null);
  let payHist = $state<ClientPayment[]>([]);
  let pf = $state({ amount: 0, method: 'Cash' as ClientPaymentMethod, reference: '', date: '' });
  let payError = $state('');
  const today = () => new Date().toISOString().slice(0, 10);
  async function openPay(s: Sale) {
    paying = s; payError = ''; payHist = [];
    pf = { amount: balanceOf(s), method: 'Cash', reference: '', date: today() };
    payDialog?.showModal();
    payHist = await sales.payments(s.id).catch(() => []);
  }
  async function savePay(e: Event) {
    e.preventDefault(); if (!paying) return; payError = ''; busy = true;
    try {
      // a date other than today is taken at noon UTC so it stays on that day in every time zone we work in
      const at = pf.date && pf.date !== today() ? `${pf.date}T12:00:00.000Z` : undefined;
      const r = await sales.recordPayment(paying.id, { amount: Number(pf.amount), method: pf.method, reference: pf.reference.trim() || undefined, at });
      payDialog?.close(); say(r.sale.status === 'Paid' ? `${r.sale.ref} is paid` : `USD ${fmtNum(r.payment.amount, 2)} received · USD ${fmtNum(balanceOf(r.sale), 2)} still owed`);
      w.retry();
    } catch (err) { payError = (err as Error).message; }
    busy = false;
  }
  async function save(e: Event) {
    e.preventDefault(); error = '';
    const ls = lines.filter((l) => l.qty > 0);
    if (!ls.length) { error = 'Enter a quantity on at least one line'; return; }
    if (underKey && confirmedUnder !== underKey) { confirmedUnder = underKey; return; }
    busy = true;
    try {
      if (customer.trim().length < 1) { error = 'Enter the client'; busy = false; return; }
      const s = await sales.create({ entityId: scopeEntity() ?? '', at: new Date().toISOString(), warehouseId: wh, customer: picked?.name ?? customer.trim(), clientId: picked?.id, salespersonId: user.id, kind, lines: $state.snapshot(ls), currency: 'USD', paid, payMethod }, override);
      dialog?.close(); say(`Sale ${s.ref} recorded for ${companyLabel(s.entityId)}, stock reduced`);
    } catch (err) { error = (err as Error).message; }
    busy = false;
  }
</script>

<PageHeader overline="Stock & sales" title="Sales" analysis={own ? undefined : 'sales'}>
  {#snippet secondary()}<ExportMenu name="sales" rows={exportRows} />{/snippet}
  {#snippet primary()}<ActionInCompany label="New sale" what="sale" feature={['sales', 'sales.own']} intent="new-sale" onclick={openNew} />{/snippet}
</PageHeader>
<Tabs label="Sales" tabs={VIEWS} value={view.values.view === 'clients' ? 'clients' : 'sales'} onselect={(k) => view.set('view', k === 'sales' ? '' : k)} />
{#if view.values.view === 'clients'}
  <ClientsTab {user} />
{:else}
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<div class="spans card">
  <div class="sel-seg" role="group" aria-label="Sold in">{#each SPANS as x (x.key)}<button type="button" aria-pressed={span === x.key} onclick={() => (span = x.key)}>{x.label}</button>{/each}</div>
  <label>{span === 'custom' ? 'From' : span === 'day' ? 'Day' : 'Any day in it'} <input class="select" type="date" aria-label={span === 'custom' ? 'From' : 'Date'} bind:value={on} max={ymd(Date.now())} /></label>
  {#if span === 'custom'}<label>To <input class="select" type="date" aria-label="To" bind:value={till} max={ymd(Date.now())} /></label>{/if}
</div>
<SummaryStrip {tiles} bind:value={f.values.show} param="show" label="Sales summary" noun="sales" total={list ? inScope : null} shown={list ? shown : null} />
{#if capped}<p class="caption">The list shows the latest {LIST_CAP} sales. The figures above count every sale.</p>{/if}

<div class="layout">
  <div>

    <DataTable id="sales" label="Sales" noun="sales" rows={list ? rows : null} {columns} rowKey={(s) => s.id} initialSort={{ key: 'at', dir: 'desc' }} filename="sales-list" onclear={clearAll}
      searchable searchPlaceholder="Customer, sale No., brand…" bind:search={tq.search.get, tq.search.set} bind:filters={tq.filters.get, tq.filters.set} bind:shown />
  </div>

  <aside class="card flush">
    <header><h3>Outstanding by customer</h3></header>
    <ul class="list">
      {#each balances as [c, b]}<li><span class="grow">{c}</span><strong class="num">{fmtMoney(b)}</strong></li>{:else}<li class="empty small">No outstanding balances</li>{/each}
    </ul>
  </aside>
</div>
{/if}

{#snippet companyCell(s: Sale)}<span class="cc"><CompanyMark entityId={s.entityId ?? null} size={18} />{companyLabel(s.entityId)}</span>{/snippet}
{#snippet dateCell(s: Sale)}{fmtDateTime(s.at)}{/snippet}
{#snippet kindCell(s: Sale)}<Badge tone={kindTone(s.kind)}>{s.kind}</Badge>{/snippet}
{#snippet linesCell(s: Sale)}{#each s.lines as l}<div style="white-space:nowrap">{lookup.product(l.productId)?.brand}</div><div class="caption">{lookup.product(l.productId)?.pack}{#if l.returned} · {fmtNum(l.returned)} returned{/if}</div>{/each}{/snippet}
{#snippet statusCell(s: Sale)}<Badge status={s.status} />{/snippet}
{#snippet payCell(s: Sale)}{#if canPay(s)}<button class="btn btn-ghost btn-sm nowrap" onclick={(e) => { e.stopPropagation(); openPay(s); }} aria-label="Record payment for {s.ref}">Record payment</button>{/if}{#if canReturn(s)}<button class="btn btn-ghost btn-sm nowrap" onclick={(e) => { e.stopPropagation(); openReturn(s); }} aria-label="Return goods of {s.ref}">Return goods</button>{/if}{/snippet}

{#snippet lineProduct(l: Line)}<select class="select" style="min-width:180px" aria-label="Brand · Package" bind:value={l.productId} onchange={() => (l.price = sellPrice(l.productId))}>{#each inStock as x}<option value={x.productId}>{lookup.product(x.productId)?.brand} · {lookup.product(x.productId)?.pack}</option>{/each}</select><span class="caption av-phone">{fmtNum(avail(l.productId))} available</span>{/snippet}
{#snippet lineAvail(l: Line)}<span class:muted={l.qty <= avail(l.productId)} class:accent-text={l.qty > avail(l.productId)}>{fmtNum(avail(l.productId))}</span>{/snippet}
{#snippet lineQty(l: Line)}<input class="input num" type="number" min="0" step="1" bind:value={l.qty} style="width:80px" aria-label="Qty" aria-invalid={l.qty > avail(l.productId)} />{/snippet}
{#snippet linePrice(l: Line)}<div class="pr"><input class="input num" type="number" step="0.01" bind:value={l.price} style="width:84px" aria-label="Price" disabled={!fullAccess(user.roles)} />{#if suggested(l.productId)}{#if under(l)}<span class="caption sug below" role="status"><TriangleAlert size={14} />Below the suggested USD {fmtNum(suggested(l.productId)!, 2)}</span>{:else}<span class="caption sug">Suggested USD {fmtNum(suggested(l.productId)!, 2)}</span>{/if}{/if}</div>{/snippet}
{#snippet lineRemove(l: Line)}<button type="button" class="btn btn-ghost btn-sm" onclick={() => lines.splice(lines.indexOf(l), 1)} aria-label="Remove"><Trash size={16} /></button>{/snippet}

<ReturnDialog bind:open={returning} sale={retSale} />

<dialog class="sheet" bind:this={payDialog} style="width:min(520px,calc(100vw - 32px))" aria-labelledby="pay-h">
  {#if paying}
  <form class="body stack" onsubmit={savePay}>
    <h3 id="pay-h">Record payment</h3>
    <p class="caption">{paying.customer} · {paying.ref} · total USD {fmtNum(total(paying), 2)} · still owes <strong>USD {fmtNum(balanceOf(paying), 2)}</strong></p>
    <div class="form-grid">
      <label class="field"><span>Amount received (USD)</span><input class="input num" type="number" min="0.01" step="0.01" max={balanceOf(paying)} bind:value={pf.amount} required /></label>
      <label class="field"><span>How paid</span><select class="select" bind:value={pf.method}>{#each METHODS as m}<option>{m}</option>{/each}</select></label>
      <label class="field"><span>Date</span><input class="input" type="date" bind:value={pf.date} min={paying.at.slice(0, 10)} max={today()} /></label>
      <label class="field"><span>Reference</span><input class="input" bind:value={pf.reference} placeholder="Receipt, transaction or slip number" autocomplete="off" /></label>
    </div>
    {#if payHist.length}
      <DataTable plain label="Payments before" rows={payHist} columns={payCols} rowKey={(x) => x.id} />
    {/if}
    {#if payError}<div class="error" role="alert">{payError}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => payDialog?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>Record payment</button></div>
  </form>
  {/if}
</dialog>

<dialog class="sheet" bind:this={dialog} style="width:min(820px,calc(100vw - 32px))">
  <form class="body stack" onsubmit={save}>
    <h3>New sale</h3>
    <div class="form-grid">
      <label class="field"><span>Warehouse</span><select class="select" bind:value={wh} onchange={changeWh}>{#each warehouses as w}<option value={w.id}>{destinationLabel(w.id)}</option>{/each}</select></label>
      <label class="field"><span>Client</span><input class="input" bind:value={customer} list="clients" autocomplete="off" aria-describedby="client-hint" />
        <small id="client-hint" class="caption" class:warn={!!offDuty}>{#if offDuty}{offDuty.name} is deactivated{:else if picked}{picked.termsDays === 0 ? 'Pays at once' : `${picked.termsDays} credit days`}{:else if customer.trim().length >= 1}New client: added with {TERMS_DAYS} credit days{:else}Pick or type a client{/if}</small></label>
      <label class="field"><span>Type</span><select class="select" bind:value={kind}><option>Cash</option><option>Credit</option></select></label>
    </div>
    <datalist id="clients">{#each pickable as c (c.id)}<option value={c.name}></option>{/each}</datalist>
    <div class="sl"><DataTable plain label="Sale lines" rows={lines} columns={lineCols} rowKey={lineKey} totalLabel="Total (USD)" /></div>
    <div class="row between">
      <button type="button" class="btn btn-ghost btn-sm" onclick={addLine} disabled={!inStock.length}><Plus size={16} />Add line</button>
      <div class="row">
        {#if paid > 0}<label class="field" style="width:170px"><span>How paid</span><select class="select" bind:value={payMethod}>{#each METHODS as m}<option>{m}</option>{/each}</select></label>{/if}
        <label class="field" style="width:180px"><span>Amount paid (USD)</span><input class="input num" type="number" step="0.01" bind:value={paid} /></label>
      </div>
    </div>
    {#if fullAccess(user.roles)}<label class="row small"><input type="checkbox" bind:checked={override} /> Override stock check (authorised, logged)</label>{/if}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    {#if own && lines.some((l) => l.qty > 0 && !l.price)}<p class="caption warn">A product without a price cannot be sold: ask a director to set it.</p>{/if}
    {#if underKey && confirmedUnder === underKey}<div class="note-under small" role="alert"><TriangleAlert size={16} /><div><strong>{underLines.length === 1 ? '1 line is' : `${underLines.length} lines are`} below the suggested price</strong>
      <ul>{#each underLines as l}<li>{lookup.product(l.productId)?.brand} · {lookup.product(l.productId)?.pack}: USD {fmtNum(l.price || 0, 2)}, suggested USD {fmtNum(suggested(l.productId)!, 2)}</li>{/each}</ul></div></div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{underKey && confirmedUnder === underKey ? 'Record sale anyway' : 'Record sale'}</button></div>
  </form>
</dialog>

<style>
  /* V3-78: on a phone each sale line is a small card: the goods on top, then qty, price and amount with their labels */
  .av-phone { display: none; }
  @media (max-width: 519px) {
    .sl :global(thead), .sl :global(td.c-avail) { display: none; }
    .sl :global(tfoot tr) { display: flex; justify-content: space-between; } .sl :global(tfoot td:not(:first-child):not(:nth-last-child(2))) { display: none; } .sl :global(tfoot td:first-child) { flex: 1; }
    .sl :global(tbody tr) { display: grid; grid-template-columns: 1fr 1.4fr 1fr auto; align-items: end; border-bottom: 1px solid var(--border); }
    .sl :global(td) { display: block; border: 0; padding: 6px 4px; min-width: 0; height: auto; }
    .sl :global(td.c-product) { grid-column: 1 / -1; } .sl :global(td.c-product select) { min-width: 0 !important; width: 100%; }
    .sl :global(tbody td.c-qty)::before { content: 'Qty'; } .sl :global(tbody td.c-price)::before { content: 'Price'; } .sl :global(tbody td.c-amount)::before { content: 'Amount'; }
    .sl :global(tbody td)::before { display: block; font-size: 12px; color: var(--text-muted); text-align: left; }
    .sl :global(td input) { width: 100% !important; }
    .av-phone { display: block; } .sl :global(.pr) { align-items: stretch; } .sl :global(.sug) { white-space: normal; text-align: left; }
  }
  .spans { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-4); padding: var(--space-3); margin-bottom: var(--space-3); }
  .spans label { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-muted); }
  .spans input { width: auto; height: 32px; background-image: none; }
  .spans .sel-seg { max-width: 100%; overflow-x: auto; scrollbar-width: none; }
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: var(--space-4); align-items: start; }
  @media (max-width: 1100px) { .layout { grid-template-columns: minmax(0, 1fr); } }
  .cc { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 13px; }
  .pr { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; } .sug { white-space: nowrap; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li { display: flex; gap: var(--space-3); padding: var(--space-3) var(--space-5); border-bottom: 1px solid var(--border); }
  .list li:last-child { border-bottom: 0; }
  .warn { color: var(--warning); }
  .below { display: inline-flex; align-items: center; gap: 4px; color: var(--warning); font-weight: 500; }
  .note-under { display: flex; gap: var(--space-2); align-items: flex-start; background: var(--warning-subtle); border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); }
  .note-under :global(svg) { color: var(--warning); flex: none; margin-top: 2px; } .note-under ul { margin: 4px 0 0; padding-left: 18px; }
</style>
