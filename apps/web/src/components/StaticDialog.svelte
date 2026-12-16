<script lang="ts" module>
  export type StaticKind = 'entity' | 'supplier' | 'product' | 'receiving-company';
</script>
<script lang="ts">
  // docs/12 A-05: add / edit / deactivate companies, suppliers, goods and receiving companies (Kabonge, directors).
  // Live validation with the same rules the API and the mock run (packages/api rules validate*); every save is in the audit log.
  import { tick } from 'svelte';
  import { supplierChoices, supplierName } from '../lib/planning';
  import { masterdata, ref, type Entity, type Product, type ReceivingCompany, type Supplier } from '@btw/api';
  import { supplierEmails, CURRENCIES, MASTER_LIMITS, PRODUCT_CATEGORIES, validateEntity, validateProduct, validateReceivingCompany, validateSupplier } from '@btw/api/static-data';
  import { say } from '@btw/ui';
  import { describe } from '../lib/errors';
  import { restore } from '../lib/session.svelte';
  import { logoDataUrl } from '../lib/upload';
  import { company } from '../lib/company.svelte';
  import { companyBrand } from '../lib/companies';
  import FileDrop from './FileDrop.svelte';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import LocationPicker from './LocationPicker.svelte';
  import EmailChips from './EmailChips.svelte';
  import { fillFromPlace } from '../lib/place-fill';
  // V3-52 (MD-4 MD-5): goods have a size with its unit; the package label is built from the case, not typed
  import SizeInput from './SizeInput.svelte';
  // V3-56 (GP-2): Category and Brand are search selects with add, as in the rows form
  import SearchSelect from './SearchSelect.svelte';
  import { brandOptions, categoryOptions } from '../lib/search-select';
  import { categoryValue } from '../lib/products';
  import { defaultSizeUnit, packLabel } from '@btw/api/rules';
  import { unitChoices } from '@btw/api/static-data';
  import type { SizeUnit } from '@btw/api';
  const CATEGORY_NAMES: Record<string, string> = { spirits: 'Spirits', beer: 'Beer', wine: 'Wine', rtd: 'RTD & other' };
  let openCount = $state(0);
  let sizeUnit = $state<SizeUnit>('ml'); // goods: the unit the size is shown and typed in

  let dlg = $state<HTMLDialogElement>();
  let kind = $state<StaticKind>('entity');
  let id = $state<string | null>(null);
  let busy = $state(false);
  let serverErr = $state('');
  let touched = $state(false);
  // one flat form for every kind (only the fields of `kind` are used)
  let f = $state({ code: '', name: '', shortName: '', poPrefix: '', email: '', tagline: '', reportingCurrency: 'USD', address: '', phones: '',
    logo: '', website: '', footerLine: '', kraPin: '', registrationNo: '', registeredOffice: '', primary: '#062953', accent: '#FE7514',
    city: '', country: '', emails: [] as string[], lat: null as number | null, lng: null as number | null,
    sku: '', brand: '', pack: '', unitsPerCase: 24 as number | '', sizeMl: 330 as number | '', supplierId: '', category: '', price: '' as number | '',
    countries: '', active: true });

  const TITLE: Record<StaticKind, string> = { entity: 'company', supplier: 'supplier', product: 'goods item', 'receiving-company': 'receiving company' };
  const lines = (s: string) => s.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
  const num = (v: number | '') => (v === '' || v === null || v === undefined ? undefined : Number(v));

  function input() {
    if (kind === 'entity') return { code: f.code, name: f.name, shortName: f.shortName, poPrefix: f.poPrefix || undefined, email: f.email, tagline: f.tagline, reportingCurrency: f.reportingCurrency as Entity['reportingCurrency'], address: lines(f.address), phones: lines(f.phones), active: f.active,
      logo: f.logo || null, website: f.website, footerLine: f.footerLine, kraPin: f.kraPin, registrationNo: f.registrationNo, registeredOffice: f.registeredOffice, colors: { primary: f.primary, accent: f.accent } };
    if (kind === 'supplier') return { code: f.code, name: f.name, city: f.city, country: f.country, emails: f.emails, lat: f.lat, lng: f.lng, active: f.active };
    if (kind === 'product') return { sku: f.sku, brand: f.brand, unitsPerCase: num(f.unitsPerCase), sizeMl: num(f.sizeMl), sizeUnit, supplierId: f.supplierId, category: f.category || null, ...(num(f.price) !== undefined ? { price: num(f.price) } : {}), active: f.active };
    return { name: f.name, countries: lines(f.countries), active: f.active };
  }
  const errors = $derived.by(() => {
    const r = ref(); const v = input() as never;
    if (kind === 'entity') return validateEntity(v, r.entities, id);
    if (kind === 'supplier') return validateSupplier(v, r.suppliers, id);
    if (kind === 'product') return validateProduct(v, { products: r.products, supplierIds: r.suppliers.map((s) => s.id) }, id);
    return validateReceivingCompany(v, r.receivingCompanies, id);
  });

  export function open(k: StaticKind, rec: Entity | Supplier | Product | ReceivingCompany | null) {
    kind = k; id = rec?.id ?? null; serverErr = ''; touched = false; openCount++; placeAuto = { city: '', country: '' };
    const r = ref();
    const base = { code: '', name: '', shortName: '', poPrefix: '', email: '', tagline: '', reportingCurrency: 'USD', address: '', phones: '', logo: '', website: '', footerLine: '', kraPin: '', registrationNo: '', registeredOffice: '', primary: '#062953', accent: '#FE7514', city: '', country: '', emails: [] as string[], lat: null as number | null, lng: null as number | null,
      sku: '', brand: '', pack: '', unitsPerCase: 24 as number | '', sizeMl: 330 as number | '', supplierId: r.suppliers[0]?.id ?? '', category: '', price: '' as number | '', countries: '', active: true };
    if (rec && k === 'entity') { const e = rec as Entity; f = { ...base, code: e.code, name: e.name, shortName: e.shortName, poPrefix: e.poPrefix, email: e.email, tagline: e.tagline, reportingCurrency: e.reportingCurrency, address: e.address.join('\n'), phones: e.phones.join(', '), active: e.active !== false,
      logo: e.logo ?? '', website: e.website ?? '', footerLine: e.footerLine, kraPin: known(e.kraPin), registrationNo: known(e.registrationNo), registeredOffice: known(e.registeredOffice), primary: e.colors.primary, accent: e.colors.accent }; }
    else if (rec && k === 'supplier') { const s = rec as Supplier; const cp = r.checkpoints.find((c) => c.id === s.checkpointId); f = { ...base, code: s.code, name: s.name, city: s.city, country: s.country, emails: supplierEmails(s), lat: cp?.lat ?? null, lng: cp?.lng ?? null, active: s.active !== false }; }
    else if (rec && k === 'product') { const p = rec as Product; f = { ...base, sku: p.sku, brand: p.brand, pack: p.pack, unitsPerCase: p.unitsPerCase, sizeMl: p.sizeMl, supplierId: p.supplierId, category: p.category ?? '', price: r.priceList.find((x) => x.productId === p.id)?.price ?? '', active: p.active !== false }; }
    else if (rec) { const c = rec as ReceivingCompany; f = { ...base, name: c.name, countries: c.countries.join(', '), active: c.active !== false }; }
    else f = base;
    sizeUnit = rec && k === 'product' ? ((rec as Product).sizeUnit ?? defaultSizeUnit((rec as Product).sizeMl)) : unitChoices(r.sizeUnits)[0]; // V3-65: the first unit on
    dlg?.showModal();
  }
  // V3-52 (MD-1): a picked place fills city and country, never over what the person typed
  let placeAuto = { city: '', country: '' };
  function pickPlace(p: { name?: string; city?: string; country?: string }) {
    const r = fillFromPlace({ city: f.city, country: f.country }, placeAuto, p);
    f.city = r.fields.city; f.country = r.fields.country; placeAuto = r.auto;
  }
  const known = (x?: string | null) => (x && !/confirm/i.test(x) ? x : '');
  async function pickLogo(e: Event) {
    const el = e.target as HTMLInputElement; const file = el.files?.[0]; if (!file) return;
    serverErr = ''; try { f.logo = await logoDataUrl(file); } catch (err) { serverErr = (err as Error).message; }
  }
  /** what shows now: the picture picked, or the one the company already has */
  const shownLogo = $derived(f.logo || (kind === 'entity' && id ? (ref().entities.find((x) => x.id === id)?.logo ? '' : companyBrand(id).logo ?? '') : ''));
  async function save(e: Event) {
    e.preventDefault(); touched = true;
    if (errors.length) { await tick(); dlg?.querySelector('.errs')?.scrollIntoView({ block: 'nearest' }); return; }
    busy = true; serverErr = '';
    try {
      const v = $state.snapshot(input()) as never;
      const x = kind === 'entity' ? await masterdata.saveEntity(id, v) : kind === 'supplier' ? await masterdata.saveSupplier(id, v) : kind === 'product' ? await masterdata.saveProduct(id, v) : await masterdata.saveReceivingCompany(id, v);
      if (kind === 'entity') { await restore(); company.rev++; } // the company list at the top follows at once
      dlg?.close(); say(`${'name' in x ? x.name : (x as Product).brand} ${id ? 'saved' : 'added'}`);
    } catch (err) { serverErr = describe(err).message; } finally { busy = false; }
  }
  const wide = $derived(kind === 'entity' || kind === 'supplier');
  const room = $derived(kind === 'entity' ? `${ref().entities.length} of ${MASTER_LIMITS.entities} companies` : kind === 'supplier' ? `${ref().suppliers.length} of ${MASTER_LIMITS.suppliers} suppliers` : '');
