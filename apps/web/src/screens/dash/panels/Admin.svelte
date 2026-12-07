<script lang="ts">
  // Admin & alerts — docs/15: alerts centre (triage matrix + prioritised list + count tiles), users and logins, audit log
  // (activity sparkline + latest changes, from GET /audit; the full search stays on #/audit).
  import { audit, type AuditPage, type DashKey, type DashResult } from '@btw/api';
  import { DashboardPanel, TriageMatrix, ExceptionList, TrendLine, StatusBadge } from '../../../components/dashboard';
  import { frame, dayTime } from '../fmt.svelte';
  import { ROLE_LABEL } from '../../../lib/roles';
  import StatRow from '../StatRow.svelte';
  import { DataTable, ts, type Column } from '../../../components/page';
  let { key, r, link, span }: { key: DashKey; r?: DashResult; link?: string; span?: 1 | 2 | 'full' } = $props();
  const d = $derived((r?.data ?? {}) as any);
  const fr = $derived(frame(r));
  const drill = $derived(link ? { label: 'Open the full screen', href: link } : undefined);

  let cell = $state<{ row: string; col: string } | null>(null);
  let kind = $state('');
  const shown = $derived((d.items ?? []).filter((a: any) => (!cell || (a.impact === cell.row && a.sevCol === cell.col)) && (!kind || a.kind === kind)));
  const alertRows = () => [['Severity', 'Impact', 'Kind', 'Alert', 'Detail', 'Owner', 'Due', 'Status'], ...(d.items ?? []).map((a: any) => [a.severity, a.impact, a.kind, a.title, a.detail, a.owner ?? 'Not assigned', a.due ?? '', a.status])];

  const userCols: Column<any>[] = [
    { key: 'name', label: 'Name', value: (u) => u.name, cell: nameCell },
    { key: 'roles', label: 'Roles', sortable: false, cell: rolesCell, hideBelow: 480 },
    { key: 'last', label: 'Last sign-in', sortValue: (u) => ts(u.lastLoginAt), cell: lastCell },
  ];
  let page = $state<AuditPage | null>(null);
  let auditErr = $state<unknown>(null);
  $effect(() => { if (key === 'audit-log') audit.list({ pageSize: 6 }).then((p) => (page = p)).catch((e) => (auditErr = e)); });
</script>

