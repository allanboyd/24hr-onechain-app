<script lang="ts">
  import { dateText } from '@btw/ui';
  // V3-27 test mode: the accounts instead of the sign-in form, one tap signs in as that person. Shown only when the server
  // says test mode is on (TEST_LOGIN in its .env). With a key, it is asked once on this device. ?as=<username> signs in
  // by itself (once per link).
  import { auth, type TestAccount, type TestLoginStatus, type User } from '@btw/api';
  import { testSignIn } from '../lib/session.svelte';
  import { describe } from '../lib/errors';
  import { roleText } from '../lib/roles';
  import { allCompanies } from '../lib/companies';
  import CompanyMark from '../components/CompanyMark.svelte';
  import FlaskConical from '@lucide/svelte/icons/flask-conical';
  import KeyRound from '@lucide/svelte/icons/key-round';
  let { status, onpassword }: { status: TestLoginStatus; onpassword: () => void } = $props();

  const KEY = 'btw-test-key';
  const store = { get: () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } }, set: (v: string) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* this visit only */ } } };
  let key = $state(store.get()), typed = $state(''), error = $state(''), busy = $state('');
  let list = $state<TestAccount[] | null>(null);
  let q = $state('');
  const asked = new URLSearchParams(location.search).get('as');

  async function load() {
    error = '';
    if (status.needsKey && !key) return;
    try {
      list = await auth.testLogin.accounts(key || undefined);
      store.set(key);
      if (asked) { const u = new URL(location.href); u.searchParams.delete('as'); history.replaceState(null, '', u); await go(asked); }
    } catch (e) {
      const d = describe(e);
      if ((e as { status?: number }).status === 403) { key = ''; store.set(''); error = 'That is not the test key. Ask the person who turned test mode on.'; }
      else error = d.message;
    }
  }
  load();
  function enter(e: Event) { e.preventDefault(); key = typed.trim(); if (key) load(); }
  async function go(user: string) {
    busy = user; error = '';
    try { await testSignIn(user, key || undefined); }
    catch (e) { error = (e as { status?: number }).status === 404 ? `There is no account called ${user}.` : describe(e).message; }
    finally { busy = ''; }
  }
  const companies = allCompanies();
  const all = (u: TestAccount) => u.roles.includes('director') || u.roles.includes('admin') || u.entityIds.length >= companies.length;
  const shown = $derived((list ?? []).filter((u) => !q.trim() || `${u.name} ${u.username ?? ''} ${roleText(u.roles)}`.toLowerCase().includes(q.trim().toLowerCase())));
  const groups = $derived([
    { id: null as string | null, title: 'All companies', users: shown.filter((u) => !u.roles.includes('driver') && all(u)) },
    ...companies.map((c) => ({ id: c.id as string | null, title: c.name, users: shown.filter((u) => !u.roles.includes('driver') && !all(u) && u.entityIds[0] === c.id) })),
    { id: null, title: 'Drivers', users: shown.filter((u) => u.roles.includes('driver')) },
  ].filter((g) => g.users.length));
  const until = $derived(status.until ? dateText(status.until, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const role = (u: TestAccount) => roleText(u.roles as User['roles']);
</script>

<section class="tl" aria-labelledby="tl-h">
  <div class="tag"><FlaskConical size={18} aria-hidden="true" /><span><strong id="tl-h">Test mode</strong> Tap an account to sign in as that person. What you save is real data.{#if until}{" "}Ends {until}.{/if}</span></div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if status.needsKey && !key}
    <form class="stack" onsubmit={enter}>
      <label class="field"><span>Test key</span><input class="input big" type="password" autocomplete="off" bind:value={typed} /></label>
      <button class="btn btn-primary btn-lg btn-block"><KeyRound size={18} />Show the accounts</button>
    </form>
  {:else if !list}
    {#if error}<button type="button" class="btn btn-secondary" onclick={load}>Try again</button>{:else}<div class="skeleton" style="height:160px"></div>{/if}
  {:else}
    {#if list.length > 8}<input class="input" type="search" placeholder="Name or role" aria-label="Find an account" bind:value={q} />{/if}
    {#each groups as g (g.title)}
      <div class="gh"><CompanyMark entityId={g.id} size={18} /><strong class="small">{g.title}</strong></div>
      <div class="grid">
        {#each g.users as u (u.id)}
          <button type="button" class="one" onclick={() => go(u.id)} disabled={!!busy} aria-label="Sign in as {u.name}, {role(u)}">
            <span class="av" aria-hidden="true">{u.name.slice(0, 1)}</span>
            <span class="who"><strong>{u.name}</strong><span class="caption">{busy === u.id ? 'Signing in…' : role(u)}</span></span>
          </button>
        {/each}
      </div>
    {:else}<p class="muted">No account matches.</p>{/each}
  {/if}
  <button type="button" class="btn btn-ghost btn-block" onclick={onpassword}>Use a password instead</button>
</section>

<style>
  .tl { display: flex; flex-direction: column; gap: var(--space-3); }
  .tag { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-3); border-radius: var(--radius-md); background: var(--warning-subtle); color: var(--text); font-size: var(--fs-body-sm); }
  .tag :global(svg) { color: var(--warning); flex: none; margin-top: 1px; }
  .tag strong { margin-right: 4px; }
  .gh { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-1); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: var(--space-2); }
  .one { display: flex; align-items: center; gap: var(--space-3); min-height: 56px; padding: var(--space-2) var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
  .one:hover:not(:disabled) { border-color: var(--primary); background: var(--surface-sunken); }
  .one:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .one:disabled { opacity: .6; cursor: default; }
  .av { display: grid; place-items: center; flex: none; width: 36px; height: 36px; border-radius: 50%; background: var(--primary-subtle); color: var(--primary); font-weight: 700; }
  .who { display: flex; flex-direction: column; min-width: 0; }
</style>
