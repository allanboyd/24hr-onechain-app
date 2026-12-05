<script lang="ts">
  // V3-40/41: a Home stat card: icon, big number with its unit, a coloured line, and an arrow to the page behind it.
  // tone: info (blue, buying), warning (amber, moving), success (green, goods and money in), danger (red, money out or late).
  import type { Component } from 'svelte';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
  let { href, tone = 'info', icon: Icon, label, value, unit = '', sub = '' }: { href: string; tone?: 'info' | 'warning' | 'success' | 'danger'; icon: Component<{ size?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>; label: string; value: string; unit?: string; sub?: string } = $props();
</script>

<a class="stat tone-{tone}" {href}>
  <span class="si"><Icon size={18} aria-hidden="true" /></span><ArrowUpRight class="go" size={16} aria-hidden="true" />
  <span class="lbl">{label}</span>
  <span class="vl"><b>{value}</b>{#if unit && value !== '-'}<small>{unit}</small>{/if}</span>
  {#if sub}<span class="sb">{sub}</span>{/if}
</a>

<style>
  .stat { --t: var(--info); --ts: var(--info-subtle); position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: var(--space-4); border: 1px solid color-mix(in srgb, var(--t) 28%, transparent); border-radius: var(--radius-lg); background: linear-gradient(135deg, color-mix(in srgb, var(--ts) 45%, var(--surface)), var(--ts)); color: var(--text); text-decoration: none; transition: box-shadow .15s, transform .15s; }
  .stat:hover { box-shadow: var(--elevation-2); transform: translateY(-1px); } .stat:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .stat .si { display: grid; place-items: center; width: 36px; height: 36px; margin-bottom: var(--space-3); border-radius: var(--radius-md); background: var(--surface); color: var(--t); box-shadow: 0 1px 2px rgb(0 0 0 / .06); }
  .stat :global(.go) { position: absolute; top: var(--space-4); right: var(--space-4); color: var(--text-muted); }
  .stat .lbl { font-size: 13px; font-weight: 600; color: var(--text-muted); }
  .stat .vl { display: flex; align-items: baseline; gap: 6px; min-width: 0; } .stat .vl b { font: 800 26px/1.2 var(--ff-display); font-variant-numeric: tabular-nums; } .stat .vl small { font-size: 13px; font-weight: 600; color: var(--text-muted); }
  .stat .sb { font-size: 12.5px; font-weight: 600; color: var(--t); line-height: 1.35; }
  .stat.tone-warning, .lane.tone-warning { --t: var(--warning); --ts: var(--warning-subtle); } .stat.tone-success, .lane.tone-success { --t: var(--success); --ts: var(--success-subtle); } .stat.tone-danger, .lane.tone-danger { --t: var(--danger); --ts: var(--danger-subtle); }
  .stat.tone-warning { --t: var(--warning); --ts: var(--warning-subtle); } .stat.tone-success { --t: var(--success); --ts: var(--success-subtle); } .stat.tone-danger { --t: var(--danger); --ts: var(--danger-subtle); }
</style>
