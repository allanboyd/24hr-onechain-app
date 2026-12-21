// docs/12 (A-05, A-07, A-08), the mock's admin-only operations: static data, user admin and the audit search.
// Lazily imported by mock-client.ts so they stay out of the apps' entry chunks (web budget).
import * as m from './db';
import * as seed from './seed';
import * as R from '../rules';
import * as SD from '../static-data';
import type { ProductUses, SizeUnitDef, SizeUnitInput, TripPayManyInput, TripPayManyResult, BulkInput, ProductBulkInput, ProductRowInput, CostSheetInput, Currency, Driver, DriverInput, Provider, ProviderInput, RouteStop, SavedDriver, Shipment, TripCost, Truck, TruckInput, Warehouse, WarehouseInput, AuditFilter, AuditPage, Checkpoint, Entity, EntityInput, ID, PriceListItem, Product, ProductInput, ReceivingCompany, ReceivingCompanyInput, Role, Supplier, SupplierInput, User, UserAdmin, UserPair } from '../types';
import type { Subject } from '../access';

export interface Ctx {
  current: User | null; me: () => Subject; ensure: () => void; price: (productId: ID) => number;
  log: (method: string, path: string, x?: Parameters<typeof m.audit>[3]) => void;
  commit: <T>(v: T) => Promise<T>; wait: <T>(v: T) => Promise<T>; httpErr: (msg: string, code: number) => Error;
  allUsers: () => User[]; adminUsers: () => UserAdmin[]; mockUsers: UserAdmin[]; ALL_ENTITIES: ID[];
}
const canStatic = (c: Ctx) => { if (!c.current || !R.hasFeature(c.current.roles, 'master-data.static')) throw c.httpErr('Only Kabonge (static data) and the directors edit companies, suppliers, goods and receiving companies', 403); };
const canTransport = (c: Ctx) => { if (!c.current || !R.canEditTransport(c.current.roles)) throw c.httpErr('Only Kabonge (static data) and the directors manage transport providers, trucks and drivers', 403); };
const upsert = <T extends { id: ID }>(list: T[] | undefined, x: T) => [...(list ?? []).filter((y) => y.id !== x.id), x];
/** The changed fields only (audit before/after). */
export const pick = (o: object, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, (o as Record<string, unknown>)[k]]));

// ---- Static data (docs/12 A-05): companies, suppliers, goods, receiving companies, Kabonge and the directors ----
  /** Add (id null) or edit a company; `active: false` deactivates it (kept for history). Room for 5 companies. */
export async function saveEntity(c: Ctx, id: ID | null, input: Partial<EntityInput>): Promise<Entity> {
    c.ensure(); canStatic(c);
    const cur = id ? seed.entities.find((e) => e.id === id) : null;
    if (id && !cur) throw c.httpErr('Company not found', 404);
    const v = { code: cur?.code, name: cur?.name, shortName: cur?.shortName, poPrefix: cur?.poPrefix, address: cur?.address, phones: cur?.phones, email: cur?.email, website: cur?.website, tagline: cur?.tagline, reportingCurrency: cur?.reportingCurrency, active: cur?.active ?? true, logo: cur?.logo, footerLine: cur?.footerLine, kraPin: cur?.kraPin, registrationNo: cur?.registrationNo, registeredOffice: cur?.registeredOffice, colors: cur?.colors, ...input } as Partial<EntityInput>;
    const errs = SD.validateEntity(v, seed.entities, id); if (errs.length) throw c.httpErr(errs.join('; '), errs.some((e) => /already/.test(e)) ? 409 : 422);
    const x = entityRecord(c, v, cur);
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/entities${cur ? `/${x.id}` : ''}`, { recordType: 'entity', recordId: x.id, summary: x.name, before: cur ? pick(cur, Object.keys(input)) : null, after: pick(x, Object.keys(input)) });
    return c.commit(x);
}
/** The company record from merged form values, stored; a new one is reached by its maker and the directors (FX-8). */
function entityRecord(c: Ctx, v: Partial<EntityInput>, cur: Entity | null | undefined): Entity {
    const code = v.code!.trim().toUpperCase();
    const base = cur ?? { ...seed.entities[0], id: `e-${code.toLowerCase()}`, logoKey: code.toLowerCase(), colors: { primary: '#334155', accent: '#0EA5E9', ink: '#0F172A' }, letterhead: { header: '', footer: '' }, kraPin: 'to confirm', registrationNo: 'to confirm', registeredOffice: 'to confirm', footerLine: '' };
    const x: Entity = { ...base, code, name: v.name!.trim(), shortName: (v.shortName ?? '').trim() || code, poPrefix: (v.poPrefix || `${code}-PO`).trim().toUpperCase(), address: v.address ?? [], phones: v.phones ?? [], email: (v.email ?? '').trim(), website: v.website, tagline: (v.tagline ?? '').trim(), reportingCurrency: v.reportingCurrency ?? 'USD', active: v.active !== false, ...SD.entityExtras(v, cur) };
    m.db.entityEdits = upsert(m.db.entityEdits, x); m.applyMasterEdits();
    if (!c.ALL_ENTITIES.includes(x.id)) c.ALL_ENTITIES.push(x.id);
    // FX-8: whoever adds a company works in it at once; directors and the administrator reach every company
    if (!cur) for (const u of c.allUsers()) if (R.fullAccess(u.roles) || u.id === c.current!.id) { if (!u.entityIds.includes(x.id)) u.entityIds = [...u.entityIds, x.id]; if (!u.allowedEntityIds.includes(x.id)) u.allowedEntityIds = [...u.allowedEntityIds, x.id]; }
    if (!cur && !c.current!.allowedEntityIds.includes(x.id)) c.current!.allowedEntityIds = [...c.current!.allowedEntityIds, x.id];
    return x;
}
/** Add or edit a supplier (export section). A new supplier gets a loading-point checkpoint at lat/lng. Room for 7. */
export async function saveSupplier(c: Ctx, id: ID | null, input: Partial<SupplierInput>): Promise<Supplier> {
    c.ensure(); canStatic(c);
    const cur = id ? seed.suppliers.find((x) => x.id === id) : null;
    if (id && !cur) throw c.httpErr('Supplier not found', 404);
    const emails = SD.mergeSupplierEmails(cur, input); // V3-51: several addresses, main first
    const v = { code: cur?.code, name: cur?.name, city: cur?.city, country: cur?.country, active: cur?.active ?? true, ...input, emails, email: emails[0] ?? '' } as Partial<SupplierInput>;
    const errs = SD.validateSupplier(v, seed.suppliers, id); if (errs.length) throw c.httpErr(errs.join('; '), errs.some((e) => /already/.test(e)) ? 409 : 422);
    const x = supplierRecord(v, emails, cur, input);
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/suppliers${cur ? `/${x.id}` : ''}`, { recordType: 'supplier', recordId: x.id, summary: x.name, before: cur ? pick(cur, Object.keys(input)) : null, after: pick(x, Object.keys(input)) });
    return c.commit(x);
}
/** The supplier record and its loading-point checkpoint (V3-51: every supplier has one; the pin is optional), stored. */
function supplierRecord(v: Partial<SupplierInput>, emails: string[], cur: Supplier | null | undefined, input: Partial<SupplierInput>): Supplier {
    const code = v.code!.trim().toUpperCase();
    let checkpointId = cur?.checkpointId ?? '';
    // V3-51: every supplier has its loading-point checkpoint (routes start there); the pin is optional
    const cp = seed.checkpoints.find((c) => c.id === checkpointId);
    const pinSent = 'lat' in input || 'lng' in input;
    const pin = pinSent || !cp ? { lat: v.lat ?? null, lng: v.lng ?? null } : { lat: cp.lat, lng: cp.lng };
    const newId = seed.checkpoints.some((c) => c.id === `cp-${code.toLowerCase()}`) ? m.uid('cp') : `cp-${code.toLowerCase()}`;
    const lpName = `${code} ${v.city!.trim()} (loading)`;
    const ncp: Checkpoint = { ...(cp ?? { id: newId, kind: 'loading' as const, radiusM: 400, ...(() => { const k = R.uniqueCheckpointCodes(lpName, 'loading', takenCodes()); return { code: k[0], aliases: k }; })() }), name: lpName, country: R.countryCode(v.country!), ...pin };
    checkpointId = ncp.id; m.db.checkpointEdits = upsert(m.db.checkpointEdits, ncp);
    const x: Supplier = { id: cur?.id ?? `s-${code.toLowerCase()}`, code, name: v.name!.trim(), city: v.city!.trim(), country: v.country!.trim(), checkpointId, email: emails[0] ?? '', emails, active: v.active !== false };
    m.db.supplierEdits = upsert(m.db.supplierEdits, x); m.applyMasterEdits();
    return x;
}
/** Add or edit goods: SKU, brand, units per case, size and unit, supplier, category; optional purchase price (USD).
 *  V3-52: the package label is built when not sent (MD-4); an edit of the case confirms the pack (MD-6). */
