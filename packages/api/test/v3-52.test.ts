// V3-52: master data. Sizes with a unit (MD-5), the package label built from the case (MD-4), an edited case shown at
// once (MD-6), goods added many at a time (MD-3), PO recipients main in To and the rest in CC (MD-2). Rules + the demo.
import * as api from '../src/index';
import * as R from '../src/rules';
import { MAX_PRODUCT_ROWS, fillRowSkus, mergeProduct, poRecipients, suggestSku, suggestSkus, validateProduct, validateProductRows } from '../src/static-data';
import { packToConfirm } from '../../../apps/web/src/lib/products';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const err = async (f: () => Promise<unknown>) => { try { await f(); return null; } catch (e) { return e as Error & { status?: number }; } };

// ---- MD-5 sizes and units ----------------------------------------------------------------------------------------------
ok(R.sizeToMl(1, 'L') === 1000 && R.sizeToMl(33, 'cl') === 330 && R.sizeToMl(1.5, 'L') === 1500 && R.sizeToMl(330, 'ml') === 330, 'MD-5 sizeToMl: 1 L = 1000 ml, 33 cl = 330 ml');
ok(R.sizeFromMl(330, 'cl') === 33 && R.sizeFromMl(1500, 'L') === 1.5 && R.sizeFromMl(330, 'L') === 0.33, 'MD-5 sizeFromMl');
ok(R.fmtSize({ sizeMl: 330, sizeUnit: 'ml' }) === '330 ml' && R.fmtSize({ sizeMl: 1000, sizeUnit: 'L' }) === '1 L' && R.fmtSize({ sizeMl: 750, sizeUnit: 'cl' }) === '75 cl' && R.fmtSize({ sizeMl: 1500, sizeUnit: 'L' }) === '1.5 L', 'MD-5 fmtSize: 330 ml, 1 L, 75 cl, 1.5 L');
ok(R.fmtSize({ sizeMl: 1000 }) === '1 L' && R.fmtSize({ sizeMl: 750 }) === '750 ml' && R.fmtSize({ sizeMl: 0 }) === '-' && R.fmtSize({ sizeMl: 2000, sizeUnit: 'ml' }) === '2000 ml', 'MD-5 no unit stored: whole litres in L; no size shows "-"');
ok(R.defaultSizeUnit(1000) === 'L' && R.defaultSizeUnit(1500) === 'ml' && R.defaultSizeUnit(330) === 'ml', 'MD-5 backfill rule (same as migration 0029)');
// ---- MD-4 the package label ----------------------------------------------------------------------------------------------
ok(R.packLabel(24, 330, 'ml') === '24 x 330 ml' && R.packLabel(12, 1000, 'L') === '12 x 1 L' && R.packLabel(12, 750, 'cl') === '12 x 75 cl', 'MD-4 packLabel(24, 330, ml) = "24 x 330 ml" (the client list writes "x")');
const ctx = { products: [{ id: 'p1', sku: 'KBL-1' }], supplierIds: ['s-kbl'] };
ok(validateProduct({ sku: 'KBL-2', brand: 'B', unitsPerCase: 24, sizeMl: 330, supplierId: 's-kbl' }, ctx).length === 0, 'MD-4 a product without a pack passes');
ok(validateProduct({ sku: 'KBL-2', brand: 'B', unitsPerCase: 24, sizeMl: 330, sizeUnit: 'gal' as never, supplierId: 's-kbl' }, ctx).some((e) => /ml, cl or L/.test(e)), 'MD-5 an unknown unit is refused');
// ---- MD-6 an edited case confirms the pack ------------------------------------------------------------------------------
const tbc = { sku: 'KBL-46', brand: 'Tusker Lite Cans', pack: 'to confirm', unitsPerCase: 24, sizeMl: 330, supplierId: 's-kbl', packConfirmed: false };
let mp = mergeProduct(tbc, { unitsPerCase: 12 });
ok(mp.packConfirmed && mp.v.pack === '12 x 330 ml' && mp.v.sizeUnit === 'ml', 'MD-6 units per case edited: pack confirmed, label rebuilt', mp);
mp = mergeProduct(tbc, { sku: 'KBL-46', brand: 'Tusker Lite Cans', pack: 'to confirm', unitsPerCase: 24, sizeMl: 330, supplierId: 's-kbl' });
ok(mp.packConfirmed && mp.v.pack === '24 x 330 ml', 'MD-6 the old form (sends the old "to confirm" text): confirmed, label built', mp);
mp = mergeProduct(tbc, { active: false });
ok(!mp.packConfirmed && mp.v.pack === 'to confirm', 'MD-6 a save that does not touch the case (deactivate) keeps it to confirm', mp);
mp = mergeProduct({ ...tbc, pack: '24 x 330 ml', packConfirmed: true }, { pack: '24 x 330 ml cans', unitsPerCase: 24 });
ok(mp.v.pack === '24 x 330 ml cans', 'MD-4 a label typed by an older client is kept', mp);
mp = mergeProduct({ ...tbc, pack: '24 x 1 L', sizeMl: 1000, sizeUnit: 'L', packConfirmed: true }, { sizeMl: 750 });
ok(mp.v.sizeUnit === 'L' && mp.v.pack === '24 x 0.75 L', 'MD-5 a stored unit is kept when only the size changes', mp);
mp = mergeProduct({ ...tbc, pack: '24 x 1 L', sizeMl: 1000, packConfirmed: true }, { sizeMl: 750 });
ok(mp.v.sizeUnit === 'ml' && mp.v.pack === '24 x 750 ml', 'MD-5 a record without a unit takes it from the new size', mp);
mp = mergeProduct(null, { sku: 'X-1', brand: 'B', unitsPerCase: 6, sizeMl: 1000, supplierId: 's' });
ok(mp.packConfirmed && mp.v.sizeUnit === 'L' && mp.v.pack === '6 x 1 L', 'MD-4 a new product without a unit or pack', mp);
ok(!packToConfirm({ id: 'x', sku: 'x', brand: 'b', pack: '1 L, case size to confirm', unitsPerCase: 12, sizeMl: 1000, sizeUnit: 'L', supplierId: 's', packConfirmed: true }), 'MD-6 web: a confirmed product never shows "to confirm" because of old text');
ok(packToConfirm({ id: 'x', sku: 'x', brand: 'b', pack: '24 x 330 ml', unitsPerCase: 24, sizeMl: 330, sizeUnit: 'ml', supplierId: 's', packConfirmed: false }) && packToConfirm({ id: 'x', sku: 'x', brand: 'b', pack: 'to confirm', unitsPerCase: 24, sizeMl: 330, sizeUnit: 'ml', supplierId: 's' }), 'MD-6 web: the flag (or, without it, the text) still marks it');
// ---- MD-3 rows -----------------------------------------------------------------------------------------------------------
ok(suggestSkus('KBL', ['KBL-131', 'kbl-7', 'UBL-200', 'KBL-X'], 3).join() === 'KBL-132,KBL-133,KBL-134' && suggestSku('sbl', []) === 'SBL-1', 'MD-3 next free SKUs per supplier, a run of N');
const filled = fillRowSkus([{ brand: 'a' }, { sku: 'KBL-140', brand: 'b' }, { sku: ' ', brand: 'c' }], 'KBL', ['KBL-131']);
ok(filled.map((r) => r.sku).join() === 'KBL-141,KBL-140,KBL-142', 'MD-3 rows without a SKU get the next free ones, after the batch\'s own', filled);
const row = (x: object = {}) => ({ sku: 'KBL-200', brand: 'Brand', unitsPerCase: 24, sizeMl: 330, sizeUnit: 'ml' as const, category: 'beer', price: 10, ...x });
let vr = validateProductRows({ supplierId: 's-kbl', rows: [row(), row({ sku: 'KBL-201' }), row({ sku: 'KBL-202' })] }, ctx);
ok(vr.list.length === 0 && Object.keys(vr.rows).length === 0, 'MD-3 three good rows pass', vr);
vr = validateProductRows({ supplierId: 's-kbl', rows: [row(), row({ sku: 'KBL-201', brand: ' ', unitsPerCase: 0 }), row({ sku: 'kbl-200' }), row({ sku: 'KBL-1' })] }, ctx);
ok(vr.rows[1]?.brand && vr.rows[1]?.unitsPerCase && vr.list.includes('rows[1].brand: Enter the brand'), 'MD-3 errors name the row and field', vr);
ok(/row 1/.test(vr.rows[2]?.sku ?? '') && /already used/.test(vr.rows[3]?.sku ?? '') && !vr.rows[0], 'MD-3 the same SKU twice in the batch, and one already used, are refused', vr.rows);
ok(validateProductRows({ supplierId: 's-nope', rows: [row()] }, ctx).list[0] === 'supplierId: Pick the supplier' && validateProductRows({ supplierId: 's-kbl', rows: [] }, ctx).list.length === 1 && validateProductRows({ supplierId: 's-kbl', rows: Array.from({ length: MAX_PRODUCT_ROWS + 1 }, () => row()) }, ctx).list.length === 1, 'MD-3 supplier known, 1 to MAX_PRODUCT_ROWS rows (V3-54: 500 for an import)');
// ---- MD-2 recipients ------------------------------------------------------------------------------------------------------
ok(JSON.stringify(poRecipients({ email: 'a@x.co', emails: ['a@x.co', 'b@x.co', ' c@x.co '] })) === '{"to":["a@x.co"],"cc":["b@x.co","c@x.co"]}', 'MD-2 main address in To, the others in CC');
ok(JSON.stringify(poRecipients({ email: 'a@x.co' })) === '{"to":["a@x.co"],"cc":[]}' && JSON.stringify(poRecipients({ email: '' })) === '{"to":[],"cc":[]}', 'MD-2 one address, or none');

