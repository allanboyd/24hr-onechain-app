<script lang="ts">
  // V3-52 (MD-5): a size with its unit (ml, cl, L). `value` is the number in the chosen unit, `ml` the same size in whole
  // ml (what is saved and what every calculation uses). Bind `ml` and `unit` (and `value` when the form wants it).
  // Picking another unit keeps the typed number ("1" then "L" = 1000 ml). In a grid pass `label` for screen readers
  // and `compact` (no visible label).
  import { sizeFromMl, sizeToMl } from '@btw/api/rules';
  import { unitChoices } from '@btw/api/static-data';
  import { onChange, ref, type SizeUnit } from '@btw/api';

  let {
    ml = $bindable(''), unit = $bindable('ml'), value = $bindable(), label = 'Size', help, compact = false, invalid = false, disabled = false, id, error,
  }: {
    ml?: number | '';
    unit?: SizeUnit;
    value?: number | '';
    label?: string;
    /** a line under the field, e.g. "1 L = 1000 ml" */
    help?: string;
    /** no visible label (grids): `label` still names both controls */
    compact?: boolean;
    invalid?: boolean;
    disabled?: boolean;
    id?: string;
    /** a message under the field (also marks it invalid) */
    error?: string;
  } = $props();

  const uid = $props.id();
  const nid = $derived(id ?? `${uid}-n`);
  const toMl = (v: number | '' | undefined, u: SizeUnit): number | '' => (v === '' || v === undefined || !Number.isFinite(v) ? '' : sizeToMl(v, u));
  // the shown number follows `ml` when it changes from outside (a paste, a record opened); not while typing
  $effect.pre(() => {
    const m = ml, u = unit;
    if (toMl(value, u) !== m) value = m === '' || m === undefined || m === null ? '' : sizeFromMl(Number(m), u);
  });
  function typed(e: Event) {
    const t = e.currentTarget as HTMLInputElement;
    value = t.value === '' ? '' : t.valueAsNumber;
    ml = toMl(value, unit);
  }
  function picked(e: Event) {
    unit = (e.currentTarget as HTMLSelectElement).value as SizeUnit;
    ml = toMl(value, unit);
  }
  const bad = $derived(invalid || !!error);
  // V3-65 (UM-3): the units on in Settings, plus the one this size already has (a good edited after its unit was turned off)
  let v = $state(0);
  $effect(() => onChange(() => v++));
  const units = $derived.by(() => { void v; return unitChoices(ref().sizeUnits, unit); });
</script>

<div class="field size" class:compact>
  {#if !compact}<label class="label" for={nid}>{label}</label>{/if}
  <div class="pair">
    <input class="input num" id={nid} type="number" min="0" step="any" inputmode="decimal" value={value ?? ''} oninput={typed} aria-label={compact ? label : undefined}
      aria-invalid={bad} aria-describedby={error || help ? `${nid}-d` : undefined} {disabled} />
    <select class="input unit" value={unit} onchange={picked} aria-label="{label}: unit" {disabled}>
      {#each units as u (u)}<option value={u}>{u}</option>{/each}
    </select>
  </div>
  {#if error}<span class="err" id="{nid}-d">{error}</span>{:else if help}<span class="caption" id="{nid}-d">{help}</span>{/if}
</div>

<style>
  .pair { display: flex; min-width: 0; }
  .pair .input { border-radius: var(--radius-md) 0 0 var(--radius-md); min-width: 0; flex: 1 1 auto; }
  .pair .unit { flex: 0 0 4.5rem; width: 4.5rem; border-radius: 0 var(--radius-md) var(--radius-md) 0; margin-left: -1px; padding-right: 26px; background-position: calc(100% - 15px) 52%, calc(100% - 10px) 52%; } /* MD-9: the two strokes of the arrow */
  .input[aria-invalid='true'] { border-color: var(--danger); }
  .compact .input { height: var(--control-sm); padding-left: var(--space-2); }
  .compact .unit { flex-basis: 4rem; width: 4rem; }
  .err { color: var(--danger); font-size: var(--fs-caption); }
</style>