export async function saveProduct(c: Ctx, id: ID | null, input: Partial<ProductInput>): Promise<Product> {
    c.ensure(); canStatic(c);
    const cur = id ? seed.products.find((x) => x.id === id) : null;
    if (id && !cur) throw c.httpErr('Product not found', 404);
    const { v, packConfirmed } = SD.mergeProduct(cur, input);
    const errs = SD.validateProduct(v, { products: seed.products, supplierIds: seed.suppliers.map((x) => x.id), units: SD.unitChoices(m.db.sizeUnits, cur?.sizeUnit) }, id); if (errs.length) throw c.httpErr(errs.join('; '), errs.some((e) => /already/.test(e)) ? 409 : 422);
    const x = productRecord(cur, v, packConfirmed);
    m.db.productEdits = upsert(m.db.productEdits, x);
    if (typeof input.price === 'number') setPrice(x, input.price);
    m.applyMasterEdits();
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/products${cur ? `/${x.id}` : ''}`, { recordType: 'product', recordId: x.id, summary: `${x.brand} ${x.pack}`, before: cur ? pick({ ...cur, price: c.price(cur.id) }, Object.keys(input)) : null, after: pick({ ...x, price: input.price }, Object.keys(input)) });
    return c.commit(x);
}
const productRecord = (cur: Product | null | undefined, v: Partial<ProductInput> & { pack: string }, packConfirmed: boolean): Product => ({
  ...(cur ?? { sheetNo: null }), id: cur?.id ?? m.uid('p'), sku: v.sku!.trim().toUpperCase(), brand: v.brand!.trim(), pack: v.pack, unitsPerCase: v.unitsPerCase!, sizeMl: v.sizeMl!,
  sizeUnit: v.sizeUnit ?? 'ml', supplierId: v.supplierId!, category: v.category || null, active: v.active !== false, packConfirmed,
});
const setPrice = (x: Product, price: number) => { const pl: PriceListItem = { productId: x.id, supplierId: x.supplierId, price: Math.round(price * 100) / 100, currency: 'USD', from: new Date().toISOString().slice(0, 10), note: null }; m.db.priceEdits = [...(m.db.priceEdits ?? []).filter((y) => y.productId !== x.id), pl]; };
/** V3-52 (MD-3): several goods of one supplier at once, all or none (same checks and SKU suggestions as the API). */
export async function saveProducts(c: Ctx, input: ProductBulkInput): Promise<Product[]> {
    c.ensure(); canStatic(c);
    // V3-54: a row may name its own supplier (an import); SKUs follow each row's supplier code
    const rows = Array.isArray(input?.rows) ? SD.fillBulkSkus(input.rows.map((r) => (r && typeof r === 'object' ? r : {}) as ProductRowInput), input.supplierId, seed.suppliers, seed.products.map((p) => p.sku)) : input?.rows;
    const ctx = { products: seed.products, supplierIds: seed.suppliers.map((x) => x.id), units: SD.unitChoices(m.db.sizeUnits) };
    const { list } = SD.validateProductRows({ supplierId: input?.supplierId, rows }, ctx);
    if (list.length) throw c.httpErr(list.join('; '), list.some((e) => /already used/.test(e)) ? 409 : 422);
    const out = (rows as (ProductRowInput & { sku: string })[]).map(({ supplierId: own, ...r }) => { const { v } = SD.mergeProduct(null, { ...r, supplierId: own || input.supplierId! }); return { x: productRecord(null, v, true), price: r.price }; });
    for (const { x, price } of out) { m.db.productEdits = upsert(m.db.productEdits, x); if (typeof price === 'number') setPrice(x, price); }
    m.applyMasterEdits();
    c.log('POST', '/masterdata/products/bulk', { recordType: 'product', recordId: out[0].x.id, summary: `${out.length} goods added: ${out.map(({ x }) => `${x.brand} ${x.pack}`).join(', ')}`, before: null, after: { items: out.map(({ x, price }) => ({ ...x, price })) } });
    return c.commit(out.map((o) => o.x));
}
/** V3-65 (GD-1): where a good is used in the demo (same counts as the API). */
export function productUses(id: ID): ProductUses {
  const ids = (list: { id: ID; revisionOf?: ID; lines: { productId: ID }[] }[]) => new Set(list.filter((x) => x.lines.some((l) => l.productId === id)).map((x) => x.revisionOf ?? x.id));
  const po = ids(m.db.plans.filter((p) => p.poId)), plans = ids(m.db.plans.filter((p) => !p.poId)), period = ids((m.db.periodPlans ?? []) as never);
  for (const x of po) plans.delete(x);
  return {
    purchaseOrders: po.size, plans: plans.size + period.size,
    shipments: m.db.shipments.filter((s) => s.legs.some((l) => (l.lines ?? []).some((x) => x.productId === id))).length,
    stockMoves: m.db.stockMoves.filter((x) => x.productId === id).length, sales: m.db.sales.filter((x) => x.lines.some((l) => l.productId === id)).length,
    reexports: (m.db.reexports ?? []).filter((x) => x.lines.some((l) => l.productId === id)).length,
  };
}
/** V3-65 (GD-1): delete goods that are not used anywhere (the same people who deactivate them). */
export async function deleteProduct(c: Ctx, id: ID): Promise<{ ok: true }> {
    c.ensure(); canStatic(c);
    const cur = seed.products.find((x) => x.id === id);
    if (!cur) throw c.httpErr('Product not found', 404);
    const err = SD.productDeleteError(productUses(id)); if (err) throw c.httpErr(err, 409);
    m.db.productDeletes = [...new Set([...(m.db.productDeletes ?? []), id])];
    m.db.productEdits = (m.db.productEdits ?? []).filter((x) => x.id !== id); m.db.priceEdits = (m.db.priceEdits ?? []).filter((x) => x.productId !== id);
    m.db.sellingPrices = (m.db.sellingPrices ?? []).filter((x) => x.productId !== id);
    m.applyMasterEdits();
    c.log('DELETE', `/masterdata/products/${id}`, { recordType: 'product', recordId: id, summary: `${cur.brand} ${cur.pack}: deleted`, before: { sku: cur.sku, brand: cur.brand, pack: cur.pack }, after: null });
    return c.commit({ ok: true });
}
// ---- V3-65 (UM-1, UM-2): units of measure, the directors and the administrator ----
const canUnits = (c: Ctx) => { if (!c.current || !R.fullAccess(c.current.roles)) throw c.httpErr('Only directors and the administrator change the units of measure', 403); };
const units = () => SD.sizeUnitsOf(m.db.sizeUnits);
const unitOf = (c: Ctx, code: string) => { const u = units().find((x) => x.code === code); if (!u) throw c.httpErr('Unit not found', 404); return u; };
export async function saveSizeUnit(c: Ctx, input: SizeUnitInput): Promise<SizeUnitDef> {
    c.ensure(); canUnits(c);
    const all = units(); const err = SD.sizeUnitError(input, all); if (err) throw c.httpErr(err, /already/.test(err) ? 409 : 422);
    const x: SizeUnitDef = { code: input.code.trim(), factor: typeof input.factor === 'number' ? input.factor : 1, active: true };
    m.db.sizeUnits = [...all, x]; m.applyMasterEdits();
    c.log('POST', '/masterdata/units', { recordType: 'unit', recordId: x.code, summary: `Unit ${x.code} added`, before: null, after: x });
    return c.commit(x);
}
export async function setSizeUnitActive(c: Ctx, code: string, active: boolean): Promise<SizeUnitDef> {
    c.ensure(); canUnits(c);
    const all = units(); const cur = unitOf(c, code);
    if (typeof active !== 'boolean') throw c.httpErr('active must be true or false', 422);
    if (!active) { const err = SD.unitOffError(code, all); if (err) throw c.httpErr(err, 409); }
    const x = { ...cur, active };
    m.db.sizeUnits = all.map((u) => (u.code === code ? x : u)); m.applyMasterEdits();
    c.log('PATCH', `/masterdata/units/${code}`, { recordType: 'unit', recordId: code, summary: `Unit ${code} ${active ? 'turned on' : 'turned off'}`, before: { active: cur.active }, after: { active } });
    return c.commit(x);
}
export async function deleteSizeUnit(c: Ctx, code: string): Promise<{ ok: true }> {
    c.ensure(); canUnits(c);
    const all = units(); unitOf(c, code);
    const err = SD.unitDeleteError(code, seed.products.filter((p) => p.sizeUnit === code).length, all); if (err) throw c.httpErr(err, 409);
    m.db.sizeUnits = all.filter((u) => u.code !== code); m.applyMasterEdits();
    c.log('DELETE', `/masterdata/units/${code}`, { recordType: 'unit', recordId: code, summary: `Unit ${code} deleted`, before: { code }, after: null });
    return c.commit({ ok: true });
}
/** Add or edit a receiving company (e.g. Asie Company, Yonas Company). */
export async function saveReceivingCompany(c: Ctx, id: ID | null, input: Partial<ReceivingCompanyInput>): Promise<ReceivingCompany> {
    c.ensure(); canStatic(c);
    const cur = id ? seed.receivingCompanies.find((x) => x.id === id) : null;
    if (id && !cur) throw c.httpErr('Receiving company not found', 404);
    const v = { name: cur?.name, countries: cur?.countries, active: cur?.active ?? true, ...input } as Partial<ReceivingCompanyInput>;
    const errs = SD.validateReceivingCompany(v, seed.receivingCompanies, id); if (errs.length) throw c.httpErr(errs.join('; '), errs.some((e) => /already/.test(e)) ? 409 : 422);
    const x: ReceivingCompany = { id: cur?.id ?? m.uid('rc'), name: v.name!.trim(), countries: v.countries!.map((c) => c.trim()), active: v.active !== false };
    m.db.receivingCompanyEdits = upsert(m.db.receivingCompanyEdits, x); m.applyMasterEdits();
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/receiving-companies${cur ? `/${x.id}` : ''}`, { recordType: 'receiving-company', recordId: x.id, summary: x.name, before: cur ? pick(cur, Object.keys(input)) : null, after: pick(x, Object.keys(input)) });
    return c.commit(x);
}

