<script lang="ts">
  // V3-45: the system administrator's Home: the platform, not sales and money. Left (60): who uses it, people and access,
  // activity, data quality. Right (40): what to act on, the services the system runs on, shortcuts. Built in the browser from
  // endpoints the server already has (users, reference data, audit, alerts, data completeness); the figures come from the
  // tested rule `adminToday` (@btw/api/dashboards).
  import { audit, dashboards, ref, users, type AuditPage, type DashFilter, type DashResult, type User, type UserAdmin } from '@btw/api';
  import { adminToday, auditText, type AdminGap, type DashAlert } from '@btw/api/dashboards';
  import { integrations, type IntegrationStatus } from '../../../lib/admin';
  import { watch } from '../../../lib/load.svelte';
  import { canOpen } from '../../../routes';
  import { ROLE_LABEL, ROLE_ORDER } from '../../../lib/roles';
  import { dayTime } from '../fmt.svelte';
  import ErrorState from '../../../components/ErrorState.svelte';
  import { StatusBadge, TrendLine } from '../../../components/dashboard';
  import './home.css';
  import TodayCard from './TodayCard.svelte';
  import StatCard from './StatCard.svelte';
  import DecisionList, { type DecisionItem } from './DecisionList.svelte';
  import UserCheck from '@lucide/svelte/icons/user-check';
  import UserX from '@lucide/svelte/icons/user-x';
  import Bell from '@lucide/svelte/icons/bell';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import History from '@lucide/svelte/icons/history';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import KeyRound from '@lucide/svelte/icons/key-round';
  import UsersIcon from '@lucide/svelte/icons/users';
  import Database from '@lucide/svelte/icons/database';
  import PlugZap from '@lucide/svelte/icons/plug-zap';
  import ScrollText from '@lucide/svelte/icons/scroll-text';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import Building from '@lucide/svelte/icons/building-2';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';

  let { filter, user }: { filter: DashFilter; user: User } = $props();
  type Check = { key: string; label: string; count: number; of: number; href: string; owner: string; detail: string; status: 'good' | 'warn' | 'bad' };
  let res = $state<Record<string, DashResult | undefined>>({});
  let people = $state<UserAdmin[]>([]);
  let page = $state<AuditPage | null>(null);
  let services = $state<IntegrationStatus[] | null>(null);
  let apiMs = $state<number | null>(null);
  const DAY = 86_400_000;
  const since = new Date(Date.now() - 29 * DAY).toISOString().slice(0, 10);
  const w = watch(async () => {
    const t0 = performance.now();
    const [r, list, log] = await Promise.all([
      dashboards.get(['alerts', 'data-completeness'], filter),
      users.list(),
      audit.list({ from: since, pageSize: 6 }).catch(() => null),
    ]);
    apiMs = Math.round(performance.now() - t0);
    res = r.results as Record<string, DashResult | undefined>; people = list; page = log;
    // only servers outside production share this; elsewhere the System card says so
    services = await integrations.status().catch(() => null);
  }, () => JSON.stringify(filter));

  const now = Date.now();
  const a = $derived.by(() => { const b = ref(); return adminToday({ now, users: people, warehouses: b.warehouses, suppliers: b.suppliers, trucks: b.trucks, drivers: b.drivers, products: b.products, priceList: b.priceList, checkpoints: b.checkpoints }); });
  const al = $derived(((res['alerts']?.data as { items?: DashAlert[] } | undefined)?.items) ?? []);
  const high = $derived(al.filter((x) => x.severity === 'critical' || x.severity === 'high'));
  const highNoOwner = $derived(high.filter((x) => !x.owner));
  const dc = $derived(res['data-completeness']?.data as { checks: Check[]; score: number | null; gaps: number } | undefined);
  const worst = $derived([...(dc?.checks ?? [])].sort((x, y) => (y.of ? y.count / y.of : 0) - (x.of ? x.count / x.of : 0))[0]);
  const g = (xs: AdminGap[], k: string) => xs.find((x) => x.key === k) ?? { key: k, label: '', count: 0, of: 0, names: [], href: '#/users' };
  const places = $derived([g(a.coverage, 'warehouses'), g(a.coverage, 'loading-points')]);
  const placeNames = $derived(places.flatMap((x) => x.names));
  const roleGap = $derived(g(a.coverage, 'roles'));
  const masterGaps = $derived(a.master.filter((x) => x.key !== 'drivers'));
  const standIn = $derived(services?.filter((s) => s.mode === 'stand-in') ?? []);
  const today = new Date().toISOString().slice(0, 10);
  const changesToday = $derived(page ? page.byDay.find((x) => x.day === today)?.n ?? 0 : null);
  /** 30 days of actions, the days without any as 0 */
  const spark = $derived(page ? Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * DAY).toISOString().slice(0, 10); return page!.byDay.find((x) => x.day === d)?.n ?? 0; }) : []);

  const count = (n: number | null | undefined) => (n == null ? '-' : Math.round(n).toLocaleString('en-US'));
  const per = (n: number | null | undefined, one: string, many: string) => (n === 1 ? one : many);
  const list = (xs: string[]) => xs.slice(0, 3).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '');
  const sev = (n: number, s: DecisionItem['severity']): DecisionItem['severity'] => (n > 0 ? s : 'low');
  const roleName = (r: string) => ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r;
  const last = (at: string | null) => (at ? `last ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'never');
  const ORDER = ['critical', 'high', 'medium', 'low'];
  const decisions = $derived<DecisionItem[]>([
    { key: 'owner', icon: Bell, label: 'High alerts with no owner', detail: highNoOwner.length ? list(highNoOwner.map((x) => x.title)) : high.length ? 'Every high alert has an owner' : 'No high alert', count: highNoOwner.length, severity: sev(highNoOwner.length, 'critical'), href: '#/notifications' },
    { key: 'secret', icon: KeyRound, label: 'Accounts that cannot sign in', detail: a.users.noSecret ? list(a.users.noSecretPeople.map((p) => p.name)) : 'Everyone has a password or PIN', count: a.users.noSecret, severity: sev(a.users.noSecret, 'high'), href: '#/users' },
    { key: 'places', icon: MapPinOff, label: 'Places with nobody', detail: placeNames.length ? list(placeNames) : 'Every warehouse and loading point has someone', count: placeNames.length, severity: sev(placeNames.length, 'high'), href: '#/users' },
    { key: 'roles', icon: UsersIcon, label: 'Roles with nobody', detail: roleGap.count ? list(roleGap.names.map(roleName)) : 'Every daily role has someone', count: roleGap.count, severity: sev(roleGap.count, 'high'), href: '#/users' },
    { key: 'chase', icon: UserX, label: 'People not signing in', detail: a.users.chase.length ? list(a.users.chase.map((p) => p.name)) : 'Everyone signed in this month', count: a.users.chase.length, severity: sev(a.users.chase.length, 'medium'), href: '#/users' },
    { key: 'suppliers', icon: Building, label: 'Suppliers with no purchase planner', detail: g(a.coverage, 'suppliers').count ? list(g(a.coverage, 'suppliers').names) : 'Every supplier has a planner', count: g(a.coverage, 'suppliers').count, severity: sev(g(a.coverage, 'suppliers').count, 'medium'), href: '#/users' },
    { key: 'records', icon: ListChecks, label: 'Records missing', detail: dc?.gaps && worst ? `Most: ${worst.label.toLowerCase()}` : 'Nothing missing', count: dc?.gaps ?? null, severity: sev(dc?.gaps ?? 0, 'medium'), href: worst && dc?.gaps ? worst.href : '#/notifications' },
    { key: 'master', icon: Database, label: 'Master data to complete', detail: masterGaps.some((x) => x.count) ? masterGaps.filter((x) => x.count).map((x) => `${x.count} ${x.label.toLowerCase()}`).join(', ') : 'Trucks and products complete', count: masterGaps.reduce((s, x) => s + x.count, 0), severity: sev(masterGaps.reduce((s, x) => s + x.count, 0), 'medium'), href: masterGaps.find((x) => x.count)?.href ?? '#/master' },
    ...(services ? [{ key: 'services', icon: PlugZap, label: 'Services on a local stand-in', detail: standIn.length ? list(standIn.map((s) => s.name)) : 'Every service connected', count: standIn.length, severity: sev(standIn.length, 'medium'), href: '#/integrations' } as DecisionItem] : []),
  ].filter((x) => canOpen(x.href.slice(1), user)).sort((x, y) => ORDER.indexOf(x.severity) - ORDER.indexOf(y.severity)));
  const decRows = () => [['Action', 'Count', 'Detail', 'Link'], ...decisions.map((x) => [x.label, x.count ?? '-', x.detail, x.href])];

  const roles = $derived([...a.users.byRole].sort((x, y) => ROLE_ORDER.indexOf(x.role) - ROLE_ORDER.indexOf(y.role)));
  const maxRole = $derived(Math.max(1, ...roles.map((r) => r.n)));
  const status = (x: { count: number; of: number }) => (x.of === 0 || x.count === 0 ? 'good' : x.count / x.of > 0.2 ? 'bad' : 'warn');
  const SHORTCUTS = [
    { href: '#/users', label: 'Users & access', icon: UsersIcon },
    { href: '#/system', label: 'Settings', icon: SlidersHorizontal },
    { href: '#/master', label: 'Master data', icon: Database },
    { href: '#/audit', label: 'Audit log', icon: ScrollText },
    { href: '#/integrations', label: 'Integrations', icon: PlugZap },
  ];
  const shortcuts = $derived(SHORTCUTS.filter((s) => canOpen(s.href.slice(1), user)));
</script>

<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />

{#if !w.loaded}
  <div class="hb-sk">{#each Array(6) as _, i (i)}<div class="card"></div>{/each}</div>
{:else}
  <div class="hb-band" class:hb-busy={w.loading}>
    <div class="hb-side">
      <h3 class="hb-h first">Your platform</h3>
      <div class="hb-stats first">
        <StatCard href="#/users" tone="success" icon={UserCheck} label="Signed in this week" value={count(a.users.recent)} unit={per(a.users.recent, 'person', 'people')} sub={`${count(a.users.active)} active ${per(a.users.active, 'account', 'accounts')}`} />
        <StatCard href="#/users" tone={a.users.chase.length ? 'warning' : 'success'} icon={UserX} label="Not signing in" value={count(a.users.chase.length)} unit={per(a.users.chase.length, 'person', 'people')} sub={a.users.never ? `${count(a.users.never)} never signed in` : 'None over 30 days'} />
        <StatCard href="#/notifications" tone={high.length ? 'danger' : 'success'} icon={Bell} label="Open alerts" value={count(al.length)} sub={high.length ? `${count(high.length)} high priority` : 'None high priority'} />
      </div>
      <div class="hb-stats first">
        <StatCard href={worst?.href ?? '#/notifications'} tone={dc?.score == null || dc.score >= 0.9 ? 'success' : 'warning'} icon={ListChecks} label="Records complete" value={dc?.score == null ? '-' : `${Math.round(dc.score * 100)}%`} sub={dc?.gaps ? `${count(dc.gaps)} ${per(dc.gaps, 'gap', 'gaps')} to close` : 'Nothing missing'} />
        <StatCard href="#/audit" tone="info" icon={History} label="Changes today" value={count(changesToday)} sub={page ? `${count(page.total)} in 30 days` : 'Audit log not available'} />
        <StatCard href="#/users" tone={placeNames.length || roleGap.count ? 'danger' : 'success'} icon={MapPinOff} label="Places with nobody" value={count(placeNames.length)} sub={roleGap.count ? `${roleGap.count} ${per(roleGap.count, 'role', 'roles')} with nobody` : 'Every role has someone'} />
      </div>

      <TodayCard title="People and access" caption="Active accounts" drill={{ label: 'Open users & access', href: '#/users' }} rows={() => [['Role', 'People'], ...roles.map((r) => [roleName(r.role), r.n])]} filename="people-by-role" empty={!people.length} emptyText="No users yet">
        <div class="pa">
          <div>
            <h4 class="sub">By role</h4>
            <ul class="bars">{#each roles as r (r.role)}<li><span class="rl">{roleName(r.role)}</span><span class="bar"><i style="width:{(r.n / maxRole) * 100}%"></i></span><b>{r.n}</b></li>{/each}</ul>
            <p class="note">{count(a.users.deactivated)} deactivated · {count(a.users.noSecret)} without a password or PIN · last sign-in {a.users.lastSignIn ? dayTime(a.users.lastSignIn) : '-'}</p>
          </div>
          <div>
            <h4 class="sub">Who is missing</h4>
            <ul class="checks">{#each a.coverage as x (x.key)}<li>
              <StatusBadge status={status(x)} label={x.count ? `${x.count} of ${x.of}` : 'None'} />
              <span><a href={x.href}>{x.label}</a><span class="dt">{x.count ? list(x.key === 'roles' ? x.names.map(roleName) : x.names) : 'All covered'}</span></span>
            </li>{/each}</ul>
            {#if a.users.chase.length}
              <h4 class="sub">Not signing in</h4>
              <ul class="people">{#each a.users.chase.slice(0, 5) as p (p.id)}<li><b>{p.name}</b><span>{p.roles.map(roleName).join(', ')} · {last(p.lastLoginAt)}</span></li>{/each}</ul>
            {/if}
          </div>
        </div>
      </TodayCard>

      <TodayCard title="Data quality" caption="Records and master data" drill={{ label: 'Open master data', href: '#/master' }} rows={() => [['Check', 'Missing', 'Of', 'Detail'], ...(dc?.checks ?? []).map((x) => [x.label, x.count, x.of, x.detail]), ...a.master.map((x) => [x.label, x.count, x.of, list(x.names)])]} filename="data-quality">
          <ul class="checks cols">
            {#each dc?.checks ?? [] as x (x.key)}<li><StatusBadge status={x.status} label={x.of ? `${x.count} of ${x.of}` : 'No data yet'} /><span><a href={x.href}>{x.label}</a><span class="dt">{x.detail}</span></span></li>{/each}
            {#each a.master as x (x.key)}<li><StatusBadge status={status(x)} label={x.of ? `${x.count} of ${x.of}` : 'No data yet'} /><span><a href={x.href}>{x.label}</a><span class="dt">{x.count ? list(x.names) : 'Complete'}</span></span></li>{/each}
          </ul>
      </TodayCard>
    </div>

    <div class="hb-right">
      <!-- on phones the actions come right after the stat cards -->
      <div class="act"><TodayCard title="To act on" tone="attention" caption="Yours to clear" rows={decRows} filename="admin-actions"><DecisionList items={decisions} /></TodayCard></div>
      <TodayCard title="System" caption="Services the platform runs on" drill={canOpen('/integrations', user) ? { label: 'Open integrations', href: '#/integrations' } : undefined}>
        <ul class="svc">
          <li><span>API</span><StatusBadge status={w.error ? 'bad' : 'good'} label={w.error ? 'Not answering' : apiMs == null ? 'Answering' : `Answered in ${apiMs} ms`} /></li>
          {#each services ?? [] as s (s.name)}<li><span title={s.detail}>{s.name}</span><StatusBadge status={s.mode === 'real' ? 'good' : 'warn'} label={s.mode === 'real' ? 'Connected' : 'Local stand-in'} /></li>{/each}
        </ul>
        {#if !services}<p class="note">This server does not share the status of text messages, email and push.</p>{/if}
      </TodayCard>
      <TodayCard title="Activity" caption="Changes in the last 30 days" drill={canOpen('/audit', user) ? { label: 'Open the audit log', href: '#/audit' } : undefined} empty={!page} emptyText="The audit log is not available" rows={() => [['Time', 'User', 'Change'], ...(page?.rows ?? []).map((x) => [x.at, x.userName ?? x.userId ?? 'system', x.summary || auditText(x)])]} filename="latest-changes" updatedAt={page?.rows[0]?.at ?? null}>
        {#if page}
          <div class="spark"><TrendLine values={spark} width={220} height={40} label="Changes per day, last 30 days" /><span class="dt">{count(page.total)} changes</span></div>
          <ul class="people">{#each page.rows as x (x.id)}<li><b>{x.userName ?? x.userId ?? 'system'}</b><span>{dayTime(x.at)} · {x.summary || auditText(x)}</span></li>{:else}<li><span>No change in 30 days</span></li>{/each}</ul>
        {/if}
      </TodayCard>
      {#if shortcuts.length}
        <section class="card sc" aria-label="Shortcuts">
          <h3>Shortcuts</h3>
          <ul>{#each shortcuts as s (s.href)}{@const Icon = s.icon}<li><a href={s.href}><Icon size={18} aria-hidden="true" /><span>{s.label}</span><ArrowRight size={16} aria-hidden="true" /></a></li>{/each}</ul>
        </section>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* the right column takes the height its cards need; the shortcuts fill what is left beside the left column */
  .hb-right > :global(.tc) { height: auto; flex: none; } .hb-right > .sc { flex: 1; }
  .checks.cols { columns: 2 320px; column-gap: var(--space-6); } .checks.cols li { break-inside: avoid; } .checks.cols li:first-child { border-top: 1px solid var(--border); }
  .pa { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: var(--space-5); }
  .sub { margin: 0 0 var(--space-2); font-size: 13px; font-weight: 700; color: var(--text-muted); }
  .pa > div > .sub:not(:first-child) { margin-top: var(--space-4); }
  ul { list-style: none; margin: 0; padding: 0; }
  .bars li { display: grid; grid-template-columns: minmax(0, 11em) minmax(0, 1fr) 2.5em; align-items: center; gap: var(--space-2); padding: 4px 0; font-size: 13px; }
  .bars .rl { overflow-wrap: anywhere; line-height: 1.25; }
  .bars .bar { height: 8px; border-radius: var(--radius-sm); background: var(--surface-sunken); overflow: hidden; }
  .bars .bar i { display: block; height: 100%; border-radius: var(--radius-sm); background: var(--info); }
  .bars b { text-align: right; font-variant-numeric: tabular-nums; }
  .note { margin: var(--space-3) 0 0; font-size: 12.5px; color: var(--text-muted); }
  .checks li { display: grid; grid-template-columns: 7.5em minmax(0, 1fr); align-items: start; gap: var(--space-2); padding: 6px 0; border-top: 1px solid var(--border); font-size: 13px; }
  .checks li:first-child { border-top: 0; }
  .checks li > span:last-child { display: flex; flex-direction: column; min-width: 0; }
  .dt { font-size: 12px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; }
  .checks .dt { white-space: nowrap; }
  .people li { display: flex; flex-direction: column; padding: 5px 0; border-top: 1px solid var(--border); font-size: 13px; min-width: 0; }
  .people li:first-child { border-top: 0; }
  .people li > span { font-size: 12px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .spark { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-2); color: var(--info); }
  .svc li { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding: 6px 0; border-top: 1px solid var(--border); font-size: 13px; }
  .svc li:first-child { border-top: 0; }
  .sc h3 { margin: 0 0 var(--space-2); font-size: 16px; }
  .sc a { display: grid; grid-template-columns: 18px minmax(0, 1fr) 16px; align-items: center; gap: var(--space-3); padding: 9px 0; border-top: 1px solid var(--border); color: var(--text); text-decoration: none; font-weight: 600; font-size: 14px; }
  .sc li:first-child a { border-top: 0; }
  .sc a:hover span { text-decoration: underline; }
  .sc a :global(svg) { color: var(--text-muted); }
  @media (max-width: 700px) { .pa { grid-template-columns: 1fr; } }
  /* phones and narrow windows: one column, the stat cards, then To act on, then the rest */
  @media (max-width: 900px) {
    .hb-band { display: flex; flex-direction: column; }
    .hb-side, .hb-right { display: contents; }
    .hb-side > :global(*), .hb-right > :global(*) { order: 2; }
    .hb-side > .first { order: 0; } .hb-right > .act { order: 1; }
  }
</style>
