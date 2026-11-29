<script lang="ts">
  // V3-22 Settings & alerts → Bank accounts: where the warehouses send their cash. Kept by the directors and the
  // administrator. Everyone else sees the bank, the account name and the last four digits when they send cash.
  import { bankAccounts, lookup, ref, type BankAccount, type Currency, type User } from '@btw/api';
  import { CURRENCIES } from '@btw/api/money';
  import { Badge, say } from '@btw/ui';
  import { DataTable, type Column } from '../../components/page';
  import ErrorState from '../../components/ErrorState.svelte';
  import { watch } from '../../lib/load.svelte';
  import { describe } from '../../lib/errors';
  import Plus from '@lucide/svelte/icons/plus';
  let { user: _user }: { user: User; params?: unknown; section?: boolean } = $props();
  let rows = $state<BankAccount[] | null>(null);
  const w = watch(async () => { rows = await bankAccounts.list(); });
  const r = $derived(ref());
  const companies = $derived([...r.entities.map((e) => ({ id: e.id, name: e.name })), ...r.receivingCompanies.map((x) => ({ id: x.id, name: x.name }))]);
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? lookup.entity(id)?.name ?? id;
  let q = $state(''), fl = $state({});
  const cols: Column<BankAccount>[] = [
    { key: 'name', label: 'Account name', value: (x) => x.accountName, sticky: true, mobile: 'title' },
    { key: 'company', label: 'Company', value: (x) => companyName(x.companyId), filter: 'select' },
    { key: 'bank', label: 'Bank', value: (x) => x.bank, filter: 'select' },
    { key: 'branch', label: 'Branch', value: (x) => x.branch || '-' },
    { key: 'number', label: 'Account number', value: (x) => x.number ?? '-', class: 'mono nowrap' },
    { key: 'currency', label: 'Currency', value: (x) => x.currency, filter: 'select' },
    { key: 'status', label: 'Status', value: (x) => (x.active ? 'Active' : 'Off'), cell: statusCell, filter: 'select', mobile: 'aside' },
    { key: 'edit', label: '', sortable: false, csv: false, cell: editCell, mobile: 'actions' },
  ];
  let dlg = $state<HTMLDialogElement>();
  let id = $state<string | null>(null), error = $state(''), busy = $state(false);
  let f = $state({ companyId: '', bank: '', branch: '', accountName: '', number: '', currency: 'USD' as Currency, active: true });
  function open(x?: BankAccount) {
    id = x?.id ?? null; error = '';
    f = x ? { companyId: x.companyId, bank: x.bank, branch: x.branch ?? '', accountName: x.accountName, number: x.number ?? '', currency: x.currency, active: x.active } : { companyId: companies[0]?.id ?? '', bank: '', branch: '', accountName: '', number: '', currency: 'USD', active: true };
    dlg?.showModal();
  }
  async function save(e: Event) {
    e.preventDefault(); busy = true; error = '';
    try { const x = await bankAccounts.save(id, { ...f }); dlg?.close(); say(`${x.accountName} saved`); w.retry(); } catch (x) { error = describe(x).message; } finally { busy = false; }
  }
</script>

<div class="page-head">
  <div><h1>Bank accounts</h1><p class="muted small">Where the warehouses send their cash. Other people see the bank, the account name and the last four digits.</p></div>
  <button class="btn btn-primary" onclick={() => open()}><Plus size={16} aria-hidden="true" />Add bank account</button>
</div>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
<DataTable id="bank-accounts" label="Bank accounts" noun="accounts" {rows} columns={cols} rowKey={(x) => x.id} initialSort={{ key: 'name', dir: 'asc' }} filename="bank-accounts"
  searchable searchPlaceholder="Bank, account or company…" bind:search={q} bind:filters={fl} emptyTitle="No bank accounts yet" />

{#snippet statusCell(x: BankAccount)}<Badge tone={x.active ? 'success' : 'neutral'}>{x.active ? 'Active' : 'Off'}</Badge>{/snippet}
{#snippet editCell(x: BankAccount)}<button class="btn btn-ghost btn-sm" onclick={(e) => { e.stopPropagation(); open(x); }} aria-label="Change {x.accountName}">Change</button>{/snippet}

<dialog class="sheet" bind:this={dlg} style="width:min(560px,calc(100vw - 32px))" aria-labelledby="ba-h">
  <form class="body stack" onsubmit={save}>
    <h3 id="ba-h">{id ? 'Change bank account' : 'Add bank account'}</h3>
    <div class="form-grid">
      <label class="field"><span>Company</span><select class="select" bind:value={f.companyId}>{#each companies as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
      <label class="field"><span>Bank</span><input class="input" bind:value={f.bank} maxlength="80" required autocomplete="off" /></label>
      <label class="field"><span>Branch</span><input class="input" bind:value={f.branch} maxlength="80" autocomplete="off" /></label>
      <label class="field"><span>Account name</span><input class="input" bind:value={f.accountName} maxlength="80" required autocomplete="off" /></label>
      <label class="field"><span>Account number</span><input class="input mono" bind:value={f.number} maxlength="40" required autocomplete="off" /></label>
      <label class="field"><span>Currency</span><select class="select" bind:value={f.currency}>{#each CURRENCIES as c}<option>{c}</option>{/each}</select></label>
    </div>
    <label class="small chk"><input type="checkbox" bind:checked={f.active} /> Active (offered when cash is sent)</label>
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>Save</button></div>
  </form>
</dialog>
