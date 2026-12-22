import { fullAccess, maxTruckCasesError, moneySettingsSummary, normOfficePhone, officePhoneError, truckLimitsError } from '@btw/api/rules';
import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Inject } from '@nestjs/common';
import { Me, Public, Roles } from '../auth/decorators';
import { isGlobal, type Principal } from '../auth/principal';
import { AuthService, type LoginInput } from '../auth/auth.service';
import { once } from '../common/idempotency';
import { fail, forbidden } from '../common/errors';
import { config } from '../config/config';
import { db, schema } from '../db/client';
import { fxRates, loadEntities } from '../domain/companies';
import { invalidateEntities } from '../auth/entity-scope';
import { seedDemo } from '../db/seed';
import { PDF, type PdfPort } from '../integrations/ports';
import { FinanceService } from '../domain/finance.service';
import { LogisticsService, type AckInput, type ConfirmLoadingInput } from '../domain/logistics.service';
import type { ShipmentEditInput } from '@btw/api/shipment-edit';
import { PeriodPlansService } from '../domain/period-plans.service';
import { PlanningService } from '../domain/planning.service';
import { PlatformService } from '../domain/platform.service';
import { DriverPapersService } from '../domain/driver-papers.service';
import type { DriverPaperInput, SaleReturnInput, TripPayManyInput } from '@btw/api/types';
import { bundleFor, RefService } from '../domain/ref.service';
import { StockService } from '../domain/stock.service';
import { SyncService, type SyncItem } from '../domain/sync.service';
import { ReportsService } from '../domain/reports.service';
import * as RP from '@btw/api/reports';
import type { CheckpointPass, DriverInput, Leg, ProviderInput, TruckInput, WarehouseInput, PeriodPlan, PoInput, PoUpdateInput, RouteStop, Sale, TripCost, TruckIssue } from '@btw/api/types';
import { canChangeSettings, defaultMoneySettings, defaultPvThresholds, featuresFor } from '@btw/api/rules';
import { landingPatch, landingSettingsError, landingSettingsSummary } from '@btw/api/money';
import { expectedDaysError } from '@btw/api/money';
import { expectedDays } from '../domain/po-steps';
import type { ExpectedDays, PoConfirmationInput } from '@btw/api/types';
import type { ClientInput, ClientPaymentInput, MoneySettings, NotifyPrefs } from '@btw/api/types';
import { auditNote } from '../common/audit-context';
import { eq } from 'drizzle-orm';

type Idem = string | undefined;
const sendPdf = (res: FastifyReply, name: string, pdf: Buffer) => res.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${name}.pdf"`).send(pdf);

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private platform: PlatformService) {}
  @Public() @Post('login') @HttpCode(200) login(@Body() b: LoginInput, @Req() req: FastifyRequest) { return this.auth.login(b ?? {}, req.ip); } // SEC-3: limits per address
  /** Demo sign-in pickers (not in production). */
  @Public() @Get('demo-users') demoUsers() {
    if (process.env.NODE_ENV === 'production') fail('Not available', 404, 'not-found');
    return this.platform.demoUsers();
  }
  /** V3-27 test mode: says only whether it is on; the account list and the sign-in are 404 while it is off. */
  @Public() @Get('test-login') testStatus() { return this.auth.testStatus(); }
  @Public() @Post('test-login/accounts') @HttpCode(200) testAccounts(@Body() b: { key?: string }) { return this.auth.testAccounts(b?.key); }
  @Public() @Post('test-login') @HttpCode(200) testLogin(@Body() b: { key?: string; user?: string }) { return this.auth.testLogin(b ?? {}); }
  @Public() @Post('refresh') @HttpCode(200) refresh(@Body() b: { refreshToken: string }) { return this.auth.refresh(b?.refreshToken); }
  @Post('logout') @HttpCode(204) async logout(@Me() p: Principal) { await this.auth.logout(p); }
  /** MA-08: remote sign-out of a lost device (admin/director, or the user's own device). */
  @Post('devices/:id/revoke') @HttpCode(204) async revoke(@Me() p: Principal, @Param('id') id: string) {
    const own = (await this.platform.devices(p, p.id)).some((d) => d.id === id);
    if (!own && !p.roles.some((r) => r === 'admin' || r === 'director')) forbidden();
    await this.auth.revokeDevice(id);
  }
}

