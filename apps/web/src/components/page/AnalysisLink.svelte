<script lang="ts">
  // The "Analysis" button beside a work page's actions: work pages carry no charts, their analysis lives on Reports &
  // analytics. Same button on every page (Truck desk, Shipments, Sales...).
  import ChartPie from '@lucide/svelte/icons/chart-pie';
  import { DASH_GROUPS } from '@btw/api/dashboards';
  let { group, label }: {
    /** Reports tab key (DashGroup: business · purchasing · loading · fleet · fees · deliveries · warehouse · sales · admin) */ group: string;
    /** tab name override for the tooltip (defaults to the Reports tab's short name) */ label?: string;
  } = $props();
  const SHORT: Record<string, string> = { business: 'Prices and landed cost', purchasing: 'Purchase orders', fleet: 'Shipments', fees: 'Fees & expenses', admin: 'Missing records' };
  const name = $derived(label ?? SHORT[group] ?? DASH_GROUPS.find((g) => g.key === group)?.label ?? group);
</script>
<a class="btn btn-ghost" href="#/dashboards/{group}" title="Reports · {name}"><ChartPie size={18} aria-hidden="true" />Analysis</a>
