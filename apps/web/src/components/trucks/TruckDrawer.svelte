<script lang="ts">
  // Truck desk · one truck in the side drawer: where it is, ETA or queue place, open issues, what it costs (when the
  // person sees transport money, with the Costs tab's words) and its latest trips.
  import { lookup, type Shipment } from '@btw/api';
  import { TRUCK_STATES, costsByTruck, tripTruck, waitLabel, type TruckRow } from '@btw/api/trucks';
  import { Badge, ago, fmtDate, fmtDateTime, fmtNum, hoursLabel } from '@btw/ui';
  import { DetailDrawer } from '../page';
  import { companyLabel } from '../../lib/companies';
  import { company, GROUP } from '../../lib/company.svelte';
  import { usdText } from '../costs/costs';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import type { Trip } from './MoneyDialogs.svelte';
  import type { Snippet } from 'svelte';
  let { open = $bindable(false), sel, ships, trips, money, onagreed, onqueue, oncosts, actions }: {
    open?: boolean;
    sel: TruckRow | null;
    ships: Shipment[];
    /** finance trips (null = not loaded / no access) */ trips: Trip[] | null;
    /** may record agreed prices (shows the "Record agreed price" shortcuts) */ money: boolean;
    onagreed: (shipmentId: string) => void;
    onqueue: (loadingPointId: string) => void;
    /** open this truck's trips on the Costs tab (only for people who see it) */ oncosts?: (truckReg: string) => void;
    /** extra footer actions (e.g. Record costs) */ actions?: Snippet;
  } = $props();

  const tone = (s: TruckRow['state']) => TRUCK_STATES.find((x) => x.state === s)!.tone;
  const stateLabel = (s: TruckRow['state']) => TRUCK_STATES.find((x) => x.state === s)!.label;
  const lpName = (id?: string) => { const s = id ? lookup.supplier(id) : undefined; return s ? `${s.code} ${s.city}` : '-'; };
  const tripHist = $derived(sel ? ships.filter((s) => s.legs.some((l) => l.truckId === sel!.truck.id)).map((s) => ({ s, leg: s.legs.filter((l) => l.truckId === sel!.truck.id).at(-1)! })).sort((a, b) => (b.leg.plannedArrival ?? '').localeCompare(a.leg.plannedArrival ?? '')) : []);
  const mine = $derived(sel && trips ? trips.filter((t) => tripTruck(t) === sel!.truck.id) : []);
  const selCosts = $derived(sel && mine.length ? costsByTruck(mine, [sel.truck])[0] ?? null : null);
  // V3-44: show the money only when something was recorded (no "USD 0.00 owed" on a truck with no price yet)
  const anyMoney = $derived(!!selCosts && (selCosts.agreed > 0 || selCosts.extras > 0 || selCosts.paid > 0 || selCosts.pending > 0));
  const missing = $derived(mine.filter((t) => t.agreedRecorded === false));
  const eta = (x: TruckRow) => (x.eta ? `${x.eta.state}${x.eta.hours ? ` ${hoursLabel(x.eta.hours)}` : ''}` : '');
  const other = (t: Trip) => t.costs.filter((c) => c.kind !== 'Transport').reduce((a, c) => a + ((c as { amountUsd?: number }).amountUsd ?? c.amount), 0);
</script>

