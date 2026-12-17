<script lang="ts">
  // V3-82 Settings & alerts → Landing cost (moved out of Approvals, user 17 Dec): how a truck's common costs reach each
  // product's landing cost, and the target margin behind the suggested sale price. Directors and the system administrator.
  // The tiles and the worked line use one example truck and the same helper as the cost sheet (landed.ts).
  import { settings, type CommonSplit, type MoneySettings } from '@btw/api';
  import { COMMON_SPLITS } from '@btw/api/money';
  import { landingPerProduct, suggestedPrice, DEFAULT_SPLIT } from '@btw/api/landed';
  import { fmtNum, say } from '@btw/ui';
  import ErrorState from '../../components/ErrorState.svelte';
  import { watch } from '../../lib/load.svelte';
  let { user: _u }: { user?: unknown; params?: unknown; section?: boolean } = $props();
  let money = $state<MoneySettings | null>(null);
  let margin = $state<number | ''>('');
  let busy = $state(false), error = $state('');
  const w = watch(async () => { money = await settings.money(); margin = Math.round((money.targetMargin ?? 0.2) * 1000) / 10; });
  const split = $derived<CommonSplit>(money?.commonSplit ?? DEFAULT_SPLIT);

  // the example truck: product A 600 cases at USD 10.00 with USD 120 of its own costs, product B 400 cases at USD 12.50;
  // common costs USD 300 and agreed transport USD 900
  const EX = { price: 10, cases: 600, own: 120, otherCases: 400, otherPrice: 12.5, common: 300, transport: 900 };
  const allCases = EX.cases + EX.otherCases, valueA = EX.cases * EX.price, valueAll = valueA + EX.otherCases * EX.otherPrice;
  const exampleOf = (s: CommonSplit) => landingPerProduct([{ productId: 'a', cases: EX.cases, base: EX.price }, { productId: 'b', cases: EX.otherCases, base: EX.otherPrice }], EX.common + EX.transport, new Map([['a', EX.own]]), s)[0].perCase;
  const n0 = (n: number) => fmtNum(n, 0), usd = (n: number) => `USD ${fmtNum(n, 2)}`;
  /** the common term of the formula for each choice */
  const commonTerm = (s: CommonSplit) => s === 'full' ? `/ ${n0(EX.cases)} cases` : s === 'equal' ? `/ 2 products / ${n0(EX.cases)} cases` : s === 'value' ? `× ${n0(valueA)} / ${n0(valueAll)} of the value / ${n0(EX.cases)} cases` : `/ ${n0(allCases)} cases`;
  const landed = $derived(exampleOf(split));
  const suggested = $derived(suggestedPrice(landed, margin === '' ? (money?.targetMargin ?? 0.2) : Number(margin) / 100));

  async function save(b: Partial<MoneySettings>, done: string) {
    busy = true; error = '';
    try { money = await settings.setMoney(b); say(done); } catch (e) { error = (e as Error).message; } finally { busy = false; }
  }
  function pick(s: CommonSplit) { if (s !== split) save({ commonSplit: s }, 'Common trip costs saved'); }
  function saveMargin() {
    const v = Number(margin);
    if (margin === '' || !(v >= 0 && v <= 90)) { error = 'Target margin: 0 to 90%'; return; }
    if (Math.abs(v / 100 - (money?.targetMargin ?? 0.2)) > 1e-9) save({ targetMargin: v / 100 }, 'Target margin saved');
  }
</script>

<header class="sec-head"><h1>Landing cost</h1></header>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if error}<p class="note bad" role="alert">{error}</p>{/if}
{#if money}
  <section class="card set" aria-labelledby="lc-split">
    <h3 id="lc-split">Common trip costs on each product</h3>
    <div class="tiles" role="radiogroup" aria-labelledby="lc-split">
      {#each COMMON_SPLITS as o (o.id)}
        <label class="tile" class:on={split === o.id}>
          <input type="radio" name="lc-split" value={o.id} checked={split === o.id} disabled={busy} onchange={() => pick(o.id)} />
          <span class="nm">{o.label}</span>
          <span class="val num">{usd(exampleOf(o.id))}</span>
        </label>
      {/each}
    </div>
    <p class="worked" aria-label="Example">
      <span class="ex">Example</span>
      <span>PO price <b class="num">{fmtNum(EX.price, 2)}</b></span>
      <span>+ (common <b class="num">{n0(EX.common)}</b> + transport <b class="num">{n0(EX.transport)}</b>) <span class="num">{commonTerm(split)}</span></span>
      <span>+ product costs <b class="num">{n0(EX.own)}</b> / <span class="num">{n0(EX.cases)}</span> cases</span>
      <span class="eq">= <b class="num">{usd(landed)}</b> a case</span>
    </p>
  </section>

  <section class="card set" aria-labelledby="lc-margin">
    <h3 id="lc-margin">Target margin</h3>
    <div class="mrow">
      <label class="unit">
        <input class="input num" type="number" min="0" max="90" step="0.5" bind:value={margin} disabled={busy} onchange={saveMargin} aria-label="Target margin for suggested prices (%)" />
        <span class="u">%</span>
      </label>
      <div class="sug"><span class="caption">Suggested price at {usd(landed)}</span><b class="num">{suggested == null ? '-' : usd(suggested)}</b></div>
    </div>
  </section>
{/if}

<style>
  .sec-head { margin-bottom: var(--space-4); } .sec-head h1 { font-size: 24px; line-height: 30px; margin: 0; }
  .set { padding: var(--space-4) var(--space-5); display: flex; flex-direction: column; gap: var(--space-3); max-width: 880px; }
  .set + .set { margin-top: var(--space-4); }
  .set h3 { margin: 0; font-size: 15px; }
  .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-2); }
  .tile { position: relative; display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-md); cursor: pointer; background: var(--surface); transition: border-color var(--motion-fast) var(--motion-easing), background var(--motion-fast) var(--motion-easing); }
  .tile:hover { border-color: var(--border-strong); }
  .tile.on { border-color: var(--primary); background: var(--primary-subtle); box-shadow: inset 0 0 0 1px var(--primary); }
  .tile input { position: absolute; opacity: 0; pointer-events: none; }
  .tile:has(input:focus-visible) { outline: 2px solid var(--primary); outline-offset: 2px; }
  .tile .nm { font-weight: 600; font-size: 14px; }
  .tile .val { font-size: 13px; color: var(--text-muted); text-align: left; }
  .tile.on .val { color: var(--primary); font-weight: 600; }
  .worked { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; padding: 10px 12px; border-radius: 10px; background: var(--surface-sunken); font-size: 13px; color: var(--text-muted); }
  .worked b { color: var(--text); font-weight: 600; }
  .worked .ex { font-weight: 600; color: var(--text); margin-right: 4px; }
  .worked .eq b { color: var(--primary); }
  .mrow { display: flex; align-items: center; gap: var(--space-5); flex-wrap: wrap; }
  .unit { display: inline-flex; align-items: center; gap: 6px; }
  .unit .input { width: 96px; }
  .unit .u { color: var(--text-muted); font-weight: 600; }
  .sug { display: flex; flex-direction: column; gap: 2px; } .sug b { font-size: 16px; text-align: left; }
  .num { font-variant-numeric: tabular-nums; }
  .note.bad { margin: 0 0 var(--space-3); padding: 10px 12px; border-radius: 10px; background: var(--danger-subtle); color: var(--danger); }
  @media (max-width: 640px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .set { padding: var(--space-4); } }
</style>
