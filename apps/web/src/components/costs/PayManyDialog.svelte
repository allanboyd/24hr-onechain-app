<script lang="ts">
  // PM-1 PM-2 (V3-59): several transport payments at once. Pick a provider, see its trucks still to be paid (unpaid and
  // part paid) oldest first, enter what was paid: it is spread oldest first (each balance in full before the next, the
  // last gets the rest), and any truck can be unticked or its share changed. More providers can be added. The reference,
  // date and method are asked once (the same fields and rules as a single payment). One save, all or none.
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { PAY_KINDS, PAY_METHODS, moneyByCurrency, payableTrips, payManyError, spreadOldestFirst, type PayableTrip } from '@btw/api/money';
  import { finance, type Currency, type TransportFeeRow, type TripPayKind, type TripPayMethod, type TripPayManyInput } from '@btw/api';
  import { fmtNum, fmtShortDate, say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import SearchSelect from '../SearchSelect.svelte';
  import { inScope } from '../../lib/company.svelte';
  import { PAY_THRESHOLD, providerName, providerOfTruck, routeName, tripLoadedAt, truckReg, type Trip } from './costs';
  let { trips, fees, onone }: {
    trips: Trip[] | null; fees: TransportFeeRow[] | null;
    /** V3-80 (PB-1): back to one truck (the single payment dialog) */ onone?: () => void;
  } = $props();

  // ---- what can be paid (the trips' own payments when there is a trips list, else the fee rows) ----
  const payable = $derived<PayableTrip[]>(payableTrips(trips
    ? trips.filter((t) => inScope(t.shipment.entityId)).map((t) => {
      const l = t.shipment.legs[0];
      return { shipmentId: t.shipment.id, ref: t.shipment.ref, entityId: t.shipment.entityId, truckId: l?.truckId ?? '', providerId: providerOfTruck(l?.truckId), routeId: l?.routeId ?? '', loadedAt: tripLoadedAt(t),
        costs: t.costs, paidOf: (id: string) => t.payments.filter((p) => p.costId === id).reduce((a, p) => a + p.amount, 0), deductedUsd: t.deductedUsd };
    })
    : (fees ?? []).filter((r) => inScope(r.entityId)).map((r) => ({ shipmentId: r.shipmentId, ref: r.ref, entityId: r.entityId, truckId: r.truckId, providerId: r.providerId, routeId: r.routeId, loadedAt: r.loadedAt,
      costs: r.costs.map((c) => ({ ...c, fxRate: c.amountUsd ? c.amount / c.amountUsd : 1 })), paidOf: (id: string) => { const c = r.costs.find((x) => x.id === id); return c ? (r.paidUsd + r.pendingUsd) * (c.amountUsd ? c.amount / c.amountUsd : 1) : 0; }, deductedUsd: r.deductedUsd }))));
  const now = Date.now();
  const ageOf = (t: PayableTrip) => (t.loadedAt ? Math.max(0, Math.floor((now - Date.parse(t.loadedAt)) / 864e5)) : null);

  // ---- the form ----
  type Line = { on: boolean; amount: number | null };
  type Block = { key: number; providerId: string; currency: Currency | ''; paid: number | null; lines: Record<string, Line> };
  let n = 0;
  const block = (): Block => ({ key: ++n, providerId: '', currency: '', paid: null, lines: {} });
  let dlg = $state<HTMLDialogElement>();
  let blocks = $state<Block[]>([]);
  const today = new Date().toISOString().slice(0, 10);
  let reference = $state(''), payKind = $state<TripPayKind>('Payment'), method = $state<TripPayMethod>('Bank transfer'), paidOn = $state(today), clearedOn = $state(''), note = $state('');
  let err = $state(''), rowErr = $state<Record<string, string>>({}), busy = $state(false);

  export function openMany() {
    blocks = [block()]; reference = ''; payKind = 'Payment'; method = 'Bank transfer'; paidOn = today; clearedOn = ''; note = ''; err = ''; rowErr = {};
    dlg?.showModal();
  }

  const currenciesOf = (pid: string) => [...new Set(payable.filter((t) => t.providerId === pid).map((t) => t.currency))];
  const tripsOf = (b: Block) => payable.filter((t) => t.providerId === b.providerId && t.currency === b.currency);
  // providers with something to pay, not already in another block
  function options(b: Block) {
    const used = new Set(blocks.filter((x) => x.key !== b.key).map((x) => x.providerId));
    const ids = [...new Set(payable.map((t) => t.providerId).filter((x): x is string => !!x && !used.has(x)))];
    return ids.map((id) => { const ts = payable.filter((t) => t.providerId === id); return { value: id, label: providerName(id), hint: `${ts.length} truck${ts.length === 1 ? '' : 's'}, ${moneyByCurrency(ts.map((t) => ({ currency: t.currency, amount: t.balance })))}` }; })
      .sort((a, c) => a.label.localeCompare(c.label));
  }
  function pickProvider(b: Block, id: string) { b.providerId = id; b.currency = currenciesOf(id)[0] ?? ''; b.paid = null; b.lines = {}; clearRows(b); }
  function pickCurrency(b: Block, c: Currency) { b.currency = c; b.paid = null; b.lines = {}; clearRows(b); }
  function clearRows(b: Block) { const ids = new Set(tripsOf(b).map((t) => t.shipmentId)); rowErr = Object.fromEntries(Object.entries(rowErr).filter(([k]) => !ids.has(k))); err = ''; }
  const lineOf = (b: Block, id: string): Line => b.lines[id] ?? { on: false, amount: null };
  const r2 = (x: number) => Math.round(x * 100) / 100;
  /** the amount paid to the provider: spread oldest first, the trucks that get money are ticked */
  function spread(b: Block) {
    const { shares } = spreadOldestFirst(tripsOf(b), Number(b.paid) || 0);
    b.lines = Object.fromEntries(tripsOf(b).map((t) => [t.shipmentId, { on: t.shipmentId in shares, amount: shares[t.shipmentId] ?? null }]));
    clearRows(b);
  }
  const sumOf = (b: Block) => r2(tripsOf(b).reduce((a, t) => { const l = lineOf(b, t.shipmentId); return a + (l.on ? Number(l.amount) || 0 : 0); }, 0));
  // a change on a row: the provider's amount becomes what the rows add up to
  function tick(b: Block, t: PayableTrip, on: boolean) {
    const l = lineOf(b, t.shipmentId);
    b.lines[t.shipmentId] = { on, amount: on ? (l.amount && l.amount > 0 ? l.amount : t.balance) : null };
    b.paid = sumOf(b) || null; delete rowErr[t.shipmentId];
  }
  function setAmount(b: Block, t: PayableTrip, v: number | null) {
    const x = v === null || Number.isNaN(v) ? null : r2(Math.min(Math.max(0, v), t.balance));
    b.lines[t.shipmentId] = { on: !!x && x > 0, amount: x };
    b.paid = sumOf(b) || null; delete rowErr[t.shipmentId];
  }
  const ticked = (b: Block) => tripsOf(b).filter((t) => lineOf(b, t.shipmentId).on && (Number(lineOf(b, t.shipmentId).amount) || 0) > 0);
  const owed = (b: Block) => r2(tripsOf(b).reduce((a, t) => a + t.balance, 0));
  const over = (b: Block) => (b.paid !== null && Number(b.paid) > owed(b) + 0.005 ? r2(Number(b.paid) - owed(b)) : 0);
  const totals = $derived(blocks.filter((b) => b.providerId && b.currency && ticked(b).length).map((b) => ({ key: b.key, name: providerName(b.providerId), n: ticked(b).length, currency: b.currency as Currency, amount: sumOf(b) })));
  const count = $derived(totals.reduce((a, x) => a + x.n, 0));
  const anyBig = $derived(blocks.some((b) => ticked(b).some((t) => { const a = Number(lineOf(b, t.shipmentId).amount) || 0; return t.currency === 'USD' ? a > PAY_THRESHOLD : false; })));
  const free = $derived(new Set(payable.map((t) => t.providerId).filter(Boolean)).size > blocks.length);

  function addProvider() { blocks.push(block()); }
  function dropBlock(b: Block) { clearRows(b); blocks = blocks.filter((x) => x.key !== b.key); }

  async function save(e: Event) {
    e.preventDefault(); err = ''; rowErr = {};
    for (const b of blocks) if (over(b)) { err = `${providerName(b.providerId)}: ${b.currency} ${fmtNum(over(b), 2)} more than what is owed. Lower the amount paid.`; return; }
    const groups = blocks.filter((b) => b.providerId && ticked(b).length).map((b) => ({ providerId: b.providerId, lines: ticked(b).map((t) => ({ shipmentId: t.shipmentId, amount: r2(Number(lineOf(b, t.shipmentId).amount)) })) }));
    if (!groups.length) { err = blocks.some((b) => b.providerId) ? 'Tick at least one truck' : 'Pick a transport provider'; return; }
    const input: TripPayManyInput = { reference: reference.trim(), kind: payKind, method, paidOn, clearedOn: clearedOn || undefined, note: note.trim() || undefined, groups };
    const bad = payManyError(input, today); if (bad) { err = bad; return; }
    busy = true;
    try {
      const r = await withUnusualConfirm((confirmUnusual) => finance.payMany({ ...input, confirmUnusual }));
      if (!r) return;
      const k = r.payments.length;
      say(`${k} payment${k === 1 ? '' : 's'} recorded${r.pending ? `, ${r.pending} waiting for a director's approval` : ''}`);
      dlg?.close();
    } catch (x) {
      const ex = x as { message?: string; shipmentId?: string };
      if (ex.shipmentId && blocks.some((b) => tripsOf(b).some((t) => t.shipmentId === ex.shipmentId))) { rowErr = { [ex.shipmentId]: (ex.message ?? '').replace(/^[^:]+:\s*/, '').replace(/^./, (c) => c.toUpperCase()) }; err = 'Nothing was saved. See the truck marked in red.'; }
      else err = ex.message ?? 'Could not save the payments';
    } finally { busy = false; }
  }
</script>

<dialog class="sheet form-wide pm" bind:this={dlg} aria-labelledby="pm-title">
  <form onsubmit={save} novalidate>
    <div class="fw-head"><h3 id="pm-title">Record payment</h3>
      {#if onone}<div class="sel-seg" role="group" aria-label="Trucks to pay"><button type="button" aria-pressed="false" onclick={() => { dlg?.close(); onone?.(); }}>One truck</button><button type="button" aria-pressed="true">Several trucks</button></div>{/if}</div>
    <div class="fw-body">
      {#each blocks as b, bi (b.key)}
        {@const ts = tripsOf(b)}
        <section class="blk" aria-label={b.providerId ? providerName(b.providerId) : `Provider ${bi + 1}`}>
          <div class="bh">
            <label class="field prov"><span>Transport provider</span>
              <SearchSelect options={options(b)} value={b.providerId} placeholder="Search providers" label="Transport provider" empty="No provider with a balance" onpick={(v) => pickProvider(b, v)} /></label>
            {#if b.providerId && currenciesOf(b.providerId).length > 1}
              <label class="field cur"><span>Currency</span><select class="select" value={b.currency} onchange={(e) => pickCurrency(b, e.currentTarget.value as Currency)}>{#each currenciesOf(b.providerId) as c}<option value={c}>{c}</option>{/each}</select></label>
            {/if}
            <label class="field amt"><span>Amount paid{b.currency ? ` (${b.currency})` : ''}</span>
              <input class="input num" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value={b.paid ?? ''} oninput={(e) => { const v = e.currentTarget.value; b.paid = v === '' ? null : Number(v); spread(b); }} disabled={!b.providerId} /></label>
            {#if blocks.length > 1}<button type="button" class="btn btn-ghost btn-sm rm" aria-label="Remove {b.providerId ? providerName(b.providerId) : 'this provider'}" onclick={() => dropBlock(b)}><X size={16} aria-hidden="true" /></button>{/if}
          </div>
          {#if b.providerId}
            {#if over(b)}<p class="note warn small" role="status">{b.currency} {fmtNum(over(b), 2)} more than the {b.currency} {fmtNum(owed(b), 2)} owed</p>{/if}
            <div class="tbl" role="table" aria-label="Trucks to pay, {providerName(b.providerId)}">
              <div class="tr th" role="row"><span role="columnheader"><span class="sr">Pay</span></span><span role="columnheader">Truck</span><span role="columnheader" class="w">Route</span><span role="columnheader" class="w">Loaded</span><span role="columnheader" class="r w">Age</span><span role="columnheader" class="r w">Fee</span><span role="columnheader" class="r w">Paid</span><span role="columnheader" class="r">Balance</span><span role="columnheader" class="r">Amount</span></div>
              {#each ts as t (t.shipmentId)}
                {@const l = lineOf(b, t.shipmentId)}
                {@const age = ageOf(t)}
                <div class="tr" class:on={l.on} class:bad={!!rowErr[t.shipmentId]} role="row">
                  <span role="cell"><input type="checkbox" checked={l.on} onchange={(e) => tick(b, t, e.currentTarget.checked)} aria-label="Pay {truckReg(t.truckId)}, {t.ref}" /></span>
                  <span role="cell" class="id"><strong>{truckReg(t.truckId)}</strong><span class="caption mono">{t.ref}</span></span>
                  <span role="cell" class="w small">{routeName(t.routeId)}</span>
                  <span role="cell" class="w small">{t.loadedAt ? fmtShortDate(t.loadedAt) : '-'}</span>
                  <span role="cell" class="r w small">{age === null ? '-' : `${age} d`}</span>
                  <span role="cell" class="r w">{fmtNum(t.fee, 2)}</span>
                  <span role="cell" class="r w">{t.paid ? fmtNum(t.paid, 2) : '-'}</span>
                  <span role="cell" class="r bal">{fmtNum(t.balance, 2)}<span class="caption m">{t.loadedAt ? fmtShortDate(t.loadedAt) : '-'}{age === null ? '' : ` · ${age} d`}</span></span>
                  <span role="cell" class="r"><input class="input num" type="number" min="0" max={t.balance} step="0.01" inputmode="decimal" placeholder="0.00" value={l.amount ?? ''}
                    onchange={(e) => setAmount(b, t, e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} aria-label="Amount, {truckReg(t.truckId)}" aria-invalid={!!rowErr[t.shipmentId]} /></span>
                  {#if rowErr[t.shipmentId]}<p class="rerr small" role="alert">{rowErr[t.shipmentId]}</p>{/if}
                </div>
              {:else}
                <p class="empty small muted">Nothing to pay</p>
              {/each}
            </div>
            <p class="btot small"><span>{ticked(b).length} of {ts.length} truck{ts.length === 1 ? '' : 's'}</span><strong>{b.currency} {fmtNum(sumOf(b), 2)}</strong></p>
          {/if}
        </section>
      {/each}
      {#if free}<div><button type="button" class="btn btn-ghost btn-sm" onclick={addProvider} disabled={!blocks.every((b) => b.providerId)}><Plus size={16} aria-hidden="true" />Add another provider</button></div>{/if}

      <section class="fw-sec">
        <h4>Payment</h4>
        <label class="field"><span>Payment reference (M-Pesa, bank TT…)</span><input class="input" bind:value={reference} maxlength="120" placeholder="M-Pesa / bank ref" /></label>
        <label class="field"><span>Deposit or payment</span><select class="select" bind:value={payKind}>{#each PAY_KINDS as x}<option>{x}</option>{/each}</select></label>
        <label class="field"><span>Paid by</span><select class="select" bind:value={method}>{#each PAY_METHODS as x}<option>{x}</option>{/each}</select></label>
        <label class="field"><span>Date paid</span><input class="input" type="date" bind:value={paidOn} max={today} required /></label>
        <label class="field"><span>Cleared on (if it has)</span><input class="input" type="date" bind:value={clearedOn} min={paidOn} max={today} /></label>
        <label class="field full"><span>Note (optional)</span><input class="input" bind:value={note} maxlength="500" /></label>
      </section>

      {#if totals.length}
        <dl class="sum" aria-label="Total">
          {#each totals as x (x.key)}<div><dt>{x.name} · {x.n} truck{x.n === 1 ? '' : 's'}</dt><dd>{x.currency} {fmtNum(x.amount, 2)}</dd></div>{/each}
          <div class="all"><dt>Total · {count} truck{count === 1 ? '' : 's'}</dt><dd>{moneyByCurrency(totals)}</dd></div>
        </dl>
      {/if}
      {#if anyBig}<div class="note warn small">Payments above USD {PAY_THRESHOLD} wait for a director's approval before they count as paid.</div>{/if}
    </div>
    <div class="fw-foot">
      {#if err}<p class="error small" role="alert">{err}</p>{/if}
      <button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy || !count}>{count > 1 ? `Save ${count} payments` : 'Save payment'}</button>
    </div>
  </form>
</dialog>

<style>
  dialog.pm { width: min(1080px, calc(100vw - 32px)); }
  .pm .fw-head { flex-wrap: wrap; align-items: center; }
  .blk { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-4); border: 1px solid var(--border); border-radius: var(--radius-lg); }
  .bh { display: flex; gap: var(--space-3); align-items: flex-end; flex-wrap: wrap; }
  .bh .prov { flex: 1 1 280px; min-width: 0; } .bh .cur { flex: 0 0 110px; } .bh .amt { flex: 0 0 200px; } .rm { margin-bottom: 2px; }
  .tbl { border: 1px solid var(--border); border-radius: var(--radius-md); max-height: min(40vh, 420px); overflow: auto; }
  .tr { display: grid; grid-template-columns: 32px minmax(120px, 1.2fr) minmax(0, 1.4fr) 96px 56px 96px 96px 104px 128px; gap: var(--space-2); align-items: center; padding: 6px var(--space-3); border-top: 1px solid var(--border); }
  .tr.th { position: sticky; top: 0; z-index: 1; border-top: 0; background: var(--surface-sunken); font-size: var(--fs-caption); font-weight: 600; color: var(--text-muted); }
  .tr.on { background: var(--info-subtle); }
  .tr.bad { background: var(--danger-subtle); }
  .tr .input { height: 34px; text-align: right; }
  .tr input[type='checkbox'] { width: 18px; height: 18px; accent-color: var(--primary); }
  .id { display: flex; flex-direction: column; min-width: 0; } .id .caption { color: var(--text-muted); }
  .r { text-align: right; } .bal { font-weight: 600; font-variant-numeric: tabular-nums; } .w { font-variant-numeric: tabular-nums; }
  .bal .m { display: none; }
  .rerr { grid-column: 2 / -1; margin: 0; color: var(--danger); }
  .empty { margin: 0; padding: var(--space-3); }
  .btot { display: flex; justify-content: space-between; margin: 0; color: var(--text-muted); } .btot strong { color: var(--text); font-variant-numeric: tabular-nums; }
  .sum { margin: 0; display: flex; flex-direction: column; gap: 6px; padding: var(--space-3) var(--space-4); border-radius: var(--radius-md); background: var(--surface-sunken); }
  .sum div { display: flex; justify-content: space-between; gap: var(--space-3); } .sum dt { color: var(--text-muted); } .sum dd { margin: 0; font-variant-numeric: tabular-nums; }
  .sum .all { border-top: 1px solid var(--border); padding-top: 6px; font-weight: 700; } .sum .all dt { color: var(--text); }
  .note.warn { background: var(--warning-subtle); color: var(--warning); border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); margin: 0; }
  .fw-foot .error { color: var(--danger); margin: 0 auto 0 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  @media (max-width: 900px) {
    .tr { grid-template-columns: 28px minmax(0, 1fr) 96px 112px; }
    .tr .w { display: none; }
    .bal .m { display: block; font-weight: 400; color: var(--text-muted); }
    .bh .amt { flex: 1 1 160px; }
  }
  @media (max-width: 560px) {
    .tr { grid-template-columns: 28px minmax(0, 1fr) 100px; grid-template-areas: 'c i a' 'c b a' 'e e e'; row-gap: 2px; }
    .tr > :nth-child(1) { grid-area: c; } .tr > .id { grid-area: i; } .tr > .bal { grid-area: b; text-align: left; } .tr > :nth-child(9) { grid-area: a; } .tr > .rerr { grid-area: e; padding-left: 36px; }
    .tr.th { grid-template-areas: 'c i a'; } .tr.th > :nth-child(8) { display: none; }
    .bal { display: flex; gap: var(--space-2); align-items: baseline; flex-wrap: wrap; }
    .fw-foot { flex-wrap: wrap; } .fw-foot .error { flex: 1 0 100%; }
  }
  .id strong, .id .caption { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
