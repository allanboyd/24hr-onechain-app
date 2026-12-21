<script lang="ts">
  // V3-85: the steps of a goods transfer, like a purchase order's: raised → truck assigned → loaded → on the road → trip
  // costs entered → received → prices set. Each step says when and who; the next step has its button right there, shown
  // only to the people who may press it (the server checks the same rules).
  import { lookup, type ReexportOrder, type TransferView, type User } from '@btw/api';
  import { canLoadReexport, canRaiseReexport } from '@btw/api/money';
  import { transferSteps, type TransferStepKey } from '@btw/api/transfers';
  import { fmtDateTime } from '@btw/ui';
  import { can } from '../../lib/features';
  import TripCostsButton from './TripCostsButton.svelte';
  import Check from '@lucide/svelte/icons/check';
  import Truck from '@lucide/svelte/icons/truck';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import Tag from '@lucide/svelte/icons/tag';
  import Navigation from '@lucide/svelte/icons/navigation';
  let { order, view, user, onassign, onload, onprices, onsaved }: {
    order: ReexportOrder; view: TransferView | null; user: User;
    onassign: () => void; onload: () => void; onprices: () => void; onsaved: () => void;
  } = $props();

  const truckName = (id: string) => { const t = lookup.truck(id); const d = order.driverId ? lookup.driver(order.driverId)?.name : null; return t ? [t.reg, d].filter(Boolean).join(' · ') : null; };
  const steps = $derived(transferSteps(order, view, (id) => lookup.user(id)?.name, truckName));
  const open = $derived(order.status === 'Open');
  const may = $derived({
    truck: open && canRaiseReexport(user, order.fromWarehouseId),
    load: open && canLoadReexport(user, order.fromWarehouseId),
    costs: !!order.shipmentId && can(user, 'truck-expenses'),
    receive: !!order.shipmentId && (order.status === 'Loaded' || order.status === 'In transit') && (user.roles.some((r) => r === 'director' || r === 'admin') || (user.roles.includes('receiver') && user.warehouseIds.includes(order.toWarehouseId))),
    prices: !!view?.canSetPrice,
    // the truck leaves: checked in on the shipment by the officer, a director or the sending warehouse's people
    road: !!order.shipmentId && order.status === 'Loaded' && (user.roles.some((r) => r === 'director' || r === 'admin' || r === 'truck_planner') || (user.roles.some((r) => r === 'receiver' || r === 'reexport' || r === 'loader') && user.warehouseIds.includes(order.fromWarehouseId))),
  });
  const done = (k: TransferStepKey) => steps.find((s) => s.key === k)?.state === 'done';
</script>

<section class="card steps" aria-labelledby="ts-h">
  <h2 id="ts-h" class="sec row"><ListChecks size={18} aria-hidden="true" />Steps</h2>
  <ol class:off={order.status === 'Cancelled'}>
    {#each steps as s, i (s.key)}
      <li class={s.state} aria-current={s.state === 'now' ? 'step' : undefined} data-step={s.key}>
        <span class="dot" aria-hidden="true">{#if s.state === 'done'}<Check size={14} />{:else}{i + 1}{/if}</span>
        <span class="txt">
          <strong>{s.label}</strong>
          {#if s.by || s.at}<span class="caption">{[s.by, s.at ? fmtDateTime(s.at) : ''].filter(Boolean).join(' · ')}</span>{/if}
        </span>
        <span class="act">
          {#if s.key === 'truck' && may.truck}<button class="btn btn-sm {s.state === 'now' ? 'btn-primary' : 'btn-ghost'}" onclick={onassign}><Truck size={16} aria-hidden="true" />{order.truckId ? 'Change truck' : 'Assign truck'}</button>{/if}
          {#if s.key === 'loaded' && may.load}<button class="btn btn-sm {s.state === 'now' || !done('truck') ? 'btn-primary' : 'btn-secondary'}" onclick={onload}><Truck size={16} aria-hidden="true" />Load on a truck</button>{/if}
          {#if s.key === 'road' && may.road}<a class="btn btn-sm {s.state === 'now' ? 'btn-primary' : 'btn-secondary'}" href="#/shipments/{order.shipmentId}"><Navigation size={16} aria-hidden="true" />Check in</a>{/if}
          {#if s.key === 'costs' && may.costs}<TripCostsButton shipmentId={order.shipmentId!} label={s.state === 'done' ? 'Trip costs' : 'Enter trip costs'} cls="btn btn-sm {s.state === 'now' ? 'btn-primary' : 'btn-secondary'}" {onsaved} />{/if}
          {#if s.key === 'received' && may.receive}<a class="btn btn-sm {s.state === 'now' ? 'btn-primary' : 'btn-secondary'}" href="#/shipments/{order.shipmentId}?receive=1"><PackageCheck size={16} aria-hidden="true" />Receive</a>{/if}
          {#if s.key === 'prices' && may.prices && s.state !== 'done'}<button class="btn btn-sm {s.state === 'now' ? 'btn-primary' : 'btn-secondary'}" onclick={onprices}><Tag size={16} aria-hidden="true" />Set prices</button>{/if}
        </span>
      </li>
    {/each}
  </ol>
</section>

<style>
  .steps { margin-bottom: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
  .sec { margin: 0; font-size: var(--fs-h4); line-height: var(--lh-h4); gap: var(--space-2); align-items: center; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
  li { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); color: var(--text-muted); }
  li.now { background: var(--accent-subtle); color: var(--text); }
  li.done { color: var(--text); }
  .dot { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; border: 2px solid var(--border-strong); font-size: var(--fs-caption); font-weight: 700; background: var(--surface); }
  .done .dot { background: var(--success); border-color: var(--success); color: var(--surface); }
  .now .dot { border-color: var(--accent); color: var(--accent); }
  .txt { display: flex; flex-direction: column; min-width: 0; }
  .act { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: flex-end; }
  .off { opacity: .55; }
  @media (max-width: 520px) {
    li { grid-template-columns: 28px minmax(0, 1fr); }
    .act { grid-column: 2; justify-content: flex-start; }
    .act:empty { display: none; }
  }
</style>