{#if key === 'alerts'}
  <StatRow label="Alerts to handle" items={[
    { label: 'Open', value: String((d.items ?? []).length), sub: 'Still to clear', href: '#/notifications' },
    { label: 'High impact', value: String((d.items ?? []).filter((a: any) => a.impact === 'High').length), sub: 'Money or customers', href: '#/notifications' },
    { label: 'High severity', value: String((d.items ?? []).filter((a: any) => a.sevCol === 'High' || a.severity === 'High').length), sub: 'Handle first', href: '#/notifications' },
    { label: 'No owner', value: String((d.items ?? []).filter((a: any) => !a.owner).length), sub: 'Needs a name', href: '#/notifications' },
  ]} />
  <DashboardPanel span={span ?? 'full'} subtitle="severity × business impact · click a cell or a kind to filter the list · {shown.length} of {(d.items ?? []).length}" decision="Work High impact × High severity first." {...fr} title={r?.title ?? ''} rows={alertRows} filename="alerts" filterText={[cell ? `${cell.row} impact · ${cell.col} severity` : '', kind].filter(Boolean).join(' · ')} drill={{ label: 'Open notifications', href: '#/notifications' }}>
    {#snippet actions()}{#if cell || kind}<button class="btn btn-ghost btn-sm" onclick={() => { cell = null; kind = ''; }}>Clear filter</button>{/if}{/snippet}
    <div class="kinds">{#each d.kinds ?? [] as k}<button type="button" class="sel-chip" aria-pressed={kind === k.kind} onclick={() => (kind = kind === k.kind ? '' : k.kind)}><b>{k.n}</b> {k.kind}</button>{/each}</div>
    <div class="split">
      <TriageMatrix rows={d.impacts ?? []} cols={d.sevs ?? []} counts={d.counts ?? []} selected={cell} onselect={(c) => (cell = c)} />
      <ExceptionList items={shown} max={8} label="Open alerts" emptyText="No alerts match this filter" />
    </div>
  </DashboardPanel>
{:else if key === 'data-completeness'}
  <DashboardPanel span={span ?? 'full'} subtitle="photos · signatures · agreed prices · expenses this month" decision="Close the red gaps today: photos, signatures, prices, and expenses." {...fr} title={r?.title ?? ''} rows={() => [['Check', 'Missing', 'Of', 'Owner', 'Detail'], ...(d.checks ?? []).map((x: any) => [x.label, x.count, x.of, x.owner, x.detail])]} filename="data-completeness" {drill}>
    <div class="tiles4">
      <div><b>{d.score == null ? '-' : `${Math.round(d.score * 100)}%`}</b><span class="caption">Complete</span></div>
      <div><b>{d.gaps ?? 0}</b><span class="caption">Gaps to close</span></div>
    </div>
    <ul class="audit">{#each d.checks ?? [] as x}<li>
      <StatusBadge status={x.status} label={x.of ? `${x.count} of ${x.of}` : 'No data yet'} />
      <span class="small"><a href={x.href}>{x.label}</a><span class="caption"> · {x.owner} · {x.detail}</span></span>
    </li>{/each}</ul>
  </DashboardPanel>
{:else if key === 'users-logins'}
  <DashboardPanel span={span ?? 1} subtitle="last sign-in · inactive flagged" decision="Deactivate or chase the inactive logins." {...fr} title={r?.title ?? ''} rows={() => [['Name', 'Roles', 'Active', 'Last sign-in', 'Inactive 30 days'], ...(d.rows ?? []).map((u: any) => [u.name, u.roles.join(' · '), u.active ? 'Yes' : 'No', u.lastLoginAt ?? 'Never', u.inactive ? 'Yes' : ''])]} filename="users-logins" {drill}>
    <div class="tiles4">{#each [['Users', d.counts?.total], ['Active', d.counts?.active], ['Inactive 30 days', d.counts?.inactive], ['Deactivated', d.counts?.deactivated]] as [l, n]}<div><b>{n ?? '-'}</b><span class="caption">{l}</span></div>{/each}</div>
    <DataTable plain label="Users and last sign-in" rows={(d.rows ?? []).slice(0, 14)} columns={userCols} rowKey={(u) => u.id ?? u.name} />
  </DashboardPanel>
{:else if key === 'audit-log'}
  <DashboardPanel span={span ?? 1} subtitle="activity by day · latest changes" decision="Open a change that looks wrong." definition="Every change made in the system: who, when, what, with before / after values. Search it in the audit log." unit="actions" period="Recent" loading={!page && !auditErr} error={auditErr} rows={() => [['Time', 'User', 'Feature', 'Summary'], ...(page?.rows ?? []).map((x) => [x.at, x.userName ?? x.userId ?? '', x.feature, x.summary ?? x.path])]} filename="audit-latest" drill={{ label: 'Open the audit log', href: '#/audit' }} updatedAt={page?.rows[0]?.at ?? null} staleAfter={7 * 24 * 60} title={r?.title ?? 'Audit log'}>
    {#if page}
      <div class="spark"><TrendLine values={page.byDay.map((x) => x.n)} width={260} height={40} label="Actions per day" /><span class="caption">{page.total} actions · {page.byDay.length} days</span></div>
      <ul class="audit">{#each page.rows as x}<li><span class="caption">{dayTime(x.at)}</span><span class="small"><b>{x.userName ?? x.userId ?? 'system'}</b> · {x.summary ?? `${x.method} ${x.path}`}</span></li>{/each}</ul>
    {/if}
  </DashboardPanel>
{/if}

{#snippet nameCell(u: any)}<b>{u.name}</b>{/snippet}
{#snippet rolesCell(u: any)}{#each u.roles as ro}<span class="badge tone-neutral rchip">{ROLE_LABEL[ro as keyof typeof ROLE_LABEL] ?? ro}</span>{/each}{/snippet}
{#snippet lastCell(u: any)}{#if !u.active}<StatusBadge status="none" label="Deactivated" />{:else if u.inactive}<StatusBadge status="warn" label={u.lastLoginAt ? dayTime(u.lastLoginAt) : 'Never signed in'} />{:else}<span class="small">{dayTime(u.lastLoginAt)}</span>{/if}{/snippet}

<style>
  .kinds { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
  .split { display: flex; flex-wrap: wrap; gap: var(--space-4); align-items: stretch; }
  .split > :global(*) { min-width: 0; }
  .split > :global(*:first-child) { flex: 2 1 260px; }
  .split > :global(*:last-child) { flex: 3 1 280px; }
  @media (max-width: 900px) { .split { flex-direction: column; } }
  .tiles4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-3); margin-bottom: var(--space-3); }
  .tiles4 div { display: flex; flex-direction: column; }
  .tiles4 b { font: 700 22px/1.1 var(--ff-display); }
  .rchip { margin: 0 4px 2px 0; }
  .spark { display: flex; align-items: center; gap: var(--space-3); }
  .audit { list-style: none; margin: var(--space-2) 0 0; padding: 0; }
  .audit li { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: var(--space-2); padding: 6px 0; border-top: 1px solid var(--border); }
  @media (max-width: 600px) { .tiles4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
