<script lang="ts">
  // docs/14 B-01 on the phone (Asie, Yonas): add a warehouse expense in a few taps — category, amount, receipt photo — and see
  // this month's total per category. Lazy chunk opened from the receiver home.
  import { NO_SIGNAL, failText, offline } from '../offline';
  import { withUnusualConfirm } from '@btw/api/amounts';
  import { lookup, warehouse, type Currency, type User, type WarehouseExpense, type WarehouseExpenseCategory } from '@btw/api';
  import { say } from '@btw/ui';
  import { untrack } from 'svelte';
  import { CURRENCIES, WAREHOUSE_EXPENSE_CATEGORIES, expenseSummary, expenseTax, validateExpense } from '@btw/api/money';
  import Sheet from '../../components/Sheet.svelte';
  import Camera from '@lucide/svelte/icons/camera';
  import { haptic } from '../../native';
  import { uploadReceipt } from './upload';
  let { user, onclose }: { user: User; onclose: () => void } = $props();

  const today = new Date().toISOString().slice(0, 10);
  const localCcy = (wh: string): Currency => (lookup.warehouse(wh)?.country === 'Rwanda' ? 'RWF' : 'USD');
  let wh = $state(untrack(() => user.warehouseIds[0] ?? ''));
  let category = $state<WarehouseExpenseCategory>('Offloading');
  let amount = $state<number | null>(null);
  let taxRate = $state<number | null>(0);
  const sums = $derived(expenseTax(Number(amount) || 0, Number(taxRate) || 0)); // V3-68: net, tax, total
  let currency = $state<Currency>(untrack(() => localCcy(user.warehouseIds[0] ?? '')));
  let date = $state(today);
  let reference = $state(''); let note = $state(''); let detail = $state('');
  let receipt = $state<{ id: string; url: string; name: string } | null>(null);
  let busy = $state(false); let error = $state('');
  let recent = $state<WarehouseExpense[]>([]);
  const load = () => warehouse.expenses({ warehouseId: wh, from: `${today.slice(0, 7)}-01` }).then((r) => (recent = r)).catch(() => {});
  $effect(() => { void wh; load(); });
  const month = $derived(expenseSummary(recent));
  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0]; if (!f) return;
    busy = true; error = '';
    try { receipt = await uploadReceipt(f); } catch (x) { error = (x as Error).message || 'Could not attach the photo'; } finally { busy = false; e.currentTarget.value = ''; }
  }
  async function save() {
    const input = { warehouseId: wh, date, category, amount: Number(amount), taxRate: Number(taxRate) || 0, currency, reference: reference || null, note: note || null, detail: category === 'Other' ? detail.trim() : null, receiptFileId: receipt?.id ?? null, receiptName: receipt?.name ?? null, receiptUrl: receipt?.url ?? null };
    const p = validateExpense(input, { warehouseIds: user.warehouseIds }); if (p.length) { error = p[0]; return; }
    if (offline()) { error = NO_SIGNAL; return; }
    busy = true; error = '';
    try { if (!(await withUnusualConfirm((confirmUnusual) => warehouse.addExpense({ ...input, confirmUnusual })))) return; haptic('success'); say(`${category} recorded`); amount = null; taxRate = 0; reference = ''; note = ''; detail = ''; receipt = null; load(); }
    catch (x) { error = failText(x); } finally { busy = false; }
  }
</script>

