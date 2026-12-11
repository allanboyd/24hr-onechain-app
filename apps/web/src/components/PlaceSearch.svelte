<script lang="ts" module>
  export type { PlaceHit } from '../lib/places';
</script>

<script lang="ts">
  // V3-52 (MD-1): one "Search a place" box. With a Google Maps key: Google Places Autocomplete (Places API New). Without
  // a key, or when Google fails: a free search (Photon, OpenStreetMap data; debounced, at least 3 letters, an older
  // request cancelled by a newer one) with its results in a list. Picking a place calls `onpick`.
  import { onDestroy, untrack } from 'svelte';
  import Search from '@lucide/svelte/icons/search';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import { loadGoogleMaps, mapsKey } from '../lib/google-maps';
  import { photonHit, PHOTON_URL, type PlaceHit } from '../lib/places';

  let { onpick, placeholder = 'Search a place', label = 'Search a place', provider = 'auto', near, autofocus = false }: {
    onpick: (p: PlaceHit) => void;
    placeholder?: string;
    label?: string;
    /** auto = Google when the key is set, else free; 'free' forces the free search (e.g. Google refused the key) */
    provider?: 'auto' | 'google' | 'free';
    /** results near here come first (the free search) */
    near?: { lat: number; lng: number } | null;
    autofocus?: boolean;
  } = $props();

  const uid = $props.id();
  let useGoogle = $state(untrack(() => provider !== 'free' && !!mapsKey()));
  $effect(() => { if (provider === 'free') useGoogle = false; });

  // ---- Google Places Autocomplete --------------------------------------------------------------------------------
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let gEl = $state<HTMLDivElement>();
  $effect(() => {
    const el = gEl;
    if (!el || !useGoogle) return;
    let gone = false;
    untrack(async () => {
      try {
        const maps = await loadGoogleMaps();
        const { PlaceAutocompleteElement } = await maps.importLibrary('places');
        if (gone) return;
        const ac = new PlaceAutocompleteElement({});
        ac.setAttribute('placeholder', placeholder);
        ac.setAttribute('aria-label', label);
        el.replaceChildren(ac);
        const take = async (place: any) => {
          await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location', 'addressComponents'] });
          if (!place.location) return;
          const part = (t: string) => place.addressComponents?.find((x: any) => x.types?.includes(t));
          const city = (part('locality') ?? part('postal_town') ?? part('administrative_area_level_2'))?.longText;
          const country = part('country');
          onpick({ name: place.displayName ?? '', label: place.formattedAddress ?? place.displayName ?? '', city, country: country?.longText, countryCode: country?.shortText, lat: place.location.lat(), lng: place.location.lng() });
        };
        ac.addEventListener('gmp-select', (e: any) => e.placePrediction && take(e.placePrediction.toPlace()));
        ac.addEventListener('gmp-placeselect', (e: any) => e.place && take(e.place)); // older versions of the element
      } catch { if (!gone) useGoogle = false; } // no key, refused or offline: the free search
    });
    return () => { gone = true; };
  });

  // ---- the free search (Photon) ---------------------------------------------------------------------------------
  let q = $state('');
  let hits = $state<PlaceHit[]>([]);
  let open = $state(false), busy = $state(false), msg = $state('');
  let active = $state(-1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ctrl: AbortController | null = null;

  async function run(text: string) {
    ctrl?.abort(); ctrl = new AbortController();
    const sig = ctrl.signal;
    busy = true; msg = '';
    try {
      const qs = new URLSearchParams({ q: text, limit: '6', lang: 'en' });
      if (near) { qs.set('lat', String(near.lat)); qs.set('lon', String(near.lng)); }
      const res = await fetch(`${PHOTON_URL}/api/?${qs}`, { signal: sig });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (sig.aborted) return;
      hits = (data.features ?? []).map(photonHit).filter(Boolean) as PlaceHit[];
      active = hits.length ? 0 : -1; open = true;
      msg = hits.length ? '' : 'No place found. Try a town or a country.';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      hits = []; open = true; msg = 'Place search is not available now. Tap the map or enter coordinates.';
    } finally { if (!sig.aborted) busy = false; }
  }
  function typed() {
    clearTimeout(timer);
    const t = q.trim();
    if (t.length < 3) { ctrl?.abort(); busy = false; hits = []; msg = ''; open = false; return; }
    timer = setTimeout(() => run(t), 300);
  }
  function pick(h: PlaceHit) { q = h.label; open = false; hits = []; onpick(h); }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); open = true; active = (active + 1) % hits.length; }
    else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); active = (active - 1 + hits.length) % hits.length; }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && hits[active]) pick(hits[active]); } // never submits the form
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); open = false; }
  }
  onDestroy(() => { clearTimeout(timer); ctrl?.abort(); });
</script>

{#if useGoogle}
  <div class="ps-google" bind:this={gEl}><span class="caption">Loading the place search…</span></div>
{:else}
  <div class="ps">
    <label class="sr-only" for="{uid}-q">{label}</label>
    <span class="ico" aria-hidden="true">{#if busy}<LoaderCircle size={16} class="spin" />{:else}<Search size={16} />{/if}</span>
    <!-- svelte-ignore a11y_autofocus -->
    <input id="{uid}-q" class="input" type="search" role="combobox" aria-autocomplete="list" aria-expanded={open && hits.length > 0} aria-controls="{uid}-list"
      aria-activedescendant={open && active >= 0 ? `${uid}-o${active}` : undefined} bind:value={q} oninput={typed} onkeydown={key} onblur={() => setTimeout(() => (open = false), 150)}
      onfocus={() => { if (hits.length) open = true; }} {placeholder} autocomplete="off" {autofocus} />
    {#if open && hits.length}
      <ul class="list" id="{uid}-list" role="listbox" aria-label="Places found">
        {#each hits as h, i (i)}
          <li id="{uid}-o{i}" role="option" aria-selected={i === active} class:on={i === active}>
            <button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => pick(h)}><strong>{h.name}</strong>{#if h.label !== h.name}<span>{h.label.slice(h.name.length).replace(/^,\s*/, '')}</span>{/if}</button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if msg}<p class="caption msg" role="status">{msg}</p>{/if}
  </div>
{/if}

<style>
  .ps { position: relative; }
  .ps .input { padding-left: 34px; }
  .ico { position: absolute; left: 10px; top: calc(var(--control-md) / 2 - 8px); display: inline-flex; color: var(--text-muted); pointer-events: none; }
  .ico :global(.spin) { animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  /* in the flow, not floating: dialogs clip anything that hangs out of them */
  .list { margin: var(--space-1) 0 0; padding: var(--space-1); list-style: none;
    background: var(--surface-raised); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--elevation-2); max-height: 280px; overflow-y: auto; }
  .list li button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; text-align: left; border: 0; background: none; color: var(--text); font: inherit; padding: var(--space-2); border-radius: var(--radius-sm); cursor: pointer; }
  .list li.on button, .list li button:hover { background: var(--surface-sunken); }
  .list li span { font-size: var(--fs-body-sm); color: var(--text-muted); }
  .msg { margin: var(--space-1) 0 0; }
  .ps-google :global(gmp-place-autocomplete) { width: 100%; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>
