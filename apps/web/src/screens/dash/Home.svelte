<script lang="ts">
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
  const analysisKeys = $derived(home.filter((k) => dashDef(k)?.analysis));
  const panelKeys = $derived(home.filter((k) => !dashDef(k)?.analysis));
  const topics = $derived(home.length ? [] : topicsFor(user, groupView));
  let filter = $state<DashFilter>(datesOf(HOME_PERIOD));
  let options = $state<DashResponse['options'] | null>(null);
  const hour = new Date().getHours();
</script>

<div class="page-head">
  <div><div class="overline crumb">{roleText(user.roles)}{groupView ? ' · Group view' : ''}</div>
    <h1>Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, {user.name.split(' ')[0]}</h1>
    </div>
    <div class="head-actions">
    <!-- V3-11a: My dashboards puts its filter toolbar here, at the right of the greeting (lib/portal.ts) -->
    <div id="home-head-tools" class="head-tools"></div>
    {#if user.roles.includes('planner') && can(user, 'purchase-orders')}
      {#await import('../../components/page/ActionInCompany.svelte') then A}<A.default label="New purchase order" what="purchase order" href="#/pos/new" />{/await}
    {/if}
  </div>
</div>

{#if home.includes('director-today')}
  <Filters bind:filter {options} start={HOME_PERIOD} selects money={director} />
  {#await import('./today/Today.svelte') then m}<m.default {filter} onload={(o) => (options = o)} />{/await}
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
  .head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
  .head-tools { display: contents; }
  .sub { margin: 0 0 var(--space-3); }
  .links { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-4); }
  .links ul { list-style: none; margin: var(--space-2) 0 0; padding: 0; }
  .links li a { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) 0; }
</style>
