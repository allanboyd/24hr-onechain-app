# Meeting test script (30 to 45 minutes)

A click-through of the whole platform for the client meeting. Each step says who signs in, what to click, and what you should see. Details and screenshots of each process are in [process-guide.md](process-guide.md).

## Before the meeting
- Run it on the **demo build** or the **local stack**. Never on the live server: these steps change data.
- Demo build: `VITE_API=mock pnpm --filter @btw/web exec vite --port 5345 --strictPort`, then open `http://localhost:5345/`. The data lives in the browser. To start again, open a new private window (or clear the site data); a driver can also use **Reset demo data** in the driver menu.
- Use a desktop browser at full width, and a phone (or the browser's phone view at 390 px) for the driver.
- Demo password `demo1234`, PIN `1234`. On the demo build, press **Web** next to a person to sign in. To change person, use the sign-out button at the top right.
- Mark each step Pass or Fail; for a Fail, write what you saw.

## Part A. Sign in and roles (3 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 1 | - | Open the app | Sign-in page with "Username or phone" and "Password or PIN", and the demo accounts below |
| 2 | Michael | **Web** next to Michael | Home "Good morning" or "Good afternoon, Michael", Director · Group view. Menu: Home, Period plans, Purchase orders, Truck desk, Shipments, Goods transfers, Stock, Warehouse expenses, Sales, Reports & analytics, Master data, Settings & alerts |
| 3 | Michael | Company select at the top of the menu, pick BTW, then Group again | The figures change to BTW only, then back to all three companies |
| 4 | Joel | Sign out, then **Web** next to Joel | Loader Home "Your loading point today". Menu has no Period plans, Stock or Sales |

## Part B. Plan and order (8 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 5 | Kabonge | Period plans | The year with a BTW row and a plan tile "Oct to Dec" |
| 6 | Kabonge | **New period plan**, pick a month already covered | "Overlaps BTW-PP-…. Change the month, the year, or the length." and **Create plan** is off |
| 7 | Kabonge | Change the year to one with no plan, **Create plan** | The new plan opens; **Add line** adds a supplier, product, destination and cases; **Save plan** |
| 8 | Kabonge | Purchase orders → **Create purchase order** | A large form: Order details on the left, Trucks and goods on the right |
| 9 | Kabonge | Supplier KBL, Order name "Meeting test", **Add truck**, one product, 6,000 cases | "Truck 1: over the 5,000-case limit" when saving |
| 10 | Kabonge | Change to 2,000 cases, **Create purchase order**, **Open the order** | The order shows "Approved automatically", stage Not sent, a Steps card and a Supplier money card |
| 11 | Kabonge | **Email to supplier** (demo: **Mark as sent to supplier**) | To holds the supplier's main email; **Add CC** adds a CC line. After sending, the stage is Sent to supplier |
| 12 | Kabonge | Steps card → **Supplier confirmed**, today's date, **Save** | "Supplier confirmation recorded"; Supplier confirmed is ticked |
| 13 | Kabonge | **Edit trucks and goods**, change a quantity, reason "Client asked", **Save as rev001** | The reference ends in -rev001; Versions lists Original and rev001 with **Compare with previous** |

## Part C. Supplier money and loading (8 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 14 | Joel | Truck desk → Queues → **To load**, **Record loading** on the new order | Refused: "This truck cannot be loaded yet: the supplier's pro-forma is not recorded" (badge "Waiting for pro-forma") |
| 15 | Michael | Open the new order → Supplier money → **Add pro-forma**, the order amount, **Add pro-forma** | Pro-forma shows the amount; Steps card: "… needs USD x more" and **Record payment** |
| 16 | Michael | **Record payment**: Paid now half, Bank credit the other half, Bank "Equity Bank", Repay by a date in 60 days, a reference | The card shows Paid, **Bank credit owed** with the Repay by date and **Pay bank credit**; the "not fully paid" note is gone |
| 17 | Michael | **Record credit note**, 100 | Supplier credit goes up by 100 |
| 18 | Joel | Truck desk → Queues → To load → **Record loading** on the new order | The loading form: truck (queue order first), driver, cases per line, ±10% allowance, supplier documents |
| 19 | Joel | Pick truck and driver, load 50 fewer cases, **Confirm loading** | "Loading confirmed, SHP-… created · PO revised → …-revNNN" |
| 20 | Michael | Open the order again | Stage Loading or On the road; Versions shows "revised at loading" |

## Part D. On the road (8 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 21 | Testfie | Shipments | Summary On the road, Delayed, At a border, No check-in; tabs; list and map side by side |
| 22 | Testfie | Search SHP-2026-0041, open it | The journey; "No check-in at Mbarara … Call the driver"; stops with times and who recorded them |
| 23 | Testfie | **Mark arrived Mbarara** | "Arrival recorded (source: office)"; Mbarara shows "office" |
| 24 | Testfie | **Log truck issue**: Breakdown, place, **Log issue** | "Issue logged, fleet and directors notified"; an open issue on the leg |
| 25 | Testfie | **Edit** → Route "Nairobi → Juba" | Destination "South Sudan – Juba, was Rwanda – Gisenyi"; the button reads **Reroute shipment**. Press **Cancel** (or save it, then Yonas sees the truck coming) |
| 26 | Mawazi K (phone) | Sign out. Sign in with +254702750019 and PIN 1234 | Only My trip: trip card, next stop, map, stops, one big button |
| 27 | Mawazi K | Press the big button (**Check in at …** or **Leave …**) | An Undo bar counts down 5 s; after it, "Checked in at …" or "Left …" |
| 28 | Mawazi K | **Report a problem** → Breakdown → **Tell the office** | "Sent, the office has been told"; the big button reads **Fixed, moving again** |
| 29 | Mawazi K | Menu (top right) | Name and phone, Waiting to send, Theme, Install the app, Sign out (Call the office once the office phone is set) |

## Part E. Trip costs and receiving (8 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 30 | Asie | Shipments → search SHP-2026-0044 → open → **Receive goods** | "Trip costs are not entered yet. Ask the transport manager to enter them." Both receive buttons are off |
| 31 | Michael | Truck desk → Costs → **Record costs**, pick a truck with two products | Common costs and one section per product; the table Price, Common costs, Product costs, Landing cost per case |
| 32 | Michael | Add a product cost on one product | Only that product's landing cost per case goes up |
| 33 | - | Check the formula on paper | PO 10 + (100 + 900) / 1,000 + 120 / 600 = 11.20 |
| 34 | Michael | Settings & alerts → Landing cost | "Common trip costs on each product": By cases chosen, "Target margin" 20 % |
| 35 | Michael | SHP-2026-0044 → **Receive goods** → **No extra costs** | The note goes; the receive buttons are on |
| 36 | Michael | **Something is short or damaged**: received 3 fewer, 2 damaged, reason and note, **Next**, name, sign, **Confirm receipt** | "Received: N cases into stock at …" (the Goma warehouse) |
| 37 | Michael | Warehouse expenses | A "Damaged goods" expense, 2 damaged × landing cost, reference SHP-2026-0044 |
| 38 | Michael | Truck desk → Costs → Trips, open that truck | A "Missing cases … 3 cases" line lowers what the transporter is owed |

## Part F. Stock, sales, expenses, payments (8 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 39 | Michael | Stock | Stock value at landed cost, cards per warehouse, level and "What to do" per line |
| 40 | Asie | Stock | Her two warehouses only, cases only (no values) |
| 41 | Asie | **Count / adjust stock**: Damaged write-off, 1 case, no note, **Record** | "Say what was damaged and how" |
| 42 | Yonas | Sales → **New sale**, a product, 10 cases | The price is filled and locked; "Suggested USD x" under it; **Record sale** reduces stock |
| 43 | Yonas | New sale with more cases than in stock | "Only N cases of … in stock" |
| 44 | Asie | Warehouse expenses → **Record an expense**: Offloading, 200 USD, Tax 16 | Net USD 200.00, Tax USD 32.00, Total USD 232.00; **Record expense** |
| 45 | Michael | Truck desk → Costs → **Record payment** → **Several trucks**, a provider, an amount | The amount fills the oldest trucks first; **Save N payments** |
| 46 | Michael | A payment over USD 500 | It waits for approval; "Payment needs approval" in Alerts; **Approve** on the trip statement |

## Part G. Transfers, master data, reports (5 min)

| # | Who | Click | Expected result |
|---|---|---|---|
| 47 | Asie | Goods transfers → **New goods transfer**: From Gisenyi, To Juba, a product, cases, **Raise order** | An Open transfer; Testfie and the directors are told |
| 48 | Michael | Goods transfers → **Load** on it, a truck and driver, **Loaded, create the shipment** | A shipment with the transfer's reference; stock leaves Gisenyi |
| 49 | Michael | Master data → Goods → **Add goods**, a supplier, two rows | The package is built ("24 × 330 ml"); **Add 2 goods** saves both |
| 50 | Michael | Goods → **Delete** on a product used on orders | "Used in … Deactivate it instead." |
| 51 | Michael | Settings & alerts → Units of measure, Office phone, Thresholds | Units list with Disable and Delete; the phone drivers call; cases per truck 5,000 |
| 52 | Michael | Reports & analytics | Tabs Business, Plans and orders, Trucks, Warehouses, Sales, Money, Records; each opens its reports |
| 53 | Kabonge | Reports & analytics | Only Plans and orders and Trucks (Loading) |

## Being refreshed today
- **Driver app** (steps 26 to 29): bottom tabs Trip, My trips, Map, Profile are being added. Check the new tabs if they are merged before the meeting.
- **Goods transfers** (steps 47 and 48): the landing cost at the sending warehouse is becoming the base of the transfer, with a recommended price for the receiving manager.