@Controller()
export class MeController {
  constructor(private platform: PlatformService, private auth: AuthService) {}
  @Get('me') me(@Me() p: Principal) { const { channel: _c, ...u } = p; return { ...u, features: featuresFor(p.roles) }; }
  @Post('devices') @HttpCode(200) device(@Me() p: Principal, @Body() b: { pushToken?: string; platform?: string; appVersion?: string }) { return this.platform.registerDevice(p, b ?? {}); }
  @Get('notifications') notifications(@Me() p: Principal) { return this.platform.notifications(p); }
  /** V3-14: my profile: details, own password / PIN (fresh session here, others end), my signed-in devices. */
  @Get('me/profile') profile(@Me() p: Principal) { return this.platform.myProfile(p); }
  @Patch('me') updateMe(@Me() p: Principal, @Body() b: { name?: string; email?: string | null }) { return this.platform.updateMe(p, b ?? {}); }
  @Post('me/secret') @HttpCode(200) async mySecret(@Me() p: Principal, @Body() b: { current?: string; password?: string; pin?: string }) {
    const s = await this.auth.changeOwnSecret(p, b ?? {});
    auditNote({ recordType: 'user', recordId: p.id, summary: `${p.name}: own ${b?.pin !== undefined ? 'PIN' : 'password'} changed; other sessions ended` });
    return s;
  }
  @Get('me/devices') myDevices(@Me() p: Principal) { return this.platform.myDevices(p); }
  /** V3-12: my email / SMS choices for money notifications (in-app is always on). */
  @Get('me/notify') async myNotify(@Me() p: Principal): Promise<NotifyPrefs> {
    const [u] = await db.select({ email: schema.users.notifyEmail, sms: schema.users.notifySms }).from(schema.users).where(eq(schema.users.id, p.id));
    return { email: !!u?.email, sms: !!u?.sms };
  }
  @Put('me/notify') async setMyNotify(@Me() p: Principal, @Body() b: Partial<NotifyPrefs>): Promise<NotifyPrefs> {
    if ((b?.email !== undefined && typeof b.email !== 'boolean') || (b?.sms !== undefined && typeof b.sms !== 'boolean')) fail('Choose on or off', 422);
    const set: Partial<{ notifyEmail: boolean; notifySms: boolean }> = {};
    if (b?.email !== undefined) set.notifyEmail = b.email;
    if (b?.sms !== undefined) set.notifySms = b.sms;
    if (Object.keys(set).length) await db.update(schema.users).set(set).where(eq(schema.users.id, p.id));
    return this.myNotify(p);
  }
  @Post('notifications/read') @HttpCode(200) read(@Me() p: Principal, @Body() b: { ids?: string[] }) { return this.platform.markRead(p, b?.ids); }
}

