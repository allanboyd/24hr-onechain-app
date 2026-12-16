<script lang="ts">
  // V3-13 Settings & alerts → Approvals: how money records are approved. Directors and the system administrator.
  import { ref, settings, type MoneySettings } from '@btw/api';
  import { say } from '@btw/ui';
  import ErrorState from '../../components/ErrorState.svelte';
  import { watch } from '../../lib/load.svelte';
  import Switch from './Switch.svelte';
  import { COMMON_SPLITS } from '@btw/api/money';
  let { user: _u }: { user?: unknown; params?: unknown; section?: boolean } = $props();
  let money = $state<MoneySettings | null>(null);
  // the server's business rules (config.toml), read when it starts: shown here, changed by the system administrator
  const cfg = ref().config;
  const RULES = $derived([
    { label: 'Purchase orders need director approval', value: cfg.approvals.purchaseOrders ? 'Yes: a new order waits for a director' : 'No: orders are issued when created' },
    { label: 'Loading allowance', value: `± ${cfg.loading.allowancePct}% of the order before the office must step in` },
    { label: 'Substitute products at loading', value: cfg.loading.allowAlternatives ? 'Allowed (same supplier)' : 'Not allowed' },
    { label: 'Revised order number', value: `PO-001 → PO-001${cfg.loading.revisionSuffix}001` },
    ...(cfg.fees ? [{ label: 'Unpaid transport fees', value: `amber after ${cfg.fees.amberDays} days, red after ${cfg.fees.redDays} days` }] : []),
    ...(cfg.costs ? [{ label: 'Shared truck and warehouse costs', value: cfg.costs.allocation === 'value' ? 'split by goods value' : 'split by cases' }] : []),
  ]);
  let busy = $state(false), error = $state('');
  // V3-67: how a truck's common costs reach each product's landing cost, and the margin behind the suggested sale price
  let margin = $state<number | ''>('');
  $effect(() => { if (money && margin === '') margin = Math.round((money.targetMargin ?? 0.2) * 1000) / 10; });
  async function saveLanding(b: Partial<MoneySettings>, done: string) {
    busy = true; error = '';
    try { money = await settings.setMoney(b); say(done); } catch (e) { error = (e as Error).message; } finally { busy = false; }
  }
  function saveMargin() { const v = Number(margin); if (margin === '' || !(v >= 0 && v <= 90)) { error = 'Target margin: 0 to 90%'; return; } if (Math.abs(v / 100 - (money?.targetMargin ?? 0.2)) > 1e-9) saveLanding({ targetMargin: v / 100 }, 'Target margin saved'); }
  const w = watch(async () => { money = await settings.money(); });
  let confirmDlg = $state<HTMLDialogElement>();
  let next = $state(false);
  function ask(on: boolean) { next = on; confirmDlg?.showModal(); }
  async function apply() {
    busy = true; error = '';
    try { money = await settings.setMoney({ advanceApproval: next }); say(next ? 'Payments to suppliers now wait for a director' : 'Payments to suppliers count when recorded'); confirmDlg?.close(); }
    catch (e) { error = (e as Error).message; } finally { busy = false; }
  }
</script>

<header class="sec-head"><h1>Approvals</h1></header>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if error}<p class="note bad" role="alert">{error}</p>{/if}
{#if money}
  <section class="card set">
    <div class="row-set">
      <div class="grow lbl">Payments to suppliers need director approval</div>
      <Switch on={money.advanceApproval} label="Payments to suppliers need director approval" disabled={busy} onchange={ask} />
    </div>
  </section>
  <section class="card set lc" aria-labelledby="ap-lc">
    <header><h3 id="ap-lc">Landing cost</h3></header>
    <div class="row-set">
      <label class="grow lbl" for="ap-split">Common trip costs on each product</label>
      <select id="ap-split" class="select" style="width:220px;flex:none" value={money.commonSplit ?? 'full'} disabled={busy} onchange={(e) => saveLanding({ commonSplit: (e.currentTarget as HTMLSelectElement).value as MoneySettings['commonSplit'] }, 'Common trip costs saved')}>
        {#each COMMON_SPLITS as o (o.id)}<option value={o.id}>{o.label}</option>{/each}
      </select>
    </div>
    <div class="row-set">
      <label class="grow lbl" for="ap-margin">Target margin for suggested prices (%)</label>
      <input id="ap-margin" class="input num" type="number" min="0" max="90" step="0.5" style="width:96px;flex:none" bind:value={margin} disabled={busy} onchange={saveMargin} />
    </div>
  </section>
{/if}

<section class="card rules" aria-labelledby="ap-rules">
  <header><h3 id="ap-rules">Business rules</h3></header>
  <dl>{#each RULES as r (r.label)}<div><dt>{r.label}</dt><dd>{r.value}</dd></div>{/each}</dl>
</section>

<dialog class="sheet" bind:this={confirmDlg} style="width:min(460px,calc(100vw - 32px))" aria-labelledby="ap-h">
  <div class="body stack">
    <h3 id="ap-h">{next ? 'Turn approval on?' : 'Turn approval off?'}</h3>
    <p class="small">{next ? 'New payments to suppliers will wait for a director before they count. Payments already recorded stay as they are.' : 'New payments to suppliers will count as soon as they are recorded. Payments already waiting still need a decision.'}</p>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick={() => confirmDlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy} onclick={apply}>{next ? 'Turn on' : 'Turn off'}</button></div>
  </div>
</dialog>

<style>
  .sec-head { margin-bottom: var(--space-4); } .sec-head h1 { font-size: 24px; line-height: 30px; margin: 0; }
  .set { padding: var(--space-4) var(--space-5); }
  .row-set { display: flex; align-items: center; gap: 14px; }
  .lc { margin-top: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); } .lc h3 { margin: 0; font-size: 15px; }
  .grow { flex: 1; min-width: 0; } .lbl { font-weight: 600; } .small { font-size: 13px; }
  .rules { padding: var(--space-4) var(--space-5); margin-top: var(--space-4); }
  .rules h3 { margin: 0 0 var(--space-2); font-size: 15px; }
  .rules dl { margin: 0; } .rules dl div { display: grid; grid-template-columns: minmax(180px, 280px) 1fr; gap: 12px; padding: 9px 0; border-top: 1px solid var(--border); font-size: 14px; }
  .rules dt { color: var(--text-muted); } .rules dd { margin: 0; font-weight: 500; }
  @media (max-width: 640px) { .rules dl div { grid-template-columns: 1fr; gap: 2px; } }
  .note.bad { margin: 0 0 var(--space-3); padding: 10px 12px; border-radius: 10px; background: var(--danger-subtle); color: var(--danger); }
</style>
