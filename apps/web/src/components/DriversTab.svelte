<script lang="ts">
  import { ask } from '../lib/ask.svelte';
  // Drivers (docs/10): name, phone (unique — it is how they sign in and get SMS), licence, provider, app or SMS.
  // A new driver with the app gets a field-app login with a PIN, shown once to pass on (like a PIN reset).
  import { lookup, masterdata, onChange, ref, type Driver, type DriverInput, type SavedDriver, type User } from '@btw/api';
  import { DRIVER_PAPER_KINDS, mayDriverPapers, paperState, validateDriver } from '@btw/api/rules';
  import type { DriverPaper, DriverPaperKind } from '@btw/api';
  import FileText from '@lucide/svelte/icons/file-text';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { uploadPhoto } from '../lib/upload';
  import { Badge, say } from '@btw/ui';
  import Plus from '@lucide/svelte/icons/plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import History from '@lucide/svelte/icons/history';
  import CircleHelp from '@lucide/svelte/icons/circle-question-mark';
  import { DataTable, type Column } from './page';
  import { can } from '../lib/features';
  import { describe } from '../lib/errors';
  import FileDrop from './FileDrop.svelte';
  let { user }: { user: User } = $props();

  let v = $state(0);
  $effect(() => onChange(() => v++));
  const r = $derived.by(() => { void v; return ref(); });
  const canEdit = $derived(can(user, 'master-data.transport'));
  const audit = $derived(can(user, 'audit')); // MD-9: History, like the other tabs
  let q = $state('');
  // FX-18: status is a column like the other tabs; a phone number to confirm is a filter, not a line of text per row
  // MD-9: a new list on every change, so the table sorts and shows an edited driver at once
  const rows = $derived([...r.drivers]);
  const toConfirm = $derived(r.drivers.filter((d) => d.active !== false && d.phoneNote).length);
  let df = $state<Record<string, any>>({});
  const trucksOf = (id: string) => r.trucks.filter((t) => t.defaultDriverId === id).map((t) => t.reg);

  let dlg = $state<HTMLDialogElement>(); let pinDlg = $state<HTMLDialogElement>();
  let id = $state<string | null>(null);
  let f = $state<DriverInput & { appLogin: boolean }>({ providerId: '', name: '', phone: '', licence: '', hasApp: false, active: true, appLogin: true });
  let errs = $state<string[]>([]);
  let busy = $state(false);
  let created = $state<SavedDriver | null>(null);
  function open(d: Driver | null) {
    id = d?.id ?? null; errs = [];
    f = d ? { providerId: d.providerId, name: d.name, phone: d.phone, licence: d.licence, hasApp: d.hasApp, active: d.active !== false, appLogin: false }
      : { providerId: r.providers.find((p) => p.active !== false)?.id || '', name: '', phone: '', licence: '', hasApp: true, active: true, appLogin: true };
    dlg?.showModal();
  }
  const hasLogin = (phone: string) => r.users.some((u) => u.phone.replace(/\s/g, '') === phone.replace(/\s/g, '') && u.roles.includes('driver'));
  async function save(e: Event) {
    e.preventDefault();
    const input = $state.snapshot(f);
    errs = validateDriver(input, { providers: r.providers, drivers: r.drivers }, id);
    if (errs.length) return;
    busy = true;
    try {
      const x = await masterdata.saveDriver(id, { ...input, appLogin: input.hasApp && input.appLogin });
      dlg?.close();
      if (x.login?.pin) { created = x; pinDlg?.showModal(); } else say(id ? `${x.name} saved` : `${x.name} added${x.login ? ', linked to the existing field-app login' : ''}`);
    } catch (err) { errs = [describe(err).message]; } finally { busy = false; }
  }
  // V3-24: papers (ID, licence …): who edits drivers and the warehouse managers
  const seesPapers = $derived(mayDriverPapers(user.roles));
  let papers = $state<DriverPaper[]>([]);
  const loadPapers = () => { if (seesPapers) masterdata.driverPapers.list().then((x) => (papers = x), () => {}); };
  $effect(() => { void v; loadPapers(); });
  const today = new Date().toISOString().slice(0, 10);
  const of = (id: string) => papers.filter((p) => p.driverId === id);
  const worst = (id: string) => { const s = of(id).map((p) => paperState(p.expires, today)); return s.includes('expired') ? 'expired' : s.includes('soon') ? 'soon' : 'ok'; };
  const papersText = (d: Driver) => (!of(d.id).length ? 'None' : worst(d.id) === 'expired' ? 'Expired' : worst(d.id) === 'soon' ? 'Expires soon' : `${of(d.id).length}`);
  const late = $derived(r.drivers.filter((d) => d.active !== false && worst(d.id) !== 'ok').length);
  let ppDlg = $state<HTMLDialogElement>();
  let who = $state<Driver | null>(null);
  let pf = $state<{ kind: DriverPaperKind; number: string; expires: string }>({ kind: 'Licence', number: '', expires: '' });
  let file = $state<File | null>(null), ppErr = $state(''), ppBusy = $state(false);
  function openPapers(d: Driver) { who = d; pf = { kind: 'Licence', number: '', expires: '' }; file = null; ppErr = ''; ppDlg?.showModal(); }
  async function addPaper(e: Event) {
    e.preventDefault(); if (!who) return;
    if (!file) { ppErr = 'Choose the file (a photo or a PDF).'; return; }
    ppBusy = true; ppErr = '';
    try {
      const up = await uploadPhoto(file);
      await masterdata.driverPapers.add(who.id, { kind: pf.kind, number: pf.number.trim() || undefined, expires: pf.expires || undefined, fileId: up.id, fileName: file.name });
      say(`${pf.kind} of ${who.name} added`); file = null; pf = { kind: 'ID', number: '', expires: '' }; loadPapers();
    } catch (x) { ppErr = describe(x).message; } finally { ppBusy = false; }
  }
  async function openFile(p: DriverPaper) { try { const { url } = await masterdata.driverPapers.link(p.id); if (url) window.open(url, '_blank', 'noopener'); } catch (x) { ppErr = describe(x).message; } }
  async function removePaper(p: DriverPaper) { if (!(await ask({ title: `Remove the ${p.kind.toLowerCase()}`, message: p.fileName, ok: 'Remove', danger: true }))) return; try { await masterdata.driverPapers.remove(p.id); loadPapers(); } catch (x) { ppErr = describe(x).message; } }
  const columns = $derived<Column<Driver>[]>([
    { key: 'name', label: 'Name', sticky: true, mobile: 'title', value: (d) => d.name, cell: nameCell },
    { key: 'phone', label: 'Phone', value: (d) => d.localPhone ?? d.phone, cell: phoneCell, class: 'small nowrap', filter: 'select', filterValue: (d) => (d.phoneNote && d.active !== false ? 'To confirm' : 'Confirmed') },
    { key: 'licence', label: 'Licence', value: (d) => d.licence || '-', class: 'mono small nowrap', hideBelow: 900 },
    { key: 'provider', label: 'Provider', value: (d) => lookup.provider(d.providerId)?.name ?? '-', filter: 'select' },
    { key: 'trucks', label: 'Trucks', value: (d) => trucksOf(d.id).join(', ') || '-', class: 'small', hideBelow: 1000 },
    { key: 'channel', label: 'Tracking', value: (d) => (d.hasApp ? 'Driver app' : 'SMS or office'), cell: channelCell, filter: 'select' },
    ...(seesPapers ? [{ key: 'papers', label: 'Papers', value: papersText, cell: papersCell, filter: 'select' as const }] : []),
    { key: 'status', label: 'Status', value: (d) => (d.active === false ? 'Deactivated' : 'Active'), cell: statusCell, filter: 'select', mobile: 'aside' },
    ...(canEdit ? [{ key: 'acts', label: '', sortable: false, csv: false as const, cell: actsCell, mobile: 'actions' as const }] : []),
  ]);
  const toConfirmText = (n: string) => `To confirm: ${n.replace(/\s*—\s*to confirm$/i, '')}`;
  async function toggle(d: Driver) {
    const off = d.active !== false;
    if (off && !(await ask({ title: `Deactivate ${d.name}`, message: 'No longer offered for trucks. Their trips are kept.', ok: 'Deactivate', danger: true }))) return;
    try { await masterdata.saveDriver(d.id, { active: !off }); say(`${d.name} ${off ? 'deactivated' : 'reactivated'}`); } catch (err) { say(describe(err).message); }
  }
