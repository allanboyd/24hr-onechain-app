<script lang="ts">
  import { fullAccess } from '@btw/api/rules';
  // V3-13 Settings & alerts → Thresholds: when the system flags a plan behind or over, and how stock is classed.
  // Directors change them (Save / Cancel / Reset to defaults); planners see them.
  import { analytics, settings, type PvThresholds, type User } from '@btw/api';
  import { defaultPvThresholds, defaultThresholds, truckLimitsError, type Thresholds } from '@btw/api/rules';
  import { say } from '@btw/ui';
  import ErrorState from '../../components/ErrorState.svelte';
  import ExpectedDays from './ExpectedDays.svelte';
  import { watch } from '../../lib/load.svelte';
  let { user }: { user: User; params?: unknown; section?: boolean } = $props();
  // V3-41: the most cases one truck may carry (purchase orders and loadings); 0 = no limit
  // V3-46 (TF-1): and the fewest, so bottles do not move and break; 0 = none. A truck in Master data may have its own.
  let truckMax = $state<number | null>(null), truckF = $state<number | ''>(0);
  let truckMin = $state(0), truckMinF = $state<number | ''>('');
  const tw = watch(async () => { const m = await settings.money(); truckMax = m.maxTruckCases || 0; truckF = truckMax || ''; truckMin = m.minTruckCases || 0; truckMinF = truckMin || ''; });
  const truckDirty = $derived(truckMax !== null && ((Number(truckF) || 0) !== truckMax || (Number(truckMinF) || 0) !== truckMin));
  const truckErr = $derived(truckLimitsError(Number(truckMinF) || 0, Number(truckF) || 0));
  const canEdit = $derived(fullAccess(user.roles));

  let pv = $state<PvThresholds | null>(null), st = $state<Thresholds | null>(null);
  // the forms hold percentages / days as people read them
  let pvf = $state({ behind: 0, over: 0 }), stf = $state<Thresholds>({ ...defaultThresholds });
  const fromPv = (x: PvThresholds) => ({ behind: Math.round(x.behind * 100), over: Math.round(x.over * 100) });
  const w = watch(async () => { pv = await settings.pvThresholds(); st = { ...(analytics.thresholds as Thresholds) }; pvf = fromPv(pv); stf = { ...st }; });
  const pvDirty = $derived(!!pv && (pvf.behind !== fromPv(pv).behind || pvf.over !== fromPv(pv).over));
  const stDirty = $derived(!!st && (Object.keys(stf) as (keyof Thresholds)[]).some((k) => Number(stf[k]) !== st![k]));
  let busy = $state(''), err = $state<Record<string, string>>({});

  let confirmDlg = $state<HTMLDialogElement>();
  let pending = $state<'pv' | 'st' | 'truck' | null>(null);
  function ask(which: 'pv' | 'st' | 'truck') { pending = which; confirmDlg?.showModal(); }
  async function save() {
    const which = pending; if (!which) return;
    busy = which; err = {};
    try {
      if (which === 'truck') {
        const m = await settings.setMoney({ maxTruckCases: Number(truckF) || 0, minTruckCases: Number(truckMinF) || 0 });
        truckMax = m.maxTruckCases || 0; truckF = truckMax || ''; truckMin = m.minTruckCases || 0; truckMinF = truckMin || '';
        const f = (n: number) => n.toLocaleString('en');
        say(truckMin && truckMax ? `A truck now carries ${f(truckMin)} to ${f(truckMax)} cases` : truckMax ? `A truck now carries at most ${f(truckMax)} cases` : truckMin ? `A truck now carries at least ${f(truckMin)} cases` : 'No limit on cases per truck');
      }
      else if (which === 'pv') { pv = await settings.setPvThresholds({ behind: pvf.behind / 100, over: pvf.over / 100 }); pvf = fromPv(pv); say('Plan thresholds saved: flags recalculated'); }
      else { st = { ...(await analytics.setThresholds(Object.fromEntries(Object.entries(stf).map(([k, v]) => [k, Number(v)])) as Partial<Thresholds>)) } as Thresholds; stf = { ...st }; say('Stock thresholds saved'); }
      confirmDlg?.close();
    } catch (e) { err = { [which]: (e as Error).message }; confirmDlg?.close(); } finally { busy = ''; }
  }
  const STOCK: { k: keyof Thresholds; label: string; hint: string; unit: string }[] = [
    { k: 'fast', label: 'Fast at', hint: 'sells at least this % of the usual speed for the product', unit: '%' },
    { k: 'normal', label: 'Normal at', hint: 'from this % up to fast', unit: '%' },
    { k: 'slow', label: 'Slow at', hint: 'from this % up to normal; below it the product is stagnant', unit: '%' },
    { k: 'overstockDays', label: 'Overstock above', hint: 'days of stock cover', unit: 'days' },
    { k: 'stockOutDays', label: 'Stock-out risk below', hint: 'days of cover for a fast product', unit: 'days' },
    { k: 'deadDays', label: 'Dead stock after', hint: 'days without a sale', unit: 'days' },
  ];
</script>

