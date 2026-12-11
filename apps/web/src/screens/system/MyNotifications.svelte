<script lang="ts">
  // V3-13 Settings & alerts → My notifications: what reaches me in the app, and email / SMS for money news.
  import { settings, type NotifyPrefs, type User } from '@btw/api';
  import { say } from '@btw/ui';
  import ErrorState from '../../components/ErrorState.svelte';
  import { watch } from '../../lib/load.svelte';
  import Switch from './Switch.svelte';
  import Mail from '@lucide/svelte/icons/mail';
  import MessageSquare from '@lucide/svelte/icons/message-square';
  import Bell from '@lucide/svelte/icons/bell';
  let { user }: { user: User; params?: unknown; section?: boolean } = $props();
  let mine = $state<NotifyPrefs | null>(null);
  let busy = $state('');
  const w = watch(async () => { mine = await settings.myNotify(); });
  async function setChannel(k: keyof NotifyPrefs, on: boolean) {
    busy = k;
    try { mine = await settings.setMyNotify({ [k]: on }); say(`${k === 'email' ? 'Email' : 'SMS'} turned ${on ? 'on' : 'off'}`); }
    catch (e) { say((e as Error).message); } finally { busy = ''; }
  }
</script>

<header class="sec-head"><h1>My notifications</h1></header>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if mine}
  <section class="card set">
    <div class="row-set"><Bell size={18} aria-hidden="true" />
      <div class="grow lbl">In the app</div><span class="muted small">Always on</span></div>
    <div class="row-set"><Mail size={18} aria-hidden="true" />
      <div class="grow lbl">Email for money news</div>
      <Switch on={mine.email} label="Email me money notifications" disabled={busy === 'email'} onchange={(v) => setChannel('email', v)} /></div>
    <div class="row-set"><MessageSquare size={18} aria-hidden="true" />
      <div class="grow lbl">SMS for money news</div>
      <Switch on={mine.sms} label="Text me money notifications" disabled={busy === 'sms'} onchange={(v) => setChannel('sms', v)} /></div>
  </section>
{/if}

<style>
  .sec-head { margin-bottom: var(--space-4); } .sec-head h1 { font-size: 24px; line-height: 30px; margin: 0; }
  .set { padding: var(--space-2) var(--space-5); }
  .row-set { display: flex; align-items: center; gap: 14px; padding: 12px 0; border-top: 1px solid var(--border); }
  .row-set:first-child { border-top: 0; }
  .grow { flex: 1; min-width: 0; } .lbl { font-weight: 600; } .small { font-size: 13px; }
</style>
