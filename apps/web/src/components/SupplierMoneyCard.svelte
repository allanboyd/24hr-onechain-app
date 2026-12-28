<script lang="ts">
  // V3-12 step 3: supplier money on the purchase order. The supplier's pro-forma, advances paid against it (part may come
  // from money the supplier already holds for this company), credit notes (promotions), and a director's decision when
  // Management → Settings asks for approval. Management → Supplier balances reads these records; nothing is typed there.
  import { lookup, supplierMoney, type SupplierEntry, type SupplierEntryInput, type SupplierMoney } from '@btw/api';
  import { Badge, fmtDate, fmtNum, say } from '@btw/ui';
  import { watch } from '../lib/load.svelte';
  import { uploadPhoto } from '../lib/upload';
  import ErrorState from './ErrorState.svelte';
  import Wallet from '@lucide/svelte/icons/wallet';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import FileDrop from './FileDrop.svelte';
  import { DataTable, type Column } from './page';

  // V3-61: `canRecord` tells the page a payment can be recorded here (the steps card offers it next to its block);
  // `onchange` runs after a save, so the steps card reads the new state
  let { poId, issued, canRecord = $bindable(false), onchange }: { poId: string; issued: boolean; canRecord?: boolean; onchange?: () => void } = $props();
  let m = $state<SupplierMoney | null>(null);
  const w = watch(async () => { m = await supplierMoney.forPo(poId); }, () => poId);
  $effect(() => { canRecord = !!m?.canRecord && issued && (m?.po.proforma ?? 0) > 0; });
  /** Opens the payment form (the steps card's "Record payment"). */
  export function openPayment() { open('advance'); }

  const KIND: Record<SupplierEntry['kind'], string> = { proforma: 'Pro-forma', advance: 'Payment', 'credit-note': 'Credit note', use: 'Paid with supplier credit', 'bank-credit': 'Paid with bank credit', 'bank-settle': 'Bank credit paid' };
  const money = (n: number) => `${m?.currency ?? ''} ${fmtNum(n, 2)}`;
  const usd = (n: number) => `USD ${fmtNum(n, 2)}`;
  const tone = (s: SupplierEntry['status']) => (s === 'Recorded' ? 'success' : s === 'Pending approval' ? 'warning' : 'neutral');
  const company = $derived(m ? lookup.entity(m.entityId)?.shortName ?? '' : '');

  // V3-43: the records on the shared table (plain), in the order the API gives (by date)
  const cols: Column<SupplierEntry>[] = [
    { key: 'date', label: 'Date', class: 'nowrap', sortValue: (x) => x.date, value: (x) => fmtDate(x.date) },
    { key: 'what', label: 'What', sortable: false, cell: whatCell },
    { key: 'amount', label: 'Amount', align: 'right', class: 'nowrap', sortValue: (x) => x.amountUsd, cell: amountCell },
    { key: 'ref', label: 'Reference', sortable: false, cell: refCell },
    { key: 'by', label: 'By', value: (x) => lookup.user(x.byUserId)?.name ?? '-' },
    { key: 'status', label: 'Status', sortValue: (x) => x.status, cell: statusCell },
    { key: 'act', label: '', sortable: false, class: 'nowrap', cell: actCell },
  ];
  let dialog = $state<HTMLDialogElement>();
  type Kind = SupplierEntryInput['kind'];
  let kind = $state<Kind>('proforma');
  let form = $state({ amount: 0, useHeld: 0, bankCredit: 0, bank: '', repayBy: '', date: '', reference: '', note: '' });
  let paidInFull = $state(false); // V3-60: pro-forma already paid: record the payment with it
  let doc = $state<{ id: string; name: string; url: string } | null>(null);
  let error = $state(''), busy = $state(false);
  const today = () => new Date().toISOString().slice(0, 10);
  function open(k: Kind) {
    kind = k; error = ''; doc = null; paidInFull = false;
    // V3-63: supplier credit is used only when the person chooses it ("Use credit"); the full open amount is "Paid now"
    const open = m?.po.open ?? 0;
    // V3-64: paying the bank back starts at what is still owed to it
    const owed = m?.po.bankOpen ?? 0;
    form = { amount: k === 'advance' ? Math.round(open * 100) / 100 : k === 'bank-settle' ? Math.round(owed * 100) / 100 : 0, useHeld: 0, bankCredit: 0, bank: '', repayBy: '', date: today(), reference: '', note: '' };
    dialog?.showModal();
  }
  // V3-63: the credit that can go on this payment (kept in USD; only on orders in USD) and the button that uses it
  const credit = $derived(m && m.currency === 'USD' ? Math.max(0, Math.min(m.held.available, m.po.open)) : 0);
  // V3-64: paid now + supplier credit + bank credit
  const paying = $derived((Number(form.amount) || 0) + (Number(form.useHeld) || 0) + (Number(form.bankCredit) || 0));
  function useCredit() { const c = Math.round(credit * 100) / 100; form.useHeld = c; form.amount = Math.max(0, Math.round(((Number(form.amount) || 0) - c) * 100) / 100); }
  async function pick(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (!f) return;
    busy = true; try { doc = await uploadPhoto(f); } catch (err) { error = (err as Error).message; } busy = false;
  }
  async function save(e: Event) {
    e.preventDefault(); error = ''; busy = true;
    try {
      await supplierMoney.record(poId, { kind, amount: Number(form.amount) || 0, useHeld: kind === 'advance' ? Number(form.useHeld) || 0 : undefined,
        ...(kind === 'advance' && Number(form.bankCredit) > 0 ? { bankCredit: Number(form.bankCredit), bank: form.bank, repayBy: form.repayBy } : {}), date: form.date || undefined,
        reference: form.reference, note: form.note, ...(kind === 'proforma' && paidInFull ? { paidInFull: true } : {}), documentFileId: doc?.id ?? null, documentName: doc?.name ?? null, documentUrl: doc?.url ?? null });
      dialog?.close();
      say(kind === 'bank-settle' ? (m?.approvalOn ? 'Bank credit payment recorded · waiting for a director' : 'Bank credit paid') : kind === 'proforma' ? (paidInFull ? (m?.approvalOn ? 'Pro-forma added · the payment waits for a director' : 'Pro-forma added and paid') : 'Pro-forma added') : kind === 'credit-note' ? 'Credit note recorded · the directors are told' : m?.approvalOn ? 'Payment recorded · waiting for a director' : 'Payment recorded · the directors are told');
      w.retry(); onchange?.();
    } catch (err) { error = (err as Error).message; }
    busy = false;
  }
  // V3-91: the earliest Repay by of the bank credit still owed on this order (repayments go to the oldest credit first)
  const nextRepay = $derived.by(() => {
    if (!m) return null;
    const rec = m.entries.filter((e) => e.poId === poId && e.status === 'Recorded');
    let repaid = rec.filter((e) => e.kind === 'bank-settle').reduce((a, e) => a + e.amount, 0);
    for (const c of rec.filter((e) => e.kind === 'bank-credit').sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at))) {
      const used = Math.min(repaid, c.amount); repaid -= used;
      if (c.amount - used > 0.005) return c.repayBy ?? null;
    }
    return null;
  });
  // V3-91: change the Repay by date of a bank credit
  let repayDialog = $state<HTMLDialogElement>();
  let repayOf = $state<SupplierEntry | null>(null), repayBy = $state(''), repayError = $state('');
  function openRepay(x: SupplierEntry) { repayOf = x; repayBy = x.repayBy ?? ''; repayError = ''; repayDialog?.showModal(); }
  async function saveRepay(e: Event) {
    e.preventDefault(); if (!repayOf) return; repayError = ''; busy = true;
    try { await supplierMoney.setRepayBy(repayOf.id, repayBy); repayDialog?.close(); say('Repay by saved'); w.retry(); onchange?.(); }
    catch (err) { repayError = (err as Error).message; }
    busy = false;
  }
  async function decide(x: SupplierEntry, approve: boolean) {
    busy = true;
    try { await supplierMoney.decide(x.id, approve); say(approve ? 'Payment approved' : 'Payment rejected'); w.retry(); }
    catch (err) { say((err as Error).message); }
    busy = false;
  }