</script>

<dialog class="sheet form-wide sd" class:fw-narrow={!wide} bind:this={dlg} aria-label="{id ? 'Edit' : 'Add'} {TITLE[kind]}">
  <form onsubmit={save} novalidate>
    <div class="fw-head"><h3>{id ? 'Edit' : 'Add'} {TITLE[kind]}</h3>{#if room && !id}<span class="caption">{room}</span>{/if}</div>
    <div class="fw-body">
    {#if kind === 'entity'}
      <div class="fw-cols">
        <div class="fw-col">
          <section class="fw-sec" aria-label="Company">
            <h4>Company</h4>
            <div class="field full"><span>Logo</span>
              <div class="logo">
                <span class="pic">{#if shownLogo}<img src={shownLogo} alt="Company logo" />{:else}<ImagePlus size={20} aria-hidden="true" />{/if}</span>
                <div class="up"><FileDrop compact label="Logo" hint="PNG, JPG or WebP" accept="image/png,image/jpeg,image/webp" onchange={pickLogo} />{#if f.logo}<button type="button" class="btn btn-ghost btn-sm" onclick={() => (f.logo = '')}>Remove logo</button>{/if}</div>
              </div>
            </div>
            <label class="field"><span>Code</span><input class="input mono" bind:value={f.code} placeholder="BTW" /></label>
            <label class="field"><span>Display name</span><input class="input" bind:value={f.shortName} placeholder="BTW" /></label>
            <label class="field full"><span>Legal name</span><input class="input" bind:value={f.name} /></label>
            <label class="field"><span>PO prefix</span><input class="input mono" bind:value={f.poPrefix} placeholder="{f.code || 'BTW'}-PO" /></label>
            <label class="field"><span>Reporting currency</span><select class="select" bind:value={f.reportingCurrency}>{#each CURRENCIES as c}<option>{c}</option>{/each}</select></label>
            <label class="check full"><input type="checkbox" bind:checked={f.active} /> Active</label>
          </section>
        </div>
        <div class="fw-col">
          <section class="fw-sec" aria-label="Contact">
            <h4>Contact</h4>
            <label class="field"><span>Email</span><input class="input" type="email" bind:value={f.email} placeholder="office@company.com" /></label>
            <label class="field"><span>Phones</span><input class="input" bind:value={f.phones} placeholder="+254 700 000 000, +254 711 …" /></label>
            <label class="field full"><span>Address</span><textarea class="textarea" rows="2" bind:value={f.address} placeholder={'P.O. Box 00100 Nairobi\nMombasa Road'}></textarea></label>
            <label class="field full"><span>Website</span><input class="input" bind:value={f.website} maxlength="200" /></label>
          </section>
          <section class="fw-sec" aria-label="On documents">
            <h4>On documents</h4>
            <label class="field"><span>KRA PIN</span><input class="input" bind:value={f.kraPin} maxlength="200" /></label>
            <label class="field"><span>Registration number</span><input class="input" bind:value={f.registrationNo} maxlength="200" /></label>
            <label class="field full"><span>Registered office</span><input class="input" bind:value={f.registeredOffice} maxlength="200" /></label>
            <label class="field"><span>Tagline</span><input class="input" bind:value={f.tagline} maxlength="200" /></label>
            <label class="field"><span>Footer line</span><input class="input" bind:value={f.footerLine} maxlength="200" /></label>
            <label class="field"><span>Main colour</span><input class="input color" type="color" bind:value={f.primary} /></label>
            <label class="field"><span>Second colour</span><input class="input color" type="color" bind:value={f.accent} /></label>
          </section>
        </div>
      </div>
    {:else if kind === 'supplier'}
      <div class="fw-cols">
        <div class="fw-col">
          <section class="fw-sec" aria-label="Supplier">
            <h4>Supplier</h4>
            <label class="field"><span>Code</span><input class="input mono" bind:value={f.code} placeholder="KBL" /></label>
            <label class="field"><span>Name</span><input class="input" bind:value={f.name} placeholder="KBL Export Section" /></label>
            <div class="full"><EmailChips id="sd-emails" label="Emails" bind:list={f.emails} mainable /></div>
            <label class="check full"><input type="checkbox" bind:checked={f.active} /> Active</label>
          </section>
        </div>
        <div class="fw-col">
          <section class="fw-sec" aria-label="Location">
            <h4>Location</h4>
            <div class="full">{#key openCount}<LocationPicker bind:lat={f.lat} bind:lng={f.lng} radiusM={400} onplace={pickPlace} />{/key}</div>
            <label class="field"><span>City</span><input class="input" bind:value={f.city} /></label>
            <label class="field"><span>Country</span><input class="input" bind:value={f.country} /></label>
          </section>
        </div>
      </div>
    {:else}
      <div class="form-grid">
      {#if kind === 'product'}
        <label class="field"><span>SKU</span><input class="input mono" bind:value={f.sku} placeholder="KBL-132" /></label>
        <label class="field"><span>Supplier</span><select class="select" bind:value={f.supplierId}>{#each supplierChoices(f.supplierId) as s (s.id)}<option value={s.id}>{supplierName(s.id)}</option>{/each}</select></label>
        <div class="field"><label class="label" for="sd-brand">Brand</label><SearchSelect id="sd-brand" options={brandOptions(ref().products, f.supplierId)} bind:value={f.brand} allowAdd listLabel="Brands" /></div>
        <SizeInput bind:ml={f.sizeMl} bind:unit={sizeUnit} label="Size" />
        <label class="field"><span>Units per case</span><input class="input num" type="number" min="1" step="1" bind:value={f.unitsPerCase} /></label>
        <div class="field"><span>Package</span><output class="input pack" aria-live="polite">{f.unitsPerCase !== '' && f.sizeMl !== '' && f.unitsPerCase !== null && f.sizeMl !== null ? packLabel(Number(f.unitsPerCase), Number(f.sizeMl), sizeUnit) : '-'}</output></div>
        <div class="field"><label class="label" for="sd-cat">Category</label><SearchSelect id="sd-cat" options={categoryOptions([...ref().products.map((p) => p.category), f.category])} bind:value={f.category} allowAdd onadd={categoryValue} placeholder="-" listLabel="Categories" /></div>
        <label class="field"><span>Purchase price per case (USD, optional)</span><input class="input num" type="number" min="0" step="0.01" bind:value={f.price} /></label>
      {:else}
        <label class="field full"><span>Name</span><input class="input" bind:value={f.name} placeholder="Asie" /></label>
        <label class="field full"><span>Countries</span><input class="input" bind:value={f.countries} placeholder="Rwanda, DR Congo" /></label>
      {/if}
        <label class="check full"><input type="checkbox" bind:checked={f.active} /> Active</label>
      </div>
    {/if}
    {#if (touched || id) && errors.length}<ul class="errs" role="alert">{#each errors as e}<li>{e}</li>{/each}</ul>{/if}
    {#if serverErr}<p class="error" role="alert">{serverErr}</p>{/if}
    </div>
    <div class="fw-foot"><button type="button" class="btn btn-ghost" onclick={() => dlg?.close()}>Cancel</button><button class="btn btn-primary" disabled={busy}>{id ? 'Save changes' : `Add ${TITLE[kind]}`}</button></div>
  </form>
</dialog>

<style>
  /* the layout (header, two columns of sections, buttons in view) is the shared .form-wide in packages/ui base.css */
  .full { grid-column: 1 / -1; }
  .logo { display: flex; gap: var(--space-3); align-items: center; }
  .pic { flex: none; display: grid; place-items: center; width: 56px; height: 56px; padding: var(--space-1); border: 1px solid var(--border); border-radius: var(--radius-md); background: #fff; color: var(--text-muted); overflow: hidden; }
  .pic img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .up { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-2); } .up > :global(.fd) { flex: 1; } .up .btn { flex: none; }
  .color { padding: 4px; cursor: pointer; }
  .check { display: flex; align-items: center; gap: 6px; }
  .errs { margin: 0; padding-left: 18px; color: var(--danger); font-size: 14px; }
  .pack { display: flex; align-items: center; background: var(--surface-sunken); color: var(--text); }
</style>