// ---- V3-54 (IM-1 IM-2): import from Excel, new records only, all or none, one audit row each (same checks as the API) ----
const rowsOf = <T>(input: BulkInput<T> | undefined) => (Array.isArray(input?.rows) ? input.rows.map((r) => (r && typeof r === 'object' && !Array.isArray(r) ? r : {}) as T) : input?.rows);
const refuse = (c: Ctx, list: string[]) => { throw c.httpErr(list.join('; '), list.some((e) => /already/.test(e)) ? 409 : 422); };
const imported = (noun: [string, string], names: string[]) => `${names.length} ${names.length === 1 ? noun[0] : noun[1]} imported: ${names.join(', ')}`;
export async function saveEntities(c: Ctx, input: BulkInput<Partial<EntityInput>>): Promise<Entity[]> {
    c.ensure(); canStatic(c);
    const rows = rowsOf(input);
    const { list } = SD.validateEntityRows({ rows }, seed.entities); if (list.length) refuse(c, list);
    const out = (rows as Partial<EntityInput>[]).map((r) => entityRecord(c, { ...r, active: true }, null));
    c.log('POST', '/masterdata/entities/bulk', { recordType: 'entity', recordId: out[0].id, summary: imported(['company', 'companies'], out.map((x) => x.code)), before: null, after: { items: out } });
    return c.commit(out);
}
export async function saveSuppliers(c: Ctx, input: BulkInput<Partial<SupplierInput>>): Promise<Supplier[]> {
    c.ensure(); canStatic(c);
    const rows = rowsOf(input);
    const { list } = SD.validateSupplierRows({ rows }, seed.suppliers); if (list.length) refuse(c, list);
    const out = (rows as Partial<SupplierInput>[]).map((r) => { const emails = SD.supplierEmails(r); return supplierRecord({ ...r, active: true, emails, email: emails[0] ?? '' }, emails, null, r); });
    c.log('POST', '/masterdata/suppliers/bulk', { recordType: 'supplier', recordId: out[0].id, summary: imported(['supplier', 'suppliers'], out.map((x) => x.code)), before: null, after: { items: out } });
    return c.commit(out);
}
export async function saveReceivingCompanies(c: Ctx, input: BulkInput<Partial<ReceivingCompanyInput>>): Promise<ReceivingCompany[]> {
    c.ensure(); canStatic(c);
    const rows = rowsOf(input);
    const { list } = SD.validateReceivingCompanyRows({ rows }, seed.receivingCompanies); if (list.length) refuse(c, list);
    const out: ReceivingCompany[] = (rows as Partial<ReceivingCompanyInput>[]).map((r) => ({ id: m.uid('rc'), name: r.name!.trim(), countries: r.countries!.map((x) => x.trim()), active: true }));
    for (const x of out) m.db.receivingCompanyEdits = upsert(m.db.receivingCompanyEdits, x);
    m.applyMasterEdits();
    c.log('POST', '/masterdata/receiving-companies/bulk', { recordType: 'receiving-company', recordId: out[0].id, summary: imported(['receiving company', 'receiving companies'], out.map((x) => x.name)), before: null, after: { items: out } });
    return c.commit(out);
}

