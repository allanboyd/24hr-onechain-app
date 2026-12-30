<script lang="ts">
  // V3-17: Reports & analytics. One page: topic tabs, and under them the reports of the topic as chips. A person sees only
  // what they may open (reports.ts). Addresses: #/dashboards (first report) · #/dashboards/<group> · #/management/<page> ·
  // #/overview (companies side by side). The shell keeps this screen between them, so the tabs stay put.
  import type { User } from '@btw/api';
  import { router } from '@btw/ui';
  import Tabs from '../../components/page/Tabs.svelte';
  import { company, GROUP } from '../../lib/company.svelte';
  import { REPLACED, topicsFor } from './reports';
  import Report from './Report.svelte';
  let { user }: { user: User } = $props();
  const groupView = company.active === GROUP; // the shell remounts screens on a company switch
  const topics = $derived(topicsFor(user, groupView));
  const mine = $derived(topics.flatMap((t) => t.reports));
  const path = $derived(router.path.split('?')[0].replace(/\/$/, ''));
  // Management pages kept off the list (the report's sample pages, the old settings link) still open, with no chip selected
  const HIDDEN = ['fleet', 'stock', 'expenses', 'settings'];
  const hiddenPage = $derived(path.startsWith('/management/') && HIDDEN.includes(path.split('/')[2]) ? path.split('/')[2] : null);
  const report = $derived(hiddenPage ? null : mine.find((r) => r.href === `#${path}`) ?? mine.find((r) => r.href === REPLACED[path]) ?? mine[0] ?? null);
  // an old address whose page is outside the reports (alerts) goes there
  $effect(() => { const to = REPLACED[path]; if (to && !to.startsWith('#/management') && !mine.some((r) => r.href === `#${path}`)) location.replace(to); });
  const topic = $derived(report ? topics.find((t) => t.key === report.topic) : undefined);
  const page = $derived(hiddenPage ?? report?.page);
  const first = (k: string) => topics.find((t) => t.key === k)!.reports[0].href;
</script>

{#if !mine.length}
  <div class="card empty"><h1>Reports & analytics</h1><p class="small">There are no reports for your role yet. Use the menu to open your work.</p></div>
{:else}
  {#if topics.length > 1}<Tabs label="Reports & analytics" tabs={topics} value={topic?.key ?? ('' as never)} hrefOf={first} />{/if}
  {#if topic && topic.reports.length > 1}
    <nav class="subs" aria-label="{topic.label} reports">
      {#each topic.reports as r (r.key)}<a class="sel-chip" href={r.href} aria-current={r.key === report?.key ? 'page' : undefined}>{r.label}</a>{/each}
    </nav>
  {/if}
  {#if page}
    {#await import('../management/Management.svelte') then M}<M.default params={{ page }} />{/await}
  {:else if report?.key === 'plan-vs-actual'}
    <div class="card pva" aria-label="Plan vs actual">{#await import('../../components/reports/PlannedVsActualTab.svelte') then M}<M.default {user} />{/await}</div>
  {:else if report?.key === 'planner'}
    {#await import('../../components/reports/role/PlannerReport.svelte') then M}<M.default />{/await}
  {:else if report?.key === 'loader'}
    {#await import('../../components/reports/role/LoaderReport.svelte') then M}<M.default />{/await}
  {:else if report?.key === 'driver'}
    {#await import('../../components/reports/role/DriverReport.svelte') then M}<M.default />{/await}
  {:else if report?.key === 'transport'}
    {#await import('../../components/reports/role/TransportReport.svelte') then M}<M.default />{/await}
  {:else if report?.key === 'warehouse-manager'}
    {#await import('../../components/reports/role/WarehouseReport.svelte') then M}<M.default />{/await}
  {:else if report?.key === 'companies'}
    {#await import('../../components/group/GroupDashboard.svelte') then m}<m.default {user} embedded />{/await}
  {:else if report}
    {#key report.key}<Report {user} {report} />{/key}
  {/if}
{/if}

<style>
  .subs { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0 0 var(--space-4); }
  .subs a { text-decoration: none; white-space: nowrap; }
  .pva { padding: var(--space-4); }
  @media (max-width: 600px) { .subs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } .subs a { flex: none; } }
</style>
