<script lang="ts">
  // V3-51 (RC-4): add or edit a checkpoint (loading, weighbridge, town, border). The pin is optional; warehouse
  // checkpoints are kept by the warehouse form. Same rules as the API and the demo (rules.validateCheckpoint).
  import { masterdata, ref, type Checkpoint, type CheckpointInput } from '@btw/api';
  import { CHECKPOINT_KINDS, CHECKPOINT_RADIUS, validateCheckpoint } from '@btw/api/rules';
  import { say } from '@btw/ui';
  import { describe } from '../../lib/errors';
  import LocationPicker from '../LocationPicker.svelte';

  let dlg = $state<HTMLDialogElement>();
  let id = $state<string | null>(null);
  type Form = { name: string; kind: CheckpointInput['kind']; country: string; lat: number | null; lng: number | null; radiusM: number | '' };
  let f = $state<Form>(blank());
  let touched = $state(false), busy = $state(false), serverErr = $state(''), key = $state(0);
  let done: ((c: Checkpoint | null) => void) | null = null;
  const KIND_LABEL: Record<CheckpointInput['kind'], string> = { loading: 'Loading point', weighbridge: 'Weighbridge', town: 'Town', border: 'Border' };

  function blank(): Form { return { name: '', kind: 'town', country: '', lat: null, lng: null, radiusM: CHECKPOINT_RADIUS.default }; }
  const input = () => ({ name: f.name, kind: f.kind, country: f.country, lat: f.lat, lng: f.lng, radiusM: f.radiusM === '' ? undefined : Number(f.radiusM) });
  const errors = $derived(validateCheckpoint(input(), ref().checkpoints, id));
  const countries = $derived([...new Set(ref().checkpoints.map((c) => c.country).filter(Boolean))].sort());

  /** Opens the form; resolves with the saved checkpoint, or null when closed without saving. */
  export function open(cp: Checkpoint | null, prefill: Partial<Form> = {}): Promise<Checkpoint | null> {
    id = cp?.id ?? null; touched = false; serverErr = ''; key++;
    f = cp ? { name: cp.name, kind: cp.kind === 'warehouse' ? 'town' : cp.kind, country: cp.country, lat: cp.lat, lng: cp.lng, radiusM: cp.radiusM } : { ...blank(), ...prefill };
    dlg?.showModal();
    return new Promise((res) => { done = res; });
  }
  function finish(c: Checkpoint | null) { dlg?.close(); done?.(c); done = null; }
  async function save(e: Event) {
    e.preventDefault(); touched = true;
    if (errors.length) return;
    busy = true; serverErr = '';
    try {
      const x = await masterdata.saveCheckpoint(id, $state.snapshot(input()) as CheckpointInput);
      say(`${x.name} ${id ? 'saved' : 'added'}`); finish(x);
    } catch (err) { serverErr = describe(err).message; } finally { busy = false; }
  }
  function place(p: { name?: string; country?: string }) {
    if (!f.name.trim() && p.name) f.name = p.name;
    if (!f.country.trim() && p.country) f.country = p.country;
  }
</script>

<dialog class="sheet form-wide" bind:this={dlg} onclose={() => { done?.(null); done = null; }} aria-labelledby="cpd-title">
  <form onsubmit={save} novalidate>
    <div class="fw-head"><h3 id="cpd-title">{id ? 'Edit checkpoint' : 'Add checkpoint'}</h3></div>
    <div class="fw-body">
      <div class="fw-cols">
        <div class="fw-col">
          <section class="fw-sec" aria-label="Checkpoint">
            <h4>Checkpoint</h4>
            <label class="field full"><span>Name</span><input class="input" bind:value={f.name} placeholder="e.g. Busia border" maxlength="80" /></label>
            <label class="field"><span>Type</span><select class="select" bind:value={f.kind}>{#each CHECKPOINT_KINDS as k}<option value={k}>{KIND_LABEL[k]}</option>{/each}</select></label>
            <label class="field"><span>Country</span><input class="input" bind:value={f.country} placeholder="e.g. Kenya or KE" list="cpd-countries" maxlength="40" /></label>
            <label class="field"><span>Radius (m)</span><input class="input num" type="number" min={CHECKPOINT_RADIUS.min} max={CHECKPOINT_RADIUS.max} step="50" bind:value={f.radiusM} /></label>
          </section>
        </div>
        <div class="fw-col">
          <section class="fw-sec" aria-label="Location">
            <h4>Location</h4>
            <div class="full">{#key key}<LocationPicker bind:lat={f.lat} bind:lng={f.lng} radiusM={f.radiusM === '' ? undefined : Number(f.radiusM)} onplace={place} />{/key}</div>
          </section>
        </div>
      </div>
      <datalist id="cpd-countries">{#each countries as c}<option value={c}></option>{/each}</datalist>
      {#if (touched || id) && errors.length}<ul class="errs" role="alert">{#each errors as e}<li>{e}</li>{/each}</ul>{/if}
      {#if serverErr}<p class="errs" role="alert">{serverErr}</p>{/if}
    </div>
    <div class="fw-foot"><button type="button" class="btn btn-ghost" onclick={() => finish(null)}>Cancel</button><button class="btn btn-primary" disabled={busy}>{id ? 'Save changes' : 'Add checkpoint'}</button></div>
  </form>
</dialog>

<style>
  /* the layout is the shared .form-wide in packages/ui base.css */
  .full { grid-column: 1 / -1; }
  .errs { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6); border-radius: var(--radius-md); background: var(--danger-subtle); color: var(--danger); }
  p.errs { padding-left: var(--space-3); }
</style>