type UserScopeInput = { entityIds?: ID[]; loadingPointIds?: ID[]; warehouseIds?: ID[]; pairs?: UserPair[]; routeIds?: ID[] };
/** Scope lists must name known companies, loading points, warehouses, routes and buyer–supplier pairs (same checks as the API). */
function checkScope(c: Ctx, input: UserScopeInput) {
  const known = { entityIds: seed.entities.map((e) => e.id), loadingPointIds: seed.suppliers.map((x) => x.id), warehouseIds: seed.warehouses.map((w) => w.id), routeIds: m.db.routes.map((r) => r.id) };
  for (const k of Object.keys(known) as (keyof typeof known)[]) { const v = input[k]; if (v !== undefined && !(Array.isArray(v) && v.every((x) => known[k].includes(x)))) throw c.httpErr(`${k}: unknown id`, 422); }
  if (input.pairs !== undefined && !(Array.isArray(input.pairs) && input.pairs.every((p) => p && known.entityIds.includes(p.entityId) && known.loadingPointIds.includes(p.supplierId)))) throw c.httpErr('pairs: each needs a known company and supplier', 422);
}
const canUsers = (c: Ctx) => { if (!c.current || !R.hasFeature(c.current.roles, 'users')) throw c.httpErr('Only the directors manage users', 403); };
export async function listUsers(c: Ctx) { c.ensure(); canUsers(c); const last = m.db.lastLogin ?? {}; return c.wait(c.adminUsers().map((u) => ({ ...u, lastLoginAt: last[u.id] ?? null }))); }
export async function createUser(c: Ctx, input: { name: string; phone: string; username?: string; email?: string; roles: Role[]; password?: string; pin?: string } & UserScopeInput) {
    c.ensure(); canUsers(c);
    if (!input.name?.trim() || !input.phone?.trim()) throw new Error('Name and phone are required');
    if (!input.roles?.length) throw new Error('Pick at least one valid role');
    checkScope(c, input);
    const u: UserAdmin = { id: m.uid('u'), name: input.name, phone: input.phone, username: input.username ?? input.name.split(' ')[0].toLowerCase(), email: input.email ?? null, roles: input.roles, entityIds: input.entityIds ?? [], ...R.entityAccess({ roles: input.roles, entityIds: input.entityIds ?? [], warehouseIds: input.warehouseIds ?? [] }, c.ALL_ENTITIES), loadingPointIds: input.loadingPointIds ?? [], warehouseIds: input.warehouseIds ?? [], pairs: input.pairs ?? [], routeIds: input.routeIds ?? [], active: true, hasPassword: !!input.password, hasPin: !!input.pin, driverId: null, features: R.featuresFor(input.roles) };
    c.mockUsers.push(u); (m.db.extraUsers ??= []).push(u);
    c.log('POST', '/users', { recordType: 'user', recordId: u.id, summary: u.name, after: { roles: u.roles, entityIds: u.entityIds, pairs: u.pairs } });
    return c.commit(u);
}
export async function updateUser(c: Ctx, id: ID, input: Partial<Pick<UserAdmin, 'name' | 'email' | 'roles' | 'entityIds' | 'loadingPointIds' | 'warehouseIds' | 'pairs' | 'routeIds' | 'active'>>) {
    c.ensure(); canUsers(c); checkScope(c, input);
    const u = c.adminUsers().find((x) => x.id === id); if (!u) throw c.httpErr('User not found', 404);
    const keys = Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined);
    const before = pick(u, keys);
    Object.assign(u, input, R.entityAccess({ roles: input.roles ?? u.roles, entityIds: input.entityIds ?? u.entityIds, warehouseIds: input.warehouseIds ?? u.warehouseIds }, c.ALL_ENTITIES), { features: R.featuresFor(input.roles ?? u.roles) });
    const live = c.allUsers().find((x) => x.id === id); if (live && live !== u) Object.assign(live, input, { allowedEntityIds: u.allowedEntityIds, canGroup: u.canGroup, features: u.features });
    c.log('PATCH', `/users/${id}`, { recordType: 'user', recordId: id, summary: u.name, before, after: pick(u, keys) });
    return c.commit(u);
}
/** docs/12 A-07: the audit log, search by user, feature, date and text; newest first, paged (directors). */
export async function auditList(c: Ctx, f: AuditFilter = {}): Promise<AuditPage> {
    c.ensure(); if (!c.current || !R.hasFeature(c.current.roles, 'audit')) throw c.httpErr('The audit log is for the directors', 403);
    const q = (f.q ?? '').trim().toLowerCase();
    const from = f.from ? Date.parse(f.from) : -Infinity, to = f.to ? Date.parse(f.to.length === 10 ? `${f.to}T23:59:59.999Z` : f.to) : Infinity;
    const names = new Map(c.allUsers().map((u) => [u.id, u.name]));
    const rows = (m.db.audit ?? []).filter((r) => (!f.userId || r.userId === f.userId) && (!f.feature || r.feature === f.feature) && Date.parse(r.at) >= from && Date.parse(r.at) <= to
      && (!q || `${r.path} ${r.summary ?? ''} ${r.recordId ?? ''} ${names.get(r.userId ?? '') ?? ''}`.toLowerCase().includes(q))).sort((a, b) => b.at.localeCompare(a.at)); // newest first, like the server
    const pageSize = Math.min(200, Math.max(1, f.pageSize ?? 50)), page = Math.max(1, f.page ?? 1);
    const byDay = new Map<string, number>(); for (const r of rows) byDay.set(r.at.slice(0, 10), (byDay.get(r.at.slice(0, 10)) ?? 0) + 1);
    return c.wait({ rows: rows.slice((page - 1) * pageSize, page * pageSize).map((r) => ({ ...r, userName: names.get(r.userId ?? '') ?? (r.userId ? r.userId : 'system') })), total: rows.length, page, pageSize,
      byDay: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, n]) => ({ day, n })) });
  }

