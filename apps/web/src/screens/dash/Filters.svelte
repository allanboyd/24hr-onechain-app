<script lang="ts">
  // Dashboard filters: period first (Today by default), then supplier, route, warehouse, product — only choices
  // inside the person's scope. The company is the switcher in the top bar. Directors also pick a currency.
  import { untrack } from 'svelte';
  import { lookup, type DashFilter, type DashResponse } from '@btw/api';
  import { company, GROUP } from '../../lib/company.svelte';
  import Sheet from '../../components/phone/Sheet.svelte';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import { CODES, currency, setCurrency } from './fmt.svelte';
  import { DEFAULT_PERIOD, PERIODS, customDates, datesOf, type PeriodKey } from './period';
  let {
    filter = $bindable(),
    options,
    money = false,
    embedded = false,
    start = DEFAULT_PERIOD,
    selects = false,
    active = $bindable(false),
    chip = $bindable(''),
  }: {
    filter: DashFilter;
    options: DashResponse['options'] | null;
    money?: boolean;
    /** the period the page opens on */ start?: PeriodKey;
    /** V3-40: warehouse and period as drop-down lists (Home) instead of buttons */ selects?: boolean;
    /** plain field stack for FilterPanel (no filter bar card) */ embedded?: boolean;
    /** true when anything differs from defaults */ active?: boolean;
    /** short label for toolbar chips */ chip?: string;
  } = $props();
  let preset = $state<PeriodKey>(untrack(() => start));
  // WA-7: from and to picked by hand; starts on the range already shown
  let cFrom = $state(''), cTo = $state('');
  function setCustom() { filter = { ...filter, ...customDates(cFrom, cTo) }; }
  function setPreset(k: PeriodKey) {
    preset = k;
    if (k === 'custom') {
      cFrom = filter.from ?? ''; cTo = filter.to ? new Date(Date.parse(`${filter.to}T00:00:00Z`) - 864e5).toISOString().slice(0, 10) : '';
      return;
    }
    filter = { ...filter, ...datesOf(k) };
  }
  const set = (k: keyof DashFilter, v: string) => (filter = { ...filter, [k]: v || undefined });
  const name = {
    suppliers: (id: string) => {
      const s = lookup.supplier(id);
      return s ? `${s.code} · ${s.city}` : id;
    },
    routes: (id: string) => lookup.route(id)?.name ?? id,
    warehouses: (id: string) => lookup.warehouse(id)?.name ?? id,
    products: (id: string) => {
      const p = lookup.product(id);
      return p ? `${p.brand} ${p.pack}` : id;
    },
  };
  const BAR: { key: PeriodKey; label: string }[] = [
    { key: 'today', label: 'Today' },
    { key: '7', label: 'Week' },
    { key: '30', label: '30 days' },
    { key: 'ytd', label: 'Year to date' },
    { key: 'custom', label: 'Custom' },
  ];
  const extra: { k: keyof DashFilter; o: keyof DashResponse['options']; label: string; all: string }[] = [
    { k: 'supplierId', o: 'suppliers', label: 'Supplier', all: 'All suppliers' },
    { k: 'routeId', o: 'routes', label: 'Route', all: 'All routes' },
    { k: 'productId', o: 'products', label: 'Product', all: 'All products' },
  ];
  // WA-4: the API lists the choices left after filtering; keep every choice seen, so picking one never hides the others
  type Opts = DashResponse['options'];
  let seen: Opts = $state({ suppliers: [], routes: [], warehouses: [], products: [] });
  $effect(() => { const o = options; if (!o) return; untrack(() => { for (const k of Object.keys(seen) as (keyof Opts)[]) { const add = o[k].filter((id) => !seen[k].includes(id)); if (add.length) seen[k] = [...seen[k], ...add]; } }); });
  const sorted = (o: keyof Opts) => [...seen[o]].sort((a, b) => name[o](a).localeCompare(name[o](b)));
  const dim = $derived(!!(filter.supplierId || filter.routeId || filter.warehouseId || filter.productId));
  const any = $derived(dim || preset !== start);
  $effect(() => {
    active = any;
    if (!any) chip = '';
    else {
      const p = PERIODS.find((x) => x.key === preset)?.short ?? 'Custom dates';
      chip = dim ? `${p} · filtered` : p;
    }
  });
  // phones: one Filters button with a count; the choices open in a bottom sheet (V3-6 request)
  const mq = matchMedia('(max-width: 600px)');
  let phone = $state(mq.matches), open = $state(false);
  $effect(() => { const on = () => (phone = mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); });
  const count = $derived([filter.supplierId, filter.routeId, filter.warehouseId, filter.productId].filter(Boolean).length + (preset !== start ? 1 : 0));
  export function reset() {
    preset = start;
    filter = { ...datesOf(start) };
  }