<DetailDrawer bind:open width={640} title={sel ? `${sel.truck.reg} / ${sel.truck.trailer || '-'}` : ''}
  subtitle={sel ? [sel.provider?.name ?? '-', `${fmtNum(sel.truck.capacityCases)} cases`, `driver ${sel.driver ? `${sel.driver.name} (${sel.driver.phone})` : '-'}`, company.active === GROUP && sel.entityId ? companyLabel(sel.entityId) : ''].filter(Boolean).join(' · ') : ''}>
  {#snippet header()}{#if sel}<Badge tone={tone(sel.state)}>{stateLabel(sel.state)}</Badge>{/if}{/snippet}
  {#if sel}
    <div class="stack">
      <div class="facts">
        <div><span class="caption">Where now</span><strong>{sel.where}</strong>{#if sel.position?.at}<span class="caption">{sel.position.source === 'gps' ? 'GPS' : 'last check-in'} {ago(sel.position.at)}</span>{/if}</div>
        {#if sel.eta && !['Waiting', 'Idle'].includes(sel.state)}<div><span class="caption">ETA</span><strong>{fmtDateTime(sel.eta.eta)}</strong><span class="caption">{eta(sel)}</span></div>{/if}
        {#if sel.state === 'Waiting'}<div><span class="caption">Queue</span><strong>#{sel.queuePosition} at {lpName(sel.loadingPointId)}</strong><span class="caption">waiting {waitLabel(sel.waitingHours)}</span></div>{/if}
        <div><span class="caption">Last moved</span><strong>{sel.lastMoveAt ? fmtDateTime(sel.lastMoveAt) : '-'}</strong><span class="caption">{sel.daysSinceMove == null ? '-' : `${sel.daysSinceMove} days ago`}</span></div>
      </div>
      {#if sel.issues.length}<div class="issues">{#each sel.issues as i}<div class="row small"><TriangleAlert size={16} /><span><strong>{i.reason}</strong> · {i.place} · {fmtDateTime(i.at)}{#if i.newDueDate} · new due {fmtDate(i.newDueDate)}{/if}</span></div>{/each}</div>{/if}
      {#if selCosts && anyMoney}
        <div class="facts">
          <div><span class="caption">Agreed</span><strong>{usdText(selCosts.agreed)}</strong><span class="caption">{selCosts.trips} trip{selCosts.trips === 1 ? '' : 's'}{selCosts.notRecorded ? `, ${selCosts.notRecorded} without a price` : ''}</span></div>
          <div><span class="caption">Other costs</span><strong>{usdText(selCosts.extras)}</strong></div>
          <div><span class="caption">Paid</span><strong>{usdText(selCosts.paid)}</strong>{#if selCosts.pending}<span class="caption">{usdText(selCosts.pending)} waiting for approval</span>{/if}</div>
          <div><span class="caption">Balance</span><strong class:owed={selCosts.balance > 0}>{usdText(selCosts.balance)}</strong>{#if selCosts.perCase}<span class="caption">{usdText(selCosts.perCase, 2)} per case</span>{/if}</div>
        </div>
      {:else if trips && missing.length}
        <div class="note small">No transport price recorded for this truck yet.</div>
      {/if}
      <div>
        <div class="overline">Trips ({tripHist.length})</div>
        <ul class="trips">
          {#each tripHist.slice(0, 12) as h (h.s.id)}
            {@const t = (trips ?? []).find((x) => x.shipment.id === h.s.id)}
            <li>
              <div class="row between"><a class="mono" href="#/shipments/{h.s.id}" onclick={() => (open = false)}>{h.s.ref}</a><Badge status={h.s.status} /></div>
              <div class="caption">{lookup.route(h.leg.routeId)?.name ?? '-'} · {h.leg.departedAt ? `left ${fmtDate(h.leg.departedAt)}` : 'not left yet'} · {fmtNum(h.leg.lines.reduce((a, l) => a + l.loadedQty, 0))} cases</div>
              {#if t}
                {#if t.agreedRecorded === false}
                  {#if money}<button class="btn btn-ghost btn-sm nr" onclick={() => onagreed(t.shipment.id)}>Agreed price not recorded, record it</button>{:else}<span class="caption nr">Agreed price not recorded</span>{/if}
                {:else}
                  <div class="small">{[`Agreed ${usdText(t.transport)}`, other(t) ? `Other costs ${usdText(other(t))}` : '', `Balance ${usdText(Math.max(0, t.balance))}`].filter(Boolean).join(' · ')}</div>
                {/if}
              {/if}
            </li>
          {:else}<li class="caption">No trips yet.</li>{/each}
        </ul>
        {#if tripHist.length > 12}<p class="caption">Latest 12 of {tripHist.length} trips.{#if oncosts} <button class="btn btn-ghost btn-sm link" onclick={() => { open = false; oncosts(sel!.truck.reg); }}>See every trip in Costs</button>{/if}</p>{/if}
      </div>
    </div>
  {/if}
  {#snippet footer()}
    {#if sel?.shipmentId}<a class="btn btn-secondary" href="#/shipments/{sel.shipmentId}" onclick={() => (open = false)}>Open current shipment</a>{/if}
    {#if sel?.state === 'Waiting' && sel.loadingPointId}{@const lp = sel.loadingPointId}<button class="btn btn-secondary" onclick={() => { open = false; onqueue(lp); }}>Open the queue</button>{/if}
    <!-- V3-44: the agreed price shortcut stays in the drawer -->
    {#if money && missing.length}{@const id = missing[0].shipment.id}<button class="btn btn-secondary" onclick={() => onagreed(id)}>Record agreed price</button>{/if}
    {@render actions?.()}
    <button class="btn btn-primary" onclick={() => (open = false)}>Close</button>
  {/snippet}
</DetailDrawer>

<style>
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: var(--space-3); padding: var(--space-3); background: var(--surface-sunken); border-radius: var(--radius-md); }
  .facts div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .issues { padding: var(--space-2) var(--space-3); background: var(--danger-subtle); color: var(--danger); border-radius: var(--radius-md); }
  .note { padding: var(--space-2) var(--space-3); background: var(--warning-subtle); border-radius: var(--radius-md); }
  .owed { color: var(--danger); }
  .nr { color: var(--warning); font-weight: 600; }
  .trips { list-style: none; margin: var(--space-2) 0 0; padding: 0; display: flex; flex-direction: column; }
  .trips li { display: flex; flex-direction: column; gap: 2px; padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
  .trips li:last-child { border-bottom: 0; }
  .trips .btn { align-self: flex-start; padding-left: 0; }
  .link { padding: 0; color: var(--link); }
  .mono { white-space: nowrap; }
</style>
