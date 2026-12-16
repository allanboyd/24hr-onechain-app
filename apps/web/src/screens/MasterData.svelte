<script lang="ts">
  import { ask, tell } from '../lib/ask.svelte';
  import { lookup, masterdata, onChange, ref, type User } from '@btw/api';
  import { MASTER_LIMITS } from '@btw/api/static-data';
  import Tabs from '../components/page/Tabs.svelte';
  import { DataTable, type Column } from '../components/page';
  import Pencil from '@lucide/svelte/icons/pencil';
  import History from '@lucide/svelte/icons/history';
  import StaticDialog from '../components/StaticDialog.svelte';
  import { describe } from '../lib/errors';
  import { Badge, fmtDate, fmtNum, say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Upload from '@lucide/svelte/icons/upload';
  import WarehousesTab from '../components/WarehousesTab.svelte';
  import ProvidersTab from '../components/ProvidersTab.svelte';
  import DriversTab from '../components/DriversTab.svelte';
  import { can } from '../lib/features';
  import { destinationLabel } from '../lib/planning';
  import { qp } from '../lib/tab';
  import { checkpointCodes, hasPin } from '@btw/api/rules';
  import type RouteDialogT from '../components/routes/RouteDialog.svelte';
  import type CheckpointDialogT from '../components/routes/CheckpointDialog.svelte';
  import { untrack } from 'svelte';
  import { CATEGORIES, categoryOf, groupProducts, packToConfirm, sourceCode, type Category } from '../lib/products';
  import type GoodsRowsDialogT from '../components/GoodsRowsDialog.svelte';
  import type ImportDialogT from '../components/ImportDialog.svelte';
  import { cleanPack, fmtSize, packLabel } from '@btw/api/rules';
  let { user }: { params?: any; user: User } = $props();
  let v = $state(0);
  $effect(() => onChange(() => v++));
  const r = $derived.by(() => { void v; return ref(); });
  const ALL_TABS = ['Companies', 'Suppliers', 'Goods', 'Received by', 'Providers & trucks', 'Drivers', 'Warehouses', 'Routes & checkpoints'] as const;
  type Tab = (typeof ALL_TABS)[number];
  const TRANSPORT: Tab[] = ['Providers & trucks', 'Drivers'];
  // docs/12 §7: companies, suppliers, goods and receivers — Kabonge and the directors (edit); transport data — edited by
  // them, viewed by Testfie, the loaders and Asie.
  const staticEdit = $derived(can(user, 'master-data.static'));
  const full = $derived(staticEdit || can(user, 'master-data.transport'));
  const tabs = $derived(full ? [...ALL_TABS] : ALL_TABS.filter((t) => TRANSPORT.includes(t)));
  const linked = ({ providers: 'Providers & trucks', trucks: 'Providers & trucks', drivers: 'Drivers', goods: 'Goods', products: 'Goods', suppliers: 'Suppliers', companies: 'Companies', routes: 'Routes & checkpoints', checkpoints: 'Routes & checkpoints' } as Record<string, Tab>)[qp('tab')];
  let tab = $state<Tab>(untrack(() => linked ?? (can(user, 'master-data.static') || can(user, 'master-data.transport') ? 'Companies' : 'Providers & trucks')));
  let sd = $state<StaticDialog>();
  const audit = $derived(can(user, 'audit'));
  // V3-8 batch 2: Suppliers, Companies and Receiving companies on the shared table (search, filters, CSV, phone cards)
  type Sup = (typeof r.suppliers)[number]; type Ent = (typeof r.entities)[number]; type Rc = (typeof r.receivingCompanies)[number];
  const statusOf = (x: { active?: boolean }) => (x.active === false ? 'Deactivated' : 'Active');
  const acts = $derived(staticEdit || audit);
  let sq = $state(''), sf = $state({}), eq = $state(''), ef = $state({}), rq = $state(''), rf = $state({});
  const supCols = $derived<Column<Sup>[]>([
    { key: 'code', label: 'Code', sticky: true, mobile: 'title', value: (x) => x.code, class: 'strong' },
    { key: 'name', label: 'Name', value: (x) => x.name },
    { key: 'city', label: 'City', value: (x) => x.city, hideBelow: 900 },
    { key: 'country', label: 'Country', value: (x) => x.country, filter: 'select' },
    { key: 'email', label: 'Emails', value: (x) => (x.emails?.length ? x.emails : [x.email]).filter(Boolean).join(', ') || '-', class: 'small', hideBelow: 1100 },
    { key: 'lp', label: 'Loading point', value: (x) => lookup.checkpoint(x.checkpointId)?.name ?? '-', class: 'small', hideBelow: 1100 },
    { key: 'goods', label: 'Goods', align: 'right', sortValue: (x) => r.products.filter((p) => p.supplierId === x.id).length, value: (x) => String(r.products.filter((p) => p.supplierId === x.id).length) },
    { key: 'status', label: 'Status', value: statusOf, cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(acts ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: supActs, mobile: 'actions' as const }] : []),
  ]);
  const entCols = $derived<Column<Ent>[]>([
    { key: 'code', label: 'Code', sticky: true, mobile: 'title', value: (x) => x.code, class: 'strong' },
    { key: 'short', label: 'Display name', value: (x) => x.shortName },
    { key: 'name', label: 'Legal name', value: (x) => x.name },
    { key: 'prefix', label: 'PO prefix', value: (x) => x.poPrefix, class: 'mono small', hideBelow: 900 },
    { key: 'cur', label: 'Reporting', value: (x) => x.reportingCurrency, filter: 'select', hideBelow: 900 },
    { key: 'address', label: 'Address', value: (x) => x.address.join(', '), class: 'small', hideBelow: 1100 },
    { key: 'status', label: 'Status', value: statusOf, cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(acts ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: entActs, mobile: 'actions' as const }] : []),
  ]);
  const rcCols = $derived<Column<Rc>[]>([
    { key: 'name', label: 'Received by', sticky: true, mobile: 'title', value: (x) => x.name, class: 'strong' },
    { key: 'countries', label: 'Countries', value: (x) => x.countries.join(', ') },
    { key: 'whs', label: 'Warehouses', value: (x) => r.warehouses.filter((w) => w.receivingCompanyId === x.id).map((w) => destinationLabel(w.id)).join(', ') || '-', class: 'small' },
    { key: 'status', label: 'Status', value: statusOf, cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(acts ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: rcActs, mobile: 'actions' as const }] : []),
  ]);
  async function toggleActive(kind: 'entity' | 'supplier' | 'product' | 'receiving-company', id: string, active: boolean, label: string) {
    if (!active && !(await ask({ title: `Deactivate ${label}`, message: 'It stays in the history but is no longer offered on new orders.', ok: 'Deactivate', danger: true }))) return;
    try {
      const x = { active };
      if (kind === 'entity') await masterdata.saveEntity(id, x); else if (kind === 'supplier') await masterdata.saveSupplier(id, x);
      else if (kind === 'product') await masterdata.saveProduct(id, x); else await masterdata.saveReceivingCompany(id, x);
      say(`${label} ${active ? 'reactivated' : 'deactivated'}`);
    } catch (err) { say(describe(err).message); }
  }
  // V3-65 (GD-1): goods not used anywhere can be deleted; the server refuses one in use and says where it is used
  async function deleteGood(p: Prod) {
    const label = `${p.brand} ${packText(p)}`;
    if (!(await ask({ title: `Delete ${label}`, message: 'It is removed from the goods list and cannot be brought back.', ok: 'Delete', danger: true }))) return;
    try { await masterdata.deleteProduct(p.id); say(`${label} deleted`); } catch (err) { await tell({ tone: 'error', title: `Delete ${label}`, message: describe(err).message }); }
  }
  let route = $state(untrack(() => ref().routes[0].id));
  const sel = $derived(r.routes.find((x) => x.id === route)!);
  const canEdit = $derived(can(user, 'master-data.transport'));
  // V3-51: the route and checkpoint forms load only when first opened (they bring the map)
  let dialogs = $state<{ RouteDialog: typeof RouteDialogT; CheckpointDialog: typeof CheckpointDialogT } | null>(null);
  let rd = $state<RouteDialogT>(), cd = $state<CheckpointDialogT>();
  async function forms() {
    if (!dialogs) { const [a, b] = await Promise.all([import('../components/routes/RouteDialog.svelte'), import('../components/routes/CheckpointDialog.svelte')]); dialogs = { RouteDialog: a.default, CheckpointDialog: b.default }; }
    await new Promise((res) => setTimeout(res, 0));
  }
  // V3-52 (MD-3): "Add goods" opens the rows form, loaded the first time
  let GoodsRows = $state<typeof GoodsRowsDialogT | null>(null), grd = $state<GoodsRowsDialogT>();
  async function addGoods() {
    if (!GoodsRows) GoodsRows = (await import('../components/GoodsRowsDialog.svelte')).default;
    await new Promise((res) => setTimeout(res, 0));
    grd?.open();
  }
  async function editRoute(x: Rt | null) { await forms(); rd?.open(x); }
  async function editCheckpoint(x: Cp | null) { await forms(); await cd?.open(x); }
  function routeSaved(x: Rt) { original[x.id] = x.stops.map((st) => ({ ...st })); timings[x.id] = x.stops.map((st) => ({ ...st })); route = x.id; tErr = ''; }
  // FX-19: the type is not a state, so it has no state colour
  const kindName = (k?: string) => (k ? k[0].toUpperCase() + k.slice(1) : '-');
  // V3-54 (IM-1): "Import from Excel" opens the import dialog, loaded the first time
  let Importer = $state<typeof ImportDialogT | null>(null), imd = $state<ImportDialogT>();
  async function importXls() {
    if (!Importer) Importer = (await import('../components/ImportDialog.svelte')).default;
    await new Promise((res) => setTimeout(res, 0));
    imd?.open(tab === 'Goods' ? 'product' : tab === 'Suppliers' ? 'supplier' : tab === 'Companies' ? 'entity' : 'receiving-company');
  }
  type Prod = (typeof r.products)[number];
  let gq = $state(''), gf = $state({}), cq = $state(''), cf = $state<Record<string, string[]>>(untrack((): Record<string, string[]> => (qp('loc') === 'none' ? { loc: ['No location'] } : {}))), oq = $state(''), of = $state({});
  // V3-52 (MD-4 MD-5 MD-6), V3-57: a confirmed item shows its package label ("12 x 750 ml"), its size with the unit and its
  // units per case; an item without a case size from the client shows the size the sheet gave, or "-". Never "to confirm".
  const packText = (x: Prod) => (packToConfirm(x) ? (sizeKnown(x) ? fmtSize(x) : '-') : cleanPack(x.pack) || packLabel(x.unitsPerCase, x.sizeMl, x.sizeUnit));
  const goodsCols = $derived<Column<Prod>[]>([
    { key: 'brand', label: 'Brand', sticky: true, mobile: 'title', value: (x) => x.brand, class: 'strong' },
    { key: 'pack', label: 'Package', value: packText, cell: packCell },
    { key: 'supplier', label: 'Supplier', value: (x) => sourceCode(x), filter: 'select' },
    { key: 'category', label: 'Category', value: (x) => categoryOf(x), filter: 'select' },
    { key: 'units', label: 'Units / case', align: 'right', sortValue: (x) => (packToConfirm(x) ? -1 : x.unitsPerCase), value: (x) => (packToConfirm(x) ? '-' : fmtNum(x.unitsPerCase)), hideBelow: 1000 },
    { key: 'size', label: 'Size', align: 'right', sortValue: (x) => x.sizeMl ?? -1, value: (x) => ((packToConfirm(x) && !sizeKnown(x)) || !x.sizeMl ? '-' : fmtSize(x)), hideBelow: 1000 },
    { key: 'sku', label: 'SKU', value: (x) => x.sku, class: 'mono small nowrap' },
    { key: 'price', label: 'Price / case', align: 'right', sortValue: (x) => priceOf(x.id)?.price ?? -1, value: (x) => { const pl = priceOf(x.id); return pl ? `${pl.currency} ${fmtNum(pl.price, 2)}` : '-'; }, csv: (x) => priceOf(x.id)?.price ?? '', cell: priceCell },
    { key: 'status', label: 'Status', value: statusOf, cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(acts ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: goodsActs, mobile: 'actions' as const }] : []),
  ]);
  const priceOf = (id: string) => r.priceList.find((x) => x.productId === id);

  type Rt = (typeof r.routes)[number]; type Cp = (typeof r.checkpoints)[number];
  let rtab = $state<'routes' | 'checkpoints'>(untrack(() => (qp('tab') === 'checkpoints' ? 'checkpoints' : 'routes')));
  const routeCols: Column<Rt>[] = [
    { key: 'name', label: 'Route', sticky: true, mobile: 'title', value: (x) => x.name, class: 'strong' },
    { key: 'code', label: 'Code', value: (x) => x.code, class: 'mono small' },
    { key: 'from', label: 'From', value: (x) => lookup.checkpoint(x.stops[0]?.checkpointId)?.name ?? '-', filter: 'select', hideBelow: 1000 },
    { key: 'km', label: 'Distance (km)', align: 'right', sortValue: (x) => x.distanceKm, value: (x) => fmtNum(x.distanceKm) },
    { key: 'stops', label: 'Checkpoints', align: 'right', sortValue: (x) => x.stops.length, value: (x) => String(x.stops.length) },
    { key: 'time', label: 'Planned time', align: 'right', sortValue: (x) => x.stops.at(-1)?.plannedHours ?? 0, value: (x) => fmtH(x.stops.at(-1)?.plannedHours ?? 0) },
  ];
  const cpCols = $derived<Column<Cp>[]>([
    { key: 'name', label: 'Name', sticky: true, mobile: 'title', value: (x) => x.name, class: 'strong' },
    { key: 'code', label: 'SMS code', value: (x) => x.code ?? checkpointCodes(x.name, x.kind)[0] ?? '-', // MD-9: the demo's seeded places carry no stored code
      class: 'mono small', hideBelow: 1100 },
    { key: 'kind', label: 'Type', value: (x) => kindName(x.kind), cell: kindCell, filter: 'select' },
    { key: 'country', label: 'Country', value: (x) => x.country, filter: 'select' },
    // V3-51: a place may have no pin yet; filter "No location" to find them. MD-9: in words, no coordinates on screen
    { key: 'loc', label: 'Location', value: (x) => (hasPin(x) ? 'On the map' : 'No location'), filter: 'select', class: 'small', hideBelow: 1000 },
    { key: 'fence', label: 'Radius', align: 'right', sortValue: (x) => (hasPin(x) ? x.radiusM : -1), value: (x) => (hasPin(x) ? `${fmtNum(x.radiusM)} m` : '-') },
    ...(canEdit || audit ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: cpActs, mobile: 'actions' as const }] : []),
  ]);
  // Route timings (plan §9 item 7)
  const original: Record<string, Rt['stops']> = $state(Object.fromEntries(untrack(() => ref()).routes.map((x) => [x.id, x.stops.map((st) => ({ ...st }))])));
  let timings = $state(structuredClone($state.snapshot(original)));
  // V3-51: a route added or edited elsewhere (another tab, the demo) gets its timings here too
  $effect(() => { for (const x of r.routes) if (!untrack(() => original[x.id]) || JSON.stringify(untrack(() => original[x.id]).map((s) => s.checkpointId)) !== JSON.stringify(x.stops.map((s) => s.checkpointId))) untrack(() => { original[x.id] = x.stops.map((st) => ({ ...st })); timings[x.id] = x.stops.map((st) => ({ ...st })); }); });
  const stops = $derived(timings[route] ?? sel.stops);
  const changed = $derived(JSON.stringify(timings[route]) !== JSON.stringify(original[route]));
  const totalDwell = $derived(stops.reduce((a, st) => a + (st.plannedDwellHours || 0), 0));
  // V3-43: the route timings on the shared table (plain, in route order; the hours are typed in place)
  type StopRow = { st: (typeof stops)[number]; i: number };
  const stopRows = $derived<StopRow[]>(stops.map((st, i) => ({ st, i })));
  const stopCols = $derived<Column<StopRow>[]>([
    { key: 'n', label: '#', align: 'right', sortable: false, value: (x) => x.i + 1 },
    { key: 'cp', label: 'Checkpoint', sortable: false, value: (x) => lookup.checkpoint(x.st.checkpointId)?.name },
    { key: 'kind', label: 'Type', sortable: false, cell: stopKindCell },
    { key: 'hours', label: 'Arrives after (hours)', align: 'right', sortable: false, cell: hoursCell, total: () => `${stops.at(-1)!.plannedHours} h` },
    { key: 'dwell', label: 'Stays (hours)', align: 'right', sortable: false, cell: dwellCell, total: () => `${totalDwell} h` },
    { key: 'fence', label: 'Radius', align: 'right', sortable: false, class: 'small', value: (x) => `${fmtNum(lookup.checkpoint(x.st.checkpointId)?.radiusM ?? 0)} m` },
  ]);
  const borderDwell = $derived(stops.filter((st) => lookup.checkpoint(st.checkpointId)?.kind === 'border').reduce((a, st) => a + (st.plannedDwellHours || 0), 0));
  const fmtH = (h: number) => { const x = Math.round(h); return h >= 24 ? `${Math.floor(x / 24)} d ${x % 24} h` : `${h} h`; };
  let savingT = $state(false), tErr = $state('');
  /** FX-19: the hours are saved with the route (before, they only stayed in the open page). */
  async function saveTimings() {
    const next = stops.map((st) => ({ ...st, plannedHours: Number(st.plannedHours) || 0, plannedDwellHours: Number(st.plannedDwellHours) || 0 }));
    const bad = next.findIndex((st, i) => i > 0 && st.plannedHours < next[i - 1].plannedHours + next[i - 1].plannedDwellHours);
    if (bad > 0) { tErr = `${lookup.checkpoint(next[bad].checkpointId)?.name ?? `Stop ${bad + 1}`}: the truck arrives before it can leave ${lookup.checkpoint(next[bad - 1].checkpointId)?.name ?? `stop ${bad}`}. Check the hours.`; return; }
    savingT = true; tErr = ''; const id = route;
    try { await masterdata.updateRouteStops(id, next); original[id] = next; timings[id] = next.map((st) => ({ ...st })); say('Timings saved'); }
    catch (err) { tErr = describe(err).message; } finally { savingT = false; }
  }
  // The sheet gave a bottle size (e.g. "Chivas 1 L") but no bottles per case: show the size, flag only the case size.
  const sizeKnown = (p: { pack: string }) => /\d\s*(ml|cl|l)\b/i.test(cleanPack(p.pack));