<div class="page-head"><div><h1>Thresholds</h1><p class="muted small">How much a truck carries, when plans are flagged behind or over, and how stock is classed.{canEdit ? '' : ' Directors change them.'}</p></div></div>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if truckMax !== null}
  <section class="card blk" aria-labelledby="th-truck">
    <header><h3 id="th-truck">Trucks</h3><p class="caption">Checked on every purchase order and at loading. Leave empty for no limit. A truck can have its own in Master data, Trucks.</p></header>
    <div class="grid">
      <label class="field"><span>Minimum cases per truck</span><span class="unit"><input class="input num" type="number" min="0" step="1" placeholder="No minimum" bind:value={truckMinF} disabled={!canEdit} aria-describedby="th-min-h" /><i>cases</i></span>
        <span class="help" id="th-min-h">A truck must be filled to at least the minimum so bottles do not move and break.</span></label>
      <label class="field"><span>Maximum cases per truck</span><span class="unit"><input class="input num" type="number" min="0" step="1" placeholder="No limit" bind:value={truckF} disabled={!canEdit} /><i>cases</i></span></label>
    </div>
    {#if truckErr && truckDirty}<p class="error" role="alert">{truckErr}</p>{/if}
    {#if err.truck}<p class="error" role="alert">{err.truck}</p>{/if}
    {#if canEdit}<div class="acts">
      <button class="btn btn-ghost btn-sm" onclick={() => { truckF = ''; truckMinF = ''; }}>No limit</button><span class="grow"></span>
      <button class="btn btn-ghost btn-sm" disabled={!truckDirty} onclick={() => { truckF = truckMax || ''; truckMinF = truckMin || ''; }}>Cancel</button>
      <button class="btn btn-primary btn-sm" disabled={!truckDirty || !!truckErr || busy === 'truck'} onclick={() => ask('truck')}>Save</button></div>{/if}
  </section>
{:else if tw.error}<ErrorState error={tw.error} onretry={tw.retry} compact />{/if}

{#if pv && st}
  <section class="card blk" aria-labelledby="th-pv">
    <header><h3 id="th-pv">Planned vs actual</h3><p class="caption">Flags on period plans and Reports → Plans and orders.</p></header>
    <div class="grid">
      <label class="field"><span>Behind when ordered to date is below</span><span class="unit"><input class="input num" type="number" min="1" max="100" step="1" bind:value={pvf.behind} disabled={!canEdit} /><i>% of expected</i></span></label>
      <label class="field"><span>Over when ordered is above</span><span class="unit"><input class="input num" type="number" min="100" max="200" step="1" bind:value={pvf.over} disabled={!canEdit} /><i>% of plan</i></span></label>
    </div>
    {#if err.pv}<p class="error" role="alert">{err.pv}</p>{/if}
    {#if canEdit}<div class="acts">
      <button class="btn btn-ghost btn-sm" onclick={() => (pvf = fromPv(defaultPvThresholds))}>Reset to defaults</button><span class="grow"></span>
      <button class="btn btn-ghost btn-sm" disabled={!pvDirty} onclick={() => (pvf = fromPv(pv!))}>Cancel</button>
      <button class="btn btn-primary btn-sm" disabled={!pvDirty || busy === 'pv'} onclick={() => ask('pv')}>Save</button></div>{/if}
  </section>

  <section class="card blk" aria-labelledby="th-st">
    <header><h3 id="th-st">Stock</h3><p class="caption">How products are classed on Stock and the dashboards (speed compared with the same product in the other warehouses).</p></header>
    <div class="grid three">
      {#each STOCK as s (s.k)}
        <label class="field"><span>{s.label}</span><span class="unit"><input class="input num" type="number" min="0" step="1" bind:value={stf[s.k]} disabled={!canEdit} /><i>{s.unit}</i></span><small class="caption">{s.hint}</small></label>
      {/each}
    </div>
    {#if err.st}<p class="error" role="alert">{err.st}</p>{/if}
    {#if canEdit}<div class="acts">
      <button class="btn btn-ghost btn-sm" onclick={() => (stf = { ...defaultThresholds })}>Reset to defaults</button><span class="grow"></span>
      <button class="btn btn-ghost btn-sm" disabled={!stDirty} onclick={() => (stf = { ...st! })}>Cancel</button>
      <button class="btn btn-primary btn-sm" disabled={!stDirty || busy === 'st'} onclick={() => ask('st')}>Save</button></div>{/if}
  </section>
{/if}

<ExpectedDays {user} />

<dialog class="sheet" bind:this={confirmDlg} style="width:min(440px,calc(100vw - 32px))" aria-labelledby="thc-h">
  <div class="body stack">
    <h3 id="thc-h">{pending === 'truck' ? 'Save the cases per truck?' : `Save the ${pending === 'pv' ? 'planned vs actual' : 'stock'} thresholds?`}</h3>
    <p class="small">{pending === 'truck' ? 'New purchase orders, changed trucks and loadings outside the range are refused. Orders already saved are not changed.' : 'Flags are worked out again with the new values for everyone.'} The change is kept in the audit log.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick={() => confirmDlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={!!busy} onclick={save}>Save</button></div>
  </div>
</dialog>

<style>
  .blk { padding: var(--space-4) var(--space-5); margin-bottom: var(--space-4); }
  .blk header h3 { margin: 0; font-size: 15px; } .blk header p { margin: 2px 0 var(--space-3); }
  .grid { display: grid; gap: var(--space-3) var(--space-4); grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
  .unit { display: flex; align-items: center; gap: 8px; } .unit .input { width: 110px; } .unit i { font-style: normal; color: var(--text-muted); font-size: 13px; }
  .acts { display: flex; align-items: center; gap: 8px; margin-top: var(--space-4); padding-top: var(--space-3); border-top: 1px solid var(--border); }
  .grow { flex: 1; }
</style>