/** Companies (tenants) and director-approved exchange rates. */
@Controller()
export class CompaniesController {
  constructor(private ref: RefService) {}
  /** Company records the user may work in (legal/contact/brand fields); `GET /ref` has all three for lookups. */
  @Get('entities') async list(@Me() p: Principal) { return (await loadEntities()).filter((e) => p.allowedEntityIds.includes(e.id)); }
  @Get('settings/fx') fx() { return fxRates(); }
  /** PV-05: planned-vs-actual flag thresholds (behind = share of expected-to-date, over = share of plan). */
  @Get('settings/pv-thresholds') async pv() { const [r] = await db.select().from(schema.settings).where(eq(schema.settings.key, 'pvThresholds')); return (r?.value as typeof defaultPvThresholds) ?? defaultPvThresholds; }
  @Put('settings/pv-thresholds') async setPv(@Me() p: Principal, @Body() b: { behind?: number; over?: number }) {
    if (!fullAccess(p.roles)) forbidden('Only directors and the administrator change the planned-vs-actual thresholds');
    const behind = Number(b?.behind), over = Number(b?.over);
    if (!(behind > 0 && behind <= 1) || !(over >= 1 && over <= 2)) fail('Behind must be above 0 and at most 1; over between 1 and 2', 400, 'bad-request');
    const value = { behind, over };
    await db.insert(schema.settings).values({ key: 'pvThresholds', value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
    return value;
  }
  /** V3-23: expected days to load and to arrive, per supplier and route (planner, directors, administrator). */
  @Get('settings/expected-days') expected(): Promise<ExpectedDays> { return expectedDays(); }
  @Put('settings/expected-days') async setExpected(@Me() p: Principal, @Body() b: ExpectedDays): Promise<ExpectedDays> {
    if (!fullAccess(p.roles) && !p.roles.includes('planner')) forbidden('Expected days are set by the planner, the directors and the administrator');
    const { bundle } = await this.ref.get();
    const err = expectedDaysError(b, bundle.suppliers.map((x) => x.id), bundle.routes.map((x) => x.id));
    if (err) fail(err, 422);
    const before = await expectedDays();
    const value: ExpectedDays = { rows: b.rows.map((r) => ({ supplierId: r.supplierId, routeId: r.routeId, loadDays: r.loadDays, arriveDays: r.arriveDays })) };
    await db.insert(schema.settings).values({ key: 'expectedDays', value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
    auditNote({ recordType: 'settings', recordId: 'expectedDays', summary: `Expected days: ${value.rows.length} set`, before, after: value });
    return value;
  }
  /** V3-12: Management → Settings. Everyone with the Management pages may read; directors and the system administrator change. */
  @Get('settings/money') async money(): Promise<MoneySettings> {
    const [r] = await db.select().from(schema.settings).where(eq(schema.settings.key, 'money'));
    return { ...defaultMoneySettings, ...(r?.value as Partial<MoneySettings> | undefined) };
  }
  @Put('settings/money') async setMoney(@Me() p: Principal, @Body() b: Partial<MoneySettings>): Promise<MoneySettings> {
    if (!canChangeSettings(p.roles)) forbidden('Only directors and the system administrator change these settings');
    if (b?.advanceApproval !== undefined && typeof b.advanceApproval !== 'boolean') fail('Choose on or off', 422);
    if (b?.maxTruckCases !== undefined) { const e = maxTruckCasesError(b.maxTruckCases); if (e) fail(e, 422); }
    { const e = landingSettingsError(b ?? {}); if (e) fail(e, 422); } // V3-67
    { const e = officePhoneError(b?.officePhone); if (e) fail(e, 422); } // V3-71
    const before = await this.money();
    const value = { ...before, ...landingPatch(b ?? {}), ...(b?.officePhone !== undefined ? { officePhone: normOfficePhone(b.officePhone) } : {}), ...(b?.advanceApproval !== undefined ? { advanceApproval: b.advanceApproval } : {}), ...(b?.maxTruckCases !== undefined ? { maxTruckCases: Number(b.maxTruckCases) } : {}), ...(b?.minTruckCases !== undefined ? { minTruckCases: Number(b.minTruckCases) } : {}) };
    // V3-46 (TF-1): the default minimum, never above the default maximum
    if (b?.minTruckCases !== undefined || b?.maxTruckCases !== undefined) { const e = truckLimitsError(b?.minTruckCases ?? value.minTruckCases, value.maxTruckCases); if (e) fail(e, 422); }
    await db.insert(schema.settings).values({ key: 'money', value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
    auditNote({ recordType: 'settings', recordId: 'money', summary: landingSettingsSummary(b ?? {}, value) ?? moneySettingsSummary(b ?? {}, value), before, after: value });
    return value;
  }
  /** Directors approve a month's rate: units of currency per 1 USD (avg → P&L, closing → stock/balances). */
  @Put('settings/fx') async setFx(@Me() p: Principal, @Body() b: { currency?: string; month?: string; avg?: number; closing?: number }) {
    if (!fullAccess(p.roles)) forbidden('Only directors and the administrator approve exchange rates');
    const currency = typeof b?.currency === 'string' ? b.currency.toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(currency) || currency === 'USD' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b?.month)) || !(Number(b?.avg) > 0) || !(Number(b?.closing) > 0)) fail('Give a month (YYYY-MM), a currency other than USD and rates above zero', 400, 'bad-request');
    const row = { currency, month: String(b.month), avg: Number(b.avg), closing: Number(b.closing), byUserId: p.id, at: new Date().toISOString() };
    await db.insert(schema.fxRates).values(row).onConflictDoUpdate({ target: [schema.fxRates.currency, schema.fxRates.month], set: { avg: row.avg, closing: row.closing, byUserId: p.id, at: row.at } });
    return { currency, month: row.month, avg: row.avg, closing: row.closing };
  }
}

@Controller()
export class RefController {
  constructor(private driverPapers: DriverPapersService, private ref: RefService, private platform: PlatformService) {}
  /** Reference bundle for both apps; supports If-None-Match. */
  /** docs/12 A-04: loaders, receivers and drivers get the bundle without the price list (own ETag). */
  @Get('ref') async bundle(@Me() p: Principal, @Headers('if-none-match') inm: string | undefined, @Res() res: FastifyReply) {
    const { bundle, etag: e0 } = await this.ref.get();
    const { bundle: b, etag } = bundleFor(p, bundle, e0); // SEC-2: prices and staff contacts by role
    if (inm === etag) return res.status(304).send();
    return res.header('ETag', etag).header('Cache-Control', 'private, max-age=0, must-revalidate').send(b);
  }
  @Get('masterdata/:kind') async kind(@Me() p: Principal, @Param('kind') kind: string) {
    const { bundle, etag } = await this.ref.get();
    const b = bundleFor(p, bundle, etag).bundle as unknown as Record<string, unknown>;
    const key = kind.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return b[key] ?? fail(`Unknown master data kind ${kind}`, 404, 'not-found');
  }
  // Transport onboarding (docs/10): truck planners, fleet, planners, directors, admins
  @Post('masterdata/trucks') addTruck(@Me() p: Principal, @Body() b: Partial<TruckInput>) { return this.platform.saveTruck(p, null, b ?? {}); }
  @Patch('masterdata/trucks/:id') editTruck(@Me() p: Principal, @Param('id') id: string, @Body() b: Partial<TruckInput>) { return this.platform.saveTruck(p, id, b ?? {}); }
  /** V3-24 driver papers: list, add (after POST /files), open (a five minute link), remove. */
  @Get('masterdata/driver-papers') papers(@Me() p: Principal) { return this.driverPapers.list(p); }
  @Post('masterdata/drivers/:id/papers') addPaper(@Me() p: Principal, @Param('id') id: string, @Body() b: DriverPaperInput) { return this.driverPapers.add(p, id, b ?? ({} as DriverPaperInput)); }
  @Get('masterdata/driver-papers/:id/link') paperLink(@Me() p: Principal, @Param('id') id: string) { return this.driverPapers.link(p, id); }
  @Delete('masterdata/driver-papers/:id') removePaper(@Me() p: Principal, @Param('id') id: string) { return this.driverPapers.remove(p, id); }
  @Post('masterdata/drivers') addDriver(@Me() p: Principal, @Body() b: Partial<DriverInput> & { appLogin?: boolean }) { return this.platform.saveDriver(p, null, b ?? {}); }
  @Patch('masterdata/drivers/:id') editDriver(@Me() p: Principal, @Param('id') id: string, @Body() b: Partial<DriverInput> & { appLogin?: boolean }) { return this.platform.saveDriver(p, id, b ?? {}); }
  @Post('masterdata/providers') addProvider(@Me() p: Principal, @Body() b: Partial<ProviderInput>) { return this.platform.saveProvider(p, null, { kind: (b as { regular?: boolean })?.regular === false ? 'market' : 'company', ...(b ?? {}) }); }
  @Patch('masterdata/providers/:id') editProvider(@Me() p: Principal, @Param('id') id: string, @Body() b: Partial<ProviderInput>) { return this.platform.saveProvider(p, id, b ?? {}); }
  @Post('masterdata/routes') addRoute(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveRoute(p, null, b); }
  // V3-51: checkpoints (warehouse checkpoints stay with the warehouse form)
  @Post('masterdata/checkpoints') addCheckpoint(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveCheckpoint(p, null, b); }
  @Patch('masterdata/checkpoints/:id') editCheckpoint(@Me() p: Principal, @Param('id') id: string, @Body() b: unknown) { return this.platform.saveCheckpoint(p, id, b); }
  @Post('masterdata/warehouses') addWarehouse(@Me() p: Principal, @Body() b: WarehouseInput) { return this.platform.saveWarehouse(p, null, b); }
  @Patch('masterdata/warehouses/:id') editWarehouse(@Me() p: Principal, @Param('id') id: string, @Body() b: Partial<WarehouseInput>) { return this.platform.saveWarehouse(p, id, b as WarehouseInput); }
  // Static data (docs/12 A-05): companies, suppliers, goods, receiving companies — Kabonge and the directors
  /** V3-54 (IM-1): import from Excel, all or none */
  @Post('masterdata/entities/bulk') addEntities(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveEntities(p, b); }
  @Post('masterdata/entities') addEntity(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveEntity(p, null, b); }
  @Patch('masterdata/entities/:id') editEntity(@Me() p: Principal, @Param('id') id: string, @Body() b: unknown) { return this.platform.saveEntity(p, id, b); }
  @Post('masterdata/suppliers/bulk') addSuppliers(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveSuppliers(p, b); }
  @Post('masterdata/suppliers') addSupplier(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveSupplier(p, null, b); }
  @Patch('masterdata/suppliers/:id') editSupplier(@Me() p: Principal, @Param('id') id: string, @Body() b: unknown) { return this.platform.saveSupplier(p, id, b); }
  @Post('masterdata/products') addProduct(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveProduct(p, null, b); }
  /** V3-52 (MD-3): several goods of one supplier, all or none */
  @Post('masterdata/products/bulk') addProducts(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveProducts(p, b); }
  @Patch('masterdata/products/:id') editProduct(@Me() p: Principal, @Param('id') id: string, @Body() b: unknown) { return this.platform.saveProduct(p, id, b); }
  /** V3-65 (GD-1): delete goods not used anywhere (409 with where they are used) */
  @Delete('masterdata/products/:id') deleteProduct(@Me() p: Principal, @Param('id') id: string) { return this.platform.deleteProduct(p, id); }
  /** V3-65 (UM-1, UM-2): units of measure, directors and the administrator */
  @Post('masterdata/units') addUnit(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveSizeUnit(p, b); }
  @Patch('masterdata/units/:code') editUnit(@Me() p: Principal, @Param('code') code: string, @Body() b: unknown) { return this.platform.setSizeUnitActive(p, code, b); }
  @Delete('masterdata/units/:code') deleteUnit(@Me() p: Principal, @Param('code') code: string) { return this.platform.deleteSizeUnit(p, code); }
  @Post('masterdata/receiving-companies/bulk') addRcs(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveReceivingCompanies(p, b); }
  @Post('masterdata/receiving-companies') addRc(@Me() p: Principal, @Body() b: unknown) { return this.platform.saveReceivingCompany(p, null, b); }
  @Patch('masterdata/receiving-companies/:id') editRc(@Me() p: Principal, @Param('id') id: string, @Body() b: unknown) { return this.platform.saveReceivingCompany(p, id, b); }
  /** docs/12 A-07: the audit log — ?userId&feature&from&to&q&page&pageSize (directors). */
  @Get('audit') audit(@Me() p: Principal, @Query() q: Record<string, unknown>) { return this.platform.audit(p, q ?? {}); }
  @Patch('masterdata/routes/:id') route(@Me() p: Principal, @Param('id') id: string, @Body() b: unknown) { return this.platform.saveRoute(p, id, b); }
}

@Controller('users')
@Roles('admin', 'director')
export class UsersController {
  constructor(private platform: PlatformService) {}
  @Get() list(@Me() p: Principal) { return this.platform.users(p); }
  @Post() create(@Me() p: Principal, @Body() b: Parameters<PlatformService['createUser']>[1]) { return this.platform.createUser(p, b); }
  @Patch(':id') update(@Me() p: Principal, @Param('id') id: string, @Body() b: Parameters<PlatformService['updateUser']>[2]) { return this.platform.updateUser(p, id, b ?? {}); }
  @Post(':id/secret') @HttpCode(200) secret(@Me() p: Principal, @Param('id') id: string, @Body() b: { pin?: string; password?: string }) { return this.platform.setSecret(p, id, b ?? {}); }
  @Get(':id/devices') devices(@Me() p: Principal, @Param('id') id: string) { return this.platform.devices(p, id); }
}

@Controller()
export class PlanningController {
  constructor(private planning: PlanningService) {}
  /** Orders behind the POs (read-only). POs are created, updated and deleted under /pos (docs/09 §4) — no drafts. */
  @Get('plans') list(@Me() p: Principal) { return this.planning.list(p); }
  @Get('plans/:id') get(@Me() p: Principal, @Param('id') id: string) { return this.planning.get(p, id); }
  @Get('plans/:id/plan-context') planContext(@Me() p: Principal, @Param('id') id: string) { return this.planning.planContext(p, id); }
  /** Effective POs (latest revision) with their stage; `?all=1` also lists deleted ones. */
  @Get('pos') pos(@Me() p: Principal, @Query('all') all?: string) { return this.planning.listPos(p, all === '1' || all === 'true'); }
  @Post('pos') createPo(@Me() p: Principal, @Body() b: PoInput) { return this.planning.createPo(p, b); }
  @Get('pos/:id') po(@Me() p: Principal, @Param('id') id: string) { return this.planning.getPo(p, id); }
  /** Update = the next revision (reason required); never an overwrite. */
  @Put('pos/:id') updatePo(@Me() p: Principal, @Param('id') id: string, @Body() b: PoUpdateInput) { return this.planning.updatePo(p, id, b); }
  /** Soft delete with a reason, only while nothing has been loaded. */
  @Post('pos/:id/delete') @HttpCode(200) deletePo(@Me() p: Principal, @Param('id') id: string, @Body() b: { reason?: string }) { return this.planning.deletePo(p, id, b?.reason ?? ''); }
  /** Approvals on: a director approves (signature) or rejects (comment → deleted) a PO awaiting approval. */
  @Post('pos/:id/decision') @HttpCode(200) decide(@Me() p: Principal, @Param('id') id: string, @Body() b: { action: 'approved' | 'rejected'; comment?: string; signature?: string }) { return this.planning.decidePo(p, id, b?.action, b?.comment, b?.signature); }
  /** V3-23 steps: Sent, Supplier confirmed, Revised, Pro-forma, Paid, Loading. */
  @Get('pos/:id/steps') poSteps(@Me() p: Principal, @Param('id') id: string) { return this.planning.steps(p, id); }
  @Post('pos/:id/confirm') @HttpCode(200) confirmPo(@Me() p: Principal, @Param('id') id: string, @Body() b: PoConfirmationInput) { return this.planning.confirmSupplier(p, id, b ?? ({} as PoConfirmationInput)); }
  @Post('pos/:id/load-early') @HttpCode(200) loadEarly(@Me() p: Principal, @Param('id') id: string, @Body() b: { reason?: string }) { return this.planning.allowEarly(p, id, b?.reason); }
  @Post('pos/:id/sent') @HttpCode(200) sent(@Me() p: Principal, @Param('id') id: string) { return this.planning.markSent(p, id); }
  @Post('pos/:id/send') @HttpCode(200) send(@Me() p: Principal, @Param('id') id: string, @Body() b: { to?: unknown; cc?: unknown } | undefined) { return this.planning.sendPo(p, id, b && typeof b === 'object' ? b : undefined); }
  @Get('pos/:id/pdf') async pdf(@Me() p: Principal, @Param('id') id: string, @Res() res: FastifyReply) { const { po } = await this.planning.getPo(p, id); return sendPdf(res, po.ref, await this.planning.poPdf(p, id)); }
  @Get('pos/:id/letter') letter(@Me() p: Principal, @Param('id') id: string) { return this.planning.poLetterData(p, id); }
}

/** Period plans (§8.3 PL-06…12): what each company plans to buy over a month / quarter / half / year / custom period. */
// Period plans are suggestions: no submit / decision / amendments (removed) — a save is final, with edit history.
@Controller('period-plans')
export class PeriodPlansController {
  constructor(private plans: PeriodPlansService) {}
  /** Active plans; `?all=1` also lists Replaced ones (kept for history). */
  @Get() list(@Me() p: Principal, @Query('all') all?: string) { return this.plans.list(p, all === '1' || all === 'true'); }
  @Post() create(@Me() p: Principal, @Body() b: Parameters<PeriodPlansService['create']>[1]) { return this.plans.create(p, b ?? {}); }
  @Post('overlaps') @HttpCode(200) overlaps(@Me() p: Principal, @Body() b: Partial<PeriodPlan>) { return this.plans.overlaps(p, b ?? {}); }
  @Get(':id') get(@Me() p: Principal, @Param('id') id: string) { return this.plans.get(p, id); }
  @Put(':id') save(@Me() p: Principal, @Param('id') id: string, @Body() b: Partial<PeriodPlan>) { return this.plans.save(p, id, b ?? {}); }
  @Post(':id/copy') copy(@Me() p: Principal, @Param('id') id: string, @Body() b: { from?: string; to?: string; title?: string; replace?: boolean }) { return this.plans.copy(p, id, b ?? {}); }
  @Get(':id/versions') versions(@Me() p: Principal, @Param('id') id: string) { return this.plans.versions(p, id); }
}

@Controller()
export class LoadingController {
  constructor(private logistics: LogisticsService) {}
  @Get('waiting') waiting(@Me() p: Principal, @Query('loadingPointId') lp?: string) { return this.logistics.waiting(p, lp); }
  @Post('loading-points/:id/waiting') add(@Me() p: Principal, @Param('id') lp: string, @Body() b: { truckId: string; driverId: string; entityId?: string }, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'waiting.add', () => this.logistics.addWaiting(p, lp, b?.truckId, b?.driverId, typeof b?.entityId === 'string' ? b.entityId : undefined)).then((r) => r.result); }
  @Post('loading-points/:id/market-trucks') market(@Me() p: Principal, @Param('id') lp: string, @Body() b: Parameters<LogisticsService['addMarketTruck']>[2]) { return this.logistics.addMarketTruck(p, lp, b); }
  /** `{ dir: -1 | 1 }` one place up/down, or `{ position }` (1 = next to load). */
  @Post('waiting/:id/move') @HttpCode(200) move(@Me() p: Principal, @Param('id') id: string, @Body() b: { dir?: -1 | 1; position?: number }) { return this.logistics.moveWaiting(p, id, b?.dir === -1 ? -1 : 1, b?.position === undefined ? undefined : Number(b.position)); }
  /** Optional reason (body `{ reason }` or `?reason=`) — shown to the loader, kept in the audit log. */
  @Delete('waiting/:id') remove(@Me() p: Principal, @Param('id') id: string, @Body() b: { reason?: string } | undefined, @Query('reason') qr?: string) { return this.logistics.removeWaiting(p, id, (b as { reason?: unknown } | undefined)?.reason ?? qr); }
  @Get('trucks/busy') busyTrucks(@Me() p: Principal) { return this.logistics.busyTrucks(p); }
  @Get('loadings') loadings(@Me() p: Principal, @Query('loadingPointId') lp?: string) { return this.logistics.loadings(p, lp); }
  @Post('loadings/:id/confirm') confirm(@Me() p: Principal, @Param('id') id: string, @Body() b: ConfirmLoadingInput, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'loading.confirm', () => this.logistics.confirmLoading(p, id, b)).then((r) => r.result); }
}

@Controller()
export class ShipmentsController {
  constructor(private logistics: LogisticsService, private finance: FinanceService, @Inject(PDF) private pdf: PdfPort) {}
  /** docs/12 A-04: the agreed transport price, recorded after loading (truck follow-up officer, directors). */
  @Post('shipments/:id/agreed-price') @HttpCode(200) agreed(@Me() p: Principal, @Param('id') id: string, @Body() b: { amount?: number; currency?: string; docRef?: string }) { return this.finance.setAgreedPrice(p, id, b ?? {}); }
  @Get('shipments') list(@Me() p: Principal) { return this.logistics.list(p); }
  @Get('shipments/:id') get(@Me() p: Principal, @Param('id') id: string) { return this.logistics.get(p, id); }
  @Get('shipments/:id/acks') acks(@Me() p: Principal, @Param('id') id: string) { return this.logistics.acks(p, id); }
  @Patch('shipments/:id') edit(@Me() p: Principal, @Param('id') id: string, @Body() b: ShipmentEditInput) { return this.logistics.edit(p, id, b ?? {}); } // V3-66
  @Get('shipments/:id/journey') journey(@Me() p: Principal, @Param('id') id: string) { return this.logistics.journey(p, id); }
  @Post('shipments/:id/send-on') sendOn(@Me() p: Principal, @Param('id') id: string, @Body() b: { routeId: string; truckId: string; driverId: string; lines?: Leg['lines'] }, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'shipment.sendOn', () => this.logistics.sendOn(p, id, b)).then((r) => r.result); }
  @Post('shipments/:id/legs') addLeg(@Me() p: Principal, @Param('id') id: string, @Body() b: { routeId: string; truckId: string; driverId: string }) { return this.logistics.addLeg(p, id, b?.routeId, b?.truckId, b?.driverId); }
  @Post('legs/:id/passes') @HttpCode(200) pass(@Me() p: Principal, @Param('id') id: string, @Body() b: { checkpointId: string; kind: 'arrived' | 'departed'; source?: CheckpointPass['source']; at?: string }, @Headers('idempotency-key') k: Idem) {
    return once(k, p.id, 'leg.pass', () => this.logistics.pass(p, id, b?.checkpointId, b?.kind, b?.source ?? (p.channel === 'app' ? 'driver' : 'office'), b?.at ? Date.parse(b.at) : Date.now())).then((r) => r.result);
  }
  /** Audited correction of the latest check-in: the driver who made it within 10 min, or the office any time. */
  @Post('legs/:id/passes/:checkpointId/undo') @HttpCode(200) undo(@Me() p: Principal, @Param('id') id: string, @Param('checkpointId') cp: string, @Body() b: { kind: 'arrived' | 'departed' }, @Headers('idempotency-key') k: Idem) {
    return once(k, p.id, 'leg.pass.undo', () => this.logistics.undoPass(p, id, cp, b?.kind === 'departed' ? 'departed' : 'arrived')).then((r) => r.result);
  }
  @Post('legs/:id/dispatch') @HttpCode(200) dispatch(@Me() p: Principal, @Param('id') id: string, @Body() b: { source?: CheckpointPass['source'] }) { return this.logistics.dispatch(p, id, b?.source ?? 'office'); }
  @Post('legs/:id/issues') issue(@Me() p: Principal, @Param('id') id: string, @Body() b: Omit<TruckIssue, 'id'>, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'leg.issue', () => this.logistics.issue(p, id, b)).then((r) => r.result); }
  @Post('legs/:id/issues/:issueId/fix') @HttpCode(200) fix(@Me() p: Principal, @Param('id') id: string, @Param('issueId') issueId: string) { return this.logistics.fixIssue(p, id, issueId); }
  @Post('legs/:id/split') @HttpCode(200) split(@Me() p: Principal, @Param('id') id: string, @Body() b: { checkpointId: string }) { return this.logistics.splitAt(p, id, b?.checkpointId); }
  @Post('legs/:id/acknowledgement') ack(@Me() p: Principal, @Param('id') id: string, @Body() b: AckInput, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'leg.acknowledge', () => this.logistics.acknowledge(p, id, b)).then((r) => r.result); }
  @Get('acks/:id') getAck(@Me() p: Principal, @Param('id') id: string) { return this.logistics.ack(p, id); }
  @Get('acks/:id/pdf') async ackPdf(@Me() p: Principal, @Param('id') id: string, @Res() res: FastifyReply) { const d = await this.logistics.ackPdfData(p, id); return sendPdf(res, `${d.shipmentRef}-leg${d.legSeq}-ack`, await this.pdf.render('acknowledgement', d)); }
  @Post('positions') @HttpCode(202) positions(@Me() p: Principal, @Body() b: Parameters<LogisticsService['positions']>[1], @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'positions', () => this.logistics.positions(p, b)).then((r) => r.result); }
  // Field app working sets (offline cache per role)
  @Get('field/driver') driver(@Me() p: Principal) { return this.logistics.driverWork(p); }
  @Get('field/driver/trips') driverTrips(@Me() p: Principal) { return this.logistics.driverTrips(p); }
  @Get('field/giver') giver(@Me() p: Principal) { return this.logistics.giverWork(p); }
  @Get('field/receiver') receiver(@Me() p: Principal) { return this.logistics.receiverWork(p); }
}