</script>

<div class="toolbar">
  {#if toConfirm}<button type="button" class="note" aria-pressed={df.phone?.[0] === 'To confirm'} onclick={() => (df = df.phone?.length ? {} : { phone: ['To confirm'] })}><CircleHelp size={16} aria-hidden="true" />{toConfirm} phone {toConfirm === 1 ? 'number' : 'numbers'} to confirm</button>{/if}
  {#if late}<Badge tone="warning">{late} with papers expired or ending within 30 days</Badge>{/if}
  <span class="grow"></span>
  {#if canEdit}<button class="btn btn-primary" onclick={() => open(null)}><Plus size={16} />Add driver</button>{/if}
</div>

<DataTable id="md-drivers" label="Drivers" noun="drivers" {rows} {columns} rowKey={(d) => d.id} rowClass={(d) => (d.active === false ? 'off' : '')} initialSort={{ key: 'name', dir: 'asc' }} filename="drivers"
  searchable searchPlaceholder="Name, phone, licence or truck…" bind:search={q} bind:filters={df} emptyTitle="No driver matches" />

{#snippet nameCell(d: Driver)}<strong>{d.name}</strong>{/snippet}
{#snippet statusCell(d: Driver)}{#if d.active === false}<Badge tone="neutral">Deactivated</Badge>{:else}<Badge tone="success">Active</Badge>{/if}{/snippet}
{#snippet phoneCell(d: Driver)}<span class="ph">{d.localPhone ?? d.phone}{#if d.phoneNote}<span class="q" role="img" aria-label={toConfirmText(d.phoneNote)} title={toConfirmText(d.phoneNote)}><CircleHelp size={14} aria-hidden="true" /></span>{/if}</span>{/snippet}
{#snippet channelCell(d: Driver)}{#if d.hasApp && !hasLogin(d.phone)}<Badge tone="warning">App, no login yet</Badge>{:else if d.hasApp}<Badge tone="info">Driver app</Badge>{:else}<Badge tone="neutral">SMS or office</Badge>{/if}{/snippet}
{#snippet papersCell(d: Driver)}<button class="btn btn-ghost btn-sm" onclick={(e) => { e.stopPropagation(); openPapers(d); }} aria-label="Papers of {d.name}"><FileText size={14} />{#if !of(d.id).length}Add{:else if worst(d.id) === 'expired'}<Badge tone="danger">Expired</Badge>{:else if worst(d.id) === 'soon'}<Badge tone="warning">Expires soon</Badge>{:else}{of(d.id).length}{/if}</button>{/snippet}
{#snippet actsCell(d: Driver)}<div class="acts"><button class="btn btn-ghost btn-sm" onclick={() => open(d)} aria-label="Edit {d.name}"><Pencil size={14} /></button><button class="btn btn-ghost btn-sm" onclick={() => toggle(d)} aria-label="{d.active === false ? 'Reactivate' : 'Deactivate'} {d.name}">{d.active === false ? 'Reactivate' : 'Deactivate'}</button>{#if audit}<a class="btn btn-ghost btn-sm" href="#/audit?q={d.id}" aria-label="History of {d.name}"><History size={14} /></a>{/if}</div>{/snippet}

<dialog class="sheet" bind:this={dlg} aria-labelledby="dr-title">
  <form class="body stack" onsubmit={save} novalidate>
    <div><h3 id="dr-title">{id ? `Edit ${f.name}` : 'Add driver'}</h3></div>
    <div class="form-grid">
      <label class="field"><span>Provider</span><select class="select" bind:value={f.providerId}>{#each r.providers.filter((p) => p.active !== false || p.id === f.providerId) as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
      <label class="field"><span>Name</span><input class="input" bind:value={f.name} required /></label>
      <label class="field"><span>Phone</span><input class="input" type="tel" bind:value={f.phone} required placeholder="+254 7xx xxx xxx" /><span class="help">Local numbers (07…) are read as Kenyan (+254).</span></label>
      <label class="field"><span>Driving licence</span><input class="input" bind:value={f.licence} placeholder="DL-KE-…" /></label>
    </div>
    <label class="small chk"><input type="checkbox" bind:checked={f.hasApp} />Uses the driver app</label>
    {#if f.hasApp && !hasLogin(f.phone)}<label class="small chk indent"><input type="checkbox" bind:checked={f.appLogin} />Create the app login now</label>{/if}
    {#if id}<label class="small chk"><input type="checkbox" bind:checked={f.active} />Active</label>{/if}
    {#if errs.length}<ul class="errs" role="alert">{#each errs as x}<li>{x}</li>{/each}</ul>{/if}
    <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{id ? 'Save changes' : 'Add driver'}</button></div>
  </form>
</dialog>

<dialog class="sheet" bind:this={ppDlg} style="width:min(620px,calc(100vw - 32px))" aria-labelledby="pp-title">
  {#if who}
  <form class="body stack" onsubmit={addPaper}>
    <div><h3 id="pp-title">Papers of {who.name}</h3></div>
    <ul class="pp">
      {#each of(who.id) as p (p.id)}{@const st = paperState(p.expires, today)}
        <li><span class="grow"><strong>{p.kind}</strong>{p.number ? ` · ${p.number}` : ''}<span class="caption block">{p.fileName}{p.expires ? ` · valid to ${p.expires}` : ''}</span></span>
          {#if st === 'expired'}<Badge tone="danger">Expired</Badge>{:else if st === 'soon'}<Badge tone="warning">Expires soon</Badge>{/if}
          <button type="button" class="btn btn-secondary btn-sm" onclick={() => openFile(p)}>Open</button>
          <button type="button" class="btn btn-ghost btn-sm" aria-label="Remove {p.kind}" onclick={() => removePaper(p)}><Trash size={14} /></button></li>
      {:else}<li class="caption">No papers yet</li>{/each}
    </ul>
    <div class="form-grid">
      <label class="field"><span>Paper</span><select class="select" bind:value={pf.kind}>{#each DRIVER_PAPER_KINDS as k}<option>{k}</option>{/each}</select></label>
      <label class="field"><span>Number</span><input class="input" bind:value={pf.number} maxlength="60" autocomplete="off" /></label>
      <label class="field"><span>Valid to</span><input class="input" type="date" bind:value={pf.expires} /></label>
      <div class="field"><span class="label">File</span><FileDrop compact label="File" accept="image/jpeg,image/png,image/webp,application/pdf" names={file ? [file.name] : []} busy={ppBusy} onchange={(e) => (file = (e.currentTarget as HTMLInputElement).files?.[0] ?? null)} onremove={() => (file = null)} /></div>
    </div>
    {#if ppErr}<div class="error" role="alert">{ppErr}</div>{/if}
    <div class="row foot"><button type="button" class="btn btn-ghost" onclick={() => ppDlg?.close()}>Close</button><button class="btn btn-primary" disabled={ppBusy}>{ppBusy ? 'Saving…' : 'Add paper'}</button></div>
  </form>
  {/if}
</dialog>

<dialog class="sheet" bind:this={pinDlg} aria-labelledby="pin-title">
  {#if created?.login}
    <div class="body stack">
      <h3 id="pin-title">Field-app login created</h3>
      <p>{created.name} signs in to the BTW field app with</p>
      <div class="pin"><div><span class="caption">Phone</span><strong class="mono">{created.phone}</strong></div><div><span class="caption">PIN</span><strong class="mono">{created.login.pin}</strong></div></div>
      <p class="caption">Pass the PIN on now, it is not shown again.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" onclick={() => pinDlg?.close()}>Done</button></div>
    </div>
  {/if}
</dialog>

<style>
  .pp { list-style: none; margin: 0; padding: 0; } .pp li { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
  .block { display: block; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); margin-bottom: var(--space-4); }
  .toolbar .grow { flex: 1; }
  .chk { display: inline-flex; align-items: center; gap: var(--space-2); }
  .indent { margin-left: var(--space-5); }
  .ph { display: inline-flex; align-items: center; gap: 6px; } .q { display: inline-flex; color: var(--warning); }
  .note { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-sm); padding: 0 var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface); color: var(--text); font: 600 13px var(--ff-body); cursor: pointer; } .note :global(svg) { color: var(--warning); } .note[aria-pressed='true'] { background: var(--warning-subtle); border-color: var(--warning); }
  .acts { display: flex; flex-wrap: nowrap; gap: 2px; justify-content: flex-end; }
  :global(tr.off) { opacity: 0.6; }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); background: var(--danger-subtle); color: var(--danger); border-radius: var(--radius-md); font-weight: 600; }
  /* MD-9: the buttons stay in view while the form scrolls */
  .foot { position: sticky; bottom: calc(-1 * var(--fp, var(--space-6))); z-index: 1100; justify-content: flex-end; margin: 0 calc(-1 * var(--fp, var(--space-6))) calc(-1 * var(--fp, var(--space-6))); padding: var(--space-3) var(--fp, var(--space-6)) var(--fp, var(--space-6)); background: var(--surface-raised); border-top: 1px solid var(--border); }
  .pin { display: flex; gap: var(--space-6); padding: var(--space-3) var(--space-4); background: var(--surface-sunken); border-radius: var(--radius-md); }
  .pin div { display: flex; flex-direction: column; }
  .pin strong { font-size: 22px; }
</style>
