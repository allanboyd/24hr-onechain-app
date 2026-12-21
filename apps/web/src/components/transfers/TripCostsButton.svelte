<script lang="ts">
  // V3-85 (C-1): "Trip costs" of one truck (a goods transfer's shipment): opens its cost sheet right here, common costs and
  // costs per product, or "No extra costs". The sheet and the trips load when pressed. Directors and the truck follow-up
  // officer ('truck-expenses'); the screens hide it from everyone else.
  import { finance } from '@btw/api';
  import { describe } from '../../lib/errors';
  import { say } from '@btw/ui';
  import { tick } from 'svelte';
  import Receipt from '@lucide/svelte/icons/receipt';
  let { shipmentId, label = 'Trip costs', cls = 'btn btn-secondary', ref = '', onsaved }: { shipmentId: string; label?: string; cls?: string; ref?: string; onsaved?: () => void } = $props();
  let mod = $state<typeof import('../costs/CostSheet.svelte') | null>(null);
  let trips = $state<Awaited<ReturnType<typeof finance.trips>> | null>(null);
  let sheet = $state<{ openSheet: (shipmentId?: string, truckId?: string) => void }>();
  let busy = $state(false);
  /** Opens the sheet (also from a ?do=costs link). */
  export async function open(e?: Event) {
    e?.stopPropagation(); busy = true;
    try { [mod, trips] = await Promise.all([mod ?? import('../costs/CostSheet.svelte'), finance.trips()]); await tick(); sheet?.openSheet(shipmentId); }
    catch (x) { say(describe(x).message); }
    busy = false;
  }
  async function saved() { trips = await finance.trips().catch(() => trips); onsaved?.(); }
</script>

<!-- the sheet sits inside a list row: its clicks must not open the row -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<span class="tcb" onclick={(e) => e.stopPropagation()}>
<button type="button" class={cls} disabled={busy} onclick={open} aria-label={ref ? `${label} of ${ref}` : undefined}><Receipt size={16} aria-hidden="true" />{label}</button>
{#if mod}<mod.default bind:this={sheet} {trips} onsaved={saved} />{/if}
</span>

<style>.tcb { display: contents; }</style>
