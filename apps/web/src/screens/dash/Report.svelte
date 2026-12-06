<script lang="ts">
  // V3-17: one live dashboards report (a feature group): title and description, filters, then its panels.
  import type { DashFilter, DashResponse, User } from '@btw/api';
  import { dashDef, dashboardsFor } from '@btw/api/dashboards';
  import Board from './Board.svelte';
  import Filters from './Filters.svelte';
  import { DEFAULT_PERIOD, datesOf } from './period';
  import { reportKeys } from './room';
  import { placed, type Report } from './reports';
  let { user, report }: { user: User; report: Report } = $props();
  const director = $derived(user.roles.includes('director') || user.roles.includes('admin'));
  const keys = $derived(reportKeys(report.group!, dashboardsFor(user).filter((d) => placed(d.key) === report.group).map((d) => d.key), user.roles));
  const analysisKeys = $derived(keys.filter((k) => dashDef(k)?.analysis));
  const panelKeys = $derived(keys.filter((k) => !dashDef(k)?.analysis));
  let filter = $state<DashFilter>(datesOf(DEFAULT_PERIOD));
  let options = $state<DashResponse['options'] | null>(null);
</script>

<header class="hd"><h1>{report.label}</h1>{#if report.blurb}<p class="muted">{report.blurb}</p>{/if}</header>
{#if !keys.length}
  <div class="card empty"><h2>Nothing to show for your role</h2><p class="small">Use the menu to open your work.</p></div>
{:else}
  <Filters bind:filter {options} selects money={director} />
  {#if panelKeys.length}<Board keys={panelKeys} {filter} onload={(r) => (options = r.options)} />{/if}
  {#if analysisKeys.length}{#await import('./Analysis.svelte') then An}<An.default keys={analysisKeys} {filter} {user} />{/await}{/if}
{/if}

<style>
  /* the same header as the Management pages, so every report on the page reads alike */
  .hd { margin-bottom: var(--space-3); }
  .hd h1 { margin: 0; font-size: var(--fs-h2, 24px); }
  .hd p { margin: 2px 0 0; }
</style>
