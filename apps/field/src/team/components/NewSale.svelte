<script lang="ts">
  // Quick sale: warehouse · client (picked, or a new name adds the client, V3-12) · brand lines (from stock on hand) · cash or credit · amount paid.
  import { clients, inventory, lookup, pricing, type Client, type Sale, type SaleLine, type SellingPrice, type StockRow, type User } from '@btw/api';
  import { sellingPriceFor } from '@btw/api/money';
  import { say } from '@btw/ui';
  import { outbox } from '@btw/api/outbox';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash from '@lucide/svelte/icons/trash-2';
  import Sheet from '../../components/Sheet.svelte';
  import Segmented from './Segmented.svelte';
  import { co } from '../company.svelte';
  import { num, usdFull } from '../fmt';
  import { warehouseLabel } from '../../lib';
  import { haptic } from '../../native';
  // own (V3-24): a warehouse manager: their warehouses, the directors' price (not editable), the company picked here
  let { user, onclose, ondone, own = false }: { user: User; onclose: () => void; ondone: () => void; own?: boolean } = $props();
  let ent = $state(co.active ?? '');

  // docs/14 B-05: lines start from the directors' selling price (warehouse price, else company price; else the list price)
  let prices = $state<SellingPrice[]>([]);
  // FA-3: the first line waits for the prices, so it starts with the directors' price instead of 0
  let pricesReady = $state(false);
  pricing.list().then((p) => (prices = p)).catch(() => {}).finally(() => (pricesReady = true));
  const priceOf = (pid: string) => sellingPriceFor(prices, ent, wh, pid) ?? (own ? 0 : lookup.price(pid));
  let all = $state<StockRow[]>([]);
  inventory.stock().then((s) => { all = s.filter((x) => x.closing > 0 && (co.active === null || x.entityId === co.active)); if (!ent) ent = all[0]?.entityId ?? ''; loaded = true; if (!wh) wh = whs[0] ?? ''; }).catch(() => { loaded = true; });
  let loaded = $state(false);
  const stock = $derived(all.filter((x) => x.entityId === ent));
  const ents = $derived([...new Set(all.map((x) => x.entityId))]);
  const whs = $derived([...new Set(stock.map((x) => x.warehouseId))].filter((w) => !user.warehouseIds.length || user.warehouseIds.includes(w)));
  let wh = $state('');
  let customer = $state('');
  let clientAll = $state<Client[]>([]);
  clients.list().then((c) => (clientAll = c.filter((x) => x.active))).catch(() => {});
  const clientList = $derived(clientAll.filter((x) => x.entityId === ent));
  const key = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase();
  const picked = $derived(clientList.find((c) => key(c.name) === key(customer)) ?? null);
  let kind = $state<'Cash' | 'Credit'>('Cash');
  let lines = $state<SaleLine[]>([]);
  let paid = $state<number | null>(null);
  let payMethod = $state<'Cash' | 'Mobile money' | 'Bank'>('Cash');
  let busy = $state(false), error = $state('');
  const avail = (pid: string) => stock.find((x) => x.warehouseId === wh && x.productId === pid)?.closing ?? 0;
  const products = $derived(stock.filter((x) => x.warehouseId === wh).map((x) => ({ id: x.productId, p: lookup.product(x.productId), n: x.closing })).sort((a, b) => (a.p?.brand ?? '').localeCompare(b.p?.brand ?? '')));
  $effect(() => { if (pricesReady && wh && !lines.length && products.length) addLine(); });
  function addLine() { const p = products.find((x) => !lines.some((l) => l.productId === x.id)) ?? products[0]; if (p) lines.push({ productId: p.id, qty: 1, price: priceOf(p.id) }); }
  const total = $derived(lines.reduce((a, l) => a + (l.qty || 0) * (l.price || 0), 0));
  const paidNow = $derived(paid ?? (kind === 'Cash' ? total : 0));

  async function save() {
    error = '';
    if (customer.trim().length < 1) { error = 'Enter the client'; return; }
    if (!lines.length || lines.some((l) => !(l.qty > 0))) { error = 'Every line needs a quantity'; return; }
    if (own && lines.some((l) => !(l.price > 0))) { error = 'A product here has no selling price yet. Ask a director to set it.'; return; }
    const over = lines.find((l) => l.qty > avail(l.productId));
    if (over) { error = `Only ${avail(over.productId)} cases of ${lookup.product(over.productId)?.brand} in stock`; return; }
    busy = true;
    try {
      // FA-10: through the phone's outbox, so a sale made with no signal is kept and sent later
      const r = await outbox.send('sale.create', { input: { entityId: ent, at: new Date().toISOString(), warehouseId: wh, customer: picked?.name ?? customer.trim(), clientId: picked?.id, salespersonId: user.id, kind, lines: $state.snapshot(lines), currency: 'USD', paid: paidNow, payMethod } });
      haptic('success'); say(r.queued ? 'Sale saved on the phone, sends when there is signal' : `Sale ${(r.result as Sale | undefined)?.ref ?? ''} saved`.replace('  ', ' ')); ondone();
    } catch (e) { error = (e as Error).message; haptic('warning'); } finally { busy = false; }
  }