/** docs/12 A-04: the agreed transport price of a loaded truck, recorded after loading (Testfie, directors). */
/** FX-4: the cost sheet of a truck (same rules as the server). */
export async function saveCostSheet(c: Ctx, sh: Shipment, input: CostSheetInput) {
    const MO = await import('../money'); const { mockSane } = await import('./sanity');
    const bad = MO.costSheetError(input); if (bad) throw c.httpErr(bad, 422);
    for (const l of input.lines) mockSane('trip-expense', MO.sheetAmount(l), input.currency, Date.now(), input.confirmUnusual);
    const grn = input.grn === undefined ? sh.grn ?? null : input.grn?.trim() || null;
    const other = grn ? m.db.shipments.find((x) => x.id !== sh.id && x.entityId === sh.entityId && x.grn === grn) : null; if (other) throw c.httpErr(`GRN ${grn} is already on ${other.ref}`, 409);
    const paid = (id: string) => m.db.payments.some((p) => p.costId === id);
    const line = (id: string) => { const x = m.db.costs.find((y) => y.id === id && y.shipmentId === sh.id && y.item); if (!x) throw c.httpErr('That line is not on this cost sheet any more. Close it and open it again.', 409); return x; };
    const same = (x: TripCost, l: CostSheetInput['lines'][number]) => x.item === l.item.trim() && x.qty === l.qty && x.unitPrice === l.unitPrice && x.currency === input.currency && (x.productId ?? null) === (l.productId || null);
    // V3-67: a line for one product names a product of this truck
    const onTruck = new Set(sh.legs.flatMap((g) => g.lines.map((x) => x.productId)));
    for (const l of input.lines) if (l.productId && !onTruck.has(l.productId)) throw c.httpErr(`${l.item.trim()}: that product is not on this truck`, 422);
    for (const id of input.removed ?? []) if (paid(line(id).id)) throw c.httpErr(`${line(id).item}: a payment was made, it cannot be removed`, 409);
    for (const l of input.lines) if (l.id && !same(line(l.id), l) && paid(l.id)) throw c.httpErr(`${line(l.id).item}: a payment was made, it cannot be changed`, 409);
    m.db.costs = m.db.costs.filter((x) => !(input.removed ?? []).includes(x.id));
    const rate = R.fxFor(m.db.fxRates ?? seed.seedFxRates(), input.currency, Date.now());
    for (const l of input.lines) {
      const amount = MO.sheetAmount(l), item = l.item.trim();
      const v = { item, qty: l.qty, unitPrice: l.unitPrice, productId: l.productId || null, kind: MO.costKindOf(item), amount, currency: input.currency, fxRate: rate, amountUsd: Math.round((amount / rate) * 100) / 100 };
      if (l.id) { const x = line(l.id); if (!same(x, l)) Object.assign(x, v); } else m.db.costs.push({ id: m.uid('cost'), entityId: sh.entityId, shipmentId: sh.id, ...v });
    }
    sh.grn = grn;
    if (MO.hasCostLines(m.db.costs, sh.id)) undoNoExtra(c, sh); // V3-70: the truck has costs now
    c.log('PUT', `/finance/trips/${sh.id}/cost-sheet`, { recordType: 'shipment', recordId: sh.id, entityId: sh.entityId, summary: `${sh.ref}: cost sheet` });
    return c.commit({ grn, costs: m.db.costs.filter((x) => x.shipmentId === sh.id) });
}
/** V3-70: a cost line was added: the truck is no longer "No extra costs" (audited). */
export function undoNoExtra(c: Pick<Ctx, 'log'>, sh: Shipment) {
  if (!sh.legs.some((l) => l.noExtraCosts)) return;
  for (const l of sh.legs) delete l.noExtraCosts;
  c.log('PUT', `/finance/trips/${sh.id}/no-extra-costs`, { recordType: 'shipment', recordId: sh.id, entityId: sh.entityId, summary: `${sh.ref}: no extra costs undone, a cost was added`, before: { noExtraCosts: true }, after: { noExtraCosts: false } });
}
/** V3-70: mark a truck "No extra costs", or unmark it (same rules as the API). */
export async function setNoExtraCosts(c: Ctx, sh: Shipment, on: unknown) {
  const MO = await import('../money');
  if (typeof on !== 'boolean') throw c.httpErr('Say if the truck has no extra costs', 422);
  if (on && MO.hasCostLines(m.db.costs, sh.id)) throw c.httpErr('This truck has trip costs. Remove them first', 409);
  const was = MO.noExtraCosts(sh);
  if (was !== on) {
    for (const l of sh.legs) { if (on) l.noExtraCosts = true; else delete l.noExtraCosts; }
    c.log('PUT', `/finance/trips/${sh.id}/no-extra-costs`, { recordType: 'shipment', recordId: sh.id, entityId: sh.entityId, summary: `${sh.ref}: ${on ? 'no extra costs' : 'no extra costs undone'}`, before: { noExtraCosts: was }, after: { noExtraCosts: on } });
  }
  return c.commit({ shipmentId: sh.id, noExtraCosts: on });
}
export async function setAgreedPrice(c: Ctx, sh: Shipment, input: { amount: number; currency?: Currency; docRef?: string; confirmUnusual?: boolean }) {
    const shipmentId = sh.id;
    if (!(Number(input?.amount) > 0)) throw c.httpErr('Enter the agreed transport price (above zero)', 422);
    // docs/17 F4: the currency is always explicit and the amount plausible for it
    const { check, note } = (await import('./sanity')).mockSane('transport', input.amount, input.currency, Date.now(), input.confirmUnusual);
    const currency = check.currency as Currency;
    const rate = R.fxFor(m.db.fxRates ?? seed.seedFxRates(), currency, Date.now());
    const cur = m.db.costs.find((c) => c.shipmentId === sh.id && c.kind === 'Transport');
    const before = cur ? { amount: cur.amount, currency: cur.currency } : null;
    if (cur && m.db.payments.some((p) => p.costId === cur.id)) throw c.httpErr('Payments were made against this price, record a correction as another cost instead', 409);
    const x: TripCost = { id: cur?.id ?? m.uid('cost'), entityId: sh.entityId, shipmentId: sh.id, legId: sh.legs[0]?.id, kind: 'Transport', amount: Number(input.amount), currency, docRef: input.docRef?.trim() || `Agreed after loading ${new Date().toISOString().slice(0, 10)}`, fxRate: rate, amountUsd: Math.round((Number(input.amount) / rate) * 100) / 100 };
    if (cur) Object.assign(cur, x); else m.db.costs.push(x);
    const ld = m.db.loadings.find((l) => (l.poId === sh.poId || m.db.pos.find((p) => p.id === l.poId)?.revisionOf === m.db.pos.find((p) => p.id === sh.poId)?.revisionOf) && l.truckNo === sh.truckNo && l.status === 'Loaded');
    if (ld && !sh.fromWarehouseId) { ld.agreedTransport = x.amount; ld.transportCurrency = currency; }
    c.log('POST', `/shipments/${shipmentId}/agreed-price`, { recordType: 'shipment', recordId: shipmentId, entityId: sh.entityId, summary: `${sh.ref}: agreed transport ${currency} ${x.amount}${note}`, before, after: { amount: x.amount, currency } });
    return c.commit(x);
  }

