// V3-65: units of measure kept by the admin in Settings (UM-1 add / off / on / delete, UM-2 delete refused while goods
// use it, UM-3 goods forms offer the active units) and Delete next to Deactivate on goods (GD-1). Rules + the demo.
import * as api from '../src/index';
import * as R from '../src/rules';
import * as SD from '../src/static-data';
import { validateProduct } from '../src/static-data';
import type { SizeUnitDef } from '../src/types';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d)); } else console.log('ok  ', m); };
const err = async (f: () => Promise<unknown>) => { try { await f(); return null; } catch (e) { return e as Error & { status?: number }; } };

// ---- rules -------------------------------------------------------------------------------------------------------------
const D = SD.DEFAULT_SIZE_UNITS;
ok(D.map((u) => u.code).join() === 'ml,cl,L' && D.every((u) => u.active), 'UM-1 seeded ml, cl, L, all on');
ok(SD.sizeUnitError({ code: 'kg', factor: 1000 }, D) === null && SD.sizeUnitError({ code: 'pcs' }, D) === null, 'UM-1 kg (1000) and pcs (1 by default) can be added');
ok(SD.sizeUnitError({ code: '' }, D) === 'Enter the unit' && /letters and digits/.test(SD.sizeUnitError({ code: '1kg' }, D) ?? '') && /letters and digits/.test(SD.sizeUnitError({ code: 'a very long unit' }, D) ?? ''), 'UM-1 a unit needs a short code');
ok(SD.sizeUnitError({ code: 'CL' }, D) === 'CL is already in the list' && SD.sizeUnitError({ code: 'l' }, D) === 'l is already in the list', 'UM-1 the same code in another case is refused');
ok(/above 0/.test(SD.sizeUnitError({ code: 'kg', factor: 0 }, D) ?? '') && /above 0/.test(SD.sizeUnitError({ code: 'kg', factor: 'x' }, D) ?? ''), 'UM-1 base units must be above 0');
const full: SizeUnitDef[] = Array.from({ length: SD.MAX_SIZE_UNITS }, (_, i) => ({ code: `u${i}`, factor: 1, active: true }));
ok(/room for 30/.test(SD.sizeUnitError({ code: 'kg' }, full) ?? ''), 'UM-1 room for 30 units');
ok(SD.unitDeleteError('cl', 12, D) === '12 goods use cl. Disable it instead.' && SD.unitDeleteError('cl', 1, D) === '1 good uses cl. Disable it instead.', 'UM-2 delete refused while goods use the unit (plain message)');
ok(SD.unitDeleteError('cl', 0, D) === null, 'UM-2 an unused unit can be deleted');
const oneOn: SizeUnitDef[] = [{ code: 'ml', factor: 1, active: true }, { code: 'cl', factor: 10, active: false }];
ok(SD.unitOffError('ml', oneOn) === 'Keep at least one unit on' && SD.unitDeleteError('ml', 0, oneOn) === 'Keep at least one unit on' && SD.unitDeleteError('cl', 0, oneOn) === null && SD.unitOffError('cl', D) === null, 'UM-2 the last unit on stays');
ok(SD.unitChoices(oneOn).join() === 'ml' && SD.unitChoices(oneOn, 'cl').join() === 'ml,cl' && SD.unitChoices(null).join() === 'ml,cl,L', 'UM-3 forms offer the active units, plus the unit of the good being edited');
const ctx = { products: [], supplierIds: ['s-kbl'] };
const good = { sku: 'KBL-1', brand: 'B', unitsPerCase: 24, sizeMl: 330, supplierId: 's-kbl' };
ok(validateProduct({ ...good, sizeUnit: 'cl' }, { ...ctx, units: ['ml'] }).some((e) => e === 'Unit must be ml') && validateProduct({ ...good, sizeUnit: 'cl' }, { ...ctx, units: ['ml', 'cl'] }).length === 0, 'UM-3 a unit that is off is refused, the allowed list is named');
R.registerSizeUnits([{ code: 'kg', factor: 1000 }, { code: 'pcs', factor: 1 }]);
ok(R.isSizeUnit('kg') && R.sizeToMl(2, 'kg') === 2000 && R.fmtSize({ sizeMl: 2000, sizeUnit: 'kg' }) === '2 kg' && R.packLabel(6, 12, 'pcs') === '6 x 12 pcs', 'UM-1 an added unit sizes and labels goods (2 kg, 6 x 12 pcs)');
ok(SD.productDeleteError({}) === null && SD.productDeleteError({ purchaseOrders: 0, sales: 0 }) === null, 'GD-1 an unused good can be deleted');
ok(SD.productDeleteError({ purchaseOrders: 3 }) === 'Used in 3 purchase orders. Deactivate it instead.', 'GD-1 used in 3 purchase orders', SD.productDeleteError({ purchaseOrders: 3 }));
ok(SD.productDeleteError({ purchaseOrders: 1, sales: 2, stockMoves: 4 }) === 'Used in 1 purchase order, 4 stock records and 2 sales. Deactivate it instead.', 'GD-1 several uses in one sentence', SD.productDeleteError({ purchaseOrders: 1, sales: 2, stockMoves: 4 }));