<Sheet modal title="Warehouse expense" {onclose}>
  {#if user.warehouseIds.length > 1}
    <div class="seg" role="radiogroup" aria-label="Warehouse">{#each user.warehouseIds as w (w)}<button type="button" class="sel-ticked" class:on={wh === w} role="radio" aria-checked={wh === w} onclick={() => { wh = w; currency = localCcy(w); }}>{lookup.warehouse(w)?.town ?? w}</button>{/each}</div>
  {/if}
  <div class="chips" role="radiogroup" aria-label="Category">
    {#each WAREHOUSE_EXPENSE_CATEGORIES as c}<button type="button" class="chip sel-ticked" class:on={category === c} role="radio" aria-checked={category === c} onclick={() => (category = c)}>{c}</button>{/each}
  </div>
  {#if category === 'Other'}<label class="field"><span>What was it?</span><input class="input" bind:value={detail} maxlength="80" placeholder="For example generator fuel" /></label>{/if}
  <div class="two">
    <label class="field grow"><span>Amount</span><input class="input big" type="number" inputmode="decimal" min="0" step="0.01" bind:value={amount} placeholder="0" /></label>
    <label class="field"><span>Currency</span><select class="input" bind:value={currency}>{#each CURRENCIES as c}<option value={c}>{c}</option>{/each}</select></label>
  </div>
  <div class="two">
    <label class="field"><span>Tax %</span><input class="input" type="number" inputmode="decimal" min="0" max="100" step="0.01" bind:value={taxRate} placeholder="0" /></label>
    <div class="field grow sums" aria-label="Total with tax"><span>Total</span><strong>{currency} {sums.total.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong><span class="caption">Net {sums.net.toLocaleString('en-US', { maximumFractionDigits: 2 })} · Tax {sums.taxAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span></div>
  </div>
  <div class="two">
    <label class="field"><span>Date</span><input class="input" type="date" max={today} bind:value={date} /></label>
    <label class="field grow"><span>Reference</span><input class="input" bind:value={reference} placeholder="Invoice / receipt no." /></label>
  </div>
  <label class="field"><span>Note</span><input class="input" bind:value={note} placeholder="What it was for" /></label>
  <label class="photo"><Camera size={22} /><span>{receipt ? `Receipt: ${receipt.name}` : 'Photo of the receipt (optional)'}</span><input type="file" accept="image/*" capture="environment" hidden onchange={pick} /></label>
  {#if error}<p class="error-box" role="alert">{error}</p>{/if}
  <button class="btn btn-accent btn-lg btn-block" disabled={busy || !amount} onclick={save}>{busy ? 'Saving…' : 'Record expense'}</button>

  <section class="month">
    <div class="row"><strong>This month · {lookup.warehouse(wh)?.name}</strong><strong>USD {Math.round(month.total).toLocaleString('en-US')}</strong></div>
    {#each month.byCategory as c (c.category)}<div class="row caption"><span>{c.category}</span><span>USD {Math.round(c.total).toLocaleString('en-US')}</span></div>{#if c.category === 'Other'}{#each month.other as o (o.detail)}<div class="row caption"><span>· {o.detail}</span><span>USD {Math.round(o.total).toLocaleString('en-US')}</span></div>{/each}{/if}{/each}
    {#if !recent.length}<p class="caption">Nothing recorded yet this month.</p>{/if}
  </section>
</Sheet>

<style>
  .seg { display: flex; gap: 6px; background: var(--surface-sunken); padding: 4px; border-radius: 999px; }
  .seg button { flex: 1; min-height: 40px; border: 0; border-radius: 999px; background: none; font: 600 15px var(--ff-body); color: var(--text-muted); }
  .seg button.on { background: var(--sel-fill); color: var(--sel-on-fill); font-weight: 700; } /* shared selection look: filled + tick (.sel-ticked) */
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { min-height: 44px; padding: 0 14px; border-radius: 22px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: 600 15px var(--ff-body); }
  .chip.on { border-color: var(--sel-fill); background: var(--sel-fill); color: var(--sel-on-fill); font-weight: 700; }
  .two { display: flex; gap: var(--space-3); }
  .grow { flex: 1; min-width: 0; }
  .big { font-size: 22px; font-weight: 700; }
  .photo { display: flex; align-items: center; gap: var(--space-2); min-height: 52px; padding: 0 var(--space-3); border: 1px dashed var(--border-strong); border-radius: var(--radius-lg); cursor: pointer; font-weight: 600; }
  .month { display: flex; flex-direction: column; gap: 4px; padding-top: var(--space-3); border-top: 1px solid var(--border); }
  .row { display: flex; justify-content: space-between; gap: var(--space-2); }
  .sums { justify-content: center; } .sums strong { font-size: 18px; font-variant-numeric: tabular-nums; }
  .error-box { color: var(--danger); font-weight: 600; }
</style>