// ---- Warehouses, routes and transport onboarding (doc 08 §3, docs/10) -------------------------------------------
export async function saveWarehouse(c: Ctx, id: ID | null, input: Partial<WarehouseInput>): Promise<Warehouse> {
    c.ensure();
    if (!c.current || !R.canEditWarehouses(c.current.roles)) throw c.httpErr('Only Kabonge (static data) and the directors manage warehouses', 403);
    const cur = id ? seed.warehouses.find((w) => w.id === id) : null;
    if (id && !cur) throw Object.assign(new Error('Warehouse not found'), { status: 404 });
    const cp = cur ? seed.checkpoints.find((c) => c.id === cur.checkpointId) : null;
    const v = { name: cur?.name, country: cur?.country, town: cur?.town, receivingCompanyId: cur?.receivingCompanyId, lat: cp?.lat, lng: cp?.lng, radiusM: cp?.radiusM, active: cur?.active ?? true, ...input };
    const errs = R.validateWarehouse(v, seed.receivingCompanies.map((r) => r.id));
    if (errs.length) throw Object.assign(new Error(errs.join('; ')), { status: 422 });
    const name = v.name!.trim(), country = v.country!.trim(), town = v.town!.trim();
    const codes = cp ? [] : R.uniqueCheckpointCodes(`${name} ${town}`, 'warehouse', takenCodes());
    const ncp: Checkpoint = { ...(cp ?? { id: m.uid('cp-wh'), kind: 'warehouse' as const, code: codes[0], aliases: codes }), name, country: R.countryCode(country), lat: v.lat ?? null, lng: v.lng ?? null, radiusM: v.radiusM ?? 500 }; // V3-51: pin optional
    const nw: Warehouse = { ...(cur ?? { id: m.uid('w'), checkpointId: ncp.id }), name, country, town, receivingCompanyId: v.receivingCompanyId!, active: v.active !== false };
    const up = <T extends { id: ID }>(list: T[] | undefined, x: T) => [...(list ?? []).filter((y) => y.id !== x.id), x];
    m.db.warehouseEdits = up(m.db.warehouseEdits, nw); m.db.checkpointEdits = up(m.db.checkpointEdits, ncp);
    m.applyMasterEdits();
    c.log(id ? 'PATCH' : 'POST', `/masterdata/warehouses${id ? `/${id}` : ''}`, { recordType: 'warehouse', recordId: nw.id, summary: nw.name, before: cur ? { ...cur } : null, after: nw });
    return c.commit(nw);
}
/** V3-51: a PO to several addresses (the demo checks the recipients and records them; no email leaves the browser). */
export async function sendPo(c: Ctx, id: ID, input: { to?: unknown; cc?: unknown } | undefined, markSent: () => Promise<import('../types').PurchaseOrder>) {
    c.ensure();
    const po = m.db.pos.find((p) => p.id === id);
    if (!po) throw c.httpErr('Purchase order not found', 404);
    const sup = seed.suppliers.find((s) => s.id === po.supplierId);
    const to = input?.to !== undefined ? input.to : SD.supplierEmails(sup ?? {}), cc = input?.cc ?? [];
    if (input?.to === undefined && !(to as string[]).length) throw c.httpErr('The supplier has no email address. Add one in Master data, Suppliers', 422);
    const errs = SD.recipientsErrors(to, cc); if (errs.length) throw c.httpErr(errs.join('; '), 422);
    const toList = (to as string[]).map((x) => x.trim()).filter(Boolean), ccList = (cc as string[]).map((x) => x.trim()).filter(Boolean);
    const out = await markSent();
    c.log('POST', `/pos/${id}/send`, { recordType: 'po', recordId: id, entityId: po.entityId, summary: `${po.ref} emailed to ${toList.join(', ')}${ccList.length ? `, copy to ${ccList.join(', ')}` : ''}`, after: { to: toList, cc: ccList } });
    return { ...out, sentTo: toList, sentCc: ccList };
}
/** V3-51: codes in use (seed checkpoints carry none: derived from the name as the demo shows them). */
const takenCodes = (except: ID | null = null) => seed.checkpoints.filter((x) => x.id !== except).flatMap((x) => (x.code ? [x.code, ...(x.aliases ?? [])] : R.checkpointCodes(x.name, x.kind)));
/** Doc 08 §3 + V3-51: add (id null) or edit a route; the checkpoints change only while no truck is on it. */
export async function saveRoute(c: Ctx, id: ID | null, input: Partial<import('../types').RouteInput>) {
    c.ensure();
    if (!c.current || !R.canEditTransport(c.current.roles)) throw c.httpErr(id ? 'Only Kabonge (static data) and the directors change routes' : 'Only Kabonge (static data) and the directors add routes', 403);
    const cur = id ? m.db.routes.find((x) => x.id === id) : null;
    if (id && !cur) throw c.httpErr('Route not found', 404);
    const stops = input.stops !== undefined ? input.stops.map((s) => ({ checkpointId: s.checkpointId, plannedHours: Number(s.plannedHours), plannedDwellHours: Number(s.plannedDwellHours) || 0 })) : cur?.stops ?? [];
    const v = { name: input.name ?? cur?.name, code: input.code ?? cur?.code, distanceKm: input.distanceKm ?? cur?.distanceKm, stops };
    const errs = R.validateRoute(v, seed.checkpoints.map((x) => x.id), m.db.routes, id);
    if (errs.length) throw c.httpErr(errs.join('; '), errs.some((e) => /already/.test(e)) ? 409 : 422);
    if (cur && R.routeStopsChanged(cur.stops, stops)) {
      const n = R.trucksOnRoute(m.db.shipments.flatMap((sh) => sh.legs), cur.id);
      if (n) throw c.httpErr(R.routeBusyText(n), 409);
    }
    const cp = (x: ID) => { const k = seed.checkpoints.find((y) => y.id === x); return k && { name: k.name, code: k.code ?? R.checkpointCodes(k.name, k.kind)[0] }; };
    const r = { id: cur?.id ?? m.uid('r'), name: v.name!.trim(), code: (v.code ?? '').trim().toUpperCase() || R.suggestRouteCode(cp(stops[0].checkpointId), cp(stops.at(-1)!.checkpointId)), distanceKm: v.distanceKm ?? 0, stops };
    if (!cur && m.db.routes.some((x) => x.code.toUpperCase() === r.code)) r.code = `${r.code}-${m.db.routes.length + 1}`.slice(0, 12);
    const keys = cur ? Object.keys(input).filter((k) => ['name', 'code', 'distanceKm', 'stops'].includes(k)) : ['name', 'code', 'distanceKm', 'stops'];
    const what = cur ? (R.routeStopsChanged(cur.stops, stops) ? 'checkpoints changed' : keys.length === 1 && keys[0] === 'stops' ? 'timings changed' : 'edited') : 'added';
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/routes${cur ? `/${cur.id}` : ''}`, { recordType: 'route', recordId: r.id, summary: `Route ${r.name}: ${what}`, before: cur ? pick(cur, keys) : null, after: pick(r, keys) });
    // MD-9: a new record, not the old one changed in place, so the screens show the edit at once
    const out = cur ? { ...cur, ...r } : r;
    if (cur) m.db.routes[m.db.routes.indexOf(cur)] = out; else m.db.routes.push(out);
    return c.commit(out);
}
export const addRoute = (c: Ctx, input: Partial<import('../types').RouteInput>) => saveRoute(c, null, input);
export const updateRouteStops = (c: Ctx, routeId: ID, stops: RouteStop[]) => saveRoute(c, routeId, { stops });
/** V3-51: add (id null) or edit a checkpoint; warehouse checkpoints stay with the warehouse form. */
export async function saveCheckpoint(c: Ctx, id: ID | null, input: Partial<import('../types').CheckpointInput>): Promise<Checkpoint> {
    c.ensure();
    if (!c.current || !R.canEditTransport(c.current.roles)) throw c.httpErr('Only Kabonge (static data) and the directors add or change checkpoints', 403);
    const cur = id ? seed.checkpoints.find((x) => x.id === id) : null;
    if (id && !cur) throw c.httpErr('Checkpoint not found', 404);
    if (cur?.kind === 'warehouse') throw c.httpErr('This is a warehouse. Change it in Master data, Warehouses', 422);
    const v = { name: cur?.name, kind: cur?.kind, country: cur?.country, lat: cur?.lat, lng: cur?.lng, radiusM: cur?.radiusM ?? R.CHECKPOINT_RADIUS.default, ...input };
    const errs = R.validateCheckpoint(v, seed.checkpoints, id);
    if (errs.length) throw c.httpErr(errs.join('; '), errs.some((e) => /already/.test(e)) ? 409 : 422);
    const name = v.name!.trim(), kind = v.kind as Checkpoint['kind'];
    const codes = !cur || cur.name !== name || cur.kind !== kind ? R.uniqueCheckpointCodes(name, kind, takenCodes(id)) : (cur.code ? [cur.code, ...(cur.aliases ?? []).filter((a) => a !== cur.code)] : R.checkpointCodes(name, kind));
    const x: Checkpoint = { id: cur?.id ?? m.uid('cp'), name, kind, country: R.countryCode(v.country!), lat: v.lat ?? null, lng: v.lng ?? null, radiusM: v.radiusM!, code: codes[0], aliases: codes };
    const keys = cur ? Object.keys(input) : ['name', 'kind', 'country', 'lat', 'lng', 'radiusM', 'code'];
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/checkpoints${cur ? `/${x.id}` : ''}`, { recordType: 'checkpoint', recordId: x.id, summary: `Checkpoint ${name} (${x.code}): ${cur ? 'edited' : 'added'}${R.hasPin(x) ? '' : ', no location yet'}`, before: cur ? pick(cur, keys) : null, after: pick(x, keys) });
    m.db.checkpointEdits = upsert(m.db.checkpointEdits, x); m.applyMasterEdits();
    return c.commit(x);
}
export async function saveProvider(c: Ctx, id: ID | null, input: Partial<ProviderInput>): Promise<Provider> {
    c.ensure(); canTransport(c);
    const cur = id ? m.db.providers.find((p) => p.id === id) : null;
    if (id && !cur) throw c.httpErr('Provider not found', 404);
    const v = { name: cur?.name, kind: cur?.kind ?? (cur && !cur.regular ? 'market' : 'company'), regular: cur?.regular, phone: cur?.phone, contactName: cur?.contactName, email: cur?.email, notes: cur?.notes, active: cur?.active ?? true, ...input } as Partial<ProviderInput>;
    const errs = R.validateProvider(v, m.db.providers, id); if (errs.length) throw c.httpErr(errs.join('; '), 422);
    const x: Provider = { id: cur?.id ?? m.uid('pr'), name: v.name!.trim(), kind: v.kind!, regular: v.regular ?? v.kind !== 'market', phone: v.phone ? R.normPhone(v.phone) : '', contactName: (v.contactName ?? '').trim(), email: (v.email ?? '').trim(), notes: (v.notes ?? '').trim(), active: v.active !== false };
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/providers${cur ? `/${cur.id}` : ''}`, { recordType: 'provider', recordId: x.id, summary: x.name, before: cur ? { ...cur } : null, after: x });
    if (cur) m.db.providers[m.db.providers.indexOf(cur)] = x; else m.db.providers.push(x); // MD-9: a new record, the edit shows at once
    return c.commit(x);
}
/** Add or edit a truck: unique registration, capacity in cases, default driver; `active: false` takes it off queues. */
export async function saveTruck(c: Ctx, id: ID | null, input: Partial<TruckInput>): Promise<Truck> {
    c.ensure(); canTransport(c);
    const cur = id ? m.db.trucks.find((t) => t.id === id) : null;
    if (id && !cur) throw c.httpErr('Truck not found', 404);
    const v = { providerId: cur?.providerId, reg: cur?.reg, trailer: cur?.trailer ?? '', capacityCases: cur?.capacityCases, defaultDriverId: cur?.defaultDriverId ?? null, active: cur?.active ?? true, note: cur?.note ?? null, documents: cur?.documents ?? [], ...input } as Partial<TruckInput>;
    const errs = R.validateTruck(v, { providers: m.db.providers, trucks: m.db.trucks, drivers: m.db.drivers }, id); if (errs.length) throw c.httpErr(errs.join('; '), 422);
    if (cur && v.active === false && cur.active !== false && m.db.waiting.some((w) => w.truckId === cur.id && w.status === 'Waiting')) throw c.httpErr(`${cur.reg} is in a loading queue, remove it from the queue first`, 409);
    { const e = R.truckOverrideError(input, cur ?? null, c.current?.roles ?? []); if (e) throw c.httpErr(e.error, e.status); } // V3-46 (TF-1)
    const x: Truck = { ...(cur ?? {}), id: cur?.id ?? m.uid('t'), providerId: v.providerId!, reg: R.normReg(v.reg), trailer: (v.trailer ?? '').trim().toUpperCase(), capacityCases: v.capacityCases!, active: v.active !== false, note: v.note ?? null, documents: (v.documents ?? []).map((d) => ({ id: d.id || m.uid('doc'), kind: d.kind ?? 'photo', name: d.name })),
      minCases: R.truckOverride(input.minCases, cur?.minCases), maxCases: R.truckOverride(input.maxCases, cur?.maxCases) };
    if (v.defaultDriverId) x.defaultDriverId = v.defaultDriverId; else delete x.defaultDriverId;
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/trucks${cur ? `/${cur.id}` : ''}`, { recordType: 'truck', recordId: x.id, summary: x.reg, before: cur ? { ...cur } : null, after: x });
    if (cur) m.db.trucks[m.db.trucks.indexOf(cur)] = x; else m.db.trucks.push(x); // MD-9: a new record, the edit shows at once
    return c.commit(x);
}
/** Add or edit a driver (unique phone). `appLogin: true` with `hasApp` gives the driver a field-app login (PIN). */
export async function saveDriver(c: Ctx, id: ID | null, input: Partial<DriverInput> & { appLogin?: boolean }): Promise<SavedDriver> {
    c.ensure(); canTransport(c);
    const cur = id ? m.db.drivers.find((d) => d.id === id) : null;
    if (id && !cur) throw c.httpErr('Driver not found', 404);
    const v = { providerId: cur?.providerId, name: cur?.name, phone: cur?.phone, licence: cur?.licence ?? '', hasApp: cur?.hasApp ?? false, active: cur?.active ?? true, ...input };
    const errs = R.validateDriver(v, { providers: m.db.providers, drivers: m.db.drivers }, id); if (errs.length) throw c.httpErr(errs.join('; '), 422);
    const phone = R.normPhone(v.phone);
    const x: Driver = { ...(cur ?? {}), id: cur?.id ?? m.uid('d'), providerId: v.providerId!, name: v.name!.trim(), phone, licence: (v.licence ?? '').trim(), hasApp: v.hasApp === true, active: v.active !== false };
    if (cur && cur.phone !== phone) { delete x.localPhone; delete x.phoneNote; }
    let login: SavedDriver['login'];
    if (input.appLogin && x.hasApp) {
      const owner = c.allUsers().find((u) => R.normPhone(u.phone) === phone);
      if (owner && !owner.roles.includes('driver')) throw c.httpErr('This phone number belongs to an office user, use another number for the driver', 409);
      if (owner) login = { userId: owner.id, username: owner.id.replace(/^u-/, '') };
      else {
        const u: User = { id: m.uid('u'), name: x.name, phone, roles: ['driver'], entityIds: [], loadingPointIds: [], warehouseIds: [], ...R.entityAccess({ roles: ['driver'], entityIds: [] }, c.ALL_ENTITIES), features: [] };
        (m.db.extraUsers ??= []).push(u);
        c.mockUsers.push({ ...u, username: u.id.replace(/^u-/, ''), email: null, active: true, hasPassword: false, hasPin: true, driverId: x.id });
        login = { userId: u.id, username: u.id.replace(/^u-/, ''), pin: '1234' }; // demo PIN (mock)
      }
    }
    c.log(cur ? 'PATCH' : 'POST', `/masterdata/drivers${cur ? `/${cur.id}` : ''}`, { recordType: 'driver', recordId: x.id, summary: x.name, before: cur ? { ...cur } : null, after: x });
    if (cur) m.db.drivers[m.db.drivers.indexOf(cur)] = x; else m.db.drivers.push(x); // MD-9: a new record, the edit shows at once
    return c.commit({ ...x, ...(login ? { login } : {}) });
}
/** PM-1 PM-2: several transport payments at once, one per truck, all or none (the same checks as the API). Here, not in
 *  mock-client.ts, so the apps' demo entries stay in budget. */