@Controller()
export class StockController {
  constructor(private stock: StockService) {}
  @Get('stock') rows(@Me() p: Principal) { return this.stock.stock(p); }
  @Get('stock/ledger') ledger(@Me() p: Principal, @Query('warehouseId') w: string, @Query('productId') pr: string) { return this.stock.ledger(p, w, pr); }
  @Get('sales') sales(@Me() p: Principal, @Query('warehouseId') w?: string) { return this.stock.sales(p, w); }
  /** V3-12 step 2: client payments against a sale. */
  @Post('sales/:id/payments') @HttpCode(200) recordPayment(@Me() p: Principal, @Param('id') id: string, @Body() b: ClientPaymentInput, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'sale.payment', () => this.stock.recordPayment(p, id, b ?? ({} as ClientPaymentInput))).then((r) => r.result); }
  @Get('sales/:id/payments') salePayments(@Me() p: Principal, @Param('id') id: string) { return this.stock.payments(p, id); }
  @Get('client-payments') clientPayments(@Me() p: Principal) { return this.stock.payments(p); }
  /** V3-87: goods a client brings back (cases per line ≤ what is still sold). */
  @Post('sales/:id/returns') @HttpCode(201) returnGoods(@Me() p: Principal, @Param('id') id: string, @Body() b: SaleReturnInput, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'sale.return', () => this.stock.returnGoods(p, id, b ?? ({} as SaleReturnInput))).then((r) => r.result); }
  @Get('sales/:id/returns') saleReturns(@Me() p: Principal, @Param('id') id: string) { return this.stock.returns(p, id); }
  @Get('sale-returns') allReturns(@Me() p: Principal) { return this.stock.returns(p); }
  /** V3-12: clients (picked on the sale; credit days set by directors / accounts). */
  @Get('clients') clients(@Me() p: Principal) { return this.stock.clients(p); }
  @Post('clients') createClient(@Me() p: Principal, @Body() b: ClientInput, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'client.create', () => this.stock.createClient(p, b ?? ({} as ClientInput))).then((r) => r.result); }
  @Patch('clients/:id') updateClient(@Me() p: Principal, @Param('id') id: string, @Body() b: Partial<ClientInput>) { return this.stock.updateClient(p, id, b ?? {}); }
  @Post('sales') create(@Me() p: Principal, @Body() b: Omit<Sale, 'id' | 'ref' | 'status' | 'entityId'> & { entityId?: string; override?: boolean }, @Headers('idempotency-key') k: Idem) { const { override, ...input } = b ?? ({} as never); return once(k, p.id, 'sale.create', () => this.stock.createSale(p, input, !!override)).then((r) => r.result); }
  @Get('analytics/summary') summary(@Me() p: Principal) { return this.stock.summary(p); }
  @Get('analytics/velocity') velocity(@Me() p: Principal) { return this.stock.velocity(p); }
  @Get('analytics/flags') flags(@Me() p: Principal) { return this.stock.flags(p); }
  @Put('analytics/thresholds') thresholds(@Me() p: Principal, @Body() b: Parameters<StockService['setThresholds']>[1]) { return this.stock.setThresholds(p, b ?? {}); }
}

