<script lang="ts">
  import { fullAccess } from '@btw/api/rules';
  import { DataTable, type Column } from '../components/page';
  // Users & devices: the people on the field app (giver / driver / receiver) and office staff; scopes (UA-02, §17.7);
  // PIN reset and remote sign-out of lost phones (MA-08).
  import { lookup, ref, type User } from '@btw/api';
  import Tabs from '../components/page/Tabs.svelte';
  const GROUP_LABEL = { all: 'Active', field: 'Field', office: 'Office', inactive: 'Deactivated' } as const;
  import { Badge, ago, say } from '@btw/ui';
  import { users, FIELD_ROLES, OFFICE_ROLES, isNotAvailable, type AdminUser, type Device, type UserInput } from '../lib/admin';
  import { watch, attempt } from '../lib/load.svelte';
  import { describe } from '../lib/errors';
  import ErrorState from '../components/ErrorState.svelte';
  import UserPlus from '@lucide/svelte/icons/user-plus';
  import Smartphone from '@lucide/svelte/icons/smartphone';
  let { user }: { user: User } = $props();

  const r = ref();
  let list = $state<AdminUser[] | null>(null);
  const w = watch(async () => { list = await users.list(); });
  let tab = $state<'all' | 'field' | 'office' | 'inactive'>('all');
  let q = $state('');
  const FIELDISH = ['loader', 'driver', 'receiver', 'reexport'];
  const isFieldUser = (u: AdminUser) => u.roles.some((x) => FIELDISH.includes(x));
  const isField = isFieldUser;
  const code = (id: string) => r.entities.find((e) => e.id === id)?.shortName ?? r.suppliers.find((s) => s.id === id)?.code ?? id;
  const pairKey = (e: string, s: string) => `${e}|${s}`;
  // V3-8 batch 2: the group tabs choose the rows; search and the Field sign-in filter sit in the table
  const rows = $derived((list ?? []).filter((u) => (tab === 'all' ? u.active : tab === 'field' ? u.active && isField(u) : tab === 'office' ? u.active && !isField(u) : !u.active)));
  const count = (t: typeof tab) => (list ?? []).filter((u) => (t === 'all' ? u.active : t === 'field' ? u.active && isField(u) : t === 'office' ? u.active && !isField(u) : !u.active)).length;
  const roleLabel = (x: string) => [...FIELD_ROLES, ...OFFICE_ROLES].find((y) => y.role === x)?.label.replace(' (giver)', '') ?? x;
  const signIn = (u: AdminUser) => (isFieldUser(u) ? (u.hasPin ? 'PIN set' : 'No PIN yet') : 'Web only');
  let filters = $state({});
  const columns: Column<AdminUser>[] = [
    { key: 'name', label: 'Name', sticky: true, mobile: 'title', value: (u) => u.name, cell: nameCell },
    { key: 'phone', label: 'Phone', value: (u) => u.phone, class: 'mono small nowrap' },
    { key: 'roles', label: 'Roles', value: (u) => u.roles.map(roleLabel).join(', '), cell: rolesCell, sortable: false },
    { key: 'scope', label: 'Scope', value: (u) => scopeText(u), class: 'small', hideBelow: 1100 },
    { key: 'signin', label: 'Field sign-in', value: signIn, cell: signInCell, class: 'small', filter: 'select' },
    { key: 'last', label: 'Last sign-in', sortValue: (u) => u.lastLoginAt ?? '', value: (u) => (u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'), csv: (u) => u.lastLoginAt ?? '', cell: lastCell, class: 'small nowrap', hideBelow: 900 },
    { key: 'status', label: 'Status', value: (u) => (u.active ? 'Active' : 'Deactivated'), cell: statusCell, mobile: 'aside' },
  ];
  function scopeText(u: AdminUser) {
    const parts = [
      ...u.loadingPointIds.map((id) => r.suppliers.find((s) => s.id === id)?.code),
      ...u.warehouseIds.map((id) => lookup.warehouse(id)?.name),
      ...(u.entityIds.length === r.entities.length ? ['All companies'] : u.entityIds.map((id) => r.entities.find((e) => e.id === id)?.code)),
      ...(u.pairs ?? []).map((p) => `${code(p.entityId)}–${code(p.supplierId)}`),
      ...((u.routeIds ?? []).length ? [`${u.routeIds!.length} route${u.routeIds!.length > 1 ? 's' : ''}`] : []),
    ].filter(Boolean);
    return parts.join(' · ') || '-';
  }

  // ---- editor ----
  let dlg = $state<HTMLDialogElement>();
  let editing = $state<AdminUser | null>(null);
  let form = $state<UserInput>({ name: '', phone: '', roles: [], entityIds: [], loadingPointIds: [], warehouseIds: [], pairs: [], routeIds: [] });
  // V3-93: a loader who is not a warehouse manager picks warehouses under Loading points (stored in warehouseIds, as V3-85)
  const loaderOnly = $derived(form.roles.includes('loader') && !form.roles.some((x) => x === 'receiver' || x === 'reexport'));
  let formError = $state('');
  let busy = $state(false);
  let pinShown = $state('');
  let devs = $state<Device[] | null>(null);
  async function loadDevices(id: string) { devs = null; try { devs = await users.devices(id); } catch { devs = []; } }
  function open(u: AdminUser | null) {
    editing = u; formError = ''; pinShown = ''; devs = null;
    if (u) loadDevices(u.id);
    form = u ? { id: u.id, name: u.name, phone: u.phone, roles: [...u.roles], entityIds: [...u.entityIds], loadingPointIds: [...u.loadingPointIds], warehouseIds: [...u.warehouseIds], pairs: [...(u.pairs ?? [])], routeIds: [...(u.routeIds ?? [])] }
      : { name: '', phone: '+254', roles: ['driver'], entityIds: [], loadingPointIds: [], warehouseIds: [], pairs: [], routeIds: [] };
    dlg?.showModal();
  }
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const hasPair = (e: string, s: string) => form.pairs.some((p) => pairKey(p.entityId, p.supplierId) === pairKey(e, s));
  const togglePair = (e: string, s: string) => (form.pairs = hasPair(e, s) ? form.pairs.filter((p) => pairKey(p.entityId, p.supplierId) !== pairKey(e, s)) : [...form.pairs, { entityId: e, supplierId: s }]);
  async function save(e: Event) {
    e.preventDefault(); busy = true;
    formError = await attempt(async () => { await users.save($state.snapshot(form) as UserInput); });
    busy = false;
    if (!formError) { dlg?.close(); say(editing ? 'User updated' : 'User created. Open them and set a PIN so they can sign in on a phone.'); w.retry(); }
  }
  async function resetPin() {
    if (!editing) return;
    busy = true;
    try { const pin = await users.resetPin(editing.id); pinShown = `New PIN for ${editing.name}: ${pin}. Give it to them in person or by phone; their old PIN no longer works.`; }
    catch (err) { formError = describe(err).message; }
    busy = false;
  }
  async function setActive(active: boolean) {
    if (!editing) return;
    const msg = await attempt(() => users.setActive(editing!.id, active));
    if (msg) { formError = msg; return; }
    dlg?.close(); say(active ? 'User reactivated' : 'User deactivated and signed out of all devices'); w.retry();
  }
  async function revoke(deviceId: string) {
    if (!editing) return;
    const msg = await attempt(() => users.revokeDevice(deviceId));
    if (msg) { formError = msg; return; }
    say('Device signed out. Its offline data is wiped on next contact.'); loadDevices(editing.id);
  }
  const fieldPicked = $derived(form.roles.some((x) => FIELDISH.includes(x)));
</script>

<div class="page-head">
  <div><h1>Users & access</h1></div>
  <button class="btn btn-primary" onclick={() => open(null)}><UserPlus size={16} />New user</button>
</div>

<Tabs label="User groups" tabs={(['all', 'field', 'office', 'inactive'] as const).map((k) => ({ key: k, label: GROUP_LABEL[k], n: count(k) }))} value={tab} onselect={(k) => (tab = k)} />

{#if w.error && !w.loaded}
  {#if isNotAvailable(w.error)}<div class="card empty"><h3>User management isn’t on this server yet</h3><p class="small">The API doesn’t expose /users. Ask the API team to deploy it.</p></div>
  {:else}<ErrorState error={w.error} onretry={w.retry} />{/if}
{:else}
  <ErrorState error={w.error} onretry={w.retry} compact />
  <DataTable id="users" label="Users" noun="users" rows={list ? rows : null} {columns} rowKey={(u) => u.id} onrowclick={open} initialSort={{ key: 'name', dir: 'asc' }} filename="users"
    searchable searchPlaceholder="Name, phone, role or scope…" bind:search={q} bind:filters emptyTitle="No users match" />
{/if}

{#snippet nameCell(u: AdminUser)}<strong>{u.name}</strong>{#if u.id === user.id}<span class="caption"> · you</span>{/if}{/snippet}
{#snippet rolesCell(u: AdminUser)}<div class="row" style="gap:4px">{#each u.roles as role}<Badge tone={FIELDISH.includes(role) ? 'accent' : 'neutral'}>{roleLabel(role)}</Badge>{/each}</div>{/snippet}
{#snippet signInCell(u: AdminUser)}{#if isFieldUser(u)}{#if u.hasPin}<span class="row" style="gap:4px"><Smartphone size={14} />PIN set</span>{:else}<Badge tone="warning">No PIN yet</Badge>{/if}{:else}<span class="subtle">Web only</span>{/if}{/snippet}
{#snippet lastCell(u: AdminUser)}{#if u.lastLoginAt}<span title={new Date(u.lastLoginAt).toLocaleString('en-GB')}>{ago(u.lastLoginAt)}</span>{:else}<span class="subtle">Never</span>{/if}{/snippet}
{#snippet statusCell(u: AdminUser)}{#if u.active}<Badge tone="success">Active</Badge>{:else}<Badge tone="neutral">Deactivated</Badge>{/if}{/snippet}

<dialog class="sheet wide" bind:this={dlg} aria-label={editing ? 'Edit user' : 'New user'}>
  <form class="body stack" onsubmit={save}>
    <div class="row between"><h3>{editing ? editing.name : 'New user'}</h3>{#if editing && !editing.active}<Badge tone="danger">Deactivated</Badge>{/if}</div>
    <div class="form-grid">
      <label class="field"><span>Full name</span><input class="input" id="u-name" bind:value={form.name} required /></label>
      <label class="field"><span>Phone (sign-in with a PIN)</span><input class="input mono" id="u-phone" bind:value={form.phone} inputmode="tel" placeholder="+254712345678" disabled={!!editing} /></label>
    </div>

    <fieldset><legend class="label">Field role</legend>
      <div class="chips">{#each FIELD_ROLES as fr}<label class="chip" title={fr.hint}><input type="checkbox" checked={form.roles.includes(fr.role)} onchange={() => (form.roles = toggle(form.roles, fr.role) as typeof form.roles)} />{fr.label}</label>{/each}</div>
    </fieldset>
    <fieldset><legend class="label">Office roles (web app)</legend>
      <div class="chips">{#each OFFICE_ROLES as orole}<label class="chip" title={orole.hint}><input type="checkbox" checked={form.roles.includes(orole.role)} onchange={() => (form.roles = toggle(form.roles, orole.role) as typeof form.roles)} />{orole.label}</label>{/each}</div>
    </fieldset>

    <div class="scopes">
      <fieldset><legend class="label">Companies</legend>{#each r.entities as e}<label class="check"><input type="checkbox" checked={form.entityIds.includes(e.id)} onchange={() => (form.entityIds = toggle(form.entityIds, e.id))} />{e.shortName || e.code}<span class="caption">{e.name}</span></label>{/each}</fieldset>
      <!-- V3-93: a loader's loading points are supplier points and warehouses (goods transfers leaving them); a warehouse manager loads at their warehouses without one -->
      <fieldset><legend class="label">Loading points {#if form.roles.includes('loader')}<span class="accent-text">· required</span>{/if}</legend>{#each r.suppliers as s}<label class="check"><input type="checkbox" checked={form.loadingPointIds.includes(s.id)} onchange={() => (form.loadingPointIds = toggle(form.loadingPointIds, s.id))} />{s.code}<span class="caption">{s.city}</span></label>{/each}
        {#if loaderOnly}<span class="label sub">Warehouses</span>{#each r.warehouses as wh}<label class="check"><input type="checkbox" checked={form.warehouseIds.includes(wh.id)} onchange={() => (form.warehouseIds = toggle(form.warehouseIds, wh.id))} />{lookup.warehouse(wh.id)?.name}</label>{/each}{/if}</fieldset>
      {#if !loaderOnly}<fieldset><legend class="label">Warehouses {#if form.roles.includes('receiver')}<span class="accent-text">· required</span>{/if}</legend>{#each r.warehouses as wh}<label class="check"><input type="checkbox" checked={form.warehouseIds.includes(wh.id)} onchange={() => (form.warehouseIds = toggle(form.warehouseIds, wh.id))} />{lookup.warehouse(wh.id)?.name}</label>{/each}</fieldset>{/if}
    </div>
    <div class="scopes two">
      <fieldset><legend class="label">Buyer–supplier pairs <span class="caption">· none ticked = no pair limit</span></legend>
        <table class="pairs"><thead><tr><th></th>{#each r.suppliers as s}<th class="caption">{s.code}</th>{/each}</tr></thead>
          <tbody>{#each r.entities.filter((e) => form.entityIds.includes(e.id) || fullAccess(form.roles)) as e}<tr><th class="caption">{e.shortName || e.code}</th>{#each r.suppliers as s}<td><input type="checkbox" aria-label="{e.shortName || e.code}–{s.code}" checked={hasPair(e.id, s.id)} onchange={() => togglePair(e.id, s.id)} /></td>{/each}</tr>{:else}<tr><td class="caption" colspan={r.suppliers.length + 1}>Tick a company first.</td></tr>{/each}</tbody>
        </table>
        {#if form.pairs.length}<span class="help">Plans, POs, loadings and shipments limited to {form.pairs.map((p) => `${code(p.entityId)}–${code(p.supplierId)}`).join(', ')}.</span>{/if}
      </fieldset>
      <fieldset><legend class="label">Routes <span class="caption">· optional; none = every route</span></legend>
        <div class="routes">{#each r.routes as rt}<label class="check"><input type="checkbox" checked={form.routeIds.includes(rt.id)} onchange={() => (form.routeIds = toggle(form.routeIds, rt.id))} />{rt.name}</label>{/each}</div>
      </fieldset>
    </div>

    {#if editing}
      <section class="stack-sm">
        <div class="label">Devices</div>
        {#if devs === null}<div class="skeleton"></div>{/if}
        {#each devs ?? [] as d (d.id)}
          <div class="device row between">
            <span class="row"><Smartphone size={16} /><span><strong class="cap">{d.platform}</strong><span class="caption"> · app {d.appVersion ?? '-'} · seen {ago(d.lastSeenAt)}{d.hasPush ? ' · push on' : ''}</span></span></span>
            {#if d.revokedAt}<Badge tone="neutral">Signed out {ago(d.revokedAt)}</Badge>{:else}<button type="button" class="btn btn-secondary btn-sm" onclick={() => revoke(d.id)}>Sign out remotely</button>{/if}
          </div>
        {:else}{#if devs}<p class="small muted">No phone registered yet.</p>{/if}{/each}
      </section>
      {#if pinShown}<p class="notice small" role="status">{pinShown}</p>{/if}
    {/if}

    {#if formError}<p class="error" role="alert">{formError}</p>{/if}
    <div class="row between">
      <div class="row">
        {#if editing}
          <button type="button" class="btn btn-secondary" disabled={busy || !editing.active} onclick={resetPin}>Set new PIN</button>
          {#if editing.active}<button type="button" class="btn btn-ghost danger" disabled={busy || editing.id === user.id} onclick={() => setActive(false)}>Deactivate</button>
          {:else}<button type="button" class="btn btn-ghost" onclick={() => setActive(true)}>Reactivate</button>{/if}
        {/if}
      </div>
      <div class="row"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{editing ? 'Save changes' : 'Create user'}</button></div>
    </div>
  </form>
</dialog>

<style>
  :global(dialog.sheet.wide) { width: min(760px, calc(100vw - 32px)); }
  fieldset { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .label.sub { margin-top: var(--space-2); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  .chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); padding: 6px 10px; cursor: pointer; font-weight: 500; }
  .chip:has(input:checked) { border-color: var(--primary); background: var(--primary-subtle); }
  .scopes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }
  @media (max-width: 640px) { .scopes { grid-template-columns: 1fr; } }
  .check { display: flex; align-items: baseline; gap: 6px; }
  .scopes.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  @media (max-width: 640px) { .scopes.two { grid-template-columns: 1fr; } }
  .pairs { border-collapse: collapse; }
  .pairs th, .pairs td { padding: 2px 8px; text-align: center; }
  .pairs tbody th { text-align: left; }
  .routes { max-height: 180px; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .check .caption { margin-left: 2px; }
  .device { border: 1px solid var(--border); border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); }
  .notice { background: var(--info-subtle); color: var(--info); padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); margin: 0; }
  .danger { color: var(--danger); }
  .cap { text-transform: capitalize; }
</style>
