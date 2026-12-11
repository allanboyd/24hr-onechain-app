<script lang="ts">
  // Dev gallery for the page kit (docs/17 Phase 1, step 4): a mock Shipments work page built only from the kit —
  // header, summary strip (tiles filter the list through the hash query), filter bar, table / phone cards and the detail
  // drawer — plus the Group-view company picker and the small helpers. Sample data only. Dev and demo builds only.
  import { say, Badge } from '@btw/ui';
  import type { User } from '@btw/api';
  import { showDemoHelpers } from '../lib/mode';
  import { company, GROUP } from '../lib/company.svelte';
  import { companyLabel } from '../lib/companies';
  import {
    PageHeader, SummaryStrip, FilterBar, ChipGroup, ActionInCompany, WorkPage, DetailDrawer, EmptyState, NeedsActionBadge, AnalysisLink,
    queryFilters, DataTable, type Column, type SummaryTile,
  } from '../components/page';
  import SunMoon from '@lucide/svelte/icons/sun-moon';
  import MapIcon from '@lucide/svelte/icons/map';
  import SearchX from '@lucide/svelte/icons/search-x';
  import LineGrid from '../components/LineGrid.svelte';
  import SizeInput from '../components/SizeInput.svelte';
  import type { GridColumn } from '../components/line-grid';
  import { fmtSize, packLabel } from '@btw/api/rules';
  import type { SizeUnit } from '@btw/api';
  let { user }: { user: User } = $props();

  function toggleTheme() {
    const html = document.documentElement;
    const dark = html.getAttribute('data-theme') === 'dark' || (!html.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
    html.setAttribute('data-theme', dark ? 'light' : 'dark');
    try { localStorage.setItem('btw-theme', dark ? 'light' : 'dark'); } catch { /* private mode */ }
  }

  // ── sample shipments (illustrative) ──
  type Row = { id: string; ref: string; co: string; truck: string; driver: string; route: string; at: string; last: number; status: 'On the road' | 'Delayed' | 'At border' | 'Delivered'; border: boolean; noCheckin: boolean; eta: string; goods: string };
  const rows: Row[] = [
    { id: 's1', ref: 'SH-2026-0381', co: 'BTW', truck: 'KCX 412B', driver: 'Peter Otieno', route: 'Nairobi → Goma', at: 'At Malaba border', last: 31, status: 'Delayed', border: true, noCheckin: true, eta: '29 Oct 14:00', goods: 'Tusker Lager 24×330 ml · 1,600 cases' },
    { id: 's2', ref: 'SH-2026-0384', co: 'NUD', truck: 'KDA 220M', driver: 'Joseph Mwangi', route: 'Kampala → Kigali', at: 'Left Katuna', last: 9, status: 'Delayed', border: false, noCheckin: true, eta: '27 Oct 18:30', goods: 'Guinness 24×330 ml · 1,200 cases' },
    { id: 's3', ref: 'SH-2026-0386', co: 'KVD', truck: 'RAD 914C', driver: 'Eric Habimana', route: 'Kigali → Juba', at: 'At Nimule border', last: 3, status: 'At border', border: true, noCheckin: false, eta: '30 Oct 09:00', goods: 'Pilsner Lager 24×500 ml · 900 cases' },
    { id: 's4', ref: 'SH-2026-0387', co: 'BTW', truck: 'KCY 118T', driver: 'Samuel Kiprop', route: 'Mombasa → Kigali', at: 'Left Busia', last: 2, status: 'On the road', border: false, noCheckin: false, eta: '28 Oct 11:00', goods: 'White Cap 24×500 ml · 1,400 cases' },
    { id: 's5', ref: 'SH-2026-0388', co: 'NUD', truck: 'UBF 551K', driver: 'Moses Okello', route: 'Kampala → Goma', at: 'At Mpondwe', last: 14, status: 'Delayed', border: false, noCheckin: true, eta: '28 Oct 20:00', goods: 'Balozi 24×500 ml · 1,000 cases' },
    { id: 's6', ref: 'SH-2026-0390', co: 'BTW', truck: 'KDB 703P', driver: 'David Kamau', route: 'Nairobi → Goma', at: 'Left Eldoret', last: 1, status: 'On the road', border: false, noCheckin: false, eta: '31 Oct 16:00', goods: 'Tusker Lite 24×330 ml · 1,600 cases' },
    { id: 's7', ref: 'SH-2026-0391', co: 'KVD', truck: 'RAE 220A', driver: 'Jean Nshimiyimana', route: 'Kigali → Goma', at: 'Left Musanze', last: 11, status: 'Delayed', border: false, noCheckin: true, eta: '27 Oct 15:00', goods: 'Smirnoff Ice 24×300 ml · 700 cases' },
    { id: 's8', ref: 'SH-2026-0393', co: 'NUD', truck: 'KCZ 664F', driver: 'Daniel Ochieng', route: 'Mombasa → Kampala', at: 'Left Malaba', last: 4, status: 'Delayed', border: false, noCheckin: false, eta: '27 Oct 22:00', goods: 'Senator Keg 50 L · 120 kegs' },
    { id: 's9', ref: 'SH-2026-0376', co: 'BTW', truck: 'KCW 902H', driver: 'Paul Njoroge', route: 'Nairobi → Goma', at: 'Delivered at Goma', last: 26, status: 'Delivered', border: false, noCheckin: false, eta: '25 Oct 10:12', goods: 'Tusker Lager 24×330 ml · 1,600 cases' },
    { id: 's10', ref: 'SH-2026-0379', co: 'KVD', truck: 'RAC 431B', driver: 'Claude Mugisha', route: 'Kigali → Juba', at: 'Delivered at Juba', last: 40, status: 'Delivered', border: false, noCheckin: false, eta: '24 Oct 17:40', goods: 'Guinness 24×500 ml · 800 cases' },
  ];
  const routes = [...new Set(rows.map((r) => r.route))].sort();
  const active = (r: Row) => r.status !== 'Delivered';
  const TEST: Record<string, (r: Row) => boolean> = { road: active, delayed: (r) => r.status === 'Delayed', border: (r) => active(r) && r.border, nocheckin: (r) => active(r) && r.noCheckin };

  // list filters live in the hash query (#/dev/page-kit?show=delayed&route=…) — try reloading with a filter on
  const f = queryFilters({ show: '', route: '', company: '', q: '' });
  const tiles = $derived<SummaryTile[]>([
    { key: 'road', label: 'On the road', value: rows.filter(TEST.road).length, sub: 'of 10 this week', info: 'Trucks loaded and not yet signed for at the warehouse.' },
    { key: 'delayed', label: 'Delayed', value: rows.filter(TEST.delayed).length, status: 'bad', statusLabel: 'Needs action', sub: 'ETA moved', info: 'The ETA is later than planned by more than 6 hours.' },
    { key: 'border', label: 'At a border', value: rows.filter(TEST.border).length, status: 'warn', statusLabel: '1 over plan' },
    { key: 'nocheckin', label: 'No check-in', value: rows.filter(TEST.nocheckin).length, status: 'bad', statusLabel: 'Overdue', sub: 'call the driver' },
  ]);
  const list = $derived(rows.filter((r) => (!f.values.show || TEST[f.values.show]?.(r)) && (!f.values.route || r.route === f.values.route) && (!f.values.company || r.co === f.values.company)
    && (!f.values.q || `${r.ref} ${r.truck} ${r.driver}`.toLowerCase().includes(f.values.q.toLowerCase()))));
  let search = $state(f.values.q);
  $effect(() => { if (search !== f.values.q) f.set('q', search); });
  function clearAll() { f.clear(); search = ''; }

  let open = $state(false);
  let sel = $state<Row | null>(null);
  function show(r: Row) { sel = r; open = true; }
  const tone = (s: Row['status']) => (s === 'Delayed' ? 'bad' : s === 'At border' ? 'warn' : s === 'Delivered' ? 'good' : 'none');

  // V3-43: the sample list on the shared table (phone cards below 640 px of its own width)
  const columns: Column<Row>[] = [
    { key: 'ref', label: 'Shipment', value: (r) => r.ref, cell: refCell, mobile: 'title' },
    { key: 'truck', label: 'Truck', value: (r) => r.truck, cell: truckCell },
    { key: 'route', label: 'Route', class: 'small', value: (r) => r.route },
    { key: 'at', label: 'Last check-in', class: 'small', sortValue: (r) => r.last, value: (r) => r.at, cell: atCell },
    { key: 'status', label: 'Status', value: (r) => r.status, cell: statusCell, mobile: 'aside' },
    { key: 'eta', label: 'ETA', class: 'small nowrap', value: (r) => r.eta },
  ];

  // second strip: money + no data
  const money: SummaryTile[] = [
    { key: 'open', label: 'Open balance', value: 12_430, format: (n) => `USD ${n.toLocaleString('en-US')}`, sub: '9 trips' },
    { key: 'd14', label: 'Over 14 days', value: 3_150, format: (n) => `USD ${n.toLocaleString('en-US')}`, status: 'warn', statusLabel: 'Follow up' },
    { key: 'd30', label: 'Over 30 days', value: 1_250, format: (n) => `USD ${n.toLocaleString('en-US')}`, status: 'bad', statusLabel: 'Overdue', sub: '1 trip' },
    { key: 'noprice', label: 'Price not recorded', value: null },
  ];
  let chip = $state('');

  // V3-52: the editable rows grid and the size input (sample goods lines; nothing is saved)
  type Line = { brand: string; category: string; sizeMl: number | ''; sizeUnit: SizeUnit; units: number | ''; price: number | '' };
  const newLine = (): Line => ({ brand: '', category: '', sizeMl: 330, sizeUnit: 'ml', units: 24, price: '' });
  let lines = $state<Line[]>([
    { brand: 'Tusker Lager cans', category: 'beer', sizeMl: 500, sizeUnit: 'ml', units: 24, price: 14 },
    { brand: "Gordon's Gin", category: 'spirits', sizeMl: 1000, sizeUnit: 'L', units: 12, price: 144 },
    { brand: '', category: 'wine', sizeMl: 750, sizeUnit: 'cl', units: 0, price: 60 },
  ]);
  const usd = (n: number) => `USD ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const lineColumns: GridColumn<Line>[] = [
    { key: 'brand', label: 'Brand', width: '14rem', placeholder: 'e.g. Tusker Lager', required: true },
    { key: 'category', label: 'Category', width: '9rem', kind: 'select', placeholder: 'Pick', options: [{ value: 'beer', label: 'Beer' }, { value: 'spirits', label: 'Spirits' }, { value: 'wine', label: 'Wine' }, { value: 'rtd', label: 'RTD' }] },
    { key: 'size', label: 'Size', width: '10rem', kind: 'snippet', cell: sizeCell },
    { key: 'units', label: 'Units / case', width: '7rem', kind: 'number', min: 1, step: 1, required: true },
    { key: 'pack', label: 'Package', width: '8rem', value: (l) => (l.units && l.sizeMl ? packLabel(Number(l.units), Number(l.sizeMl), l.sizeUnit) : '-') },
    { key: 'price', label: 'Price / case', width: '8rem', kind: 'number', min: 0, step: 0.01, total: (ls) => usd(ls.reduce((a, l) => a + (Number(l.price) || 0), 0)) },
  ];
  const lineErrors = $derived(Object.fromEntries(lines.map((l, i) => [i, { ...(!l.brand.trim() ? { brand: 'Enter the brand' } : {}), ...(!(Number(l.units) > 0) ? { units: 'Whole number, 1 or more' } : {}) }]).filter(([, e]) => Object.keys(e as object).length)));
  let oneMl = $state<number | ''>(750), oneUnit = $state<SizeUnit>('cl');
</script>
{#snippet sizeCell(l: Line, i: number)}<SizeInput bind:ml={l.sizeMl} bind:unit={l.sizeUnit} compact label="Size, row {i + 1}" />{/snippet}

{#snippet refCell(r: Row)}<button type="button" class="linkbtn mono" onclick={(e) => { e.stopPropagation(); show(r); }}>{r.ref}</button><div class="caption">{r.co}</div>{/snippet}
{#snippet truckCell(r: Row)}<strong class="nowrap">{r.truck}</strong><div class="caption">{r.driver}</div>{/snippet}
{#snippet atCell(r: Row)}{r.at}<div class="caption">{r.last} h ago</div>{#if r.noCheckin && active(r)}<NeedsActionBadge n={1} one="check-in overdue" urgent />{/if}{/snippet}
{#snippet statusCell(r: Row)}<Badge status={r.status}>{r.status}</Badge>{/snippet}
{#snippet phoneCard(r: Row)}
  <span class="row between"><strong>{r.truck}</strong><Badge status={r.status}>{r.status}</Badge></span>
  <span class="small">{r.route}</span>
  <span class="caption"><span class="mono">{r.ref}</span> · {r.at} · {r.last} h ago</span>
  {#if r.noCheckin && active(r)}<NeedsActionBadge n={1} one="check-in overdue" urgent />{/if}
{/snippet}

{#if !showDemoHelpers}
  <div class="empty card">The page kit gallery is only available in development and demo builds.</div>
{:else}
<div class="devbar">
  <span class="overline">Developer · page kit</span>
  <span class="caption">Sample data only. You are in <b>{company.active === GROUP ? 'Group view' : companyLabel(company.active)}</b>.</span>
  <button class="btn btn-secondary btn-sm" onclick={toggleTheme}><SunMoon size={16} />Light / dark</button>
</div>

<WorkPage>
  {#snippet header()}
    <PageHeader overline="Logistics" title="Shipments" description="Every truck from loading to signed delivery." analysis="fleet"
      info="Position comes from checkpoint check-ins: the driver app, SMS, geofence or the office. A truck with no check-in for longer than its plan shows under No check-in.">
      {#snippet secondary()}<a class="btn btn-secondary" href="#/shipments?view=map"><MapIcon size={16} aria-hidden="true" />Map view</a>{/snippet}
      {#snippet primary()}<ActionInCompany label="Record a shipment" what="shipment" feature="logistics" onclick={(id) => say(`Record a shipment for ${companyLabel(id)}`)} />{/snippet}
    </PageHeader>
  {/snippet}
  {#snippet strip()}<SummaryStrip {tiles} bind:value={f.values.show} param="show" label="Shipments summary" noun="shipments" total={rows.length} shown={list.length} />{/snippet}
  {#snippet filters()}
    <FilterBar bind:search placeholder="Shipment, truck or driver" active={(f.values.route ? 1 : 0) + (f.values.company ? 1 : 0) + (f.values.show ? 1 : 0)} onclear={clearAll}>
      <label class="field"><span>Route</span><select class="select" value={f.values.route} onchange={(e) => f.set('route', e.currentTarget.value)}><option value="">All routes</option>{#each routes as r}<option value={r}>{r}</option>{/each}</select></label>
      <label class="field"><span>Company</span><select class="select" value={f.values.company} onchange={(e) => f.set('company', e.currentTarget.value)}><option value="">All companies</option><option value="BTW">BTW</option><option value="NUD">NUD</option><option value="KVD">Kivu</option></select></label>
      {#snippet end()}<span class="caption">{list.length} of {rows.length} shipments</span>{/snippet}
    </FilterBar>
  {/snippet}

  <DataTable id="kit-shipments" label="Shipments" noun="shipments" rows={list} {columns} rowKey={(r) => r.id} onrowclick={show} card={phoneCard} filename="sample-shipments">
    {#snippet empty()}<EmptyState title="No shipments match these filters" icon={SearchX} compact><button class="btn btn-secondary btn-sm" onclick={clearAll}>Clear filters</button></EmptyState>{/snippet}
  </DataTable>

  {#snippet drawer()}
    <DetailDrawer bind:open title={sel ? `${sel.truck} · ${sel.ref}` : ''} subtitle={sel ? `${sel.route} · ${sel.driver}` : ''}>
      {#snippet header()}{#if sel}<Badge status={sel.status}>{sel.status}</Badge>{#if sel.noCheckin && active(sel)}<NeedsActionBadge n={1} one="check-in overdue" urgent />{/if}{/if}{/snippet}
      {#if sel}
        <dl class="facts">
          <dt>Company</dt><dd>{sel.co === 'KVD' ? 'Kivu' : sel.co}</dd>
          <dt>Goods</dt><dd>{sel.goods}</dd>
          <dt>Where</dt><dd>{sel.at} · {sel.last} h ago</dd>
          <dt>ETA</dt><dd>{sel.eta} <span class="caption">({tone(sel.status) === 'bad' ? 'later than plan' : 'as planned'})</span></dd>
        </dl>
        <p class="caption">The full shipment page keeps the checkpoint timeline, documents and costs.</p>
      {/if}
      {#snippet footer()}<button class="btn btn-secondary" onclick={() => (open = false)}>Close</button><a class="btn btn-primary" href="#/shipments">Open shipment</a>{/snippet}
    </DetailDrawer>
  {/snippet}
</WorkPage>

<h2 class="sec">Group view — one action, "Which company?"</h2>
<section class="card demo">
  <p class="small muted">Replaces the "Choose a company to record …: BTW / NUD / Kivu" rows. In one company the button acts at once; in Group view it asks
    which company (only the ones you may record for), switches to it and carries on. People without the feature don't see it.</p>
  <div class="row wrapgap">
    <ActionInCompany label="Create purchase order" what="purchase order" feature="purchase-orders" href="#/pos/new" />
    <ActionInCompany label="Record a sale" what="sale" variant="secondary" feature="sales" onclick={(id) => say(`Record a sale for ${companyLabel(id)}`)} cue />
    <ActionInCompany label="Hidden: read-only" when={false} /><span class="caption">(a third button with <code>when=&#123;false&#125;</code> is not shown)</span>
  </div>
</section>

<h2 class="sec">Money strip with a "no data yet" tile · chips · helpers</h2>
<section class="card demo">
  <SummaryStrip tiles={money} sync={false} label="Transport fees summary" />
  <FilterBar active={chip ? 1 : 0} onclear={() => (chip = '')}>
    <ChipGroup label="Payment" bind:value={chip} options={[{ value: 'cash', label: 'Cash', n: 41 }, { value: 'credit', label: 'Credit', n: 12 }, { value: 'part', label: 'Part paid', n: 3 }]} />
  </FilterBar>
  <div class="row wrapgap"><NeedsActionBadge n={3} /><NeedsActionBadge n={1} urgent one="overdue" /><AnalysisLink group="purchasing" /><AnalysisLink group="fees" /></div>
</section>

<h2 class="sec">Rows grid and size input (goods, PO and plan lines)</h2>
<section class="card demo">
  <p class="small muted">One row per line, + or Enter in the last cell adds a row, paste several lines from Excel into a cell. Errors show under the cell. The package is built from the case and the size.</p>
  <LineGrid label="Sample goods lines" columns={lineColumns} bind:rows={lines} newRow={newLine} errors={lineErrors} min={1} addLabel="Add a line" />
  <div class="row wrapgap">
    <div style:width="16rem"><SizeInput bind:ml={oneMl} bind:unit={oneUnit} label="Bottle size" help="Kept in ml for every calculation" /></div>
    <span class="caption">Saved as {oneMl === '' ? '-' : `${oneMl} ml`}, shown as {oneMl === '' ? '-' : fmtSize({ sizeMl: Number(oneMl), sizeUnit: oneUnit })}</span>
  </div>
</section>
{/if}

<style>
  .devbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-4); padding: var(--space-2) var(--space-3); margin-bottom: var(--space-5);
    border: 1px dashed var(--border-strong); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .devbar .btn { margin-left: auto; }
  .sec { font-size: var(--fs-h4); line-height: var(--lh-h4); margin: var(--space-8) 0 var(--space-3); }
  .demo { display: flex; flex-direction: column; gap: var(--space-3); }
  .demo p { margin: 0; max-width: 72ch; }
  .wrapgap { flex-wrap: wrap; gap: var(--space-3); align-items: center; }
  .linkbtn { border: 0; background: none; padding: 0; color: var(--link); font: inherit; cursor: pointer; }
  .linkbtn:hover { text-decoration: underline; }
  .nowrap, .mono { white-space: nowrap; }
  .facts { display: grid; grid-template-columns: max-content 1fr; gap: var(--space-2) var(--space-4); margin: 0 0 var(--space-4); }
  .facts dt { color: var(--text-muted); font-size: var(--fs-label); font-weight: 600; }
  .facts dd { margin: 0; }
</style>