</script>

{#snippet dates()}
  <label>From <input class="select" type="date" bind:value={cFrom} max={cTo || undefined} onchange={setCustom} /></label>
  <label>To <input class="select" type="date" bind:value={cTo} min={cFrom || undefined} onchange={setCustom} /></label>
{/snippet}

{#snippet fields()}
  <label>Period <select class="select" value={preset} onchange={(e) => setPreset(e.currentTarget.value as PeriodKey)}>{#each PERIODS as p}<option value={p.key}>{p.label}</option>{/each}<option value="custom">Custom dates</option></select></label>
  {#if preset === 'custom'}{@render dates()}{/if}
  <label>Warehouse <select class="select" value={filter.warehouseId ?? ''} onchange={(e) => set('warehouseId', e.currentTarget.value)}><option value="">All warehouses</option>{#each sorted('warehouses') as id}<option value={id}>{name.warehouses(id)}</option>{/each}</select></label>
  {#each extra as f}
    {#if seen[f.o].length > 1 || filter[f.k]}
      <label
        >{f.label}
        <select class="select" value={filter[f.k] ?? ''} onchange={(e) => set(f.k, e.currentTarget.value)}
          ><option value="">{f.all}</option>{#each sorted(f.o) as id}<option value={id}>{name[f.o](id)}</option>{/each}</select
        ></label
      >
    {/if}
  {/each}
  {#if money}<label>Currency <select class="select" value={currency.code} onchange={(e) => setCurrency(e.currentTarget.value)}>{#each CODES as c}<option>{c}</option>{/each}</select></label>{/if}
  {#if !embedded && any}<button class="btn btn-ghost btn-sm" onclick={reset}>Clear</button>{/if}
  <span class="caption scope">Company: {company.active === GROUP ? 'Group (all companies, read-only)' : (lookup.entity(company.active)?.shortName ?? 'yours')} · change it at the top{#if currency.code !== 'USD' && currency.month} · {currency.code} at the {currency.month} rate{/if}</span>
{/snippet}

{#if embedded}
  <div class="embed" role="group" aria-label="Dashboard filters">
    {@render fields()}
  </div>
{:else if phone}
  <div class="pbar">
    <button type="button" class="btn btn-secondary" aria-haspopup="dialog" onclick={() => (open = true)}><SlidersHorizontal size={18} aria-hidden="true" />Filters{#if count}<span class="cnt">{count}</span>{/if}</button>
    <span class="caption">{preset === 'custom' ? `${cFrom || '-'} to ${cTo || '-'}` : PERIODS.find((x) => x.key === preset)?.label}</span>
  </div>
  <Sheet bind:open label="Filters"><div class="embed sheet">{@render fields()}</div></Sheet>
{:else}
  <div class="fbar card" role="group" aria-label="Dashboard filters">
    <div class="fbar-row" class:even={selects}>
      {#if selects}
        <label>Warehouse
          <select class="select" value={filter.warehouseId ?? ''} onchange={(e) => set('warehouseId', e.currentTarget.value)}><option value="">All warehouses</option>{#each sorted('warehouses') as id (id)}<option value={id}>{name.warehouses(id)}</option>{/each}</select>
        </label>
        <label>Period
          <select class="select" value={preset} onchange={(e) => setPreset(e.currentTarget.value as PeriodKey)}>{#each BAR as c (c.key)}<option value={c.key}>{c.key === 'custom' ? 'Custom dates' : c.label}</option>{/each}</select>
        </label>
      {:else}
      <div class="pick">
        <span>Warehouse</span>
        <div class="sel-seg" role="group" aria-label="Warehouse">
          <button type="button" aria-pressed={!filter.warehouseId} onclick={() => set('warehouseId', '')}>Combined</button>
          {#each sorted('warehouses') as id (id)}<button type="button" aria-pressed={filter.warehouseId === id} onclick={() => set('warehouseId', id)}>{name.warehouses(id)}</button>{/each}
        </div>
      </div>
      <div class="pick">
        <span>Period</span>
        <div class="sel-seg" role="group" aria-label="Period">
          {#each BAR as c (c.key)}<button type="button" aria-pressed={preset === c.key} onclick={() => setPreset(c.key)}>{c.label}</button>{/each}
        </div>
      </div>
      {/if}
      {#if preset === 'custom'}{@render dates()}{/if}
      {#each extra as f (f.k)}
        {#if seen[f.o].length > 1 || filter[f.k]}
          <label>{f.label}
            <select class="select" value={filter[f.k] ?? ''} onchange={(e) => set(f.k, e.currentTarget.value)}><option value="">{f.all}</option>{#each sorted(f.o) as id}<option value={id}>{name[f.o](id)}</option>{/each}</select>
          </label>
        {/if}
      {/each}
      {#if money}<label>Currency <select class="select" value={currency.code} onchange={(e) => setCurrency(e.currentTarget.value)}>{#each CODES as c}<option>{c}</option>{/each}</select></label>{/if}
      {#if any}<button class="btn btn-ghost btn-sm" type="button" onclick={reset}>Clear</button>{/if}
    </div>
  </div>
{/if}

<style>
  input[type='date'].select { background-image: none; padding-right: 8px; }
  .pbar { display: flex; align-items: center; gap: var(--space-3); margin: var(--space-2) 0 var(--space-4); }
  .cnt { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: var(--radius-full); background: var(--primary); color: var(--text-on-primary); font: 700 12px/1 var(--ff-body); }
  .fbar {
    padding: 10px 14px;
    margin: 16px 0 18px;
  }
  .fbar-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px 14px;
    min-width: 0;
  }
  .pick { display: flex; flex-direction: column; justify-content: space-between; gap: 2px; flex: none; min-width: 0; height: 48px; }
  .pick > span, .fbar label { font-size: 11px; font-weight: 600; color: var(--text-muted); line-height: 1.2; }
  /* V3-40: the fields share the whole bar and wrap onto a second line when it gets narrow, never past its edge */
  .fbar label { flex: 1 1 150px; min-width: 128px; height: 48px; justify-content: space-between; }
  /* drop-down lists (Home): an even grid, same width per field on every line */
  .fbar-row.even { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); align-items: end; }
  .fbar-row.even label { min-width: 0; }
  .fbar-row.even .btn { justify-self: start; }
  .fbar .pick { flex: 0 1 auto; max-width: 100%; } .fbar .pick .sel-seg { overflow-x: auto; scrollbar-width: none; }
  .fbar .select { width: 100%; min-width: 0; max-width: none; height: 32px; }
  .fbar .sel-seg { flex-wrap: nowrap; max-width: none; }
  .fbar .sel-seg > button { padding: 5px 8px; font-size: 12px; }
  .fbar .btn { align-self: flex-end; flex: none; }
  .embed.sheet { padding-bottom: var(--space-3); }
  .embed.sheet .select { height: 44px; }
  .embed {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: var(--space-3) var(--space-4);
    align-items: end;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    color: var(--text-muted);
    font-weight: 600;
  }
  .select {
    height: 32px;
    min-width: 130px;
    max-width: 220px;
  }
  .embed .select {
    max-width: none;
    width: 100%;
  }
  @media (max-width: 1100px) {
    .fbar-row { flex-wrap: wrap; }
    .fbar label { flex: 1 1 140px; max-width: none; }
  }
  @media (max-width: 720px) {
    .select {
      min-width: 0;
      width: 100%;
      max-width: none;
    }
    .fbar-row { flex-wrap: wrap; }
    .fbar label { flex: 1 1 45%; max-width: none; }
    .embed.sheet { padding-bottom: var(--space-3); }
  .embed.sheet .select { height: 44px; }
  .embed {
      grid-template-columns: 1fr;
    }
  }
</style>