@Controller('finance')
export class FinanceController {
  constructor(private finance: FinanceService) {}
  @Get('trips') trips(@Me() p: Principal) { return this.finance.trips(p); }
  /** V3-67: receiving waits for the trip costs (yes or no, no amounts). */
  @Get('legs/:id/costs-entered') costsEntered(@Me() p: Principal, @Param('id') id: string) { return this.finance.costsEntered(p, id); }
  @Put('trips/:id/no-extra-costs') noExtra(@Me() p: Principal, @Param('id') id: string, @Body() b: { on?: unknown }) { return this.finance.setNoExtraCosts(p, id, b?.on); }
  @Put('trips/:id/cost-sheet') costSheet(@Me() p: Principal, @Param('id') id: string, @Body() b: Parameters<FinanceService['saveCostSheet']>[2]) { return this.finance.saveCostSheet(p, id, b); }
  @Post('costs') cost(@Me() p: Principal, @Body() b: Omit<TripCost, 'id'>) { return this.finance.addCost(p, b); }
  @Post('payments') pay(@Me() p: Principal, @Body() b: Parameters<FinanceService['pay']>[1]) { return this.finance.pay(p, b); }
  /** PM-1 PM-2: several transport payments at once, all or none */
  @Post('payments/bulk') @HttpCode(200) payMany(@Me() p: Principal, @Body() b: TripPayManyInput, @Headers('idempotency-key') k: Idem) { return once(k, p.id, 'finance.pay-many', () => this.finance.payMany(p, b ?? ({} as TripPayManyInput))).then((r) => r.result); }
  @Post('payments/:id/cleared') @HttpCode(200) cleared(@Me() p: Principal, @Param('id') id: string, @Body() b: { clearedOn?: string | null }) { return this.finance.clear(p, id, b?.clearedOn ?? null); }
  @Post('payments/:id/approve') @HttpCode(200) approve(@Me() p: Principal, @Param('id') id: string) { return this.finance.approve(p, id); }
}