// ---- the demo (mock client), same as the API ----------------------------------------------------------------------------
await api.auth.login('u-joel', '');
ok((await err(() => api.masterdata.saveProducts({ supplierId: 's-kbl', rows: [row({ sku: undefined })] })))?.status === 403, 'MD-3 demo: a loader cannot add goods');
await api.auth.login('u-kabonge', '');
const p = api.ref().products.find((x) => x.packConfirmed === false && x.pack === '')!;
ok(p && packToConfirm(p), 'MD-6 demo: a seeded product with the case size to confirm', p);
await api.masterdata.saveProduct(p.id, { sku: p.sku, brand: p.brand, unitsPerCase: 12, sizeMl: p.sizeMl, supplierId: p.supplierId });
const after = api.lookup.product(p.id)!;
ok(after.packConfirmed === true && after.unitsPerCase === 12 && after.pack === `12 x ${R.fmtSize(after)}` && !packToConfirm(after), 'MD-6 demo: units per case edited shows at once (pack confirmed, label rebuilt)', after);
ok(api.ref().products.filter((x) => x.sizeMl === 1000).every((x) => x.sizeUnit === 'L') && api.ref().products.filter((x) => x.sizeMl === 330).every((x) => x.sizeUnit === 'ml'), 'MD-5 demo: seeded goods carry a unit (whole litres in L)');
const np = await api.masterdata.saveProduct(null, { sku: 'qa-52', brand: 'QA Gin', unitsPerCase: 6, sizeMl: 750, sizeUnit: 'cl', supplierId: 's-kbl', category: 'spirits' });
ok(np.pack === '6 x 75 cl' && np.sizeUnit === 'cl' && np.packConfirmed === true, 'MD-4 demo: a product added without a pack gets its label', np);
const kblBefore = api.ref().products.filter((x) => x.supplierId === 's-kbl').length;
let e = await err(() => api.masterdata.saveProducts({ supplierId: 's-kbl', rows: [row({ sku: undefined, brand: 'QA One' }), row({ sku: undefined, brand: '' }), row({ sku: undefined, brand: 'QA Three' })] }));
ok(e?.status === 422 && /rows\[1\]\.brand/.test(e.message) && api.ref().products.filter((x) => x.supplierId === 's-kbl').length === kblBefore, 'MD-3 demo: one bad row saves none and names the row', e?.message);
e = await err(() => api.masterdata.saveProducts({ supplierId: 's-kbl', rows: [row({ sku: 'QA-52' })] }));
ok(e?.status === 409 && /already used/.test(e.message), 'MD-3 demo: a SKU already used is refused (409)', e?.message);
const next = suggestSkus('KBL', api.ref().products.map((x) => x.sku), 3);
const saved = await api.masterdata.saveProducts({ supplierId: 's-kbl', rows: [row({ sku: undefined, brand: 'QA One', sizeMl: 1000, sizeUnit: 'L', unitsPerCase: 12 }), row({ sku: undefined, brand: 'QA Two', price: 20.555 }), row({ sku: undefined, brand: 'QA Three', sizeUnit: 'cl', sizeMl: 330 })] });
ok(saved.length === 3 && saved.map((x) => x.sku).join() === next.join() && saved.every((x) => x.supplierId === 's-kbl' && x.packConfirmed === true), 'MD-3 demo: three rows saved with the next SKUs', saved.map((x) => x.sku));
ok(saved[0].pack === '12 x 1 L' && saved[2].pack === '24 x 33 cl' && api.ref().products.filter((x) => x.supplierId === 's-kbl').length === kblBefore + 3, 'MD-4 MD-5 demo: labels built from the case and unit; in the ref data');
ok(api.lookup.price(saved[1].id) === 20.56, 'MD-3 demo: the row price is the price list price (cents)', api.lookup.price(saved[1].id));

