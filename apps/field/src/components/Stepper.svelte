<script lang="ts">
  // Quantity entry: big ± buttons for small fixes, the number field selects on focus for fast typing (e.g. 2000).
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  let { value = $bindable(0), min = 0, max = Infinity, step = 1, label = '', invalid = false }: { value?: number; min?: number; max?: number; step?: number; label?: string; invalid?: boolean } = $props();
  const set = (v: number) => (value = Math.min(max, Math.max(min, Math.round(v || 0))));
</script>
<div class="stepper" role="group" aria-label={label}>
  <button type="button" aria-label="Decrease {label}" onclick={() => set(value - step)} disabled={value <= min}><Minus size={22} /></button>
  <input type="number" inputmode="numeric" {min} {value} aria-invalid={invalid} aria-label={label}
    onfocus={(e) => e.currentTarget.select()} onchange={(e) => set(+e.currentTarget.value)} />
  <button type="button" aria-label="Increase {label}" onclick={() => set(value + step)} disabled={value >= max}><Plus size={22} /></button>
</div>
<style>
  /* FA-5: 48 + 72 + 48 + gaps fits the loader's 190 px column at 390 px wide */
  .stepper { display: grid; grid-template-columns: 48px minmax(72px, 1fr) 48px; gap: var(--space-2); }
  button { height: 56px; border-radius: var(--radius-md); border: 1px solid var(--border-strong); background: var(--surface); color: var(--text); display: grid; place-items: center; cursor: pointer; }
  button:disabled { opacity: .35; }
  input { height: 56px; min-width: 0; padding: 0 4px; text-align: center; font: 700 22px var(--ff-body); font-variant-numeric: tabular-nums; border-radius: var(--radius-md); border: 1px solid var(--border-strong); background: var(--surface); color: var(--text); }
  input[aria-invalid='true'] { border-color: var(--danger); outline: 1px solid var(--danger); }
</style>
