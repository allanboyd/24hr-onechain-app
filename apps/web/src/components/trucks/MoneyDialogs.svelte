<script lang="ts" module>
  import type { finance } from '@btw/api';
  export type Trip = Awaited<ReturnType<typeof finance.trips>>[number];
</script>

<script lang="ts">
  // Truck desk · the money dialogs, one set for the whole desk (V3-44: what the Transport costs page had): the agreed
  // transport price and a payment (CostDialog), and the truck's cost sheet (CostSheet). The board drawer, the Costs lists
  // and the header actions all open these. Every save goes through the unusual-amount check; the currency is explicit.
  import type { TransportFeeRow } from '@btw/api';
  import CostDialog from '../costs/CostDialog.svelte';
  import CostSheet from '../costs/CostSheet.svelte';
  import PayManyDialog from '../costs/PayManyDialog.svelte';
  import { canPayTrip, canSetPrice, refOfFee, refOfTrip, type CostAct, type TripRef } from '../costs/costs';
  import { inScope } from '../../lib/company.svelte';
  let { trips, fees }: { trips: Trip[] | null; fees: TransportFeeRow[] | null } = $props();

  const tripIds = $derived(new Set((trips ?? []).map((t) => t.shipment.id)));
  // the trips' own refs (they carry the exchange rate of each cost line), plus fee rows the trips list does not have
  const refs = $derived<TripRef[]>([...(trips ?? []).map(refOfTrip), ...(fees ?? []).filter((r) => !tripIds.has(r.shipmentId)).map(refOfFee)]);
  // trips without an agreed price come first (the price dialog opens on the first of them)
  const forAct = (k: CostAct) => refs.filter((r) => inScope(r.entityId) && (k === 'price' ? canSetPrice(r) : k === 'pay' ? canPayTrip(r) : true))
    .sort((a, b) => Number(b.status === 'Not recorded') - Number(a.status === 'Not recorded'));

  let open = $state(false), kind = $state<CostAct>('pay'), ship = $state('');
  let sheet = $state<CostSheet>();
  /** Record an agreed price ('price'), a payment ('pay') or the costs ('expense', the cost sheet), on a trip or picked. */
  export function act(k: CostAct, shipmentId = '') { if (k === 'expense') { sheet?.openSheet(shipmentId); return; } kind = k; ship = shipmentId; open = true; }
  /** The cost sheet of a truck's latest trip (from the board drawer). */
  export function openCost(truckId?: string) { sheet?.openSheet('', truckId); }
  export function openAgreed(shipmentId = '') { act('price', shipmentId); }
  /** PM-1 PM-2: several payments at once, per provider, oldest first (V3-80: reached from "Record payment", Several trucks). */
  export function openMany() { many?.openMany(); }
  let many = $state<PayManyDialog>();
</script>

<CostSheet bind:this={sheet} {trips} />
<PayManyDialog bind:this={many} {trips} {fees} onone={() => act('pay')} />
<CostDialog bind:open {kind} shipmentId={ship} trips={ship ? refs.filter((r) => r.shipmentId === ship) : forAct(kind)} onmany={() => many?.openMany()} />
