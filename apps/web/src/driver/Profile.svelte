<script lang="ts">
  // V3-74: the driver's profile: who, which companies, the usual truck, trip totals, Settings and sign out.
  import { ref, type Driver, type User } from '@btw/api';
  import CompanyMark from '../components/CompanyMark.svelte';
  import { tripTotals, usualTruck, companiesOf, type DriverTrip } from './trips';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Settings from '@lucide/svelte/icons/settings';
  import Bell from '@lucide/svelte/icons/bell';
  import Phone from '@lucide/svelte/icons/phone';
  import LogOut from '@lucide/svelte/icons/log-out';
  let { user, driver, trips, officePhone, unread = 0, onlogout }: { user: User; driver: Driver | null; trips: DriverTrip[]; officePhone: string; unread?: number; onlogout: () => void } = $props();

  const totals = $derived(tripTotals(trips));
  const truck = $derived(usualTruck(trips));
  const companies = $derived(companiesOf(trips).map((id) => ref().entities.find((e) => e.id === id)).filter((e) => !!e));
  const initials = $derived(user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase());
  const phone = $derived(driver?.phone || user.phone || '-');
</script>

<section class="card me" aria-label="Driver">
  <span class="avatar" aria-hidden="true">{initials}</span>
  <div class="grow"><h2>{driver?.name ?? user.name}</h2><div class="caption">Driver · {phone}</div></div>
</section>

<div class="stats">
  <div class="stat"><strong>{totals.done.toLocaleString('en-US')}</strong><span class="caption">Trips done</span></div>
  <div class="stat"><strong>{totals.month.toLocaleString('en-US')}</strong><span class="caption">This month</span></div>
</div>

<dl class="card details">
  <div><dt>{companies.length > 1 ? 'Companies' : 'Company'}</dt><dd class="cos">{#each companies as c (c.id)}<span class="co"><CompanyMark entityId={c.id} size={18} />{c.name}</span>{:else}-{/each}</dd></div>
  <div><dt>Usual truck</dt><dd class="mono">{truck ? truck.reg : '-'}</dd></div>
  {#if driver?.licence}<div><dt>Licence</dt><dd class="mono">{driver.licence}</dd></div>{/if}
</dl>

<nav class="card list" aria-label="More">
  <a href="#/profile/notices"><Bell size={18} /><span class="grow">Notices</span>{#if unread}<span class="n">{unread}</span>{/if}<ChevronRight size={18} /></a>
  <a href="#/profile/settings"><Settings size={18} /><span class="grow">Settings</span><ChevronRight size={18} /></a>
  {#if officePhone}<a href="tel:{officePhone}"><Phone size={18} /><span class="grow">Call the office</span><span class="caption mono">{officePhone}</span></a>{/if}
  <button onclick={onlogout}><LogOut size={18} /><span class="grow">Sign out</span></button>
</nav>

<style>
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); }
  .me { display: flex; align-items: center; gap: var(--space-3); }
  .me h2 { margin: 0; font-size: var(--fs-h3); }
  .avatar { width: 56px; height: 56px; border-radius: 50%; background: var(--primary); color: var(--text-on-primary); display: grid; place-items: center; font: 700 20px var(--ff-display); flex: none; }
  .grow { flex: 1; min-width: 0; }
  .stats { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
  .stat { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: 12px 14px; display: flex; flex-direction: column; }
  .stat strong { font: 700 28px/1.1 var(--ff-display); }
  .details { margin: 0; display: flex; flex-direction: column; gap: 0; padding: 0 var(--space-4); }
  .details div { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); padding: 12px 0; }
  .details div + div { border-top: 1px solid var(--border); }
  dt { color: var(--text-muted); font-size: var(--fs-body-sm); }
  dd { margin: 0; font-weight: 600; text-align: right; }
  .cos { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .co { display: inline-flex; align-items: center; gap: 6px; }
  .list { display: flex; flex-direction: column; padding: 0; overflow: hidden; }
  .list a, .list button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: var(--space-3); padding: 14px var(--space-4); color: var(--text); cursor: pointer; font-weight: 600; }
  .list > * + * { border-top: 1px solid var(--border); }
  .list :global(svg) { color: var(--text-muted); flex: none; }
  .n { min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; display: grid; place-items: center; background: var(--danger-solid, var(--danger)); color: var(--text-on-danger, #fff); font: 700 12px/1 var(--ff-body); }
  .list button { color: var(--danger); } .list button :global(svg) { color: var(--danger); }
  .list a:focus-visible, .list button:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
</style>
