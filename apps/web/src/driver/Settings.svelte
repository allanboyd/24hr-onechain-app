<script lang="ts">
  // V3-74: driver Settings (from Profile): theme, location, call the office, SMS help, install, data waiting to send, version.
  import { mode, demo } from '@btw/api';
  import { outbox, type OutboxState } from '@btw/api/outbox';
  import { ago, say } from '@btw/ui';
  import { theme, type Theme } from '../lib/theme.svelte';
  import { pwa, install } from '../pwa/index.svelte';
  import type { LocationState } from './location';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import MapPinOff from '@lucide/svelte/icons/map-pin-off';
  import Phone from '@lucide/svelte/icons/phone';
  import MessageSquare from '@lucide/svelte/icons/message-square';
  import Download from '@lucide/svelte/icons/download';
  import Send from '@lucide/svelte/icons/send';
  let { sync, offline, officePhone, loc, perm, geo, onshare, sms }: {
    sync: OutboxState; offline: boolean; officePhone: string; loc: LocationState; perm: PermissionState | 'unknown'; geo: boolean; onshare: () => void;
    sms: { number: string; text: string } | null;
  } = $props();

  const themes: { v: Theme; label: string }[] = [{ v: 'light', label: 'Light' }, { v: 'dark', label: 'Dark' }, { v: '', label: 'Phone' }];
  const opLabel: Record<string, string> = { 'leg.pass': 'Check-in', 'leg.issue': 'Problem report', 'issue.fix': 'Moving again', positions: 'Location' };
  const locState = $derived(!geo ? 'none' : perm === 'denied' ? 'denied' : perm === 'granted' || loc === 'on' ? 'on' : 'ask');
  function turnOn() {
    onshare();
    try { navigator.geolocation.getCurrentPosition(() => {}, () => {}, { timeout: 30_000 }); } catch { /* the browser says no */ }
  }
  /** the build: the name of the app file ("index-AbC123.js" gives "AbC123"), "dev" while developing */
  const build = (() => { const s = [...document.querySelectorAll<HTMLScriptElement>('script[type=module][src]')].map((x) => /index-([\w-]+)\.js/.exec(x.src)?.[1]).find(Boolean); return s ?? 'dev'; })();
</script>

<section class="card">
  <div class="row"><h2>Theme</h2>
    <div class="seg" role="radiogroup" aria-label="Theme">{#each themes as t (t.v)}<button role="radio" aria-checked={theme.value === t.v} onclick={() => (theme.value = t.v)}>{t.label}</button>{/each}</div>
  </div>
</section>

<section class="card" aria-label="Location">
  <div class="row">
    <h2>{#if locState === 'on'}<MapPin size={18} class="ok" />{:else}<MapPinOff size={18} />{/if}Location</h2>
    {#if locState === 'on'}<span class="state ok">On</span>
    {:else if locState === 'ask'}<button class="btn btn-primary btn-sm" onclick={turnOn}>Turn on</button>
    {:else}<span class="state">Off</span>{/if}
  </div>
  {#if locState === 'denied'}<p class="small">Allow location for this site in the phone's browser settings, then open the app again.</p>
  {:else if locState === 'none'}<p class="small">This phone cannot share its location. Check in with the button.</p>{/if}
</section>

<section class="card" aria-label="Waiting to send">
  <div class="row"><h2>Waiting to send</h2>{#if sync.lastSync}<span class="caption">Sent {ago(sync.lastSync)}</span>{/if}</div>
  {#if sync.pending.length}
    <ul class="queue">{#each sync.pending as it (it.idempotencyKey)}<li><span>{opLabel[it.op] ?? it.op}</span><span class="caption">{ago(it.createdAt)}{#if it.error}{' · '}<span class="err">{it.error}</span>{/if}</span></li>{/each}</ul>
    <button class="btn btn-secondary btn-block" onclick={() => outbox.flush()} disabled={offline || sync.syncing}><Send size={16} />{offline ? 'Waiting for signal' : 'Send now'}</button>
  {:else}<p class="small muted">Nothing waiting</p>{/if}
</section>

{#if officePhone || sms}
  <section class="card" aria-label="Help">
    <h2>Help</h2>
    {#if officePhone}<a class="btn btn-secondary btn-block" href="tel:{officePhone}"><Phone size={18} />Call the office</a>{/if}
    {#if sms}<p class="small"><MessageSquare size={16} /> No data? SMS <a href="sms:{sms.number}?body={encodeURIComponent(sms.text)}"><strong>{sms.number}</strong></a>:</p><code>{sms.text}</code>{/if}
  </section>
{/if}

{#if pwa.canInstall}<button class="btn btn-secondary btn-block" onclick={install}><Download size={18} />Install the app</button>{/if}

<section class="card" aria-label="App">
  <div class="row"><h2>Version</h2><span class="caption mono">{build}</span></div>
  {#if mode === 'mock'}<button class="btn btn-ghost btn-sm" onclick={() => { demo.reset(); say('Demo data reset'); location.hash = '#/trip'; }}>Reset demo data</button>{/if}
</section>

<style>
  .card { background: var(--surface); border: 1px solid var(--card-border, var(--border)); border-radius: var(--radius-lg); padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); }
  h2 { font-size: var(--fs-h4); margin: 0; display: flex; align-items: center; gap: 8px; }
  h2 :global(svg) { color: var(--text-muted); }
  h2 :global(svg.ok), .state.ok { color: var(--success); }
  .state { font-weight: 700; color: var(--text-muted); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
  .small { font-size: var(--fs-body-sm); margin: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .muted { color: var(--text-muted); }
  .queue { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .queue li { display: flex; justify-content: space-between; }
  .err { color: var(--danger); }
  code { display: block; font: 700 17px var(--ff-mono); background: var(--surface-sunken); padding: 10px 12px; border-radius: var(--radius-md); }
  .seg { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius-full); overflow: hidden; }
  .seg button { border: 0; background: transparent; color: var(--text); padding: 6px 12px; font: 600 var(--fs-body-sm) var(--ff-body); cursor: pointer; }
  .seg button[aria-checked='true'] { background: var(--primary); color: var(--text-on-primary); }
  .btn :global(svg) { margin-right: 4px; }
</style>