// ---- MD-9 an edit shows at once: the demo gives the screens a new record (like the server's fresh ref data), never the old
// object changed in place (the tables keep rows by identity, so a changed-in-place provider, truck, driver or route did not
// show until a reload)
await api.auth.login('u-daniel', '');
{
  const fresh = async <T extends { id: string }>(name: string, list: () => T[], save: (x: T) => Promise<unknown>, check: (x: T) => boolean) => {
    const before = list()[0];
    await save(before);
    const after = list().find((x) => x.id === before.id)!;
    ok(after !== before && check(after), `MD-9 demo: an edited ${name} is a new record with the change`, { same: after === before });
  };
  await fresh('provider', () => api.ref().providers, (x) => api.masterdata.saveProvider(x.id, { contactName: 'Edited contact' }), (x) => x.contactName === 'Edited contact');
  await fresh('truck', () => api.ref().trucks, (x) => api.masterdata.saveTruck(x.id, { capacityCases: 777 }), (x) => x.capacityCases === 777);
  await fresh('driver', () => api.ref().drivers, (x) => api.masterdata.saveDriver(x.id, { licence: 'DL-EDIT-1' }), (x) => x.licence === 'DL-EDIT-1');
  await fresh('route', () => api.ref().routes, (x) => api.masterdata.saveRoute(x.id, { name: 'Edited route' }), (x) => x.name === 'Edited route');
  await fresh('deactivated provider', () => api.ref().providers, (x) => api.masterdata.saveProvider(x.id, { active: false }), (x) => x.active === false);
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
// V3-57: goods never say "to confirm" (the demo catalogue, the pack cleaner)
ok(R.cleanPack('1 L, case size to confirm') === '1 L' && R.cleanPack('750 ml \u2014 case size to confirm') === '750 ml' && R.cleanPack('to confirm') === '' && R.cleanPack('24 x 330 ml') === '24 x 330 ml', 'V3-57 cleanPack drops "to confirm"');
console.log('\nv3-52: all passed');
