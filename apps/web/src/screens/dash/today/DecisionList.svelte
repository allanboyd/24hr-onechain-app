<script lang="ts" module>
  import type { Component } from 'svelte';
  export type DecisionItem = { key: string; label: string; detail: string; count: number | null; severity: 'critical' | 'high' | 'medium' | 'low'; href: string; icon: Component<{ size?: number; 'aria-hidden'?: boolean | 'true' | 'false' }> };
  export const SEVERITY: Record<DecisionItem['severity'], string> = { critical: 'Critical', high: 'High', medium: 'Watch', low: 'Clear' };
</script>
<script lang="ts">
  // The decisions list of a Home (on the dark card): icon, what, why, state, count; the worst first is the caller's order.
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  let { items }: { items: DecisionItem[] } = $props();
</script>

<ul class="dec">
  {#each items as x (x.key)}{@const Icon = x.icon}
    <li class="sev-{x.severity}"><a href={x.href}>
      <span class="ic"><Icon size={16} aria-hidden="true" /></span>
      <span class="tx"><b>{x.label}</b><span>{x.detail}</span></span>
      <span class="st">{SEVERITY[x.severity]}</span>
      <span class="ct"><b>{x.count ?? '-'}</b></span>
      <ChevronRight size={15} class="chev" aria-hidden="true" />
    </a></li>
  {/each}
</ul>

<style>
  .dec { display: grid; grid-template-columns: 1fr; }
  .dec { list-style: none; margin: 0; padding: 0; }
  .dec li { border-top: 1px solid color-mix(in srgb, var(--text-on-primary) 22%, transparent); }
  .dec li:first-child { border-top: 0; }
  .dec a { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto auto 14px; align-items: center; gap: var(--space-2); padding: 8px 0; color: var(--text-on-primary); text-decoration: none; }
  .dec a:hover b { text-decoration: underline; }
  .dec :global(.chev) { color: var(--text-on-primary-muted); }
  .dec .ic { display: grid; place-items: center; width: 30px; height: 30px; border-radius: var(--radius-md); background: color-mix(in srgb, currentColor 18%, transparent); }
  .dec .sev-critical .ic, .dec .sev-critical .st, .dec .sev-critical .ct b { color: color-mix(in srgb, var(--danger) 62%, white); }
  .dec .sev-high .ic, .dec .sev-high .st, .dec .sev-high .ct b { color: var(--warning-solid); }
  .dec .sev-medium .ic, .dec .sev-medium .st, .dec .sev-medium .ct b { color: color-mix(in srgb, var(--warning-solid) 68%, white); }
  .dec .sev-low .ic, .dec .sev-low .st, .dec .sev-low .ct b { color: color-mix(in srgb, var(--success) 52%, white); }
  /* Urgency, read on the navy card in light mode and the blue card in dark mode. */
  :global([data-theme='dark']) .dec .sev-critical .ic, :global([data-theme='dark']) .dec .sev-critical .st, :global([data-theme='dark']) .dec .sev-critical .ct b { color: var(--danger); }
  :global([data-theme='dark']) .dec .sev-high .ic, :global([data-theme='dark']) .dec .sev-high .st, :global([data-theme='dark']) .dec .sev-high .ct b { color: var(--warning-solid); }
  :global([data-theme='dark']) .dec .sev-medium .ic, :global([data-theme='dark']) .dec .sev-medium .st, :global([data-theme='dark']) .dec .sev-medium .ct b { color: var(--on-primary-accent); }
  :global([data-theme='dark']) .dec .sev-low .ic, :global([data-theme='dark']) .dec .sev-low .st, :global([data-theme='dark']) .dec .sev-low .ct b { color: var(--success); }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .dec .sev-critical .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-critical .st,
    :global(:root:not([data-theme='light'])) .dec .sev-critical .ct b { color: var(--danger); }
    :global(:root:not([data-theme='light'])) .dec .sev-high .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-high .st,
    :global(:root:not([data-theme='light'])) .dec .sev-high .ct b { color: var(--warning-solid); }
    :global(:root:not([data-theme='light'])) .dec .sev-medium .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-medium .st,
    :global(:root:not([data-theme='light'])) .dec .sev-medium .ct b { color: var(--on-primary-accent); }
    :global(:root:not([data-theme='light'])) .dec .sev-low .ic,
    :global(:root:not([data-theme='light'])) .dec .sev-low .st,
    :global(:root:not([data-theme='light'])) .dec .sev-low .ct b { color: var(--success); }
  }
  .tx { display: flex; flex-direction: column; min-width: 0; font-size: 11px; color: var(--text-on-primary-muted); }
  .tx b { font-size: 13px; font-weight: 600; color: var(--text-on-primary); line-height: 1.3; }
  .tx > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
  .st { justify-self: end; padding: 0; border-radius: 0; font-size: 12px; font-weight: 700; background: transparent; }
  .ct b { font-size: 16px; font-variant-numeric: tabular-nums; }
</style>
