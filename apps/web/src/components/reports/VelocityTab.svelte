<script lang="ts">
  import { fullAccess } from '@btw/api/rules';
  // Sales velocity (was the Sales velocity page; docs/17 §4: retired into Home · Warehouse next to Fast & slow products).
  // Rolling 30 days: velocity index = actual ÷ benchmark × 100 (benchmark = director target, else the same product's
  // average across warehouses); heatmap, ranking, suggested transfers, thresholds, flags and the full table.
  import { destinationLabel } from '../../lib/planning';
  import { watch } from '../../lib/load.svelte';
  import ErrorState from '../ErrorState.svelte';
  import { analytics, inventory, lookup, ref, type Flag, type StockRow, type VelocityRow, type User } from '@btw/api';
  import { Badge, fmtNum, say, toneOf, velocityGlyph } from '@btw/ui';
  import ExportMenu from '../ExportMenu.svelte';
  import { BarChart, ChartCard, Heatmap, StatTile } from '../charts';
  import X from '@lucide/svelte/icons/x';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import DataTable from '../page/DataTable.svelte';
  import type { Column } from '../page/datatable';
  let { user }: { user: User } = $props();
  const r = ref();
  let rows = $state<VelocityRow[] | null>(null);
  let flags = $state<Flag[]>([]);
  let stock = $state<StockRow[]>([]);
  let wh = $state(''); let brand = $state(''); let cls = $state('');
  let tableEl = $state<HTMLElement>();
  /** filter the table below and scroll to it */
  function openList(_: string, f: { wh?: string; brand?: string; cls?: string }) { wh = f.wh ?? ''; brand = f.brand ?? ''; cls = f.cls ?? ''; tableEl?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  let drill = $state<{ kind: 'brand' | 'warehouse'; id: string } | null>(null);
  async function load() { [rows, flags, stock] = await Promise.all([analytics.velocity(), analytics.flags(), inventory.stock()]); }
  const w = watch(load);

  // §9.2 thresholds — directors adjust; the mock applies them live, the real build stores them per brand/branch (Q13)
  const t = analytics.thresholds;
  let edit = $state({ ...t });
  const isDirector = $derived(fullAccess(user.roles));
  const dirty = $derived(Object.keys(edit).some((k) => edit[k as keyof typeof edit] !== t[k as keyof typeof t]));
  async function applyThresholds() {
    if (!(edit.fast > edit.normal && edit.normal > edit.slow && edit.slow > 0)) return say('Thresholds must be Fast > Normal > Slow > 0');
    Object.assign(t, $state.snapshot(edit)); await load(); say('Thresholds applied — classes and flags recalculated');
  }

  const shown = $derived((rows ?? []).filter((x) => (!wh || x.warehouseId === wh) && (!brand || x.productId === brand) && (!cls || x.cls === cls)).sort((a, b) => b.index - a.index));
  const prods = $derived([...new Set((rows ?? []).map((x) => x.productId))]);
  const whs = $derived(r.warehouses.filter((w) => (rows ?? []).some((x) => x.warehouseId === w.id)));
  const cell = (pid: string, w: string) => rows?.find((x) => x.productId === pid && x.warehouseId === w);
  const onHand = (pid: string, w: string) => stock.find((x) => x.productId === pid && x.warehouseId === w)?.closing ?? 0;
  const flagText: Record<string, string> = { 'slow-moving': 'Slow moving', overstock: 'Overstock', 'stock-out-risk': 'Stock-out risk', 'dead-stock': 'Dead stock', 'cross-compare': 'Fast elsewhere' };
  const flagTone = (k: string) => (k === 'stock-out-risk' || k === 'dead-stock' ? 'danger' : k === 'cross-compare' ? 'info' : 'warning');
  const counts = $derived(['Fast', 'Normal', 'Slow', 'Stagnant'].map((c) => [c, (rows ?? []).filter((x) => x.cls === c).length] as const));
  const label = (pid: string) => `${lookup.product(pid)?.brand} · ${lookup.product(pid)?.pack}`;

  // §9.4 cross-comparison: Slow/Stagnant in one warehouse, Fast in another → suggested transfer to bring both towards 30 days cover
  const TARGET_COVER = 30;
  const transfers = $derived.by(() => {
    const out: { pid: string; from: VelocityRow; to: VelocityRow; qty: number }[] = [];
    for (const from of rows ?? []) {
      if (from.cls !== 'Slow' && from.cls !== 'Stagnant') continue;
      for (const to of (rows ?? []).filter((x) => x.productId === from.productId && x.cls === 'Fast')) {
        const excess = onHand(from.productId, from.warehouseId) - from.perDay * TARGET_COVER;
        const short = to.perDay * TARGET_COVER - onHand(to.productId, to.warehouseId);
        const qty = Math.floor(Math.min(excess, short) / 10) * 10;
        if (qty > 0) out.push({ pid: from.productId, from, to, qty });
      }
    }
    return out.sort((a, b) => b.qty - a.qty);
  });

  const drillRows = $derived(!drill || !rows ? [] : drill.kind === 'brand'
    ? rows.filter((x) => x.productId === drill!.id).sort((a, b) => b.index - a.index)
    : rows.filter((x) => x.warehouseId === drill!.id).sort((a, b) => b.sold30 - a.sold30));
  const drillSold = $derived(drillRows.reduce((a, x) => a + x.sold30, 0));

  const rowKey = (x: VelocityRow) => `${x.entityId}|${x.productId}|${x.warehouseId}`;
  const share = (x: VelocityRow) => (drillSold ? x.sold30 / drillSold : 0);
  // already ordered (index for a brand, cases sold for a warehouse): no sorting, so the table fits the card
  const drillCols = $derived<Column<VelocityRow>[]>(([
    drill?.kind === 'brand'
      ? { key: 'name', label: 'Warehouse', value: (x) => destinationLabel(x.warehouseId) }
      : { key: 'name', label: 'Brand · Package', value: (x) => label(x.productId) },
    { key: 'onHand', label: 'On hand', align: 'right', value: (x) => fmtNum(onHand(x.productId, x.warehouseId)), sortValue: (x) => onHand(x.productId, x.warehouseId) },
    { key: 'sold', label: 'Sold (30 d)', align: 'right', value: (x) => fmtNum(x.sold30), sortValue: (x) => x.sold30 },
    { key: 'share', label: 'Share', align: 'right', value: (x) => `${Math.round(share(x) * 100)}%`, sortValue: share, cell: shareCell },
    { key: 'index', label: 'Index', align: 'right', value: (x) => `${x.index}%`, sortValue: (x) => x.index },
    { key: 'cover', label: 'Cover', align: 'right', value: (x) => (x.cover >= 999 ? null : `${Math.max(0, x.cover)} d`), sortValue: (x) => (x.cover >= 999 ? null : x.cover) },
    { key: 'cls', label: 'Class', value: (x) => x.cls, cell: clsCell },
    { key: 'go', label: '', cell: drillGo, class: 'nowrap' },
  ] as Column<VelocityRow>[]).map((c) => ({ ...c, sortable: false })));
  const listCols: Column<VelocityRow>[] = [
    { key: 'brand', label: 'Brand / SKU', value: (x) => `${lookup.product(x.productId)?.brand} ${lookup.product(x.productId)?.pack}`, cell: brandCell, mobile: 'title' },
    { key: 'warehouse', label: 'Warehouse', value: (x) => destinationLabel(x.warehouseId) },
    { key: 'sold', label: 'Sold (30 days)', align: 'right', value: (x) => fmtNum(x.sold30), sortValue: (x) => x.sold30 },
    { key: 'perDay', label: 'Avg / day', align: 'right', value: (x) => fmtNum(x.perDay, 1), sortValue: (x) => x.perDay },
    { key: 'index', label: 'Velocity index', align: 'right', value: (x) => `${x.index}%`, sortValue: (x) => x.index },
    { key: 'cover', label: 'Stock cover', align: 'right', value: (x) => (x.cover >= 999 ? '∞' : `${Math.max(0, x.cover)} days`), sortValue: (x) => x.cover },
    { key: 'since', label: 'Days since sale', align: 'right', value: (x) => (x.daysSinceSale >= 99 ? null : x.daysSinceSale), sortValue: (x) => (x.daysSinceSale >= 99 ? null : x.daysSinceSale) },
    { key: 'cls', label: 'Class and flags', value: (x) => [x.cls, ...x.flags.map((f) => flagText[f])].join(', '), cell: clsFlagsCell, sortValue: (x) => ['Fast', 'Normal', 'Slow', 'Stagnant'].indexOf(x.cls) },
  ];

  const exportRows = () => [['Brand', 'Package', 'Warehouse', 'Sold (30 days)', 'Avg / day', 'Velocity index %', 'Stock cover (days)', 'Days since last sale', 'Class', 'Flags'],
    ...shown.map((x) => [lookup.product(x.productId)!.brand, lookup.product(x.productId)!.pack, lookup.warehouse(x.warehouseId)!.name, x.sold30, x.perDay, x.index, x.cover >= 999 ? '' : x.cover, x.daysSinceSale >= 99 ? '' : x.daysSinceSale, x.cls, x.flags.join('; ')])];
</script>

{#snippet shareCell(x: VelocityRow)}<span class="bar" style:--w="{share(x) * 100}%"></span>{Math.round(share(x) * 100)}%{/snippet}
{#snippet clsCell(x: VelocityRow)}<Badge status={x.cls} />{/snippet}
{#snippet drillGo(x: VelocityRow)}<button class="btn btn-ghost btn-sm" onclick={() => (drill = drill!.kind === 'brand' ? { kind: 'warehouse', id: x.warehouseId } : { kind: 'brand', id: x.productId })}>{drill?.kind === 'brand' ? 'Brands' : 'Warehouses'} <ArrowRight size={14} /></button>{/snippet}
{#snippet brandCell(x: VelocityRow)}<span style="white-space:nowrap">{lookup.product(x.productId)?.brand}</span> <span class="muted small" style="white-space:nowrap">{lookup.product(x.productId)?.pack}</span>{/snippet}
{#snippet clsFlagsCell(x: VelocityRow)}<div class="row" style="gap:4px"><Badge status={x.cls} />{#each x.flags as f}<Badge tone={flagTone(f)}>{flagText[f]}</Badge>{/each}</div>{/snippet}

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

<div class="tiles" style="margin-bottom:var(--space-4)">
  {#each counts as [c, n]}
    <StatTile label="{velocityGlyph[c]} {c}" value={String(n)} hint="SKU × warehouse positions" onclick={() => openList('/analytics', { cls: c })} />
  {/each}
</div>

<div class="layout">
  <div class="stack">
    <ChartCard title="Velocity heatmap" subtitle="brand × warehouse · click a cell to drill into the brand" rows={() => [['Brand · Package', ...whs.map((w) => lookup.warehouse(w.id)?.name ?? w.id)], ...prods.map((p) => [label(p), ...whs.map((w) => { const c = cell(p, w.id); return c ? `${c.cls} ${c.index}%` : ''; })])]}>
      {#if rows}
        <Heatmap label="Sales velocity heatmap by brand and warehouse" rows={prods.map(label)} cols={whs.map((w) => destinationLabel(w.id))}
          classes={[{ label: 'Fast', tone: 'success' }, { label: 'Normal', tone: 'info' }, { label: 'Slow', tone: 'warning' }, { label: 'Stagnant', tone: 'danger' }]}
          values={prods.map((p) => whs.map((w) => { const c = cell(p, w.id); return c ? ['Fast', 'Normal', 'Slow', 'Stagnant'].indexOf(c.cls) : null; }))}
          text={prods.map((p) => whs.map((w) => { const c = cell(p, w.id); return c ? `${velocityGlyph[c.cls]} ${c.index}%` : ''; }))}
          onselect={(r) => { const pid = prods.find((p) => label(p) === r); if (pid) drill = { kind: 'brand', id: pid }; }} />
      {:else}<div class="skeleton" style="height:200px"></div>{/if}
    </ChartCard>
    <ChartCard title="Velocity index by SKU and warehouse" subtitle="100% = benchmark · highest first" rows={() => [['SKU', 'Warehouse', 'Index %', 'Class'], ...(rows ?? []).slice().sort((a, b) => b.index - a.index).map((x) => [label(x.productId), destinationLabel(x.warehouseId) ?? '', x.index, x.cls])]}>
      {@const ranked = (rows ?? []).slice().sort((a, b) => b.index - a.index).slice(0, 12)}
      <BarChart label="Velocity index ranking" horizontal categories={ranked.map((x) => `${label(x.productId)} — ${destinationLabel(x.warehouseId)}`)} series={[{ name: 'Index', values: ranked.map((x) => x.index) }]} format={(n) => `${n}%`}
        onselect={(c) => { const x = ranked.find((r) => `${label(r.productId)} — ${destinationLabel(r.warehouseId)}` === c); if (x) openList('/analytics', { brand: x.productId, wh: x.warehouseId }); }} />
    </ChartCard>

    {#if drill}
      <section class="card flush drill">
        <header>
          <div><div class="overline">{drill.kind === 'brand' ? 'Brand → warehouses' : 'Warehouse → brands'}</div>
            <h3>{drill.kind === 'brand' ? label(drill.id) : destinationLabel(drill.id)}</h3>
            <div class="caption">{drill.kind === 'brand' ? 'Where it moves and where it is stuck' : 'Brands driving and dragging this warehouse'} · {fmtNum(drillSold)} cases sold in 30 days</div></div>
          <div class="row" style="gap:var(--space-1);flex-wrap:nowrap"><button class="btn btn-ghost btn-sm" onclick={() => openList('/analytics', drill!.kind === 'brand' ? { brand: drill!.id } : { wh: drill!.id })}>Open in table</button><button class="btn btn-ghost btn-sm" onclick={() => (drill = null)} aria-label="Close drill-down"><X size={16} /></button></div>
        </header>
        <DataTable plain label={drill.kind === 'brand' ? 'Warehouses for this brand' : 'Brands in this warehouse'} rows={drillRows} columns={drillCols} {rowKey} />
      </section>
    {/if}

  </div>

  <aside class="stack">
    <section class="card flush">
      <header><h3>Suggested transfers</h3><span class="caption">{transfers.length}</span></header>
      <ul class="list">
        {#each transfers as s}
          <li>
            <div class="small" style="font-weight:600">{label(s.pid)}</div>
            <div class="row small" style="gap:6px;flex-wrap:wrap"><span>{destinationLabel(s.from.warehouseId)}</span><Badge status={s.from.cls} /><ArrowRight size={14} /><span>{destinationLabel(s.to.warehouseId)}</span><Badge status={s.to.cls} /></div>
            <div class="row between" style="width:100%"><strong class="num">{fmtNum(s.qty)} cases</strong><button class="btn btn-ghost btn-sm" onclick={() => say('Stock transfers with approval come in the follow-on release')}>Create transfer</button></div>
            <div class="caption">Brings both towards {TARGET_COVER} days cover</div>
          </li>
        {:else}<li class="empty small">No cross-warehouse imbalances</li>{/each}
      </ul>
    </section>

    <details class="card stack-sm thr">
      <summary class="row between"><span class="overline">Thresholds</span><span class="caption">Fast ≥ {t.fast}% · Normal ≥ {t.normal}% · Slow ≥ {t.slow}%{isDirector ? ' · edit' : ''}</span></summary>
      <div class="th"><Badge status="Fast" /><span class="small">index ≥</span><input class="input num" type="number" bind:value={edit.fast} disabled={!isDirector} aria-label="Fast threshold %" /><span class="small">%</span></div>
      <div class="th"><Badge status="Normal" /><span class="small">index ≥</span><input class="input num" type="number" bind:value={edit.normal} disabled={!isDirector} aria-label="Normal threshold %" /><span class="small">%</span></div>
      <div class="th"><Badge status="Slow" /><span class="small">index ≥</span><input class="input num" type="number" bind:value={edit.slow} disabled={!isDirector} aria-label="Slow threshold %" /><span class="small">%</span></div>
      <div class="th"><Badge status="Stagnant" /><span class="small">no sale for</span><input class="input num" type="number" bind:value={edit.deadDays} disabled={!isDirector} aria-label="Dead stock days" /><span class="small">d</span></div>
      <hr class="sep" style="margin:var(--space-2) 0" />
      <div class="th"><span class="small grow">Overstock cover &gt;</span><input class="input num" type="number" bind:value={edit.overstockDays} disabled={!isDirector} aria-label="Overstock days" /><span class="small">d</span></div>
      <div class="th"><span class="small grow">Stock-out risk cover &lt;</span><input class="input num" type="number" bind:value={edit.stockOutDays} disabled={!isDirector} aria-label="Stock-out days" /><span class="small">d</span></div>
      {#if isDirector}<div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" disabled={!dirty} onclick={() => (edit = { ...t })}>Reset</button><button class="btn btn-primary btn-sm" disabled={!dirty} onclick={applyThresholds}>Apply</button></div>{/if}
      <p class="caption">Per brand and branch targets and the measurement period are to be confirmed.</p>
    </details>

    <section class="card flush">
      <header><h3>Flags <span class="muted">{flags.length}</span></h3></header>
      <ul class="list">
        {#each flags as f (f.id)}
          <li><Badge tone={flagTone(f.kind)}>{f.text}</Badge><button class="linkish small" onclick={() => (drill = { kind: 'brand', id: f.productId })}>{label(f.productId)}</button><div class="caption">{destinationLabel(f.warehouseId)}</div></li>
        {:else}<li class="empty small">No flags</li>{/each}
      </ul>
    </section>
  </aside>
</div>

<div class="stack" bind:this={tableEl} style="margin-top:var(--space-4)">
  <div class="row between"><h3>Velocity table</h3><ExportMenu name="sales-velocity" rows={exportRows} /></div>
    <div class="filters" style="margin:0">
    <label class="field"><span>Warehouse</span><select class="select" bind:value={wh}><option value="">All</option>{#each whs as w}<option value={w.id}>{destinationLabel(w.id)}</option>{/each}</select></label>
    <label class="field"><span>Brand</span><select class="select" bind:value={brand}><option value="">All</option>{#each prods as p}<option value={p}>{label(p)}</option>{/each}</select></label>
    <label class="field"><span>Class</span><select class="select" bind:value={cls}><option value="">All</option>{#each ['Fast', 'Normal', 'Slow', 'Stagnant'] as c}<option>{c}</option>{/each}</select></label>
    <label class="field"><span>Period</span><select class="select" disabled><option>Last 30 days (rolling)</option></select></label>
    {#if wh || brand || cls}<button class="btn btn-ghost" onclick={() => { wh = ''; brand = ''; cls = ''; }}>Clear</button>{/if}
  </div>

  <DataTable label="Velocity table" noun="positions" tools={false} rows={rows ? shown : null} columns={listCols} {rowKey}
    emptyTitle="No rows match these filters" onclear={wh || brand || cls ? () => { wh = ''; brand = ''; cls = ''; } : undefined} />
</div>

<style>
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: var(--space-4); align-items: start; }
  @media (max-width: 1100px) { .layout { grid-template-columns: minmax(0, 1fr); } }
  .drill { border-top: 3px solid var(--accent); }
  .bar { display: inline-block; vertical-align: middle; width: 48px; height: 6px; margin-right: 8px; border-radius: 3px; background: linear-gradient(90deg, var(--primary) var(--w), var(--surface-sunken) var(--w)); }
  .list { list-style: none; margin: 0; padding: 0; max-height: 340px; overflow-y: auto; }
  .thr summary { cursor: pointer; list-style: none; gap: var(--space-2); }
  .thr summary::-webkit-details-marker { display: none; }
  .thr[open] summary { margin-bottom: var(--space-2); }
  .list li { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: var(--space-3) var(--space-5); border-bottom: 1px solid var(--border); }
  .list li:last-child { border-bottom: 0; }
  .th { display: flex; align-items: center; gap: var(--space-2); }
  .th :global(.badge) { min-width: 92px; }
  .th .input { width: 72px; height: 32px; margin-left: auto; }
  .linkish { background: none; border: 0; padding: 0; color: var(--link); cursor: pointer; font: inherit; text-align: left; }
  .linkish:hover { text-decoration: underline; }
</style>