export async function payMany(c: Ctx, input: TripPayManyInput, threshold: number, sees: (sh: Shipment) => boolean, scope: (entityId: ID | undefined) => void): Promise<TripPayManyResult> {
  const M = await import('../money'); const S = await import('./sanity');
  const bad = M.payManyError(input, new Date().toISOString().slice(0, 10)); if (bad) throw c.httpErr(bad, 422);
  const rowErr = (shipmentId: ID, msg: string, code = 422) => Object.assign(c.httpErr(msg, code), { shipmentId });
  const provName = (id: ID) => m.db.providers.find((x) => x.id === id)?.name ?? id;
  const info = { kind: input.kind, method: input.method, paidOn: input.paidOn || undefined, clearedOn: input.clearedOn || undefined };
  const reference = input.reference.trim(); const notes: string[] = [];
  const plan = input.groups.flatMap((g) => g.lines.map((l) => {
    const sh = m.db.shipments.find((x) => x.id === l.shipmentId); if (!sh || !sees(sh)) throw rowErr(l.shipmentId, 'Shipment not found', 404);
    scope(sh.entityId);
    const truck = m.db.trucks.find((x) => x.id === sh.legs[0]?.truckId);
    if (!truck || truck.providerId !== g.providerId) throw rowErr(sh.id, `${sh.ref}: this truck is not ${provName(g.providerId)}'s`);
    const cost = m.db.costs.filter((c) => c.shipmentId === sh.id && c.kind === 'Transport').sort((a, b) => a.id.localeCompare(b.id))[0];
    if (!cost) throw rowErr(sh.id, `${sh.ref}: record the agreed price first`);
    const balance = Math.round((cost.amount - M.deductionIn(cost, M.deductedOn(m.db.deductions, sh.id)) - m.db.payments.filter((p) => p.costId === cost.id).reduce((a, p) => a + p.amount, 0)) * 100) / 100; // V3-70: less missing cases
    if (balance <= 0.005) throw rowErr(sh.id, `${sh.ref}: already paid`, 409);
    if (l.amount > balance + 0.005) throw rowErr(sh.id, `${sh.ref}: that is more than the balance of ${cost.currency} ${balance.toFixed(2)}`);
    const { note } = S.mockSane('payment', l.amount, cost.currency, Date.now(), input.confirmUnusual); if (note) notes.push(`${sh.ref}${note}`);
    return { sh, cost, amount: l.amount, provider: provName(g.providerId) };
  }));
  const at = new Date().toISOString();
  const pays = plan.map(({ sh, cost, amount }) => {
    const rate = cost.fxRate ?? 1, amountUsd = Math.round((amount / rate) * 100) / 100;
    return { id: m.uid('pay'), entityId: sh.entityId, shipmentId: sh.id, costId: cost.id, amount, at, reference, status: amountUsd > threshold ? 'Pending approval' as const : 'Paid' as const, fxRate: rate, amountUsd, ...info };
  });
  m.db.payments.push(...pays);
  const byProv = [...new Set(plan.map((x) => x.provider))].map((pv) => { const xs = plan.filter((x) => x.provider === pv); return `${pv}: ${xs.length} truck${xs.length === 1 ? '' : 's'}, ${M.moneyByCurrency(xs.map((x) => ({ currency: x.cost.currency, amount: x.amount })))}`; });
  c.log('POST', '/finance/payments/bulk', { recordType: 'payment', recordId: pays[0].id, summary: `Payments to ${byProv.join('; ')} · ${reference}${notes.length ? ` · ${notes.join(' · ')}` : ''}`, after: { reference, ...info, note: input.note?.trim() || null, payments: pays.map((p) => ({ id: p.id, amount: p.amount, status: p.status })) } });
  const pending = pays.filter((p) => p.status === 'Pending approval');
  if (pending.length) m.notify('Payment needs approval', `${pending.length} payment${pending.length === 1 ? '' : 's'} · ${reference}`, '#/trucks?tab=costs&by=trips', ['director'], pending[0].entityId);
  return c.commit({ payments: pays, pending: pending.length });
}
