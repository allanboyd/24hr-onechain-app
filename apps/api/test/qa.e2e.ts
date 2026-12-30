// QA suite: security, cross-company isolation, business rules, offline sync, integrations and a light load test against
// isolated databases (btw_qa_*) and API processes (:3290–3298). Never touches the `btw` database or :3101.
// Run: pnpm --filter @btw/server test:qa  [--only security,tenancy,fuzz,integrations,sync,rules,revisions,trucks,access,money,dashboards,server-rules,routes,masterdata,units,shipment-edit,damage-tax,landing,V3-70,V3-71,V3-72,V3-74,V3-75,V3-80,V3-85,V3-87,V3-88,V3-89,V3-91,V3-92,V3-93,load]  (needs `docker compose up -d`)
import { boot, summary } from './qa/harness';
import { JWT_SECRET, productionSuite, securitySuite, webhookSecretSuite } from './qa/security';
import { rulesSuite } from './qa/rules';
import { syncSuite } from './qa/sync';
import { integrationsSuite } from './qa/integrations';
import { loadSuite } from './qa/load';
import { clientSuite } from './qa/client';
import { fuzzSuite } from './qa/fuzz';
import { tenancySuite } from './qa/tenancy';
import { revisionsSuite } from './qa/revisions';
import { trucksSuite } from './qa/trucks';
import { accessSuite } from './qa/access';
import { moneySuite } from './qa/money';
import { dashboardsSuite } from './qa/dashboards';
import { serverRulesSuite } from './qa/server-rules';
import { routesSuite } from './qa/routes';
import { masterdataSuite } from './qa/masterdata';
import { unitsSuite } from './qa/units';
import { shipmentEditSuite } from './qa/shipment-edit';
import { damageTaxSuite } from './qa/damage-tax';
import { landingSuite } from './qa/landing';
import { costFollowUpsSuite } from './qa/cost-follow-ups';
import { driverWebSuite } from './qa/driver-web';
import { driverTripsSuite } from './qa/driver-trips';
import { landingFormulaSuite } from './qa/landing-formula';
import { transferLandingSuite } from './qa/transfer-landing';
import { transferLoadSuite } from './qa/transfer-load';
import { payOfficerSuite } from './qa/pay-officer';
import { stockCardSuite } from './qa/stock-card';
import { deskTransfersSuite } from './qa/desk-transfers';
import { warehouseQueuesSuite } from './qa/warehouse-queues';
import { roleReportsSuite } from './qa/role-reports';
import { managerReportsSuite } from './qa/manager-reports';
import { reportDecisionsSuite } from './qa/report-decisions';
import path from 'node:path';

/** config.toml for the approval-flow suites: director approval on, ±5 % allowance, no alternatives. */
const APPROVALS_ON = path.resolve(__dirname, 'qa/config-approvals.toml');

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const want = (s: string) => !only || only.includes(s);

