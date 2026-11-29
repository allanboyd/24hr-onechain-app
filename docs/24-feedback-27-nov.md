# 24 · Client feedback, 27 to 29 Nov 2026

Source: the client's WhatsApp review (messages and screenshots, read from 27 Nov on). The chat itself is not in the repo. "Cause" is filled only where the code was read; the rest is checked when the row is planned.
Kind: **fix** (something is wrong) · **change** (works, wanted differently) · **process** (changes a step, a rule, a role or the database: needs a decision).

| ID | What was asked | Kind | Row |
|---|---|---|---|
| WA-1 | Home and Management mostly show the same things: keep the reports in one place | change | V3-17 |
| WA-2 | "Re-export orders" becomes "Goods transfer" everywhere, all roles (page title, button, cards, tab title) | change | V3-18 |
| WA-3 | Asie and Yonas are people: no person's name in a warehouse name, anywhere. (`dash/Filters.svelte` uses the raw warehouse name, not `destinationLabel`) | fix | V3-18 |
| WA-4 | Choosing a warehouse makes the other warehouses disappear from the filter | fix | V3-18 |
| WA-5 | Ring total sits off centre, web and phone (`Donut.svelte`: the label is at the middle of the plot, the ring is not, because the legend takes space) | fix | V3-18 |
| WA-6 | Expenses, sales and profit: the amounts under the bars overlap when they are large | fix | V3-18 |
| WA-7 | Custom dates in the period filter (`Filters.svelte` has four fixed choices) | change | V3-18 |
| WA-8 | "Scope: ..." in the top bar is not understood | change | V3-18 |
| WA-9 | A back arrow in the top bar, all roles | change | V3-18 |
| WA-10 | Breadcrumb scrollbar in the top bar, cut page names, "Home > Home" | fix | V3-18 |
| WA-11 | An address strip at the top of the installed app. The screenshots show it on api.btwglobal.org and the app host in one window, so the cause may be the PWA scope: check before changing | fix | V3-18 |
| WA-12 | Phone: numbers spill out of the Plans and Warehouse stock cards; chart labels touch | fix | V3-18 |
| WA-13 | Phone: "New market truck" spills out of the Add truck dialog | fix | V3-18 |
| WA-14 | Phone: no place to change company; the company name is not readable in More | fix | V3-18 |
| WA-15 | Phone alert card is a block of text, not organised | change | V3-18 |
| WA-16 | app.btwglobal.org/app/ gives 404 (the field app is not served there) | fix | V3-18 |
| WA-17 | Stock: "By product" does not let you pick a product | fix | V3-18 |
| WA-18 | Stock: "Found stock" is not understood | change | V3-18 |
| WA-19 | Warehouse manager: Deliveries and Warehouse repeat the Overview | change | V3-19 |
| WA-20 | Truck follow-up: Loading, Shipments, Fees repeat the Overview; issues by truck / provider, driver updates, delayed trucks, truck issues, second map and loading list crossed out; one map only | change | V3-19 |
| WA-21 | Alerts shown on Home and again in Settings & alerts | change | V3-19 |
| WA-22 | Director Home: a lot of repetition (to discuss with the client) | change | V3-19 |
| WA-23 | Truck desk → Providers & trucks repeats Master data: keep one | change | V3-19 |
| WA-24 | Plan vs actual on Period plans is hard to read (planner and director) | change | V3-20 |
| WA-25 | Create purchase order: not organised for a non-technical person | change | V3-20 |
| WA-26 | Sales: show the amount sold that day, filter by day, week, month, year | change | V3-20 |
| WA-27 | Goods transfer: choose where the goods go (today it is fixed Gisenyi → Juba) | process | V3-21 |
| WA-28 | Warehouse expenses: category "Other" lets you type the exact expense | process | V3-22 |
| WA-29 | Cash: choose the warehouse, send cash per warehouse, add bank details | process | V3-22 |
| WA-30 | Transport costs like a bank statement: agreed, deposit, payments in intervals, cleared date, cheque or transfer; other trip costs listed by type, then added up to the total to bring the goods to the warehouse | process | V3-22 |
| WA-31 | PO: supplier confirms stock / price → revised → pro-forma → payment → loading; the value of goods loaded short is used on the next order | process | V3-23 |
| WA-32 | Planner sets expected days to load and to arrive; alerts follow those | process | V3-23 |
| WA-33 | Asie and Yonas: clients and recording sales (cash or credit) | process | V3-24 |
| WA-34 | Upload driver papers (ID, licence) | process | V3-24 |
| WA-35 | Roles: Daniel is system admin, not director; add Gabriel (accounts) and Medhanie (director) | process | V3-24 |
| WA-36 | Workbook "BTW_Global_Data_Confirmation" (14 sheets: companies, suppliers, price lists, trucks, users and roles, routes, warehouses): compare with our master data | process | V3-25 |

## Same analysis in two places (WA-1, WA-22): to decide in V3-19
V3-17 puts both on one page without removing anything. Proposed keeper after that:

| Topic | Appears in | Proposal |
|---|---|---|
| Sales → profit, $100 split, sales and profit by month | Business overview (Management), Business (Home tab) | keep Business overview; move landed cost and prices to it; drop the Business tab |
| Planned vs ordered | Plans and orders, Purchase orders tab | keep Plans and orders; Purchase orders keeps pipeline and open orders |
| Sales, balances, cash vs credit | Sales and clients, Sales tab | keep Sales and clients for those with report access; the Sales tab stays for staff who have only that |
| Warehouse profit and price floor | Warehouse performance, Business tab | keep Warehouse performance |
| Alerts | Alerts & admin tab, Settings & alerts | keep Settings & alerts; the tab keeps missing documents |
| Trucks | Loading, Shipments tabs, Overview, Truck desk board | one map (Shipments) |
