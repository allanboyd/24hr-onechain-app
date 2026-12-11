<script lang="ts">
  import { ask } from '../lib/ask.svelte';
  // Transport onboarding (docs/10): providers — transport companies, saccos, individual owners, market trucks — and
  // their trucks. Truck planners, fleet, planners, directors and admins add / edit / deactivate; everyone else reads.
  import { lookup, masterdata, onChange, ref, type Provider, type ProviderInput, type Truck, type TruckInput, type User } from '@btw/api';
  import { fullAccess, PROVIDER_KINDS, TRUCK_CASES, truckLimitsError, validateProvider, validateTruck } from '@btw/api/rules';
  import { Badge, fmtNum, say } from '@btw/ui';
  import CircleHelp from '@lucide/svelte/icons/circle-question-mark';
  import Plus from '@lucide/svelte/icons/plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import History from '@lucide/svelte/icons/history';
  import { DataTable, Tabs, type Column } from './page';
  import { can } from '../lib/features';
  import { describe } from '../lib/errors';
  import { uploadPhoto } from '../lib/upload';
  import FileDrop from './FileDrop.svelte';
  let { user }: { user: User } = $props();

  let v = $state(0);
  $effect(() => onChange(() => v++));
  const r = $derived.by(() => { void v; return ref(); });
  const canEdit = $derived(can(user, 'master-data.transport'));
  const audit = $derived(can(user, 'audit')); // MD-9: History, like the other tabs
  // V3-46 (TF-1): a truck's own minimum and maximum (directors and the administrator); empty = the Settings default
  const canLimits = $derived(fullAccess(user.roles));
  const kindLabel = (k?: string) => PROVIDER_KINDS.find((x) => x.kind === k)?.label ?? 'Transport company';

  let tab = $state<'providers' | 'trucks'>('providers');
  let pq = $state(''), pflt = $state<Record<string, any>>({}), tq = $state(''), tflt = $state<Record<string, any>>({});
  const statusOf = (x: { active?: boolean }) => (x.active === false ? 'Deactivated' : 'Active');
  const trucksOf = (pid: string) => r.trucks.filter((t) => t.providerId === pid && t.active !== false).length;
  const provCols = $derived<Column<Provider>[]>([
    { key: 'name', label: 'Provider', sticky: true, mobile: 'title', value: (x) => x.name, class: 'strong' },
    { key: 'kind', label: 'Kind', value: (x) => kindLabel(x.kind ?? (x.regular ? 'company' : 'market')), filter: 'select' },
    { key: 'arr', label: 'Arrangement', value: (x) => (x.regular ? 'Regular' : 'Non-regular'), filter: 'select' },
    { key: 'contact', label: 'Contact', value: (x) => x.contactName || null, hideBelow: 1000 },
    { key: 'phone', label: 'Phone', value: (x) => x.phone || null, class: 'small nowrap' },
    { key: 'email', label: 'Email', value: (x) => x.email || null, class: 'small', hideBelow: 1200 },
    { key: 'trucks', label: 'Trucks', align: 'right', sortValue: (x) => trucksOf(x.id), value: (x) => String(trucksOf(x.id)), cell: trucksCell },
    { key: 'status', label: 'Status', value: statusOf, cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(canEdit ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: provActs, mobile: 'actions' as const }] : []),
  ]);
  const provName = (id: string) => lookup.provider(id)?.name ?? '-';
  const tracking = (t: Truck) => { const d = driverOf(t); return !d ? 'No driver' : d.hasApp ? 'Driver app' : 'SMS'; };
  const truckCols = $derived<Column<Truck>[]>([
    { key: 'reg', label: 'Truck', sticky: true, mobile: 'title', value: (x) => x.reg, class: 'strong nowrap' },
    { key: 'trailer', label: 'Trailer', value: (x) => x.trailer || null, class: 'nowrap' },
    { key: 'provider', label: 'Provider', value: (x) => provName(x.providerId), filter: 'select', filterValue: (x) => x.providerId, filterLabel: provName },
    { key: 'driver', label: 'Driver', value: (x) => driverOf(x)?.name ?? null, cell: driverCell },
    { key: 'phone', label: 'Phone', value: (x) => { const d = driverOf(x); return d ? (d.localPhone ?? d.phone) : null; }, class: 'small nowrap', hideBelow: 1000 },
    { key: 'track', label: 'Tracking', value: tracking, filter: 'select', hideBelow: 1200 },
    { key: 'cap', label: 'Capacity (cases)', align: 'right', sortValue: (x) => x.capacityCases, value: (x) => fmtNum(x.capacityCases), cell: capCell },
    { key: 'limits', label: 'Min · max (cases)', align: 'right', sortable: false, value: (x) => (x.minCases || x.maxCases ? `${x.minCases ? fmtNum(x.minCases) : 'default'} · ${x.maxCases ? fmtNum(x.maxCases) : 'default'}` : 'Default') },
    { key: 'papers', label: 'Papers', value: (x) => x.documents?.map((d) => d.name).join(', ') || null, class: 'small', hideBelow: 1300 },
    { key: 'status', label: 'Status', value: statusOf, cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(canEdit ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: truckActs, mobile: 'actions' as const }] : []),
  ]);
  function showTrucks(p: Provider) { tflt = { provider: [p.id] }; tq = ''; tab = 'trucks'; }
  const driverOf = (t: Truck) => (t.defaultDriverId ? lookup.driver(t.defaultDriverId) : undefined);

  // ---- provider form ----
  let pDlg = $state<HTMLDialogElement>();
  let pId = $state<string | null>(null);
  let pf = $state<ProviderInput>({ name: '', kind: 'company', regular: true, phone: '', contactName: '', email: '', notes: '', active: true });
  let pErr = $state<string[]>([]);
  let busy = $state(false);
  function openProvider(p: Provider | null) {
    pId = p?.id ?? null; pErr = [];
    pf = p ? { name: p.name, kind: p.kind ?? (p.regular ? 'company' : 'market'), regular: p.regular, phone: p.phone, contactName: p.contactName ?? '', email: p.email ?? '', notes: p.notes ?? '', active: p.active !== false }
      : { name: '', kind: 'company', regular: true, phone: '', contactName: '', email: '', notes: '', active: true };
    pDlg?.showModal();
  }
  async function saveProvider(e: Event) {
    e.preventDefault();
    pErr = validateProvider(pf, r.providers, pId);
    if (pErr.length) return;
    busy = true;
    try { const x = await masterdata.saveProvider(pId, $state.snapshot(pf)); pDlg?.close(); say(pId ? `${x.name} saved` : `${x.name} added`); }
    catch (err) { pErr = [describe(err).message]; } finally { busy = false; }
  }
  async function toggleProvider(p: Provider) {
    const off = p.active !== false;
    if (off && !(await ask({ title: `Deactivate ${p.name}`, message: 'Its trucks can no longer be queued. The history is kept.', ok: 'Deactivate', danger: true }))) return;
    try { await masterdata.saveProvider(p.id, { active: !off }); say(`${p.name} ${off ? 'deactivated' : 'reactivated'}`); } catch (err) { say(describe(err).message); }
  }

  // ---- truck form ----
  let tDlg = $state<HTMLDialogElement>();
  let tId = $state<string | null>(null);
  let tf = $state<TruckInput>({ providerId: '', reg: '', trailer: '', capacityCases: TRUCK_CASES, defaultDriverId: null, active: true, note: null, documents: [] });
  let tErr = $state<string[]>([]);
  function openTruck(t: Truck | null, providerId?: string) {
    tId = t?.id ?? null; tErr = [];
    tf = t ? { providerId: t.providerId, reg: t.reg, trailer: t.trailer, capacityCases: t.capacityCases, defaultDriverId: t.defaultDriverId ?? null, active: t.active !== false, note: t.note ?? null, documents: [...(t.documents ?? [])], minCases: t.minCases ?? null, maxCases: t.maxCases ?? null }
      : { providerId: providerId ?? r.providers.find((p) => p.active !== false)?.id ?? '', reg: '', trailer: '', capacityCases: TRUCK_CASES, defaultDriverId: null, active: true, note: null, documents: [] };
    tDlg?.showModal();
  }
  const providerDrivers = $derived(r.drivers.filter((d) => d.providerId === tf.providerId && d.active !== false));
  const otherDrivers = $derived(r.drivers.filter((d) => d.providerId !== tf.providerId && d.active !== false));
  let upBusy = $state(false);
  /** The papers themselves are stored (before FX-17 only their names were). */
  async function addDocs(e: Event) {
    const list = [...((e.currentTarget as HTMLInputElement).files ?? [])]; upBusy = true; tErr = [];
    for (const f of list) { try { const up = await uploadPhoto(f); tf.documents = [...(tf.documents ?? []), { id: up.id, kind: 'photo' as const, name: f.name }]; } catch (err) { tErr = [`${f.name}: ${describe(err).message}`]; } }
    upBusy = false;
  }
  async function saveTruck(e: Event) {
    e.preventDefault();
    const num = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v));
    const input = { ...$state.snapshot(tf), capacityCases: Number(tf.capacityCases), defaultDriverId: tf.defaultDriverId || null, minCases: num(tf.minCases), maxCases: num(tf.maxCases) };
    if (!canLimits) { delete (input as Partial<typeof input>).minCases; delete (input as Partial<typeof input>).maxCases; }
    tErr = validateTruck(input, { providers: r.providers, trucks: r.trucks, drivers: r.drivers }, tId);
    const lim = canLimits ? truckLimitsError(input.minCases, input.maxCases, true) : undefined; if (lim) tErr = [...tErr, lim];
    if (tErr.length) return;
    busy = true;
    try { const x = await masterdata.saveTruck(tId, input); tDlg?.close(); say(tId ? `${x.reg} saved` : `${x.reg} added to ${lookup.provider(x.providerId)?.name}`); }
    catch (err) { tErr = [describe(err).message]; } finally { busy = false; }
  }
  async function toggleTruck(t: Truck) {
    const off = t.active !== false;
    if (off && !(await ask({ title: `Deactivate ${t.reg}`, message: 'It is no longer offered for loading queues. Its trips are kept.', ok: 'Deactivate', danger: true }))) return;
    try { await masterdata.saveTruck(t.id, { active: !off }); say(`${t.reg} ${off ? 'deactivated' : 'reactivated'}`); } catch (err) { say(describe(err).message); }
  }