</script>

<div class="page-head">
  <div><div class="overline crumb">Admin</div><h1>{full ? 'Master data' : 'Transport master data'}</h1></div>
  {#if canEdit && tab === 'Routes & checkpoints'}<div class="row">{#if rtab === 'routes'}<button class="btn btn-primary" onclick={() => editRoute(null)}><Plus size={16} />Add route</button>{:else}<button class="btn btn-primary" onclick={() => editCheckpoint(null)}><Plus size={16} />Add checkpoint</button>{/if}</div>{/if}
  {#if staticEdit && (tab === 'Goods' || tab === 'Suppliers' || tab === 'Companies' || tab === 'Received by')}<div class="row"><button class="btn btn-secondary" onclick={importXls}><Upload size={16} />Import from Excel</button><button class="btn btn-primary" onclick={() => (tab === 'Goods' ? addGoods() : sd?.open(tab === 'Suppliers' ? 'supplier' : tab === 'Companies' ? 'entity' : 'receiving-company', null))}><Plus size={16} />Add {tab === 'Goods' ? 'goods' : tab === 'Suppliers' ? 'supplier' : tab === 'Companies' ? 'company' : 'receiving company'}</button></div>{/if}
</div>
<StaticDialog bind:this={sd} />
{#if GoodsRows}<GoodsRows bind:this={grd} />{/if}
{#if Importer}<Importer bind:this={imd} />{/if}
{#if dialogs}<dialogs.RouteDialog bind:this={rd} onsaved={routeSaved} /><dialogs.CheckpointDialog bind:this={cd} />{/if}

<Tabs label="Master data" tabs={tabs.map((t) => ({ key: t, label: t }))} value={tab} onselect={(k) => (tab = k)} />

{#if tab === 'Goods'}
  <p class="caption room">{fmtNum(r.products.length)} products</p>
  <DataTable id="md-goods" label="Goods" noun="products" rows={[...r.products]} columns={goodsCols} rowKey={(x) => x.id} rowClass={(x) => (x.active === false ? 'off' : '')} initialSort={{ key: 'brand', dir: 'asc' }} filename="goods"
    searchable searchPlaceholder="Brand, package, SKU…" bind:search={gq} bind:filters={gf} emptyTitle="No product matches these filters" />
{:else if tab === 'Suppliers'}
  <p class="caption room">{r.suppliers.length} of {MASTER_LIMITS.suppliers} suppliers</p>
  <DataTable id="md-suppliers" label="Suppliers" noun="suppliers" rows={[...r.suppliers]} columns={supCols} rowKey={(x) => x.id} rowClass={(x) => (x.active === false ? 'off' : '')} initialSort={{ key: 'code', dir: 'asc' }} filename="suppliers"
    searchable searchPlaceholder="Code, name, city, email…" bind:search={sq} bind:filters={sf} />
{:else if tab === 'Companies'}
  <p class="caption room">{r.entities.length} of {MASTER_LIMITS.entities} companies</p>
  <DataTable id="md-companies" label="Companies" noun="companies" rows={[...r.entities]} columns={entCols} rowKey={(x) => x.id} rowClass={(x) => (x.active === false ? 'off' : '')} initialSort={{ key: 'code', dir: 'asc' }} filename="companies"
    searchable searchPlaceholder="Code, name, address…" bind:search={eq} bind:filters={ef} />
{:else if tab === 'Received by'}
  <DataTable id="md-receiving" label="Received by" noun="receivers" rows={[...r.receivingCompanies]} columns={rcCols} rowKey={(x) => x.id} rowClass={(x) => (x.active === false ? 'off' : '')} initialSort={{ key: 'name', dir: 'asc' }} filename="receiving-companies"
    searchable searchPlaceholder="Name, country, warehouse…" bind:search={rq} bind:filters={rf} />
{:else if tab === 'Providers & trucks'}
  <ProvidersTab {user} />
{:else if tab === 'Drivers'}
  <DriversTab {user} />
{:else if tab === 'Warehouses'}
  <WarehousesTab {user} />
{:else if tab === 'Routes & checkpoints'}
  <Tabs label="Routes and checkpoints" tabs={[{ key: 'routes', label: 'Routes', n: r.routes.length }, { key: 'checkpoints', label: 'Checkpoints', n: r.checkpoints.length }]} value={rtab} onselect={(k) => (rtab = k as typeof rtab)} />
  {#if rtab === 'routes'}
    <DataTable id="md-routes" label="Routes" noun="routes" rows={[...r.routes]} columns={routeCols} rowKey={(x) => x.id} selected={route} onrowclick={(x) => { route = x.id; tErr = ''; }} initialSort={{ key: 'name', dir: 'asc' }} filename="routes"
      searchable searchPlaceholder="Route or code…" bind:search={oq} bind:filters={of} maxHeight="360px" />
    <div class="stack timings">
      <section class="card flush">
        <header>
          <div><h3>{sel.name}</h3><div class="caption">{sel.code} · {fmtNum(sel.distanceKm)} km · {fmtH(stops.at(-1)!.plannedHours)} in all{borderDwell ? `, ${fmtH(borderDwell)} of it at borders` : ''}</div></div>
          {#if canEdit}<div class="row"><button class="btn btn-secondary btn-sm" onclick={() => editRoute(sel)}><Pencil size={14} />Edit route</button><button class="btn btn-ghost btn-sm" disabled={!changed} onclick={() => { timings[route] = original[route].map((st) => ({ ...st })); tErr = ''; }}>Reset</button><button class="btn btn-primary btn-sm" disabled={!changed || savingT} onclick={saveTimings}>Save timings</button></div>{/if}
        </header>
        {#if tErr}<p class="terr" role="alert">{tErr}</p>{/if}
        <DataTable plain label="Timings of {sel.name}" noun="checkpoints" rows={stopRows} columns={stopCols} rowKey={(x) => x.st.checkpointId} />
      </section>
    </div>
  {:else}
    <DataTable id="md-checkpoints" label="Checkpoints" noun="checkpoints" rows={[...r.checkpoints]} columns={cpCols} rowKey={(x) => x.id} initialSort={{ key: 'name', dir: 'asc' }} filename="checkpoints"
      searchable searchPlaceholder="Name, type, country…" bind:search={cq} bind:filters={cf} />
  {/if}
{/if}

{#snippet stopKindCell(x: StopRow)}<Badge tone="neutral">{kindName(lookup.checkpoint(x.st.checkpointId)?.kind)}</Badge>{/snippet}
{#snippet hoursCell(x: StopRow)}{#if canEdit && x.i > 0}<input class="input num" type="number" min="0" step="0.5" bind:value={x.st.plannedHours} aria-label="Hours to {lookup.checkpoint(x.st.checkpointId)?.name}" />{:else}{x.st.plannedHours}{/if}{/snippet}
{#snippet dwellCell(x: StopRow)}{#if canEdit && x.i < stops.length - 1}<input class="input num" type="number" min="0" step="0.5" bind:value={x.st.plannedDwellHours} aria-label="Hours at {lookup.checkpoint(x.st.checkpointId)?.name}" />{:else}{x.st.plannedDwellHours || '-'}{/if}{/snippet}
{#snippet statusCell(x: { active?: boolean })}{#if x.active === false}<Badge tone="neutral">Deactivated</Badge>{:else}<Badge tone="success">Active</Badge>{/if}{/snippet}
{#snippet packCell(x: Prod)}{packText(x)}{/snippet}
{#snippet priceCell(x: Prod)}{@const pl = priceOf(x.id)}{#if pl}{pl.currency} {fmtNum(pl.price, 2)}{:else}-{/if}{/snippet}
{#snippet cpActs(x: Cp)}<div class="acts">{#if x.kind === 'warehouse'}<span class="caption">In Warehouses</span>{:else if canEdit}<button class="btn btn-ghost btn-sm" onclick={() => editCheckpoint(x)} aria-label="Edit {x.name}"><Pencil size={14} />Edit</button>{/if}{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={x.id}" aria-label="History of {x.name}"><History size={14} /></a>{/if}</div>{/snippet}
{#snippet kindCell(x: Cp)}<Badge tone="neutral">{kindName(x.kind)}</Badge>{/snippet}
{#snippet goodsActs(p: Prod)}<div class="acts">{#if staticEdit}<button class="btn btn-ghost btn-sm" onclick={() => sd?.open('product', p)} aria-label="Edit {p.brand} {packText(p)}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggleActive('product', p.id, p.active === false, `${p.brand} ${packText(p)}`)}>{p.active === false ? 'Reactivate' : 'Deactivate'}</button><button class="btn btn-ghost btn-sm del" onclick={() => deleteGood(p)}>Delete</button>{/if}{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={p.id}" aria-label="History of {p.brand}"><History size={14} /></a>{/if}</div>{/snippet}
{#snippet supActs(s: Sup)}<div class="acts">{#if staticEdit}<button class="btn btn-ghost btn-sm" onclick={() => sd?.open('supplier', s)} aria-label="Edit {s.code}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggleActive('supplier', s.id, s.active === false, s.code)}>{s.active === false ? 'Reactivate' : 'Deactivate'}</button>{/if}{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={s.id}" aria-label="History of {s.code}"><History size={14} /></a>{/if}</div>{/snippet}
{#snippet entActs(e: Ent)}<div class="acts">{#if staticEdit}<button class="btn btn-ghost btn-sm" onclick={() => sd?.open('entity', e)} aria-label="Edit {e.code}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggleActive('entity', e.id, e.active === false, e.shortName || e.code)}>{e.active === false ? 'Reactivate' : 'Deactivate'}</button>{/if}{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={e.id}" aria-label="History of {e.code}"><History size={14} /></a>{/if}</div>{/snippet}
{#snippet rcActs(c: Rc)}<div class="acts">{#if staticEdit}<button class="btn btn-ghost btn-sm" onclick={() => sd?.open('receiving-company', c)} aria-label="Edit {c.name}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggleActive('receiving-company', c.id, c.active === false, c.name)}>{c.active === false ? 'Reactivate' : 'Deactivate'}</button>{/if}{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={c.id}" aria-label="History of {c.name}"><History size={14} /></a>{/if}</div>{/snippet}

<style>
  .timings { margin-top: var(--space-4); }
  .terr { margin: var(--space-3) var(--space-5); padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); font-weight: 600; }
  .timings .input { width: 88px; height: 32px; margin-left: auto; }
  /* rows drawn by DataTable get the class too (V3-8 batch 2) */
  :global(tr.off) { opacity: .55; }
  .acts { display: flex; flex-wrap: nowrap; gap: 2px; justify-content: flex-end; align-items: center; }
  .room { margin: 0 0 var(--space-3); }
  .del { color: var(--danger); }
</style>
