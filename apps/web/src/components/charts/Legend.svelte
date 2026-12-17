<script lang="ts" module>
  /** One legend entry. kind: rect = a colour swatch, line / dash / dot = a line style, tick = a short upright mark,
   *  symbol = a text glyph (▼, ●) in the colour. color takes any CSS colour or var(); else the chart slot. */
  export type LegendItem = { name: string; slot?: number; kind?: 'line' | 'rect' | 'dash' | 'dot' | 'tick' | 'symbol'; color?: string; symbol?: string };
</script>
<script lang="ts">
  // V3-83: the one chart legend (small, next to the chart): swatches, line styles and symbols, never "how it works" notes
  import { slot } from './scale';
  let { items, label = 'Legend' }: { items: LegendItem[]; label?: string } = $props();
  const colorOf = (it: LegendItem, i: number) => it.color ?? slot(it.slot ?? i);
</script>
<ul class="legend" aria-label={label}>
  {#each items as it, i (it.name)}<li>{#if it.kind === 'symbol'}<span class="sym" style:color={colorOf(it, i)} aria-hidden="true">{it.symbol ?? '●'}</span>{:else}<span class="k {it.kind ?? 'rect'}" style:background={it.kind === 'dash' || it.kind === 'dot' ? undefined : colorOf(it, i)} style:color={colorOf(it, i)}></span>{/if}{it.name}</li>{/each}
</ul>
<style>
  .legend { list-style: none; margin: var(--space-2) 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-4); font-size: var(--fs-caption); color: var(--text-muted); }
  .legend li { display: inline-flex; align-items: center; gap: 6px; }
  .k { display: inline-block; flex: none; width: 14px; height: 3px; border-radius: 2px; }
  .k.rect { width: 10px; height: 10px; border-radius: 2px; }
  .k.dash, .k.dot { background: none !important; height: 0; border-top: 2px dashed currentColor; } .k.dot { border-top-style: dotted; }
  .k.tick { width: 3px; height: 12px; border-radius: 1px; }
  .sym { font-size: 11px; line-height: 1; }
</style>
