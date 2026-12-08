<script lang="ts">
  import { fmtUsd } from '@btw/ui';
  // Management · Executive report on live data (V3-10 step 3e): sentences written by fixed rules from the other Management
  // figures (mgmt-exec), in the report's look: good news, decisions for the directors, warehouses and combined.
  import { dashboards, type DashResult } from '@btw/api';
  import type { MgmtExec } from '@btw/api/dashboards';
  import ErrorState from '../../components/ErrorState.svelte';
  import { watch } from '../../lib/load.svelte';
  import { destinationLabel } from '../../lib/planning';
  import ReportFilters, { reportFilters, apiFilter } from './ReportFilters.svelte';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import { DataTable, type Column } from '../../components/page';

  const f = reportFilters();
  let res = $state<DashResult | null>(null);
  const w = watch(async () => { res = (await dashboards.get(['mgmt-exec'], apiFilter(f))).results['mgmt-exec'] ?? null; }, () => [f.values.wh, f.values.p, f.values.from, f.values.to]);
  const d = $derived(res?.data as MgmtExec | undefined);
  const usd = (n: number | null | undefined, dp = 0) => fmtUsd(n, dp); // V3-49 (UI-A11): -$8,972
  const pct = (n: number | null | undefined) => (n == null ? '-' : `${(n * 100).toFixed(1)}%`);
  type Row = MgmtExec['table'][number];
  const cols: Column<Row>[] = [
    { key: 'label', label: 'Warehouse', value: (x) => x.label, sortable: false },
    { key: 'revenue', label: 'Revenue', align: 'right', value: (x) => usd(x.revenue), sortable: false },
    { key: 'profit', label: 'Profit', align: 'right', value: (x) => usd(x.profit), sortable: false },
    { key: 'margin', label: 'Margin', align: 'right', value: (x) => pct(x.margin), cell: marginCell, sortable: false },
    { key: 'cases', label: 'Cases sold', align: 'right', value: (x) => Math.round(x.cases).toLocaleString('en-US'), sortable: false },
    { key: 'ppc', label: 'Profit per case', align: 'right', value: (x) => usd(x.profitPerCase, 2), sortable: false },
  ];
  const whName = $derived(f.values.wh ? destinationLabel(f.values.wh) : 'Combined');
</script>

<section class="mrep" aria-labelledby="ex-h">
  <header><h1 id="ex-h">Executive report</h1><p class="muted">{whName} · {res?.period?.label ?? ''} · compared with {res?.data ? (d?.prev.label ?? '') : ''}</p></header>
  <ReportFilters {f} />
  <ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
  {#if d}
    <div class="g2">
      <div class="card">
        <h3 class="ct">Good news<span class="chip good">{d.good.length}</span></h3>
        <ul class="items">
          {#each d.good as x (x.key)}<li class="good"><span class="ic" aria-hidden="true"><CircleCheck size={18} /></span><span class="grow">{x.text}</span>{#if x.href}<a href={x.href} aria-label="Open the details"><ArrowRight size={16} /></a>{/if}</li>
          {:else}<li class="muted">Nothing stands out this period.</li>{/each}
        </ul>
      </div>
      <div class="card">
        <h3 class="ct">Decisions for the Directors<span class="chip {d.decisions.length ? 'bad' : 'good'}">{d.decisions.length}</span></h3>
        <ul class="items">
          {#each d.decisions as x (x.key)}<li class={x.tone}><span class="ic" aria-hidden="true">{#if x.tone === 'bad'}<TriangleAlert size={18} />{:else if x.tone === 'warn'}<CircleAlert size={18} />{:else}<CircleCheck size={18} />{/if}</span><span class="grow">{x.text}</span>{#if x.href}<a href={x.href} aria-label="Open the details"><ArrowRight size={16} /></a>{/if}</li>
          {:else}<li class="muted">No decision needed this period.</li>{/each}
        </ul>
      </div>
    </div>

    <div class="card">
      <h3 class="ct">Warehouses and combined</h3>
      <DataTable plain label="Warehouses and combined" rows={d.table} columns={cols} rowKey={(x) => x.key} rowClass={(x) => (x.combined ? 'subtotal' : '')}>
        {#snippet empty()}<p class="muted">No sales in this period.</p>{/snippet}
      </DataTable>
    </div>
    <p class="caption">{res?.definition}</p>
  {:else}
    <div class="g2">{#each Array(2) as _}<div class="card"><div class="skeleton" style="height:180px"></div></div>{/each}</div>
  {/if}
</section>

{#snippet marginCell(x: Row)}<span class="chip {x.margin !== null && x.margin < (d?.targetMargin ?? 0) ? 'bad' : 'good'}">{pct(x.margin)}</span>{/snippet}

<style>
  .mrep { display: flex; flex-direction: column; gap: 14px; }
  header h1 { font-size: 24px; line-height: 30px; } header p { margin: 2px 0 0; }
  .g2 { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); }
  .ct { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 15px; margin-bottom: 10px; }
  .chip { display: inline-flex; padding: 2px 9px; border-radius: 99px; font-size: 12px; font-weight: 600; white-space: nowrap; background: var(--surface-sunken); color: var(--text-muted); }
  .chip.good { background: var(--success-subtle); color: var(--success); }
  .chip.bad { background: var(--danger-subtle); color: var(--danger); }
  .items { list-style: none; margin: 0; padding: 0; }
  .items li { display: flex; align-items: flex-start; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border); font-size: 14.5px; line-height: 1.45; }
  .items li:first-child { border-top: 0; }
  /* V3-49 (UI-A5): the state is the icon in its colour, no coloured left bar */
  .items .ic { display: inline-flex; flex: none; margin-top: 2px; color: var(--text-subtle); }
  .items .good .ic { color: var(--success); }
  .items .warn .ic { color: var(--warning-solid); }
  .items .bad .ic { color: var(--danger); }
  .items a { flex: none; color: var(--link); }
</style>