</script>

{#snippet whatCell(x: SupplierEntry)}{KIND[x.kind]}{#if x.kind === 'bank-credit' && x.bank}{` · ${x.bank}`}{/if}{#if x.kind === 'bank-credit'}<div class="caption repay">Repay by {x.repayBy ? fmtDate(x.repayBy) : '-'}{#if m?.canRecord && x.status !== 'Rejected'} <button type="button" class="link-btn" onclick={() => openRepay(x)}>{x.repayBy ? 'Change' : 'Set date'}</button>{/if}</div>{/if}{#if x.poId && x.poId !== poId}{' · '}<span class="mono">{x.poRef}</span>{/if}{#if x.note}<div class="caption">{x.note}</div>{/if}{/snippet}
{#snippet amountCell(x: SupplierEntry)}{x.currency} {fmtNum(x.amount, 2)}{#if x.currency !== 'USD'}<div class="caption">USD {fmtNum(x.amountUsd, 2)}</div>{/if}{/snippet}
{#snippet refCell(x: SupplierEntry)}{x.reference ?? '-'}{#if x.document?.url} <a href={x.document.url} target="_blank" rel="noopener" aria-label="Open {x.document.name}"><Paperclip size={14} /></a>{/if}{/snippet}
{#snippet statusCell(x: SupplierEntry)}<Badge tone={tone(x.status)}>{x.status}</Badge>{/snippet}
{#snippet actCell(x: SupplierEntry)}{#if m?.canDecide && x.status === 'Pending approval' && (x.kind === 'advance' || x.kind === 'bank-credit' || x.kind === 'bank-settle')}<button class="btn btn-primary btn-sm" disabled={busy} onclick={() => decide(x, true)}>Approve</button> <button class="btn btn-ghost btn-sm" disabled={busy} onclick={() => decide(x, false)}>Reject</button>{/if}{/snippet}

<section class="card supplier-money no-print" aria-labelledby="sm-h">
  <header class="row between">
    <h3 id="sm-h" class="row"><Wallet size={18} />Supplier money</h3>
    {#if m?.canRecord && issued}
      <div class="row acts">
        <button class="btn btn-ghost btn-sm" onclick={() => open('proforma')}>Add pro-forma</button>
        <button class="btn btn-ghost btn-sm" onclick={() => open('credit-note')}>Record credit note</button>
        {#if m.po.bankOpen > 0}<button class="btn btn-ghost btn-sm" onclick={() => open('bank-settle')}>Pay bank credit</button>{/if}
        <button class="btn btn-primary btn-sm" onclick={() => open('advance')} disabled={!m.po.proforma} title={m.po.proforma ? undefined : 'Add the pro-forma first'}>Record payment</button>
      </div>
    {/if}
  </header>
  <ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
  {#if m}
    <dl class="facts">
      <div><dt>Pro-forma</dt><dd>{m.po.proforma ? money(m.po.proforma) : '-'}</dd></div>
      <div><dt>Paid</dt><dd>{money(m.po.advances)}</dd></div>
      {#if m.po.pending}<div><dt>Waiting for a director</dt><dd class="warn">{money(m.po.pending)}</dd></div>{/if}
      <div><dt>Still open</dt><dd>{money(m.po.open)}</dd></div>
      {#if m.po.bankOwed > 0}<div><dt>Bank credit owed</dt><dd>{money(m.po.bankOwed)}</dd>{#if nextRepay}<span class="caption">Repay by {fmtDate(nextRepay)}</span>{/if}</div>{/if}
      <div class="held"><dt>Supplier credit for {company}</dt><dd>{usd(m.held.balance)}</dd>
        <span class="caption">short loads {usd(m.held.shortLoads)} · credit notes {usd(m.held.creditNotes)} · used {usd(m.held.used)}{#if m.held.pendingUse} · set aside {usd(m.held.pendingUse)}{/if}</span></div>
    </dl>
    {#if m.entries.length}
      <div class="entries"><DataTable plain label="Supplier money records" noun="records" rows={m.entries} columns={cols} rowKey={(x) => x.id} /></div>
    {:else}
      <p class="caption">Nothing recorded yet</p>
    {/if}
  {/if}
</section>

<dialog class="sheet" bind:this={dialog} style="width:min(560px,calc(100vw - 32px))" aria-labelledby="smd-h">
  {#if m}
  <form class="body stack" onsubmit={save}>
    <h3 id="smd-h">{kind === 'proforma' ? 'Add the supplier\'s pro-forma' : kind === 'credit-note' ? 'Record a credit note' : kind === 'bank-settle' ? 'Pay bank credit' : 'Record a payment'}</h3>
    {#if kind === 'bank-settle'}<p class="caption">Bank credit owed: <strong>{money(m.po.bankOpen)}</strong></p>{/if}
    {#if kind === 'advance'}<p class="caption">Open on the pro-forma: <strong>{money(m.po.open)}</strong>. Supplier credit for {company}: <strong>{usd(m.held.available)}</strong>.</p>{/if}
    <div class="form-grid">
      <label class="field"><span>{kind === 'advance' ? `Paid now (${m.currency})` : kind === 'bank-settle' ? `Paid to the bank (${m.currency})` : `Amount (${m.currency})`}</span><input class="input num" type="number" min="0" step="0.01" bind:value={form.amount} /></label>
      {#if kind === 'advance'}<label class="field"><span>Use supplier credit ({m.currency})</span><input class="input num" type="number" min="0" step="0.01" bind:value={form.useHeld} />{#if credit > 0 && !(Number(form.useHeld) > 0)}<button type="button" class="btn btn-ghost btn-sm use-credit" onclick={useCredit}>Use credit ({usd(m.held.available)} available)</button>{/if}</label>
        <label class="field"><span>Bank credit ({m.currency})</span><input class="input num" type="number" min="0" step="0.01" bind:value={form.bankCredit} /></label>
        <label class="field"><span>Bank</span><input class="input" bind:value={form.bank} autocomplete="off" required={Number(form.bankCredit) > 0} /></label>
        {#if Number(form.bankCredit) > 0}<label class="field"><span>Repay by</span><input class="input" type="date" bind:value={form.repayBy} min={form.date || today()} required /></label>{/if}{/if}
      <label class="field"><span>Date</span><input class="input" type="date" bind:value={form.date} max={today()} /></label>
      <label class="field"><span>Reference</span><input class="input" bind:value={form.reference} placeholder={kind === 'proforma' ? 'Pro-forma number' : kind === 'credit-note' ? 'Credit note number' : 'Transfer or slip number'} autocomplete="off" /></label>
    </div>
    {#if kind === 'advance' && paying > m.po.open + 0.005}<p class="note small">{money(paying - m.po.open)} above the open pro-forma: it stays with the supplier for {company} and can be used on a later order.</p>{/if}
    {#if kind === 'proforma'}<label class="check"><input type="checkbox" bind:checked={paidInFull} /> Paid in full</label>{/if}
    <label class="field"><span>Note</span><input class="input" bind:value={form.note} autocomplete="off" /></label>
    <div class="field"><span class="label">Document</span><FileDrop compact label="Document" names={doc ? [doc.name] : []} {busy} onchange={pick} onremove={() => (doc = null)} /></div>
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{kind === 'proforma' ? 'Add pro-forma' : kind === 'credit-note' ? 'Record credit note' : kind === 'bank-settle' ? 'Pay bank credit' : 'Record payment'}</button></div>
  </form>
  {/if}
</dialog>

<dialog class="sheet" bind:this={repayDialog} style="width:min(420px,calc(100vw - 32px))" aria-labelledby="rbd-h">
  {#if repayOf}
  <form class="body stack" onsubmit={saveRepay}>
    <h3 id="rbd-h">Repay by</h3>
    <p class="caption">{KIND['bank-credit']}{repayOf.bank ? ` · ${repayOf.bank}` : ''}: <strong>{repayOf.currency} {fmtNum(repayOf.amount, 2)}</strong> on {fmtDate(repayOf.date)}</p>
    <label class="field"><span>Repay by</span><input class="input" type="date" bind:value={repayBy} min={repayOf.date} required /></label>
    {#if repayError}<div class="error" role="alert">{repayError}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => repayDialog?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>Save</button></div>
  </form>
  {/if}
</dialog>

<style>
  .note { margin: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); background: var(--info-subtle); color: var(--info); font-weight: 600; }
  .supplier-money { display: flex; flex-direction: column; gap: var(--space-3); margin-bottom: var(--space-4); }
  .acts { gap: 6px; flex-wrap: wrap; }
  .entries :global(.dt-table) { font-size: var(--fs-body-sm); line-height: var(--lh-body-sm); }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 0; }
  .facts div { background: var(--surface-sunken); border-radius: 10px; padding: 10px 12px; }
  .facts dt { font-size: 12px; color: var(--text-muted); }
  .facts dd { margin: 2px 0 0; font-weight: 700; font-size: 17px; font-variant-numeric: tabular-nums; }
  .facts dd.warn { color: var(--warning); }
  .facts .held { grid-column: span 2; }
  @media (max-width: 700px) { .facts .held { grid-column: auto; } }
  .use-credit { align-self: flex-start; margin-top: var(--space-1); }
  .link-btn { background: none; border: 0; padding: 0; color: var(--link); font: inherit; font-weight: 600; cursor: pointer; }
  .link-btn:hover { text-decoration: underline; }
</style>
