<script lang="ts">
  // V3-71 Settings & alerts → Office phone: the number drivers call from My trip ("Call the office"). Directors and the
  // system administrator. Stored with the money settings; empty = no call button.
  import { settings } from '@btw/api';
  import { say } from '@btw/ui';
  import ErrorState from '../../components/ErrorState.svelte';
  import { watch } from '../../lib/load.svelte';
  let { user: _u }: { user?: unknown; params?: unknown; section?: boolean } = $props();
  let saved = $state('');
  let phone = $state('');
  let busy = $state(false), error = $state('');
  const w = watch(async () => { saved = (await settings.money()).officePhone ?? ''; phone = saved; });
  async function save(e: SubmitEvent) {
    e.preventDefault();
    busy = true; error = '';
    try { saved = (await settings.setMoney({ officePhone: phone })).officePhone ?? ''; phone = saved; say(saved ? 'Office phone saved' : 'Office phone removed'); }
    catch (x) { error = (x as Error).message; } finally { busy = false; }
  }
</script>

<header class="sec-head"><h1>Office phone</h1></header>
<ErrorState error={w.error} onretry={w.retry} compact={w.loaded} />
{#if w.loaded}
  <form class="card set" onsubmit={save}>
    <label class="field" for="op-phone"><span>Phone number drivers call</span></label>
    <div class="row-set">
      <input id="op-phone" class="input" type="tel" inputmode="tel" autocomplete="tel" placeholder="+254 700 000 000" bind:value={phone} disabled={busy} />
      <button class="btn btn-primary" type="submit" disabled={busy || phone.trim() === saved}>Save</button>
    </div>
    {#if error}<p class="note bad" role="alert">{error}</p>{/if}
  </form>
{/if}

<style>
  .sec-head { margin-bottom: var(--space-4); } .sec-head h1 { font-size: 24px; line-height: 30px; margin: 0; }
  .set { padding: var(--space-4) var(--space-5); display: flex; flex-direction: column; gap: var(--space-2); max-width: 520px; }
  .field span { font-weight: 600; }
  .row-set { display: flex; align-items: center; gap: var(--space-3); }
  .row-set .input { flex: 1; min-width: 0; }
  .note.bad { margin: 0; padding: 10px 12px; border-radius: 10px; background: var(--danger-subtle); color: var(--danger); }
</style>
