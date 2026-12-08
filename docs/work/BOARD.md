# Work board

How to use it: [`AGENTS.md`](../../AGENTS.md). Each agent edits **only its own row**, plus lines under Requests and Log.

**Status:** ⬜ open · 📝 planned (waiting for approval) · 🔄 in progress · ⏸ handed over (read the plan's Handover section) · 👀 review · ✅ done · ⛔ blocked

## Who does what (26 Nov 2026, agreed with the human)
Two agents work in parallel on `design-v3`. Each edits only its own files; anything shared goes under **Requests**. Rebase on the latest `design-v3` before every merge. **29 Nov: claude works alone and owns the cursor files too.**

| Agent | Rows | Files it owns |
|---|---|---|
| **claude** (took over from cursor on 29 Nov, the human: cursor is out of tokens) | V3-11 to the end (Live dashboards: card titles, heatmap, the other tabs), then V3-9 (new dropdowns) | `apps/web/src/screens/dash/**`, `apps/web/src/components/dashboard/**` (incl. `report.css`), `apps/web/src/components/charts/**`, `packages/ui/**` |
| **claude** | V3-10 (Supplier balances, Cash and closing, Executive report, then recording the missing data), then V3-8 batch 2 (Users, Audit log, Master data, Truck desk tables) | `packages/api/src/dashboards.ts` (management builders), **all of `apps/web/src/screens/management/**`** (the human put claude in charge of the Management pages, 26 Nov; rules in `.cursor/rules/management-pages.mdc`), `apps/web/src/screens/Users.svelte`, `Audit.svelte`, `MasterData.svelte`, `apps/web/src/components/trucks/**`, `apps/web/src/components/*Tab.svelte` |

Shared (ask under Requests): `components/dashboard/report.css` (claude reuses, cursor edits), `App.svelte`, `routes.ts`, `package.json`.

## Design v3
**Base branch: `design-v3`** (worktrees branch from it, PRs/merges go back into it). Plan: [doc 23](../23-design-v3.md). Rows need `Approved: yes` in their plan file.

| ID | Title | Status | Agent | Branch | Depends | Owns | Port |
|---|---|---|---|---|---|---|---|
| V3-0 | Look + tokens: centred content, cards, chips, buttons, tables, page header (folds in UI-0, UI-4 T-/P- issues) ([plan](plans/V3-0.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-0-look` | none | `docs/design-system/tokens.json`, `packages/tokens/**`, `packages/ui/src/**`, `apps/web/src/components/page/**` | 5230 |
| V3-1 | Shell: Operations / Management switch, process-ordered menus, Performance + Selling prices commented out (folds in UI-1) ([plan](plans/V3-1.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-1-shell` | V3-0 | `apps/web/src/App.svelte`, `apps/web/src/routes.ts`, `components/CompanySwitcher.svelte`, `components/CompanyMark.svelte`, `apps/web/src/lib/side.svelte.ts` (new) | 5231 |
| V3-1b | Shell polish: sidebar logo + company select, no group titles, animated switch, modern top bar, collapsible sidebar ([plan](plans/V3-1b.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-1b-shell-polish` | V3-1 | same as V3-1 | 5231 |
| V3-1c | Small fix: Management menu spaced in groups like Operations (your 26 Nov note) | 👀 review (merged into design-v3) | claude | `v3/V3-1c-mgmt-spacing` | V3-1b | `routes.ts` (managementNav) | 5231 |
| V3-1e | Small fix: Live dashboards moves to the Operations menu for everyone; each tab still shows only what the person's role may see; `#/dashboards` opens the first dashboard tab (your 26 Nov note) | 👀 review (merged into design-v3) | claude | `v3/V3-1e-live-in-ops` | V3-1 | `routes.ts`, one line in `screens/dash/Home.svelte` (tab default; cursor informed below) | 5231 |
| V3-1f | Small fix: one **Home** entry in Operations (Live dashboards removed from the menu: same page and tabs); every dashboard tab keeps Home selected (your 26 Nov note) | 👀 review (merged into design-v3) | claude | `v3/V3-1f-one-home` | V3-1e | `routes.ts`, `App.svelte` (`active`) | 5231 |
| V3-1g | Small fix: **System settings & logs** in the Operations sidebar (Users & access, Audit log, Settings as tabs; the separate entries go) and **Shipment map** under Shipments (your 26 Nov note) | 👀 review (merged into design-v3) | claude | `v3/V3-1g-system-map` | V3-1f | `routes.ts`, `App.svelte` (`match`), new `components/SystemNav.svelte`, `screens/SystemSettings.svelte`, `Users.svelte` / `Audit.svelte` headers | 5231 |
| V3-2 | Management room: the report as is, driven by our sidebar, sample-data banner ([plan](plans/V3-2.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-2-management` | none (menu entries via V3-1) | `apps/web/public/management/**`, `apps/web/src/screens/management/**` | 5232 |
| V3-3 | Operations · Today: KPIs, pipeline with owners, act on these first, who handles what | ✖ dropped: the Home overview already does it (your 26 Nov note) | | `v3/V3-3-today` | V3-0, V3-1 | `apps/web/src/screens/ops/**` | 5233 |
| V3-4 | Operations pages look: POs, Truck desk, Shipments, transfers, Stock, expenses, Sales, Period plans, Admin pages, Alerts "What I receive" (folds in UI-3 forms) | ⬜ open | | `v3/V3-4-ops-pages` | V3-0 | `apps/web/src/screens/*.svelte` (not Login), `apps/web/src/components/**` except `page/**`, `dashboard/**`, `charts/**` | 5234 |
| V3-5 | PWA: web app installable, phone "new version ready", `/install` page with QR ([plan](plans/V3-5.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-5-pwa` | none | `apps/web/public/manifest.webmanifest`, `apps/web/public/icons/**`, `apps/web/sw.template.js`, `apps/web/vite.config.ts`, `apps/web/index.html`, `apps/web/src/pwa/**`, `apps/field/src/pwa/**`, `apps/field/sw.template.js`, `apps/field/vite.config.ts`, `apps/field/public/manifest.webmanifest` | 5235 |
| V3-6 | Phone app look (same steps) + login web and phone (folds in UI-2) + bottom bar and slim top bar on phones (web and field app) ([plan](plans/V3-6.md)) | 👀 review: v3/V3-6-phone merged (phone shell, field top bar and navs, login); Home filters sheet asked of Cursor | claude | `v3/V3-6-phone` | V3-0 | `apps/field/src/**` except `pwa/**`, `apps/web/src/screens/Login.svelte` | 5236 / 5226 |
| V3-7 | Review + QA: mockup flows, e2e, review board, before/after gallery | ⬜ open | | `v3/V3-7-qa` | each merge | `tools/mockups/**`, `tests/**` | 5237 |
| V3-10 | Management pages in our code on live data, reusing the dashboard builders; keep the report's look and indicators ([plan](plans/V3-10.md)) | 👀 review: all seven Management pages on live data; next step 4 (recording the missing data), then V3-8 batch 2 | claude | `v3/V3-10-management-live` | V3-2 | `apps/web/src/screens/management/**`, `packages/api/src/management.ts` (new), `apps/api/src/management/**` (new) | 5240 |
| V3-11 | Live dashboards in the Management report's layout; Fleet sections scroll on their own, no page scroll (your 26 Nov note; folds in UI-5) ([plan](plans/V3-11.md)) | 👀 review (open requests merged; LD-1 fit layout is no longer used, the human decides) | claude (from cursor) | `v3/V3-11-report-layout` | V3-10 step 1 | `apps/web/src/screens/dash/**`, `apps/web/src/components/dashboard/**`, `apps/web/src/components/charts/Heatmap.svelte` | 5242 |
| V3-12 | Money records from the work itself: clients + credit terms and client payments (Sales, web + phone), pro-formas / advances / credit notes (PO page), opening cash + transfers (Warehouse expenses); replaces V3-10 step 4 ([plan](plans/V3-12.md)) | 👀 review: steps 0–4 merged (Settings; clients + credit days; client payments; supplier money on the PO; warehouse cash) | claude | `v3/V3-12-money-records` | V3-10 | `apps/api/src/db/schema.ts`, `apps/api/drizzle/0013_*`, `apps/api/src/domain/**`, `packages/api/src/**` (types, mock, rules, metrics, dashboards), `Sales.svelte`, `POView.svelte`, `WarehouseExpenses.svelte`, `MasterData.svelte`, `components/ClientsTab.svelte` (new), `SuppliersTab.svelte`, `apps/field/src/team/**` (sales), `screens/management/**` | 5243 |
| V3-13 | Settings & alerts workspace: internal left menu (Alerts, My notifications, Approvals, Exchange rates, Thresholds, Users & access, Audit log, Integrations); Alerts moves out of the main sidebar ([plan](plans/V3-13.md)) | 👀 review: steps 1-3 merged (workspace with a left menu; Alerts with open exceptions and inbox; Approvals rules, Exchange rates, Thresholds) | claude | `v3/V3-13-settings-workspace` | V3-1g | `routes.ts`, `App.svelte`, `screens/system/**` (new), `Users.svelte`, `Audit.svelte`, `Integrations.svelte`, `Notifications.svelte`, `management/Settings.svelte` | 5244 |
| V3-14 | My profile: details (name, email), what you can see, change your own password / PIN, signed-in phones, preferences; inside Settings & alerts → My account; the name chip opens it ([plan](plans/V3-14.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-14-profile` | V3-13 | `screens/system/**`, `App.svelte`, `MeController`, `auth.service.ts`, `platform.service.ts`, `packages/api` http + mock | 5245 |
| V3-15 | Shipments with the map on one page (split view, journey), Truck desk in the workspace layout, Alerts as an activity list, Stock without sideways scrolling ([plan](plans/V3-15.md)) | 👀 review: steps 1-5 merged (Shipments + map, Alerts activity, Stock, Truck desk lanes + map); Queues as columns left for a follow-up | claude | `v3/V3-15-live-pages` | V3-14 | `Shipments.svelte`, `ShipmentMap.svelte`, `TruckDesk.svelte`, `components/trucks/**`, `system/Alerts.svelte`, `Stock.svelte`, new shared parts in `components/live/**`, `routes.ts` | 5246 |
| V3-16 | Sign-in page after the owner's reference (white page, blue notched brand panel, truck card with the orange) and light as the default theme (small change, owner asked directly 26 Nov) | 👀 review: merged into design-v3 and main, deployed | claude | `v3/V3-16-login` | V3-6 | `apps/web/src/screens/Login.svelte`, `apps/web/src/lib/theme.svelte.ts`, `apps/web/index.html` (theme before first paint), `tests/design-v3/login.mjs` |
| V3-17 | One sidebar (no Operations / Management switch), Home is the welcome and Overview only, the rest under Reports & analytics (your 29 Nov note) ([plan](plans/V3-17.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-17-one-sidebar` | V3-16 | `routes.ts`, `App.svelte`, `components/phone/MoreSheet.svelte`, `SearchSheet.svelte`, new `dash/Reports.svelte`, `dash/Report.svelte`, `dash/reports.ts`, `Management.svelte` (topic tabs); `dash/Home.svelte` asked of cursor | 5247 |
| V3-18 | Client feedback: labels and fixes (WA-2 to WA-18) ([plan](plans/V3-18.md), [doc 24](../24-feedback-27-nov.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-18` | V3-17 | set in the plan | |
| V3-19 | Client feedback: no repeated analysis, one map, role overviews (WA-19 to WA-23) ([plan](plans/V3-19.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-19` | V3-17 | set in the plan | |
| V3-20 | Client feedback: Plan vs actual, Create PO form, Sales by day (WA-24 to WA-26) ([plan](plans/V3-20.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-20` | V3-17 | set in the plan | |
| V3-21 | Goods transfer: choose where the goods go (WA-27) ([plan](plans/V3-21.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-21` | V3-18 | set in the plan | |
| V3-22 | Money: typed expense, cash and bank details, transport statement (WA-28 to WA-30) ([plan](plans/V3-22.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-22` | V3-18 | set in the plan | |
| V3-23 | PO steps with supplier confirmation, expected days (WA-31, WA-32) ([plan](plans/V3-23.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-23` | V3-18 | set in the plan | |
| V3-24 | Access: sales for warehouse managers, driver papers, roles (WA-33 to WA-35) ([plan](plans/V3-24.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-24` | V3-18 | set in the plan | |
| V3-25 | Compare the client's data workbook with master data (WA-36) ([doc 24](../24-feedback-27-nov.md)) | ⬜ open | | `v3/V3-25` | none | set in the plan | |
| V3-26 | `pnpm live`: one command line tool to update the live server (set up, check, back up, update, roll back), human asked directly 29 Nov ([plan](plans/V3-26.md)) | 👀 review (merged into design-v3; first live update run 29 Nov: 2eb5210, 6 s offline) | claude (release agent) | `v3/V3-26-live-cli` | none | `tools/live/**`, `docs/25-live-updates.md`, one script line in `package.json` | - |
| V3-27 | Test mode: one-tap accounts instead of the sign-in form, switched on by the server's `.env`, off by default (asked directly 29 Nov) ([plan](plans/V3-27.md)) | 👀 review (merged into design-v3; off on live) | claude | `v3/V3-27-test-mode` | V3-18 | see the plan | 5250 |
| V3-28 | Small fix: the phone app's PIN pad takes 4 to 6 digits (BUG-6), no empty demo box; then open /app/ on the server (human's yes, 29 Nov) | 👀 review (merged into design-v3) | claude | `v3/V3-28-pin` | V3-27 | `apps/field/src/screens/Login.svelte` | 5252 |
| V3-29 | Sign-in page: a real truck scene that shows the goods and the export route (human asked directly 29 Nov) ([plan](plans/V3-29.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-29-login-truck` | V3-27 | `apps/web/src/screens/Login.svelte` (brand panel), new `screens/LoginTruck.svelte`, `tests/design-v3/login.mjs` | 5255 |
| V3-30 | BUG-1 and BUG-2: plan tests that moved with the date, and Group view stock counted two ways (human's yes, 29 Nov) ([plan](plans/V3-30.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-30-bugs` | V3-29 | `packages/api/test/plans.test.ts`, `metrics.test.ts`, `packages/api/src/reports.ts`, `rules.ts`, `mock-client.ts`, `apps/api` velocity service | - |
| V3-31 | The system administrator can do everything a director can (human asked 29 Nov) ([plan](plans/V3-31.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-31-admin` | V3-30 | see the plan | 5256 |
| V3-32 | Sign-in: the truck shows what is happening, grey page (human asked directly 29 Nov) ([plan](plans/V3-32.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-32` | none | `Login.svelte`, `LoginTruck.svelte` | |
| V3-33 | The administrator records loadings and check-ins (human asked directly 29 Nov) ([plan](plans/V3-33.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-33` | V3-31 | `access.ts`, `logistics.service.ts` | |
| V3-34 | Period plans: one line per company, what is planned and what to plan next (human asked 29 Nov) ([plan](plans/V3-34.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-34` | none | `PeriodPlans.svelte`, `PlanYear.svelte` | |
| V3-35 | Fixes as we go: the human sends an issue, it is fixed, checked and deployed (asked directly 30 Nov) ([list](plans/V3-35.md)) | 🔄 in progress | claude | `v3/V3-35-fixes` | none | set per issue in the list | |
| V3-36 | Company logo and details, a new company in the list at the top, every Master data tab on the shared table (FX-7, FX-8, FX-15, asked directly 30 Nov) ([plan](plans/V3-36.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-36-company` | V3-35 | set in the plan | 5266 |
| V3-37 | One modern file upload, Drivers and Routes cleaned up, timings saved (FX-16 to FX-19, asked directly 30 Nov) ([plan](plans/V3-37.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-37-upload` | V3-36 | set in the plan | 5267 |
| V3-38 | Every supplier shown: create PO, filters, period plans (FX-10, FX-20, asked directly 30 Nov) ([plan](plans/V3-38.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-38-suppliers` | V3-37 | set in the plan | 5268 |
| V3-39 | Associated transport costs as the client's sheet: item, quantity, price, GRN, total with transport (FX-4, human's yes 1 Dec) ([plan](plans/V3-39.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-39-cost-sheet` | V3-38 | set in the plan | 5269 |
| V3-40 | Home: drop-downs that fill the filter bar, 60/40, the stats and profit of the human's picture, loading lanes; expenses chart, PO and shipment charts, money owed and most sold removed (asked directly 5 Dec) ([plan](plans/V3-40.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-40-home` | V3-39 | set in the plan | 5270 |
| V3-41 | Planner Home, period plans cleaned, PO list tabs and actions, PO form in a 3/9 modal with separate edits, modals instead of pop-ups, maximum cases per truck setting, advance above the pro-forma, tax per product (asked directly 5 Dec) ([plan](plans/V3-41.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-41-pos` | V3-40 | set in the plan | 5272 |
| V3-42 | Role Homes for the truck follow-up officer, warehouse managers and loaders; Reports drop-down filters; 5,000 cases per truck by default (asked directly 5 Dec) ([plan](plans/V3-42.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-42-role-homes` | V3-41 | set in the plan | 5274 |
| V3-43 | One table component: every table on DataTable (plain mode for small tables), white headers with darker bold titles (asked directly 6 and 7 Dec) ([plan](plans/V3-43.md)) | 👀 review (local, port 5276) | claude | `v3/V3-43-po-th` | V3-42 | set in the plan | 5276 |
| V3-44 | Truck desk clean, transport costs only in the Truck desk (asked directly 7 Dec) ([plan](plans/V3-44.md)) | 👀 review (local) | claude | `v3/V3-44-truck-desk` | V3-43 | set in the plan | 5277 |
| V3-45 | System administrator Home: the platform in general (people and access, activity, data quality, services), not sales and money (asked directly 7 Dec) ([plan](plans/V3-45.md)) | 👀 review (merged into design-v3) | claude | `v3/V3-45-admin-home` | V3-44 | set in the plan | 5280 |
| V3-46 | Receive on a computer, who hears about shortages, low stock warnings, part loads followed up, loaded amounts, queue only free trucks, order creator, full trucks with a minimum and maximum per truck (asked directly 7 Dec) ([plan](plans/V3-46.md)) | 👀 review | claude | `v3/V3-46-receiving-fill` | V3-44 | set in the plan | 5290 |
| V3-47 | Server rules from the 8 Dec audit: receipts checked on the server, double submits, busy trucks in any company, sale currency and paid amount, part loads with a reason, re-export low stock (approved in chat 8 Dec) ([plan](plans/V3-47.md)) | 👀 review | claude | `v3/V3-47-server-rules` | V3-46 | `apps/api/src/domain/*`, `packages/api/src/rules.ts`, mock client, QA `server-rules` group; minimal: `AddTruckDialog.svelte`, `RecordLoading.svelte`, `LoadingPoint.svelte` (reason only) | 5301 |
| V3-50 | Safety and tests: off-server backups with uploaded files, shared session across tabs, staff contacts by role, login limits, security headers, asset caching, indexes, a date-proof QA suite and a production size check (audit 8 Dec) ([plan](plans/V3-50.md)) | 👀 review (not merged, not pushed) | claude | `v3/V3-50-safety` | V3-46 | set in the plan | 5304 |
| V3-8 | Tables: modern table library with search + filters, 68 tables / 47 files ([plan](plans/V3-8.md)) | 👀 review: phase 1 merged (engine + POs pilot); phase 2 next | claude | `v3/V3-8-tables` | V3-0 | `apps/web/src/components/page/DataTable.svelte`, `datatable.ts`, then table markup per screen (coordinate with V3-4) | 5238 |
| V3-9 | Selects: modern select + combobox, 125 selects / 45 files ([plan](plans/V3-9.md)) | 📝 planned (Bits UI approved, not started) | | `v3/V3-9-selects` | V3-0 | `packages/ui/src/Select*.svelte`, `Combobox*.svelte`, then select markup per screen (coordinate with V3-4) | 5239 |

Start now: **V3-0, V3-2, V3-5**. Then V3-1, V3-4, V3-6 in parallel; V3-3 after V3-1.

## UI cleanup ([doc 22](../22-ui-cleanup.md)) · base branch `main`
UI-0…UI-4 are **⏸ parked**: folded into Design v3 (same issue IDs). UI-5 stays.

| ID | Title | Status | Agent | Branch | Depends | Owns | Port |
|---|---|---|---|---|---|---|---|
| UI-0 | Foundation: tokens, `.select`, `Field`, `IconButton`, `Menu` ([plan](plans/UI-0.md)) | ⏸ parked (in V3-0) | | `ui/UI-0-foundation` | none | `docs/design-system/tokens.json`, `packages/tokens/**`, `packages/ui/src/**`, `scripts/build-tokens.mjs` | 5210 |
| UI-1 | Shell: sidebar + top bar (S-1…S-7) | ⏸ parked (in V3) | | | UI-0 | `apps/web/src/App.svelte`, `components/CompanySwitcher.svelte`, `components/CompanyMark.svelte`, `nav` in `routes.ts` | 5211 |
| UI-2 | Login, web + phone (L-1…L-3) | ⏸ parked (in V3) | | | UI-0 | `apps/web/src/screens/Login.svelte`, `apps/field/src/screens/Login.svelte` | 5212 |
| UI-3 | Forms (F-1, F-2, F-4…F-7) | ⏸ parked (in V3) | | | UI-0 | `screens/PoEdit.svelte`, `PeriodPlanNew.svelte`, `PeriodCheck.svelte`, `SellingPrices.svelte`, `components/ProductPicker.svelte`, `ReplaceDialog.svelte`, `StaticDialog.svelte`, `components/*Tab.svelte` | 5213 |
| UI-4 | Lists + page header (T-1…T-5, P-1) | ⏸ parked (in V3) | | | UI-0 | `apps/web/src/components/page/**`, table cells in `POs`, `Shipments`, `MasterData`, `Stock`, `Sales` screens | 5214 |
| UI-5 | Dashboard cards (D-1…D-4) ([plan](plans/UI-5.md)) | 📝 planned | claude | `ui/UI-5-dashboard-cards` | none | `apps/web/src/components/dashboard/**`, `components/charts/**`, `screens/dash/**` | 5215 |
| UI-6 | Review + QA: mockup flows, review board | ⬜ open | | | each merge | `tools/mockups/**`, `tests/**` | 5216 |

UI-5 can start on `main` or move to `design-v3`; its plan is still valid.

## Decisions waiting for the human
Design v3: [doc 23 §8](../23-design-v3.md#8-decisions-for-you-proposals-in-bold) (live dashboards, renames, transport costs, who sees Management, installable web app).
See [doc 22 §5](../22-ui-cleanup.md#5-decisions-needed-from-you): fonts, accent, sidebar collapse, demo users on login.

## Bugs found
<!-- BUG-<n> · where · steps · screenshot · found by <agent> (gets its own row once triaged) -->
- **BUG-1** · `packages/api/test/plans.test.ts` lines 110, 141, 142 fail on unchanged `design-v3` (and `main`): over-plan mark / Kivu plan link / over-plan PO issued. Likely date-driven (the demo plan period vs today, 26 Nov). Run: `npx tsx packages/api/test/plans.test.ts`. Found by claude (V3-0). 29 Nov: confirmed date-driven, the same code gives 1 to 3 failures depending on the simulated day (V3-17); BUG-2 goes from 1 to 5 on 1 Dec. They will block the checks of `pnpm live update`. ✅ fixed in V3-30.
- **BUG-3** · ✅ fixed in V3-8 batch 1: Stock's table listed every line whatever the filters (the strip said "6 of 20"). Found by claude.
- **BUG-4** · ✅ fixed in V3-11: Group view → Sales → New sale → pick BTW now opens the form. The screen that was leaving reloaded on the company switch and consumed `do=` before the new screen could read it. Found by claude.
- **BUG-2** · `packages/api/test/metrics.test.ts`: "Group (Daniel) · needs attention: Inventory page 8 = stock report 9" fails on unchanged `design-v3`. The two pages count stock needing attention differently (probably also date-driven). Found by claude (V3-0). ✅ fixed in V3-30 (it was a real mismatch in Group view).
- **BUG-5** · `tests/design-v3/shell-polish.mjs:65` (waits for "Open the menu") and `live-dashboards.mjs:9` (waits for `.fit .cell`) time out on unchanged `design-v3`: the pages moved on, the checks did not. Found by claude (V3-17). 29 Nov: `live-dashboards.mjs` tests the LD-1 five-section layout, replaced later by map + board.
- **BUG-6** · `apps/field/src/screens/Login.svelte` (`key`, `.slice(0, 4)`): the phone app's PIN pad takes 4 digits, but the live accounts have 6-digit PINs (`gen-accounts.cjs`), so nobody could sign in to the phone app on live with their PIN. Found by claude (V3-27). ✅ fixed in V3-28 (check: tests/design-v3/phone-pin.mjs, failed before, passes after).
- **BUG-7** · sign-in page in dark theme: the navy parts of the company logos cannot be seen on the dark page (`Login.svelte` `.logos`). Found by claude (V3-29).
- **BUG-8** · `apps/api/test/api.e2e.ts` (not part of `pnpm test`): 4 failures on unchanged `design-v3` (driver working set with an overdue check-in, undo of a synced check-in and its audit, plan context of the pending NUD order). Probably date-driven like BUG-1. Found by claude (V3-31).
- **BUG-9** · `pnpm --filter @btw/server test:qa`: `POST /pos/:id/send` answers 500 on junk input (fuzz suite). The PO code is unchanged since live 40d5f73. This machine has no `typst` on the path, so the PDF step may be the cause (not confirmed). Found by claude (V3-24).
- **BUG-10** · QA integrations suite stops at `qa/integrations.ts:15`: the demo driver's trip has no next checkpoint (cause not confirmed, maybe date-driven like BUG-1), so the suites after it do not run. Unchanged code. Found by claude (V3-24).
- **BUG-11** · QA dashboards suite: 2 stale checks (the dashboard lists of Kabonge and Testfie changed, probably when repeats were removed in WA-19 to WA-23). Found by claude (V3-24).
- **BUG-12** · ✅ fixed in V3-37: Master data → Routes → Save timings only kept the hours in the open page.
- **BUG-14** · Record loading keeps only the names of the supplier documents, the files are not uploaded (`trucks/RecordLoading.svelte` docs). Found by claude (V3-37).
- **BUG-15** · `tests/design-v3/tables-trucks.mjs`: 2 checks still expect four parts in the Truck desk menu (Providers left in V3-19). Fails on unchanged design-v3. Found by claude (V3-39).
- **BUG-16** · ✅ fixed in V3-40: Reports Overview and Performance showed profit before other costs (Home and the waterfall after); `dashboards.test.ts` failed from 1 Dec on.
- **BUG-17** · QA suites `sync` (`qa/sync.ts:21`) and `rules` (`qa/rules.ts:160`) stop like BUG-10: the demo driver's trip has no next checkpoint. Fails the same on unchanged design-v3 (checked 7 Dec). Found by claude (V3-46).
- **BUG-18** · Master data → Trucks (demo build): after Edit → Save, the row keeps the old values (capacity too) until the page is opened again; the saved values are used (loading sees them). Found by claude (V3-46).
- **BUG-13** · Summary strips show an em dash for an empty figure (`SummaryStrip.svelte` fmt), the rule is `-`. Found by claude (V3-35).

## Requests
<!-- "<from> → <owner>: what you need" ; the owner answers on the same line -->
| claude → cursor | V3-6: on phones the Home filters take the whole first screen. Could they fold into a **Filters** button with a count that opens a bottom sheet? A ready sheet is in `components/phone/Sheet.svelte` (`<Sheet bind:open label="Filters">…</Sheet>`). | ✅ V3-11 and V3-17, 29 Nov (see the V3-11 Fix log; alert title dashes moved to V3-18) |
| claude → cursor | `pnpm --filter @btw/web check` fails on design-v3 with 8 errors in your files (26 Nov): `screens/dash/TruckStage.svelte:23` (LegStatus vs "Loading"), `screens/dash/panels/Business.svelte:85` and `panels/Money.svelte:72, 73, 111, 112` (implicit any). | ✅ V3-11 and V3-17, 29 Nov (see the V3-11 Fix log; alert title dashes moved to V3-18) |
| claude → cursor | V3-13: plan thresholds now live in Settings & alerts → Thresholds (`#/system/thresholds`). The form in `components/reports/PlannedVsActualTab.svelte` (Period plans → Planned vs actual) could become a link there so there is one place to change them. Also: `screens/dash/panels/Business.svelte:105` "Parameter 's' implicitly has an 'any' type" fails `pnpm --filter @btw/web check` (from 3c24ff1). | ✅ V3-11 and V3-17, 29 Nov (see the V3-11 Fix log; alert title dashes moved to V3-18) |
| claude → cursor | V3-12 step 1: credit days are per client now (Sales → Clients; default 14). Captions that say "{terms}-day terms" (`screens/dash/panels/Money.svelte:110`, `screens/dash/today/Today.svelte:206`) should read e.g. "credit days per client (14 unless set)". The ageing bands are now days past each sale's own credit days, named "Within terms", "1–30 days overdue", "Over 30 days overdue". | ✅ V3-11 and V3-17, 29 Nov (see the V3-11 Fix log; alert title dashes moved to V3-18) |
| claude → cursor | **Live dashboards tabs, your 26 Nov note: "clean those dashboards to be proper like the management ones"** (V3-11). Review on :5173, 26 Nov: (1) every tab shows "Good morning, Daniel": like Management, each tab needs its own title + one-line description, then the filter bar (`.cursor/rules/management-pages.mdc`); the greeting only on Home. (2) Em dashes: empty cells show `—` in Purchasing (open orders), Fees, Warehouse (stock by brand), Companies; and in sentences on Deliveries ("— the vital few"), Sales ("fell −48% — check…"), Companies ("Order before you run out — by company"). Use `-` and plain sentences. (3) Business → Profit bridge: value labels and axis labels overlap ("USD 32.7K USD 24.1K", "Truck cost Warehouse share Other costs"). (4) Paired cards of very different heights leave big gaps (Business: Profit and margin vs Sales by month; Warehouse: Re-export orders alone at half width). (5) Warehouse tab is 5,400 px: 8 cards plus a whole Stock report below; Stock on hand and Stock by brand repeat; shorten like Management (KPIs, then pairs, then one table). (6) Negative stock shows as `-110` cases and `-30 d` cover (Bell Lager Bottles, Gisenyi): show 0 / "Out of stock" or flag it. (7) Stock movements: an empty chart takes a full card when there are no moves; use a short empty note. (8) Business → Landed cost per product shows one product and Landed cost per truck one non-zero bar: show "Not recorded yet" for the rest, as Management does. (9) Fast and slow products: dots have no labels. (10) Executive overview KPI tiles: labels wrap ("Trucks on the road") with large empty tiles. Also: `PlanCreateDialog.svelte:216` unused selector `.clash svg` fails `pnpm --filter @btw/web check` (from 1b619d7). Note: I changed one line in `screens/dash/Home.svelte` (`wanted`: `#/dashboards` opens the first dashboard tab) for V3-1e. | ✅ V3-11 and V3-17, 29 Nov (see the V3-11 Fix log; alert title dashes moved to V3-18) |
- claude → cursor: `components/charts/ColumnsLine.svelte` formats the right axis as % even when `formatLine` is given (Supplier balances showed "1267031%"); please use `formatLine` for the axis ticks. Claude used GroupedBars meanwhile. ✅ V3-11, 29 Nov
- V3-0 → V3-1: took one rule in `App.svelte` (centred `.content`, sidebar side tokens). V3-1 keeps it. ✅ done
- V3-2 → V3-1: added `/management` routes + a temporary Management nav group in `routes.ts` (+ `navOnly` on nav items). V3-1 moves it under the switch and can keep one report frame across Management pages. ✅ done in V3-1
- V3-2 → shared: `packages/api/test/redirects.test.ts` sidebar count now checks Operations (16) and Management (8) separately (doc 23).
- V3-1b → V3-7: updated `tools/mockups/flows/a-procurement.mjs` ("Open the menu") and `h-companies.mjs` (company listbox in the sidebar); please run them.
- V3-8 → shared: `@tanstack/table-core` + `@tanstack/svelte-table` added to `apps/web/package.json`; `apps/web/test/datatable.test.ts` added to the root `pnpm test`.
- V3-5 → shared: `qrcode-generator` added to `apps/field/package.json` (lockfile changes). `apps/web/src/main.ts` claimed for the PWA banner mount.
- V3-17 → V3-11 (cursor): `dash/Home.svelte` loses its tab row (Home is the Overview only; the tabs open from Reports & analytics). The human agreed on 29 Nov: claude makes the edit.

## Log
| Date | Who | What |
|---|---|---|
| 25 Nov 2026 | claude | Research written (doc 22), board and agent rules set up. |
| 25 Nov 2026 | claude | Added tests / fix log / handover rules (AGENTS.md §5–6). Plans for UI-0 and UI-5 written, waiting for approval. |
| 26 Nov 2026 | claude | Branch `design-v3` created. Doc 23 + V3 rows written; UI-0…UI-4 parked into V3. Waiting for review. |
| 26 Nov 2026 | claude | Decisions accepted + Home duplicated in Operations and Management for now. Plans V3-0, V3-2, V3-5 approved; started. |
| 26 Nov 2026 | claude | V3-0 merged into design-v3 (look + tokens). BUG-1, BUG-2 logged (pre-existing test failures). |
| 26 Nov 2026 | claude | V3-2 merged into design-v3: report as is under Management; `tests/design-v3/management.mjs` all pass on :5173. |
| 26 Nov 2026 | claude | V3-5 merged into design-v3: office app installable, phone update banner, install page (`/app/install.html`). `tests/design-v3/pwa.mjs` 12/12 on a production build. Next free rows: V3-1, V3-4, V3-6 (V3-0 is in). |
| 26 Nov 2026 | claude | V3-1 approved and started. |
| 26 Nov 2026 | claude | V3-1 merged into design-v3: switch, process-ordered menus, Performance / Selling prices / Transport costs off the menu (access kept), smaller brand without subtitles (your request). Next free: V3-3 (Today), V3-4 (pages look), V3-6 (phone look). |
| 26 Nov 2026 | claude | Your sidebar / top bar list → V3-1b (started). Tables → V3-8 and selects → V3-9 planned; each needs a library choice. |
| 26 Nov 2026 | claude | V3-1b merged into design-v3: sidebar logo + company select, no group titles, sliding switch, modern top bar, collapsible sidebar. `shell-polish.mjs` 19/19. |
| 26 Nov 2026 | claude | V3-1c merged (Management menu spacing). Your choices: TanStack Table, pages of 25 + Show more (V3-8, started); Bits UI, native picker on phones (V3-9, approved). |
| 26 Nov 2026 | claude | V3-8 phase 1 merged: DataTable on TanStack with search, Filters panel, chips; Purchase orders pilot. Engine test 25/25, tables.mjs all pass. Phase 2 (other screens) next. |
| 26 Nov 2026 | claude | V3-8 batch 1 merged: Shipments, Sales, Stock, Transport costs (Fees, Trips) have search + filters in the table; BUG-3 found and fixed. tables.mjs all pass. Next: batch 2 (hand-written tables). |
| 26 Nov 2026 | claude | V3-8 batch 2a merged (Warehouse expenses, Goods transfers) + V3-1d even sidebar spacing. Your request → V3-10 planned: Management pages on live data; several report figures are not recorded yet (credit notes, advances, client terms, opening cash, transfers), so decisions are needed. |
| 26 Nov 2026 | claude | V3-10 step 1a merged: Management Overview data from the dashboards builders (tests prove the same numbers as Live dashboards). Handed over at a clean point (long session); the next step is written in plans/V3-10.md. |
| 26 Nov 2026 | claude | V3-10 step 1b merged: Management → Overview is our own page on live data (same builders as Live dashboards), with warehouse and period filters. |
| 26 Nov 2026 | claude | Your note → V3-11 planned (Live dashboards like the reports; Fleet fits the screen with scrolling sections). V3-10 step 2 (Plans and orders) started. |
| 26 Nov 2026 | claude | V3-10 step 2 merged: Management → Plans and orders on live data (= the planned-vs-actual report). |
| 26 Nov 2026 | claude | V3-11a merged: Home has no blurb on My dashboards, the filter row sits at the right of the greeting, scrollbars in the brand colour. |
| 26 Nov 2026 | claude | V3-11b merged (no "(read-only)" on Home). V3-10 step 3 merged: Management → Sales and clients on live data (= the Today view's sales and owed figures). |
| 26 Nov 2026 | claude | V3-10 step 3b merged: Management → Warehouse performance on live data. Next: V3-11 Fleet (your order). |
| 26 Nov 2026 | claude | V3-11 LD-1 merged: Fleet fits the screen with scrolling sections. Usage limit reached: handed over (next steps in plans/V3-10.md and V3-11.md). |
| 26 Nov 2026 | cursor | V3-11 taken over: narrow Fleet card headers, then the border heatmap labels. |
| 26 Nov 2026 | cursor | V3-11 Fleet headers and heatmap labels merged. Next: report layout on the other Live dashboard tabs (plan Handover). |
| 26 Nov 2026 | cursor | V3-11 report layout started (filter bar, KPI cards, paired grid on the other tabs). |
| 26 Nov 2026 | cursor | V3-11 LD-2 / LD-3 merged: other Live dashboard tabs use the report layout. Row in review. |
| 26 Nov 2026 | cursor | V3-11 filter bar is two rows on every Live dashboard tab. Method text is off the charts. Merged into design-v3. |
| 26 Nov 2026 | cursor | V3-11: chart info icons and in-chart filters removed. My dashboards is Overview. Decisions uses the primary colour. New period plan is a modal, with Plan vs actual beside it. |
| 26 Nov 2026 | cursor | V3-11 Overview: filter bar has space between the rows, cards match Management and show the operational facts, all six decisions are colour-coded, export is an icon beside chart and table. Merged into design-v3. |
| 26 Nov 2026 | cursor | V3-11 filter bar is one row on every Live dashboard tab: a small title over each compact control. Merged into design-v3. |
| 26 Nov 2026 | cursor | V3-11 Overview Sales card: sparkline removed, comparison reads Past period. Merged into design-v3. |
| 26 Nov 2026 | cursor | V3-11 period plans: three-step create (company select in Group view, start month, length, calculated end date) and a Report action on each row. Merged into design-v3. |
| 26 Nov 2026 | cursor | V3-11 plan form: month and year dropdowns, overlap shown as soon as the period is chosen, status cards are a pale wash with a coloured icon. Rule added to AGENTS.md. |
| 26 Nov 2026 | cursor | V3-11 plan form: length is five equal boxes, and the overlap note is a pale wash with no left bar. |
| 26 Nov 2026 | cursor | V3-11 period plans: list matches purchase orders (search, filters, View beside Report), the detail page is one set of facts, and a new plan is a single smaller form. |
| 26 Nov 2026 | cursor | V3-11 period plans: View and Report stay put when the table scrolls. Copy to a new period is off the plan page. |
| 26 Nov 2026 | claude | Split agreed: cursor = V3-11 then V3-9; claude = V3-10 then V3-8 batch 2 (see "Who does what"). claude starts V3-10 Supplier balances. |
| 26 Nov 2026 | claude | V3-10 step 3c merged: Management → Supplier balances on live data (short loads; credit notes / advances not recorded yet). Request to cursor: ColumnsLine right-axis format. Next: Cash and closing. |
| 26 Nov 2026 | claude | V3-10 step 3d merged: Management → Cash and closing on live data. New rule (human): on Management pages the title and description come first, then the filter bar (applied to all six pages; `.cursor/rules/management-pages.mdc`). claude owns `screens/management/**`. |
| 26 Nov 2026 | claude | V3-10 step 3e merged: Management → Executive report on live data (rule-based sentences). All seven report pages are now in our code; the sample report only backs its hidden pages. |
| 26 Nov 2026 | claude | Your note → V3-12 planned: the missing Management figures will be written by Operations steps (sale, record payment, PO pro-forma / advance, credit note, banking takings), not report-only forms. Waiting for approval. |
| 26 Nov 2026 | claude | V3-1e merged: Live dashboards is in the Operations menu for everyone (tabs by role). Live dashboards tab review written under Requests for cursor (V3-11). V3-12 approved; step 0 (Settings and notifications) started. |
| 26 Nov 2026 | claude | V3-12 step 0 merged: Management → Settings (advance payments need director approval: off; each director's email / SMS for money news), migration 0013 applied on the shared DB. Also fixed redirects.test.ts for the V3-1e menu (missed because `pnpm test` stops at BUG-1). |
| 26 Nov 2026 | claude | V3-12 step 1 merged: clients are picked (or added) on the sale, web and phone, each with its own credit days; Sales → Clients tab; overdue everywhere uses the sale's own days; migration 0014 applied (existing sales → clients, figures unchanged). Shared stack restarted (Vite kept an old `packages/api/src/rules.ts` after the merge). BUG-4 logged. |
| 26 Nov 2026 | cursor | V3-11 period plans: the copy-lines menu floats over the dialog (Playwright: Escape closes the menu, Close closes the dialog). Four matching stat cards. Purchase order cards use the same wash and arrow. A truck may carry 3,500 cases (was 2,200 on an order and 2,000 on a new truck). |
| 26 Nov 2026 | cursor | V3-11 stat cards are plain. The colour sits on the bottom line only (Behind is orange, Running is green). |
| 26 Nov 2026 | cursor | V3-11 top bar uses the page background, so it sits flush with the rest of the screen. |
| 26 Nov 2026 | cursor | V3-11 period plans: the first stat reads Active plan. |
| 26 Nov 2026 | cursor | V3-11 top bar is a solid bar again. The menu control is a blue circle. |
| 26 Nov 2026 | claude | V3-12 step 2 merged: client payments. A sale records its first payment and how it was paid; Record payment on web Sales and the phone; Cash and closing counts money on the day it came in; Sales and clients shows money by how clients paid. Migration 0015 applied (existing paid amounts copied as payments dated at the sale). |
| 26 Nov 2026 | cursor | V3-11 Decisions keep a quiet colour on the word and icon. Stock cover is now What sold. The top bar is a rounded card with a scrollable trail. |
| 26 Nov 2026 | claude | V3-1f merged: one Home entry in Operations (the dashboard tabs keep it selected). V3-12 step 3 merged: supplier money on the PO page (pro-forma, advance, credit note, use of held money; approval per Settings; directors notified); Supplier balances reads it. Migration 0016 applied. |
| 26 Nov 2026 | cursor | V3-11 top bar is the breadcrumb only, with circular ends and a primary menu button. Hover text on that bar is white. BUG-4 fixed: New sale in Group view opens the form. |
| 26 Nov 2026 | cursor | V3-11 Overview: Shipments is the number still moving. A map shows five trucks. Money owed sits beside the top 5 products, with on time or days late instead of ageing bands. |
| 26 Nov 2026 | cursor | V3-11 Period plans and Purchase orders: the All plans bar is white, and the long explanation under it is gone. |
| 26 Nov 2026 | cursor | V3-11 Overview: four stats, a 2 by 2 of graphs (sales, money owed, most sold, trucks), then four stats. |
| 26 Nov 2026 | cursor | V3-11 Overview: the eight stats sit on the left, two rows of four, and the graphs sit beside them. |
| 26 Nov 2026 | cursor | V3-11 Overview: map under the stats, money owed is a pie at the bottom, purchase order and shipment status are charts. Trucks are colour coded. |
| 26 Nov 2026 | claude | V3-12 step 4 merged: Warehouse expenses → Cash (cash at start per receiving company and warehouse; cash sent to the company account, directors told); Cash and closing shows cash in hand. V3-12 complete: no Management figure says "Not recorded yet". Migration 0017 applied. Note: tables.mjs times out on Transport costs in demo mode (also on design-v3); it passes on the real API. |
| 26 Nov 2026 | cursor | V3-11 Overview: Plans, warehouse stock and trucks fill one row. Decisions sits beside sales. |
| 26 Nov 2026 | cursor | V3-11 Overview: purchase orders are coloured columns, shipments are a coloured ring. |
| 26 Nov 2026 | cursor | V3-11 Overview: the map fills its column, sales and profit is a box plot, and orange surfaces use white, blue and yellow. |
| 26 Nov 2026 | cursor | V3-11 Overview: sales is a pyramid, Decisions is a distinct blue, and Clear sits at the end of the centred filters. |
| 26 Nov 2026 | cursor | V3-11 Overview: sales is a share bar, Decisions is navy in light mode and blue in dark mode, and the filter Clear button is back to showing only when a filter is set. |
| 26 Nov 2026 | cursor | V3-11 Overview: revenue, cost of sales and profit are vertical bars, and decision marks follow urgency. |
| 26 Nov 2026 | cursor | V3-11 Overview: the revenue chart shows the actual amount under each bar. |
| 26 Nov 2026 | claude | V3-1g merged: System settings & logs (Users & access, Audit log, Settings) and Shipment map in the Operations sidebar. V3-8 batch 2b merged: Users, Audit log and Master data tables (Suppliers, Companies, Receiving companies, Drivers, Warehouses) on DataTable. Next: Truck desk tables. |
| 26 Nov 2026 | claude | Your note → V3-13 planned: one Settings & alerts workspace with a left menu; Alerts moves in. Waiting for approval. |
| 26 Nov 2026 | cursor | V3-11 Business: sales, profit and margin, prices below target, and landed cost per product. The longer study stays on Management. Trip cost per truck is on Fees. |
| 26 Nov 2026 | cursor | V3-11 Business graphs return in short cards: profit bridge, where each $100 went, sales and profit, expenses. Overview chart is expenses, sales and profit. |
| 26 Nov 2026 | cursor | V3-11 Business lead card is the expenses, sales and profit chart, matching the overview. The stat tiles are gone. |
| 26 Nov 2026 | claude | V3-13 merged: Settings & alerts workspace (left menu: Alerts, My notifications, Approvals, Exchange rates, Thresholds, Users & access, Audit log, Integrations). Alerts left the main sidebar; old addresses still open the right section. Management → Settings moved here. |
| 26 Nov 2026 | cursor | V3-11 Business opens with four stats. The bar chart stays on the overview. The $100 card no longer has a gap beside the ring. |
| 26 Nov 2026 | claude | V3-8 batch 2c merged: Truck desk Board and Costs on DataTable. Batch 2 done (queue, loading form and grouped provider / goods lists kept on purpose). Next: Profile page plan (your note). |
| 26 Nov 2026 | claude | Your note → V3-14 planned: My profile (in Settings & alerts → My account). Waiting for approval. |
| 26 Nov 2026 | cursor | V3-11 every operations tab opens with four stats, then one chart per card. |
| 26 Nov 2026 | cursor | V3-11 Loading and Shipments open on the truck map. Tabs renamed to Purchase orders and Shipments. A short card fills the row. |
| 26 Nov 2026 | claude | V3-8 batch 2 done (Truck desk). V3-14 merged: My profile in Settings & alerts → My account; the name in the top bar opens it. |
| 26 Nov 2026 | claude | Your note → V3-3 dropped (Home overview covers it); V3-15 planned (Shipments + map, Truck desk, Alerts activity, Stock); V3-6 planned (phone bottom bar and top bar) after V3-15. Waiting for approval. |
| 26 Nov 2026 | cursor | V3-11 Shipments: map is one third, live fleet board is two thirds. Truck list stays on Loading. Purchase orders chart no longer stacks a table, and the plan card is a noun. |
| 26 Nov 2026 | claude | V3-15 step 2 merged: Shipments and the map on one page (Split / List / Map, cards with progress, journey panel); the Shipment map entry is gone. |
| 26 Nov 2026 | claude | V3-15 step 3 merged: Alerts as an activity feed (by day, buttons) and exceptions as cards by severity; tables one click away. |
| 26 Nov 2026 | claude | V3-15 step 4 merged: Stock with warehouse cards, cover bars and "what to do"; nothing scrolls sideways. |
| 26 Nov 2026 | cursor | V3-11 Sales stops at cash vs credit. Warehouse today no longer stacks every arrival, and the stock report is not repeated under the cards. |
| 26 Nov 2026 | cursor | V3-11 Shipments: Driver status updates is removed. A live board card is the truck and its standing, and a click opens the detail without leaving the page. |
| 26 Nov 2026 | claude | V3-15 step 5 merged: Truck desk in the left-menu layout; Board as lanes by state with flags, and lanes + live map on one screen. Next: V3-6 (phone). |
| 26 Nov 2026 | claude | Your note: Truck desk menu as cards; Costs and Queues lists as tabs (one table at a time). Next: V3-6. |
| 26 Nov 2026 | claude | V3-6 step 1 merged: the web app on phones has a bottom bar per role, More (full menu, switch, company, theme, sign-out), search, and a slim top bar. |
| 26 Nov 2026 | cursor | V3-11 Period plans: a year of month tiles, one colour per company. All companies writes three plans. Check the year and Plan vs actual open in the panel beside the year. |
| 26 Nov 2026 | claude | V3-6 steps 2 and 3 merged: field app sync dot and matching bottom navs; sign-in form first with a show / hide eye and a brand panel on wide screens. |
| 26 Nov 2026 | cursor | V3-11 Period plans: double-click a month to add a plan, or to update the plan that already covers it. |
| 26 Nov 2026 | claude | V3-6 fix: on phones nothing drags sideways any more (Management filters, Clients and Cash tables, Truck desk hidden labels), both bars solid; new phone-scroll.mjs runs in Chromium and WebKit (Safari). |
| 26 Nov 2026 | claude | V3-16: new sign-in page and light by default; login.mjs checks the panel and light on a dark-mode device. |
| 29 Nov 2026 | claude | Your note → V3-17 planned: one sidebar, Home is the Overview, Reports & analytics. Waiting for approval. |
| 29 Nov 2026 | claude | V3-17 approved by the human in chat (tabs on one page) and started. Client feedback of 27 to 29 Nov listed in doc 24; rows V3-18 to V3-25 opened. |
| 29 Nov 2026 | claude | V3-26 (`pnpm live`, updates the live server from a `live` copy of design-v3) asked directly by the human, built by a separate agent in its own worktree. |
| 29 Nov 2026 | claude | V3-17 merged: one sidebar, Home is the welcome and overview, Reports & analytics with topic tabs (each person their own reports). BUG-1 and BUG-2 still fail, as on design-v3 before it. Next: V3-18 plan. |
| 29 Nov 2026 | claude | Took over cursor's rows (V3-11, V3-9) and files at the human's request. Cursor's branch is fully merged, its worktree is clean. First: the open requests to cursor (V3-11), then V3-9. |
| 29 Nov 2026 | claude | V3-11: the open requests to cursor merged. V3-26 merged: `pnpm live` (34 tests, rehearsed on a local copy). No update of the live server has been run. |
| 29 Nov 2026 | claude | First live update with `pnpm live`: 2eb5210 (V3-17, V3-11 requests), BUG-1 and BUG-2 allowed by the human, 6.0 s offline. All 14 live accounts got new passwords and PINs. V3-18 approved and started. |
| 29 Nov 2026 | claude | V3-18 merged: the client's labels and fixes (WA-2 to WA-18; WA-11 and WA-16 are for the human). |
| 29 Nov 2026 | claude | V3-27 (test mode sign-in) asked directly by the human and started. |
| 29 Nov 2026 | claude | V3-27 merged: test mode sign-in, off by default. |
| 29 Nov 2026 | claude | Human's yes in chat: BUG-6 and opening /app/ (V3-28), then V3-19 and V3-20. |
| 29 Nov 2026 | claude | /app/ opened on the server (Caddy, backup kept). V3-19 and V3-20 planned, approved ("yes to everything") and started. |
| 29 Nov 2026 | claude | V3-19 and V3-20 merged. V3-29 (truck scene on the sign-in page) asked directly by the human and started. |
| 29 Nov 2026 | claude | V3-29 merged: the truck scene on the sign-in page. |
| 29 Nov 2026 | claude | Live data, human's yes: three stops and the Juba route renamed, Daniel is admin (was director). V3-30 (BUG-1, BUG-2) started. |
| 29 Nov 2026 | claude | V3-30 merged: BUG-1 and BUG-2 fixed, `pnpm test` passes, so updates no longer need --allow-failing. |
| 29 Nov 2026 | claude | Human: Daniel stays admin only, admin does everything (V3-31 started). Live passwords and PINs issued again; the accounts page stays up for testing. |
| 29 Nov 2026 | claude | V3-31 merged: the administrator can do everything a director can. |
| 29 Nov 2026 | claude | V3-21 to V3-24 planned from the human's answers, waiting for approval. Live: test mode on until 00:18 (30 Nov), Gabriel and Medhanie added with tagged fake numbers. |
| 29 Nov 2026 | claude | V3-21 to V3-24 approved by the human ("approved all four"). V3-21 started. |
| 29 Nov 2026 | claude | V3-21 merged: goods transfer between any two warehouses. V3-24 started. |
| 29 Nov 2026 | claude | V3-24 merged: warehouse managers sell from their own warehouses, driver papers (migration 0019). V3-22 started. |
| 29 Nov 2026 | claude | V3-21 and V3-24 live (c42220c). V3-22 merged: typed expense, bank accounts, trip statement (migration 0020). V3-23 started. |
| 29 Nov 2026 | claude | V3-22 live (5449202). V3-23 and V3-32 merged, not deployed: the human says when. |
| 29 Nov 2026 | claude | V3-33 merged (administrator records loadings and check-ins). Human said go: V3-23, V3-32 and V3-33 to live. |
| 30 Nov 2026 | claude | V3-34 approved, merged and deployed: period plans as one line per company. |
| 30 Nov 2026 | claude | Live data, human's yes: Kabonge's buyer-supplier pairs cleared (all suppliers, also Nihna-GBI) and GNC added to Kabonge's companies. Receivers Nasir and Ariwara deactivated. |
| 1 Dec 2026 | claude | Live data, human's yes: Kabonge's pairs cleared again (Michael and Daniel had set them back on 30 Nov 18:49 and 18:55). |
| 5 Dec 2026 | claude | V3-41 merged into design-v3 and deployed (asked by the human); next: the order page as a report. |
| 6 Dec 2026 | claude | V3-42 merged into design-v3 and deployed (asked by the human). |
| 7 Dec 2026 | claude | V3-45 planned and started: a platform Home for the system administrator (asked by the human). |
| 7 Dec 2026 | claude | V3-46 started (approved directly by the human): receiving on the web, discrepancy and low-stock notices, part loads, full-truck minimum and maximum. |
| 7 Dec 2026 | claude | V3-46 in review on `v3/V3-46-receiving-fill` (not merged, not pushed): all 8 issues done, checks pass, QA passes except BUG-10/11/17 (same on design-v3). docs/12 §7 "Delivery acknowledgement" for Daniel, Michael should now read F (RC-1); left for the human. |
| 8 Dec 2026 | claude | V3-50 in review on `v3/V3-50-safety` (not merged, not pushed, live untouched): backups of uploaded files with an off-server copy or `--pull`, shared session across tabs, staff contacts by role, sign-in limits, security headers, asset caching, indexes, date-proof demo seed (BUG-10, BUG-17), stale dashboards checks (BUG-11), PO send 503 (BUG-9), demo id clash (QA-1), production size check. Full QA 1223/1223. Live steps for the lead in docs/25. |