async function main() {
  const env = await boot('btw_qa_api', 3291, { JWT_SECRET });
  try {
    if (want('security')) { await securitySuite(env); await clientSuite(env); }
  } finally { await env.stop(); }
  if (want('tenancy')) { const e = await boot('btw_qa_tenant', 3290, { JWT_SECRET }); try { await tenancySuite(e); } finally { await e.stop(); } }
  if (want('fuzz')) { const e = await boot('btw_qa_fuzz', 3298, { JWT_SECRET }); try { await fuzzSuite(e); } finally { await e.stop(); } }
  if (want('integrations')) { const e = await boot('btw_qa_int', 3296, { JWT_SECRET, WEBHOOK_SECRET: '' }); try { await integrationsSuite(e); } finally { await e.stop(); } }
  if (want('sync')) { const e = await boot('btw_qa_sync', 3295, { JWT_SECRET }); try { await syncSuite(e); } finally { await e.stop(); } }
  if (want('rules')) { const e = await boot('btw_qa_rules', 3294, { JWT_SECRET, CONFIG_FILE: APPROVALS_ON }); try { await rulesSuite(e); } finally { await e.stop(); } }
  // default config (no PO approval, ±10 %, alternatives on): period-plan overlaps, PO issue, loading revisions, reports
  if (want('revisions')) { const e = await boot('btw_qa_rev', 3289, { JWT_SECRET, CONFIG_FILE: path.resolve(__dirname, 'qa/no-such-config.toml') }); try { await revisionsSuite(e); } finally { await e.stop(); } }
  // truck planner role (docs/10): permissions, onboarding, queue management
  // docs/12: static data, audit log search, price hiding, missing agreed price
  if (want('access')) { const e = await boot('btw_qa_access', 3287, { JWT_SECRET }); try { await accessSuite(e); } finally { await e.stop(); } }
  // docs/14: warehouse money (expenses, inventory, re-exports, fees, selling prices, performance, ack reasons)
  if (want('money')) { const e = await boot('btw_qa_money', 3286, { JWT_SECRET }); try { await moneySuite(e); } finally { await e.stop(); } }
  // docs/15: P1 dashboards scoped by the caller (homes, pairs, loading points, warehouses, no values for loaders / receivers)
  if (want('dashboards')) { const e = await boot('btw_qa_dash', 3284, { JWT_SECRET }); try { await dashboardsSuite(e); } finally { await e.stop(); } }
  // V3-47: rules the server enforces itself, with double submits at the same time (approvals on)
  if (want('server-rules')) { const e = await boot('btw_qa_srv', 3283, { JWT_SECRET, CONFIG_FILE: APPROVALS_ON }); try { await serverRulesSuite(e); } finally { await e.stop(); } }
  // V3-51: routes and checkpoints added and edited, places without a pin
  if (want('routes')) { const e = await boot('btw_qa_routes', 3282, { JWT_SECRET }); try { await routesSuite(e); } finally { await e.stop(); } }
  // V3-52: goods (case confirmed on edit, size unit, rows all or none), PO main address To and the others CC
  if (want('masterdata')) { const e = await boot('btw_qa_md', 3280, { JWT_SECRET }); try { await masterdataSuite(e); } finally { await e.stop(); } }
  // V3-65: units of measure (admin), goods deleted only when unused
  if (want('units')) { const e = await boot('btw_qa_units', 3279, { JWT_SECRET }); try { await unitsSuite(e); } finally { await e.stop(); } }
  // V3-66: a shipment's truck, driver and route changed, rerouted to another warehouse
  if (want('shipment-edit')) { const e = await boot('btw_qa_shed', 3279, { JWT_SECRET }); try { await shipmentEditSuite(e); } finally { await e.stop(); } }
  // V3-68: damaged goods on a receipt are a warehouse expense; tax rate on warehouse expenses
  if (want('V3-68') || want('damage-tax')) { const e = await boot('btw_qa_dmgtax', 3279, { JWT_SECRET }); try { await damageTaxSuite(e); } finally { await e.stop(); } }
  // V3-67: landing cost per product, trip costs before receiving
  if (want('landing')) { const e = await boot('btw_qa_landing', 3279, { JWT_SECRET }); try { await landingSuite(e); } finally { await e.stop(); } }
  // V3-70: no extra costs, short cases on the transporter, performance with the landing split
  if (want('V3-70') || want('cost-follow-ups')) { const e = await boot('btw_qa_costfu', 3279, { JWT_SECRET }); try { await costFollowUpsSuite(e); } finally { await e.stop(); } }
  // V3-71: office phone for drivers, location from My trip, the old phone app address
  if (want('V3-71') || want('driver-web')) { const e = await boot('btw_qa_drvweb', 3279, { JWT_SECRET }); try { await driverWebSuite(e); } finally { await e.stop(); } }
  // V3-74: My trips, the driver's own trips in every company, finished ones too
  if (want('V3-74') || want('driver-trips')) { const e = await boot('btw_qa_drvtrips', 3279, { JWT_SECRET }); try { await driverTripsSuite(e); } finally { await e.stop(); } }
  // V3-72: the landing formula by default (migration 0038), Edit shipment by the cases limit
  if (want('V3-72') || want('landing-formula')) { const e = await boot('btw_qa_v372lf', 3279, { JWT_SECRET }); try { await landingFormulaSuite(e); } finally { await e.stop(); } }
  // V3-75: transfers start from the sending warehouse's landing; the receiving warehouse manager sets the price there
  if (want('V3-75') || want('transfer-landing')) { const e = await boot('btw_qa_v375tl', 3279, { JWT_SECRET }); try { await transferLandingSuite(e); } finally { await e.stop(); } }
  // V3-85: goods transfers as one flow: who raises, assigns the truck and loads, the list over companies, landing figures
  if (want('V3-85') || want('transfer-load')) { const e = await boot('btw_qa_v385tl', 3279, { JWT_SECRET }); try { await transferLoadSuite(e); } finally { await e.stop(); } }
  // V3-80: the transport manager records transport payments (single and bulk); over the limit they wait for a director
  if (want('V3-80') || want('pay-officer')) { const e = await boot('btw_qa_v380po', 3279, { JWT_SECRET }); try { await payOfficerSuite(e); } finally { await e.stop(); } }
  // V3-87: the stock card (client sheet): running average, returns, month close, who sees the average and the profit
  if (want('V3-87') || want('stock-card')) { const e = await boot('btw_qa_v387sc', 3279, { JWT_SECRET }); try { await stockCardSuite(e); } finally { await e.stop(); } }
  // V3-88: the Truck desk Goods transfers tab: transfer trucks wait in a queue, agreed price at loading, costs and payments
  if (want('V3-88') || want('desk-transfers')) { const e = await boot('btw_qa_v388dt', 3279, { JWT_SECRET }); try { await deskTransfersSuite(e); } finally { await e.stop(); } }
  // V3-93: warehouses are loading points: queues at warehouses, the manager and assigned loaders load there
  if (want('V3-93') || want('warehouse-queues')) { const e = await boot('btw_qa_v393wq', 3299, { JWT_SECRET }); try { await warehouseQueuesSuite(e); } finally { await e.stop(); } }
  // V3-89: role reports in Reports & analytics, scoped by role (read only)
  if (want('V3-89') || want('role-reports')) { const e = await boot('btw_qa_v389rr', 3279, { JWT_SECRET }); try { await roleReportsSuite(e); } finally { await e.stop(); } }
  // V3-91: Repay by on bank credit, plan year January to December, the planner sees profit by brand (approvals on)
  if (want('V3-91') || want('report-decisions')) { const e = await boot('btw_qa_v391rd', 3279, { JWT_SECRET, CONFIG_FILE: APPROVALS_ON }); try { await reportDecisionsSuite(e); } finally { await e.stop(); } }
  // V3-92: Transport manager and Warehouse manager reports, scoped by role, equal to the fee rows and the stock card (read only)
  if (want('V3-92') || want('manager-reports')) { const e = await boot('btw_qa_v392mr', 3279, { JWT_SECRET }); try { await managerReportsSuite(e); } finally { await e.stop(); } }
  if (want('trucks')) { const e = await boot('btw_qa_trucks', 3288, { JWT_SECRET }); try { await trucksSuite(e); } finally { await e.stop(); } }
  if (want('security')) {
    const prod = await boot('btw_qa_prod', 3292, { JWT_SECRET, NODE_ENV: 'production', WEBHOOK_SECRET: '' });
    try { await productionSuite(prod); } finally { await prod.stop(); }
    const sec = await boot('btw_qa_hook', 3293, { JWT_SECRET, WEBHOOK_SECRET: 'qa-hook-key' });
    try { await webhookSecretSuite(sec, 'qa-hook-key'); } finally { await sec.stop(); }
  }
  if (want('load')) { const e = await boot('btw_qa_load', 3297, { JWT_SECRET, REF_TTL_MS: '1500', DB_POOL: '6' }); try { await loadSuite(e); } finally { await e.stop(); } }
  process.exit(summary() ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