@Controller('sync')
export class SyncController {
  constructor(private sync: SyncService) {}
  @Post('batch') @HttpCode(200) batch(@Me() p: Principal, @Body() b: SyncItem[] | { items: SyncItem[] }) {
    const items = Array.isArray(b) ? b : (b as { items?: unknown })?.items;
    if (!Array.isArray(items)) fail('Send a list of outbox items', 400, 'bad-request');
    if ((items as SyncItem[]).length > 200) fail('At most 200 items per batch', 400, 'bad-request');
    return this.sync.batch(p, items as SyncItem[]);
  }
}

@Controller('dev')
export class DevResetController {
  constructor(private ref: RefService) {}
  /** Re-seed the demo dataset: directors/admins only, never in production (the dev server listens on the LAN). */
  @Post('reset') @HttpCode(200) async reset(@Me() p: Principal, @Req() req: FastifyRequest) {
    if (process.env.NODE_ENV === 'production') fail('Not available', 404, 'not-found');
    if (!isGlobal(p)) forbidden('Only a director or administrator can reset the demo data');
    void req; void config;
    const r = await seedDemo(db); this.ref.invalidate(); invalidateEntities(); return r;
  }
}

/** Reports & planning: every endpoint returns a pure function of the caller's data scope (see @btw/api/reports). */
type RQ = { from?: string; to?: string; warehouseId?: string; productId?: string; entityId?: string };
const filter = (q: RQ, report?: string): RP.ReportFilter & { report?: string } => {
  const ok = (x?: string) => (x && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : undefined);
  return { from: ok(q?.from), to: ok(q?.to), warehouseId: q?.warehouseId || undefined, productId: q?.productId || undefined, entityId: q?.entityId || undefined, report };
};
@Controller('reports')
export class ReportsController {
  constructor(private reports: ReportsService) {}
  @Get('dashboard') async dashboard(@Me() p: Principal, @Query() q: RQ) { const f = filter(q, 'dashboard'); return RP.dashboardReport(await this.reports.data(p, f), { entityId: f.entityId }); }
  @Get('sales') async sales(@Me() p: Principal, @Query() q: RQ & { groupBy?: string }) {
    const g = ['day', 'week', 'month', 'quarter'].includes(q?.groupBy ?? '') ? (q.groupBy as RP.GroupBy) : undefined;
    return RP.salesReport(await this.reports.data(p, filter(q, 'sales')), { ...filter(q), groupBy: g });
  }
  @Get('quarterly') async quarterly(@Me() p: Principal, @Query() q: RQ & { quarter?: string }) {
    if (q?.quarter && !/^\d{4}-Q[1-4]$/.test(q.quarter)) fail('Quarter must look like 2026-Q3', 400, 'bad-request');
    return RP.quarterlyReport(await this.reports.data(p, filter(q, 'quarterly')), q?.quarter, filter(q));
  }
  @Get('logistics') async logistics(@Me() p: Principal, @Query() q: RQ) { return RP.logisticsReport(await this.reports.data(p, filter(q, 'logistics')), filter(q)); }
  @Get('inventory') async inventory(@Me() p: Principal, @Query() q: RQ) { return RP.inventoryReport(await this.reports.data(p, filter(q, 'inventory')), filter(q)); }
  @Get('planning') async planning(@Me() p: Principal, @Query() q: RQ & { horizonDays?: string }) {
    const h = Number(q?.horizonDays); return RP.planningReport(await this.reports.data(p, filter(q, 'planning')), { ...filter(q), horizonDays: Number.isFinite(h) && h > 0 ? Math.min(h, 365) : undefined });
  }
  @Get('finance') async finance(@Me() p: Principal, @Query() q: RQ) { return RP.financeReport(await this.reports.data(p, filter(q, 'finance')), filter(q)); }
  @Get('period-plan') async periodPlan(@Me() p: Principal, @Query() q: RQ) { return RP.periodPlan(await this.reports.data(p, filter(q, 'period-plan')), filter(q)); }
  /** Directors: the three companies side by side + consolidated total (Σ companies − intercompany), all in USD. */
  @Get('group') async group(@Me() p: Principal, @Query() q: RQ) { return RP.groupReport(await this.reports.data(p, { group: true }), filter(q)); }
  /** PV-01…07: planned vs actual ordered per plan line, flags, monthly running totals, plan used per brand. */
  @Get('planned-vs-actual') async plannedVsActual(@Me() p: Principal, @Query() q: RQ & { supplierId?: string; planId?: string }) {
    return RP.plannedVsActual(await this.reports.data(p, filter(q, 'planned-vs-actual')), { ...filter(q), supplierId: q?.supplierId || undefined, planId: q?.planId || undefined });
  }
  @Get('capture-check') async captureCheck(@Me() p: Principal, @Query() q: RQ) { return RP.captureCheck(await this.reports.data(p, filter(q, 'capture-check')), filter(q)); }
}