// ---- the demo ----------------------------------------------------------------------------------------------------------
api.demo.reset?.();
ok(SD.sizeUnitsOf(api.ref().sizeUnits).map((u) => u.code).join() === 'ml,cl,L', 'UM-1 demo: ref data has ml, cl, L', api.ref().sizeUnits);
await api.auth.login('u-kabonge', '');
ok((await err(() => api.masterdata.saveSizeUnit({ code: 'kg', factor: 1000 })))?.status === 403, 'UM-1 demo: Kabonge (goods, not admin) cannot change units');
await api.auth.login('u-daniel', '');
const kg = await api.masterdata.saveSizeUnit({ code: 'kg', factor: 1000 });
ok(kg.code === 'kg' && kg.active && api.ref().sizeUnits.some((u) => u.code === 'kg' && u.factor === 1000), 'UM-1 demo: a director adds kg', api.ref().sizeUnits);
ok((await err(() => api.masterdata.saveSizeUnit({ code: 'KG' })))?.status === 409, 'UM-1 demo: kg twice is refused (409)');
const p = await api.masterdata.saveProduct(null, { sku: 'qa-65', brand: 'QA Rice', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg', supplierId: 's-kbl', category: 'other' });
ok(p.pack === '10 x 5 kg' && p.sizeUnit === 'kg', 'UM-3 demo: goods in kg get "10 x 5 kg"', p);
let e = await err(() => api.masterdata.deleteSizeUnit('kg'));
ok(e?.status === 409 && e.message === '1 good uses kg. Disable it instead.', 'UM-2 demo: kg in use cannot be deleted', e?.message);
await api.masterdata.setSizeUnitActive('kg', false);
ok(api.ref().sizeUnits.find((u) => u.code === 'kg')?.active === false, 'UM-1 demo: kg turned off');
e = await err(() => api.masterdata.saveProduct(null, { sku: 'qa-65b', brand: 'QA Beans', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg', supplierId: 's-kbl' }));
ok(e?.status === 422 && /Unit must be ml, cl or L/.test(e.message), 'UM-3 demo: an off unit is refused on new goods', e?.message);
const edited = await api.masterdata.saveProduct(p.id, { sku: p.sku, brand: 'QA Rice white', unitsPerCase: 10, sizeMl: 5000, sizeUnit: 'kg', supplierId: 's-kbl' });
ok(edited.brand === 'QA Rice white' && edited.sizeUnit === 'kg', 'UM-3 demo: a good keeps its own unit when edited, even off', edited);
await api.masterdata.setSizeUnitActive('kg', true);
ok(api.ref().sizeUnits.find((u) => u.code === 'kg')?.active === true, 'UM-1 demo: kg turned on again');

// GD-1 goods delete
await api.auth.login('u-joel', '');
ok((await err(() => api.masterdata.deleteProduct(p.id)))?.status === 403, 'GD-1 demo: a loader cannot delete goods');
await api.auth.login('u-kabonge', '');
const used = api.ref().products.find((x) => api.ref().priceList.some((l) => l.productId === x.id) && x.id === 'p-e330') ?? api.ref().products[0];
e = await err(() => api.masterdata.deleteProduct(used.id));
ok(e?.status === 409 && /^Used in .*\. Deactivate it instead\.$/.test(e.message), 'GD-1 demo: goods on orders / stock / sales are refused with where they are used', e?.message);
await api.masterdata.deleteProduct(p.id);
ok(!api.ref().products.some((x) => x.id === p.id) && !api.lookup.product(p.id), 'GD-1 demo: unused goods are deleted');
ok((await err(() => api.masterdata.deleteProduct(p.id)))?.status === 404, 'GD-1 demo: deleting again gives not found');
await api.auth.login('u-daniel', '');
await api.masterdata.deleteSizeUnit('kg');
ok(!api.ref().sizeUnits.some((u) => u.code === 'kg'), 'UM-2 demo: kg deleted once no goods use it');
await api.masterdata.setSizeUnitActive('cl', false); await api.masterdata.setSizeUnitActive('L', false);
ok((await err(() => api.masterdata.setSizeUnitActive('ml', false)))?.status === 409, 'UM-2 demo: the last unit on stays on');
await api.masterdata.setSizeUnitActive('cl', true); await api.masterdata.setSizeUnitActive('L', true);

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nv3-65: all passed');
