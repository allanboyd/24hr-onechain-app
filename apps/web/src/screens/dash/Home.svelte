<script lang="ts">
  import { dateText } from '@btw/ui';
  // V3-17: Home = the welcome and the person's own overview (docs/15, C-05), no tabs. Every other report is on
  // Reports & analytics (Reports.svelte). People without an overview set get links to the reports they may open.
  import type { DashFilter, DashResponse, User } from '@btw/api';
  import { dashDef, homeFor } from '@btw/api/dashboards';
  import { company, GROUP } from '../../lib/company.svelte';
  import { roleText } from '../../lib/roles';
  import { can } from '../../lib/features';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Board from './Board.svelte';
  import Filters from './Filters.svelte';
  import { HOME_PERIOD, datesOf } from './period';
  import { topicsFor } from './reports';
  let { user }: { user: User } = $props();

  const groupView = company.active === GROUP; // the shell remounts screens on a company switch
  const director = $derived(user.roles.includes('director') || user.roles.includes('admin'));
  const home = $derived(homeFor(user));
  // V3-45: a system administrator who is not a director: the platform Home (people, activity, data quality, services)
  const admin = $derived(home.includes('admin-today'));
  // V3-41: the purchase planner's own Home (plan in force, orders, decisions, map by order)
  const planner = $derived(!director && user.roles.includes('planner') && home.includes('po-pipeline'));
  // V3-42: the other roles' own Homes, in the same layout (stats and map left, decisions and lanes right)
  const followUp = $derived(!director && !planner && home.includes('fleet-board'));
  const warehouse = $derived(!director && !planner && !followUp && home.includes('warehouse-today'));
  const loader = $derived(!director && !planner && !followUp && !warehouse && home.includes('loading-list'));
  const analysisKeys = $derived(home.filter((k) => dashDef(k)?.analysis));
  const panelKeys = $derived(home.filter((k) => !dashDef(k)?.analysis));
  const topics = $derived(home.length ? [] : topicsFor(user, groupView));
  let filter = $state<DashFilter>(datesOf(HOME_PERIOD));
  let options = $state<DashResponse['options'] | null>(null);
  // V3-41: today's date under the greeting, for everyone; it turns over at midnight while the page stays open
  let now = $state(new Date());
  $effect(() => { const t = setInterval(() => (now = new Date()), 60_000); return () => clearInterval(t); });
  const hour = $derived(now.getHours());
  const dateLine = $derived(dateText(now, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).replace(/^(\w+) /, '$1, '));
</script>

<div class="page-head">
  <div><div class="overline crumb">{roleText(user.roles)}{groupView ? ' · Group view' : ''}</div>
    <h1>Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, {user.name.split(' ')[0]}</h1>
    <p class="today"><time datetime={now.toISOString().slice(0, 10)}>{dateLine}</time></p>
    </div>
    <div class="head-actions">
    <!-- V3-11a: My dashboards puts its filter toolbar here, at the right of the greeting (lib/portal.ts) -->
    <div id="home-head-tools" class="head-tools"></div>
    {#if user.roles.includes('planner') && can(user, 'purchase-orders')}
      {#await import('../../components/page/ActionInCompany.svelte') then A}<A.default label="New purchase order" what="purchase order" href="#/pos/new" />{/await}
    {/if}
  </div>
</div>

{#if admin}
  <!-- no filter bar: the platform figures are as of now -->
  {#await import('./today/AdminHome.svelte') then m}<m.default {filter} {user} />{/await}
{:else if home.includes('director-today')}
  <Filters bind:filter {options} start={HOME_PERIOD} selects money={director} />
  {#await import('./today/Today.svelte') then m}<m.default {filter} onload={(o) => (options = o)} />{/await}
{:else if planner}
  <Filters bind:filter {options} start={HOME_PERIOD} selects />
  {#await import('./today/PlannerToday.svelte') then m}<m.default {filter} onload={(o) => (options = o)} />{/await}
{:else if followUp}
  <Filters bind:filter {options} start={HOME_PERIOD} selects />
  {#await import('./today/FollowUpToday.svelte') then m}<m.default {filter} onload={(o) => (options = o)} />{/await}
{:else if warehouse}
  <Filters bind:filter {options} start={HOME_PERIOD} selects />
  {#await import('./today/WarehouseHome.svelte') then m}<m.default {filter} onload={(o) => (options = o)} />{/await}
{:else if loader}
  <!-- QA: no filter bar here; the loading list is always today and the loading point is the loader's own -->
  {#await import('./today/LoaderHome.svelte') then m}<m.default {filter} onload={(o) => (options = o)} />{/await}
{:else if home.length}
  <Filters bind:filter {options} start={HOME_PERIOD} selects money={director} />
  {#if panelKeys.length}<Board keys={panelKeys} {filter} onload={(r) => (options = r.options)} />{/if}
  {#if analysisKeys.length}{#await import('./Analysis.svelte') then An}<An.default keys={analysisKeys} {filter} {user} />{/await}{/if}
{:else if topics.length}
  <h2 class="sub">Your reports</h2>
  <div class="links">
    {#each topics as t (t.key)}
      <section class="card" aria-label={t.label}>
        <h3>{t.label}</h3>
        <ul>{#each t.reports as r (r.key)}<li><a href={r.href}>{r.label}<ArrowRight size={16} aria-hidden="true" /></a></li>{/each}</ul>
      </section>
    {/each}
  </div>
{:else}
  <div class="card empty"><h2>No dashboards for your role yet</h2><p class="small">Use the menu to open your work.</p></div>
{/if}

<style>
  .today { margin: 4px 0 0; font-size: 15px; color: var(--text-muted); } .today time { font-weight: 600; color: var(--text); }
  .head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
  .head-tools { display: contents; }
  .sub { margin: 0 0 var(--space-3); }
  .links { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-4); }
  .links ul { list-style: none; margin: var(--space-2) 0 0; padding: 0; }
  .links li a { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) 0; }
</style>
