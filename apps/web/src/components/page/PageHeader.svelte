<script lang="ts">
  // Page header for every page type: overline and title only (no description under the title, docs/LANGUAGE.md), the
  // actions on the right: the "Analysis" button (work pages), secondary actions, then the primary action. On phones the
  // actions drop under the title.
  import type { Snippet } from 'svelte';
  import AnalysisLink from './AnalysisLink.svelte';
  let { title, overline = '', analysis, analysisLabel, primary, secondary, children }: {
    title: string;
    /** section name above the title, e.g. "Logistics" */ overline?: string;
    /** Reports tab key for the "Analysis" button (work pages) */ analysis?: string;
    analysisLabel?: string;
    /** the one primary action (e.g. <ActionInCompany> or a .btn-primary link) */ primary?: Snippet;
    /** secondary actions (e.g. "Map view", Export) shown before the primary */ secondary?: Snippet;
    /** extra line under the title (badges, freshness) */ children?: Snippet;
  } = $props();
</script>

<header class="ph">
  <div class="txt">
    {#if overline}<div class="overline">{overline}</div>{/if}
    <h1>{title}</h1>
    {#if children}<div class="extra">{@render children()}</div>{/if}
  </div>
  {#if primary || secondary || analysis}
    <div class="acts">
      {#if analysis}<AnalysisLink group={analysis} label={analysisLabel} />{/if}
      {#if secondary}{@render secondary()}{/if}
      {#if primary}{@render primary()}{/if}
    </div>
  {/if}
</header>

<style>
  .ph { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--space-3) var(--space-4); flex-wrap: wrap; margin-bottom: var(--space-4); }
  .txt { min-width: 0; flex: 1 1 360px; display: flex; flex-direction: column; gap: 2px; }
  h1 { margin: 0; }
  .extra { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin-top: var(--space-1); }
  .acts { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; justify-content: flex-end; }
  @media (max-width: 600px) {
    h1 { font-size: var(--fs-h2); line-height: var(--lh-h2); }
    .txt { flex-basis: 100%; }
    .acts { justify-content: flex-start; width: 100%; }
  }
</style>