</script>

<div class="bar">
  <Tabs label="Providers and trucks" tabs={[{ key: 'providers', label: 'Providers', n: r.providers.length }, { key: 'trucks', label: 'Trucks', n: r.trucks.length }]} value={tab} onselect={(k) => (tab = k as typeof tab)} />
  {#if canEdit}{#if tab === 'trucks'}<button class="btn btn-primary" onclick={() => openTruck(null, tflt.provider?.[0])}><Plus size={16} />Add truck</button>{:else}<button class="btn btn-primary" onclick={() => openProvider(null)}><Plus size={16} />Add provider</button>{/if}{/if}
</div>
{#if tab === 'providers'}
  <DataTable id="md-providers" label="Transport providers" noun="providers" rows={[...r.providers]} columns={provCols} rowKey={(x) => x.id} rowClass={(x) => (x.active === false ? 'off' : '')} initialSort={{ key: 'name', dir: 'asc' }} filename="providers"
    searchable searchPlaceholder="Provider, contact, phone…" bind:search={pq} bind:filters={pflt} emptyTitle="No provider matches" />
{:else}
  <DataTable id="md-trucks" label="Trucks" noun="trucks" rows={[...r.trucks]} columns={truckCols} rowKey={(x) => x.id} rowClass={(x) => (x.active === false ? 'off' : '')} initialSort={{ key: 'reg', dir: 'asc' }} filename="trucks"
    searchable searchPlaceholder="Truck, trailer, driver…" bind:search={tq} bind:filters={tflt} emptyTitle="No truck matches" />
{/if}

{#snippet statusCell(x: { active?: boolean })}{#if x.active === false}<Badge tone="neutral">Deactivated</Badge>{:else}<Badge tone="success">Active</Badge>{/if}{/snippet}
{#snippet trucksCell(p: Provider)}<button class="btn btn-ghost btn-sm" onclick={() => showTrucks(p)} aria-label="Trucks of {p.name}">{trucksOf(p.id)}</button>{/snippet}
{#snippet driverCell(t: Truck)}{@const d = driverOf(t)}{#if d}{d.name}{:else}<span class="tbc">To confirm</span>{/if}{/snippet}
{#snippet capCell(t: Truck)}<span class="cap">{#if t.note}<span class="q" role="img" aria-label={t.note} title={t.note}><CircleHelp size={14} aria-hidden="true" /></span>{/if}{fmtNum(t.capacityCases)}</span>{/snippet}
{#snippet provActs(p: Provider)}<div class="acts"><button class="btn btn-ghost btn-sm" onclick={() => openTruck(null, p.id)} disabled={p.active === false}><Plus size={14} />Truck</button><button class="btn btn-ghost btn-sm" onclick={() => openProvider(p)} aria-label="Edit {p.name}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggleProvider(p)} aria-label="{p.active === false ? 'Reactivate' : 'Deactivate'} {p.name}">{p.active === false ? 'Reactivate' : 'Deactivate'}</button>{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={p.id}" aria-label="History of {p.name}"><History size={14} /></a>{/if}</div>{/snippet}
{#snippet truckActs(t: Truck)}<div class="acts"><button class="btn btn-ghost btn-sm" onclick={() => openTruck(t)} aria-label="Edit {t.reg}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggleTruck(t)} aria-label="{t.active === false ? 'Reactivate' : 'Deactivate'} {t.reg}">{t.active === false ? 'Reactivate' : 'Deactivate'}</button>{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={t.id}" aria-label="History of {t.reg}"><History size={14} /></a>{/if}</div>{/snippet}

<dialog class="sheet" bind:this={pDlg} aria-labelledby="pr-title">
  <form class="body stack" onsubmit={saveProvider} novalidate>
    <div><h3 id="pr-title">{pId ? 'Edit provider' : 'Add provider'}</h3></div>
    <div class="form-grid">
      <label class="field"><span>Name</span><input class="input" bind:value={pf.name} required maxlength="120" placeholder="e.g. Umoja Truckers Sacco" /></label>
      <label class="field"><span>Kind</span><select class="select" bind:value={pf.kind} onchange={() => { if (pf.kind === 'market') pf.regular = false; }}>{#each PROVIDER_KINDS as k}<option value={k.kind}>{k.label}</option>{/each}</select></label>
      <label class="field"><span>Contact person</span><input class="input" bind:value={pf.contactName} /></label>
      <label class="field"><span>Phone</span><input class="input" type="tel" bind:value={pf.phone} placeholder="+254 7xx xxx xxx" /></label>
      <label class="field"><span>Email</span><input class="input" type="email" bind:value={pf.email} /></label>
      <label class="field chkfield"><span>Arrangement</span><label class="small chk"><input type="checkbox" bind:checked={pf.regular} />Regular transporter</label></label>
    </div>
    <label class="field"><span>Notes</span><textarea class="input" rows="3" bind:value={pf.notes} maxlength="2000" placeholder="Rates agreed, payment terms, who allocates the trucks …"></textarea></label>
    {#if pId}<label class="small chk"><input type="checkbox" bind:checked={pf.active} />Active</label>{/if}
    {#if pErr.length}<ul class="errs" role="alert">{#each pErr as x}<li>{x}</li>{/each}</ul>{/if}
    <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => pDlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{pId ? 'Save changes' : 'Add provider'}</button></div>
  </form>
</dialog>

<dialog class="sheet" bind:this={tDlg} aria-labelledby="tr-title">
  <form class="body stack" onsubmit={saveTruck} novalidate>
    <div><h3 id="tr-title">{tId ? `Edit ${tf.reg}` : 'Add truck'}</h3></div>
    <div class="form-grid">
      <label class="field"><span>Provider</span><select class="select" bind:value={tf.providerId}>{#each r.providers.filter((p) => p.active !== false || p.id === tf.providerId) as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
      <label class="field"><span>Capacity (cases)</span><input class="input num" type="number" min="1" max="10000" step="1" bind:value={tf.capacityCases} /></label>
      <label class="field"><span>Truck (prime) registration</span><input class="input" bind:value={tf.reg} required placeholder="KDC 123X" /></label>
      <label class="field"><span>Trailer</span><input class="input" bind:value={tf.trailer} placeholder="ZF 0000" /></label>
      <label class="field"><span>Default driver</span><select class="select" bind:value={tf.defaultDriverId}>
        <option value={null}>None yet</option>
        {#if providerDrivers.length}<optgroup label="This provider">{#each providerDrivers as d}<option value={d.id}>{d.name} · {d.phone}</option>{/each}</optgroup>{/if}
        <optgroup label="Other drivers">{#each otherDrivers as d}<option value={d.id}>{d.name} · {d.phone}</option>{/each}</optgroup>
      </select></label>
      {#if canLimits}
        <label class="field"><span>Minimum cases (optional)</span><input class="input num" type="number" min="0" step="1" bind:value={tf.minCases} placeholder="Default" /></label>
        <label class="field"><span>Maximum cases (optional)</span><input class="input num" type="number" min="0" step="1" bind:value={tf.maxCases} placeholder="Default" /></label>
      {/if}
      <label class="field"><span>Note (optional)</span><input class="input" value={tf.note ?? ''} oninput={(e) => (tf.note = (e.currentTarget as HTMLInputElement).value || null)} placeholder="e.g. capacity to confirm" /></label>
    </div>
    <div class="stack-xs">
      <span class="label">Papers (optional)</span>
      <FileDrop multiple label="Attach truck papers" hint="Insurance, inspection, transit licence. Photos or PDF" names={(tf.documents ?? []).map((d) => d.name)} busy={upBusy} onchange={addDocs} onremove={(i) => (tf.documents = tf.documents!.filter((_, k) => k !== i))} />
    </div>
    {#if tId}<label class="small chk"><input type="checkbox" bind:checked={tf.active} />Active</label>{/if}
    {#if tErr.length}<ul class="errs" role="alert">{#each tErr as x}<li>{x}</li>{/each}</ul>{/if}
    <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => tDlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy || upBusy}>{tId ? 'Save changes' : 'Add truck'}</button></div>
  </form>
</dialog>

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3); }
  .chk { display: inline-flex; align-items: center; gap: var(--space-2); }
  .chkfield .chk { min-height: 40px; }
  .cap { display: inline-flex; align-items: center; gap: 6px; } .q { display: inline-flex; color: var(--warning); }
  .acts { display: flex; gap: 2px; justify-content: flex-end; flex-wrap: nowrap; }
  .tbc { color: var(--warning); }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); background: var(--danger-subtle); color: var(--danger); border-radius: var(--radius-md); font-weight: 600; }
  /* MD-9: the buttons stay in view while the form scrolls */
  .foot { position: sticky; bottom: calc(-1 * var(--fp, var(--space-6))); z-index: 1100; justify-content: flex-end; margin: 0 calc(-1 * var(--fp, var(--space-6))) calc(-1 * var(--fp, var(--space-6))); padding: var(--space-3) var(--fp, var(--space-6)) var(--fp, var(--space-6)); background: var(--surface-raised); border-top: 1px solid var(--border); }
  .stack-xs { display: flex; flex-direction: column; gap: 4px; }
</style>