</script>

<Sheet modal title="New sale" {onclose}>
  {#if !all.length}
    <p class="t-meta">{loaded ? 'Nothing in stock to sell.' : 'Loading stock…'}</p>
  {:else}
    {#if co.active === null && ents.length > 1}<label class="field"><span>Whose stock</span>
      <select class="select" bind:value={ent} onchange={() => { lines = []; if (!whs.includes(wh)) wh = whs[0] ?? ''; }}>{#each ents as e}<option value={e}>{lookup.entity(e)?.shortName}</option>{/each}</select></label>{/if}
    <label class="field"><span>Warehouse</span>
      <select class="select" bind:value={wh} onchange={() => (lines = [])}>{#each whs as w}<option value={w}>{warehouseLabel(w)}</option>{/each}</select></label>
    <label class="field"><span>Client</span><input class="input" bind:value={customer} placeholder="Client name" list="sale-clients" autocomplete="off" />
      <small class="t-meta">{#if picked}{picked.termsDays === 0 ? 'Pays at once' : `${picked.termsDays} credit days`}{:else if customer.trim().length >= 1}New client: added when you save{:else}Pick or type a client{/if}</small></label>
    <datalist id="sale-clients">{#each clientList as c (c.id)}<option value={c.name}></option>{/each}</datalist>
    <Segmented options={[{ id: 'Cash', label: 'Cash' }, { id: 'Credit', label: 'Credit' }]} bind:value={kind} label="Sale type" />
    {#each lines as l, i (i)}
      <div class="line">
        <select class="select" bind:value={l.productId} onchange={() => (l.price = priceOf(l.productId))} aria-label="Brand">
          {#each products as p}<option value={p.id}>{p.p?.brand} {p.p?.pack} · {num(p.n)} in stock</option>{/each}
        </select>
        <div class="nums">
          <label class="field"><span>Cases</span><input class="input" type="number" inputmode="numeric" min="1" max={avail(l.productId)} bind:value={l.qty} /></label>
          <label class="field"><span>Price (USD)</span><input class="input" type="number" inputmode="decimal" min="0" step="0.01" bind:value={l.price} readonly={own} />{#if own && !(l.price > 0)}<small>No price yet. Ask a director to set it.</small>{/if}</label>
          {#if lines.length > 1}<button class="del" aria-label="Remove line" onclick={() => lines.splice(i, 1)}><Trash size={18} /></button>{/if}
        </div>
      </div>
    {/each}
    {#if products.length > lines.length}<button class="btn btn-ghost add" onclick={addLine}><Plus size={18} />Add another brand</button>{/if}
    <label class="field"><span>Paid now (USD)</span><input class="input" type="number" inputmode="decimal" min="0" step="0.01" value={paidNow} oninput={(e) => (paid = Number((e.currentTarget as HTMLInputElement).value))} /></label>
    {#if paidNow > 0}<Segmented options={[{ id: 'Cash', label: 'Cash' }, { id: 'Mobile money', label: 'Mobile money' }, { id: 'Bank', label: 'Bank' }]} bind:value={payMethod} label="How the client paid" />{/if}
    <div class="total"><span>Total</span><strong>{usdFull(total)}</strong></div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="btn btn-primary btn-lg btn-block" onclick={save} disabled={busy}>{busy ? 'Saving…' : 'Save sale'}</button>
  {/if}
</Sheet>

<style>
  .line { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 14px; background: var(--surface-sunken); }
  .nums { display: flex; gap: 10px; align-items: flex-end; }
  .nums .field { flex: 1; }
  .del { width: 48px; height: 48px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); color: var(--danger); display: grid; place-items: center; cursor: pointer; flex: none; }
  .add { align-self: flex-start; }
  .total { display: flex; justify-content: space-between; align-items: baseline; font-size: 16px; }
  .total strong { font: 800 22px var(--ff-display); }
  .error { color: var(--danger); font-weight: 600; margin: 0; }
</style>
