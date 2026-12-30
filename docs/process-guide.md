# BTW platform: process guide

How the platform works today (branch `design-v3`, 17 Dec 2026), process by process. For each process: who does it, where it is in the app, the steps, what the system checks, and what changes afterwards.

Screenshots come from the demo build (demo data in the browser), 1440 px wide for office screens and 390 px for the driver's phone. The click-through test for the meeting is in [meeting-test-script.md](meeting-test-script.md).

Two sections describe work that is changing today. Refresh them once that work is merged:
- **7. Driver app**: the driver app is being reorganised (bottom tabs Trip, My trips, Map, Profile).
- **10. Goods transfers**: the landing cost chain from one warehouse to the next is being added.

## Contents
1. [Sign in and roles](#1-sign-in-and-roles)
2. [Period plan](#2-period-plan)
3. [Purchase order](#3-purchase-order)
4. [Supplier money](#4-supplier-money)
5. [Truck desk and loading](#5-truck-desk-and-loading)
6. [Shipment on the road](#6-shipment-on-the-road)
7. [Driver app on the phone](#7-driver-app-on-the-phone)
8. [Trip costs and landing cost](#8-trip-costs-and-landing-cost)
9. [Receiving](#9-receiving)
10. [Goods transfers](#10-goods-transfers)
11. [Stock and stock value](#11-stock-and-stock-value)
12. [Selling prices and sales](#12-selling-prices-and-sales)
13. [Warehouse expenses](#13-warehouse-expenses)
14. [Transport payments](#14-transport-payments)
15. [Master data and Settings](#15-master-data-and-settings)
16. [Reports & analytics and Home](#16-reports--analytics-and-home)
17. [Points to confirm with the client](#17-points-to-confirm-with-the-client)

## The flow in one line
Period plan → Purchase order → Supplier money (pro-forma, payment) → Loading at the supplier → Shipment on the road (check-ins) → Trip costs → Receiving at the warehouse → Stock → Sales, or a goods transfer to the next warehouse.

## Demo people

| Person | Role on screen | What they do | Scope |
|---|---|---|---|
| Daniel, Michael | Director | Everything, approvals, money | All three companies (BTW, Nihna, Kivu) |
| Kabonge | Purchase planner | Period plans, purchase orders, supplier money | Pairs BTW–KBL, Nihna–UBL, Kivu–SBL |
| Testfie | Transport manager | Trucks, check-ins, trip costs, agreed transport price | All trucks; loads at GBI Mombasa |
| Joel, Eric | Loader | Queue and loading at KBL Nairobi | BTW |
| Moses | Loader | Queue and loading at UBL Kampala | Nihna |
| Asie | Warehouse manager, goods transfer planner | Receiving, stock, sales, expenses, transfers | Gisenyi and Goma warehouses |
| Yonas | Warehouse manager | Receiving, stock, sales, expenses, transfers | Juba warehouse |
| Mawazi K, Joseph Mugisha, Kanyike E | Driver | My trip on the phone | Their own trips |

Demo password `demo1234`, PIN `1234`. Drivers sign in with their phone number and the PIN.

There is no demo account for a system administrator only. The administrator can do everything a director can.

---

## 1. Sign in and roles

**Who:** everyone. **Where:** the sign-in page.

![Sign-in page](process-guide/img/01-sign-in.jpg)

**Steps**
1. Type the username or phone number, and the password or PIN.
2. Press **Sign in**.
3. On the demo build, press **Web** next to a demo person instead.

**Checks**
- An empty field: "Enter your username or phone number and your password."
- A wrong password: "Wrong username or password."
- Sign-in attempts are limited, to stop guessing.
- Test mode (switched on by the server for a set time, at most 7 days) shows a list of test accounts. A strip inside the app reads "Test mode: you are X", with **Switch account**.

**Who sees what (left menu)**

The menu is in process order: Home · Procurement (Period plans, Purchase orders) · Logistics (Truck desk, Shipments, Goods transfers) · Stock & sales (Stock, Warehouse expenses, Sales) · Reports & analytics · Admin (Master data, Settings & alerts).

| Person | Menu entries |
|---|---|
| Directors | All entries. Truck desk: Board, Queues, Costs |
| Kabonge (planner) | Home, Period plans, Purchase orders, Truck desk (Board, Queues), Shipments, Reports & analytics, Master data, Settings & alerts |
| Testfie (transport manager) | Home, Purchase orders (view), Truck desk (Board, Queues, Costs, Goods transfers), Shipments, Goods transfers, Reports & analytics, Master data (view), Settings & alerts |
| Loaders | Home, Purchase orders (no prices), Truck desk (Queues), Shipments, Reports & analytics, Master data (view), Settings & alerts |
| Asie, Yonas (warehouse) | Home, Purchase orders (no prices), Shipments, Goods transfers, Stock, Warehouse expenses, Sales (own warehouses), Reports & analytics, Master data (view), Settings & alerts |
| Drivers | Only My trip (section 7) |

- The company select at the top of the menu switches between one company and **Group** (all companies), for people with more than one company.
- On a phone, office people get a bottom bar: Home, Shipments, Trucks, Alerts, plus **More** for the full menu. Warehouse people get Home, Stock, Sales, Alerts.
- Each person lands on their own Home (section 16).

| Director Home | Planner Home |
|---|---|
| ![Director Home](process-guide/img/01-home-director.jpg) | ![Planner Home](process-guide/img/01-home-planner.jpg) |
| **Transport manager Home** | **Warehouse manager Home** |
| ![Transport manager Home](process-guide/img/01-home-truck-officer.jpg) | ![Warehouse Home](process-guide/img/01-home-warehouse.jpg) |
| **Loader Home** | **Sign-in on a phone** |
| ![Loader Home](process-guide/img/01-home-loader.jpg) | ![Sign-in on a phone](process-guide/img/01-sign-in-phone.jpg) |

---

## 2. Period plan

**Who:** Kabonge for his supplier pairs, directors. **Where:** Procurement → **Period plans**.

The page shows the year, one row per company, with a tile for each plan.

![Period plans](process-guide/img/02-period-plans.jpg)

**Steps**
1. Press **New period plan** (or double-click an empty month).
2. Fill in: Company (in Group view; "All companies" makes one plan per company), Title, Month and Year, Length (Month, Quarter, Half year, Year, Custom), and Copy lines (none, or an earlier plan).
3. Press **Create plan**.
4. On the plan, press **Add line**: Supplier, Brand · Package, Delivered to, Planned cases. The price comes from the supplier price list.
5. Optional: **Split by month**, then **Spread evenly**.
6. Press **Save plan**.

![New period plan, with the overlap check](process-guide/img/02-new-period-plan.jpg)

**Checks**
- Two active plans of one company may not overlap. The form shows "Overlaps BTW-PP-…. Change the month, the year, or the length." and the button stays off.
- If a saved plan overlaps, the app asks **Replace**. The old plan is kept for history as "Replaced" and no longer counts.
- A plan covers at most 24 months, and it cannot end before it starts.
- Kabonge can only change lines of his own pairs.
- Line problems (no supplier, no destination, 0 cases, a monthly split that does not add up) are listed under "Lines to check". They are warnings: the plan still saves.

**What changes afterwards**
- Each save is a new version, listed under Edit history.
- A plan does not block anything. Purchase order lines are compared with it: "over plan" or "not planned" is shown, never refused.
- Plan vs actual is in Reports & analytics → Plans and orders.
- No notifications.

![Period plan detail](process-guide/img/02-period-plan-detail.jpg)

---

## 3. Purchase order

**Who:** Kabonge (his pairs), directors. Nihna–GBI orders are raised by a director. **Where:** Procurement → **Purchase orders**.

Tabs by stage: All, Not sent, Sent to supplier, Loading, On the road, Delivered, Deleted. Row actions: Send, Open, Edit order details, Edit trucks and goods, Download PDF, Delete.

![Purchase orders](process-guide/img/03-pos.jpg)

### Create
1. Press **Create purchase order**. In Group view, pick the company first.
2. Order details: Ordering company, Supplier, Order name, Order date, Needed by, Currency, Note to the supplier.
3. Trucks and goods: **Add truck** for each truck, then the goods, cases, route and destination.
4. Press **Create purchase order**, then **Open the order**.

![Create purchase order](process-guide/img/03-po-create.jpg)

**Checks**
- A title, at least one truck, and a quantity above zero on every line.
- Cases per truck: at most the maximum (5,000 by default) and at least the minimum, both set in Settings & alerts → Thresholds. "Truck N: over the 5,000-case limit".
- Kabonge can only order for his own pairs: "… is not one of your buyer–supplier pairs".

### Approve
- Director approval of purchase orders is a business rule, shown read-only in Settings & alerts → Approvals. It is off today, so a new order is "Approved automatically".
- If it is turned on, the order waits ("Nothing is loaded until it is approved") and a director uses **Approve & sign** (signature) or **Reject** (with a comment).

### Send to the supplier with To and CC
1. On the order, press **Email to supplier** (**Mark as sent to supplier** on the demo build).
2. To holds the supplier's main email, CC holds the supplier's other emails. Remove an address, or use **Add CC**.
3. Press **Email to N addresses**. The email carries the order as a PDF.

![Send with To and CC](process-guide/img/03-po-send-to-cc.jpg)

Checks: at least one address; one address not in both To and CC; an order waiting for approval or deleted is not sent; if the email or PDF service is down, nothing is sent and the order says so.

### Supplier confirms
1. On the order's **Steps** card, press **Supplier confirmed**.
2. Enter the day the supplier confirmed (not after today), what changed, and the supplier's document.
3. Press **Save**.

The Steps card shows: Sent → Supplier confirmed → Revised → Pro-forma → Paid → Loading.

![Purchase order page](process-guide/img/03-po-page.jpg)

### Revision
1. Press **Edit order details** or **Edit trucks and goods**.
2. Change what is needed, give a **Reason for the update**, then press **Save as rev001**.
3. The reference becomes, for example, `BTW-PO-2026-0002-rev001`. Send the revised order to the supplier again.

- A truck that is already loaded is locked: its product, route and destination cannot change, and its quantity cannot go below what was loaded.
- A loading that differs from the order makes a new revision by itself, marked "revised at loading".
- **Versions** lists every revision with **Compare with previous**, **Compare with original** and a PDF per version.
- Delete is allowed only while nothing is loaded, with a reason. After loading: "Update it instead (the change is kept as a revision)".

![Revisions on an order](process-guide/img/03-po-revisions.jpg)

### PDF
- **Download PDF** on the list and on the order, one PDF per version. It needs the server; on the demo build, use **Print**.
- Loaders and warehouse managers do not see prices and get no PDF.

**Notifications**
- "Purchase order created" to the planner and directors.
- "New trucks to load" to the loaders.
- "Purchase order updated" to the planner, directors and loaders.
- "PO revised at loading" to the planner and directors.

---

## 4. Supplier money

**Who records:** directors and the planner of the pair (Kabonge). **Who approves:** directors. **Where:** the purchase order → **Supplier money** card.

The card shows Pro-forma, Paid, Waiting for a director, Still open, Bank credit owed, and Supplier credit for the company.

> On the demo data, the payment steps are on orders created in the app. To show this live, create a new order first.

### Pro-forma
1. Press **Add pro-forma**: Amount, Date, Reference, Note, Document.
2. Tick **Paid in full** when the supplier was paid at the same time. The payment is then recorded with the pro-forma, so the order may load.
3. Press **Add pro-forma**.

| Waiting for the pro-forma | Add the pro-forma |
|---|---|
| ![Steps: waiting for pro-forma](process-guide/img/04-steps-waiting-proforma.jpg) | ![Add pro-forma](process-guide/img/04-add-proforma.jpg) |

### Payment
1. Press **Record payment** (on the card, or next to "not fully paid" on the Steps card). It stays off until there is a pro-forma.
2. **Paid now** is filled with what is still open.
3. **Use supplier credit** starts at 0. **Use credit (USD x available)** moves credit in.
4. **Bank credit** and **Bank**: the part a bank paid the supplier on credit.
5. Date, Reference, Document, then **Record payment**.

| Not fully paid | Record a payment with bank credit |
|---|---|
| ![Not fully paid](process-guide/img/04-steps-not-paid.jpg) | ![Record a payment](process-guide/img/04-record-payment.jpg) |

**Checks**
- "Add the supplier's pro-forma first: a payment is made against it".
- Supplier credit used cannot be more than the credit held, or more than what is open on the pro-forma.
- Bank credit needs the bank's name and a **Repay by** date.
- Paying more than the pro-forma is allowed: the extra is kept as supplier credit for a later order.

### Bank credit and paying the bank
- Bank credit counts as paid, so the order and its trucks may load.
- The card then shows **Bank credit owed** with its **Repay by** date (Change to move it) and the button **Pay bank credit**. Paying the bank does not change what the supplier was paid.

### Credit notes and supplier credit
- **Record credit note**: Amount, Date, Reference, Document. No approval needed.
- Supplier credit = short loads + credit notes + overpayments − credit used. It is per company and supplier, and is shown in Reports & analytics → Money → Supplier balances.

| Card after the payment | Pay bank credit | Credit note |
|---|---|---|
| ![Supplier money card](process-guide/img/04-supplier-money-card.jpg) | ![Pay bank credit](process-guide/img/04-pay-bank-credit.jpg) | ![Credit note](process-guide/img/04-credit-note.jpg) |

### Approvals
- Settings & alerts → Approvals → **Payments to suppliers need director approval** (off by default).
- When on, a payment waits for a director (Approve or Reject on its row). A waiting payment does not count as paid.
- Notifications to directors: "Payment recorded" or "Payment to approve", "Credit note recorded", "Bank credit payment recorded".

### The loading rule: each truck loads on its own share
- A truck may load once its own share of the pro-forma is paid, not the whole order.
- Truck share = pro-forma × (value of that truck ÷ value of the order).
- Paid = payments + supplier credit used + bank credit. A payment waiting for a director does not count.
- The Steps card says, for example: "Paid USD 0.00 of USD 30,000.00 · truck 4 needs USD 24,067.80 more".
- The loader is refused with: "This truck cannot be loaded yet: the supplier's pro-forma is not recorded", "… is not fully paid", or "… the payment is waiting for a director".
- Why: goods leave the supplier only once they are paid for.
- A director can press **Allow loading early**, with a reason.

---

## 5. Truck desk and loading

**Who:** loaders at their own loading point (Joel and Eric at KBL, Moses at UBL); Testfie at GBI Mombasa and for every queue; Kabonge for his pairs' queues. Directors view. **Where:** Logistics → **Truck desk**.

Tabs: **Board** (lanes Waiting & loading, On the road, Delayed, Arrived; views Lanes, Map, Table), **Queues**, **Costs**, **Goods transfers** (Testfie and directors).

### Queue
1. Truck desk → **Queues**, pick the loading point.
2. **Add truck to queue**: a known truck, or a new market truck. Busy trucks are marked "On a trip" or "Already queued".
3. Move trucks up or down, or remove one with a reason.

![Queue at KBL Nairobi](process-guide/img/05-queues.jpg)

Checks: a truck is in one queue at a time; a truck on a trip joins a queue only once its goods are received.

### Warehouses are loading points
Every warehouse is a loading point for the goods transfers that leave it. Queues lists the warehouses after the supplier points (for people with goods transfers).

1. Truck desk → **Queues**, pick the warehouse (for example **Rwanda – Gisenyi**).
2. **Add truck to queue**, as at a supplier point. Move trucks up or down, or remove one with a reason.
3. **To load** lists the goods transfers leaving the warehouse. **Assign from queue** picks #1 in the queue (the queued trucks are listed first, under Waiting here). The truck leaves the queue and waits for that transfer.
4. **Load** opens the load form with the assigned truck. **Recently loaded** lists the transfers loaded there.

| Queue at a warehouse | Add a truck at a warehouse |
|---|---|
| ![Queue at Gisenyi](process-guide/img/05-queues-warehouse.jpg) | ![Add truck to queue at Gisenyi](process-guide/img/05-add-truck-warehouse.jpg) |

| Assign from the queue | A warehouse loader's queue |
|---|---|
| ![Assign truck from the queue](process-guide/img/05-assign-from-queue.jpg) | ![Gisenyi loader](process-guide/img/05-loader-queue.jpg) |

**Who does what at a warehouse**

| | Who |
|---|---|
| See the queue | office roles; the warehouse's managers and loaders |
| Add, move, remove trucks | the transport manager and directors (any warehouse); the warehouse's managers and loaders (a truck arrives) |
| Assign a truck to a transfer | the transport manager, directors, the warehouse's managers |
| Load | the warehouse's managers (no loader setup needed), the loaders assigned to the warehouse, the transport manager, directors |

- A loader is assigned to a warehouse in Settings & alerts → **Users & access**: **Loading points** lists the supplier points and, under Warehouses, the warehouses. A loader there loads but does not raise transfers or see prices. A loader of another warehouse is refused.
- Cancelling a transfer, or changing its truck, puts the truck back at the front of the queue. Removing an assigned truck from the queue takes it off the transfer.
- A truck in a warehouse queue is busy like in any queue: it can't join another queue or another transfer.

![A loader with a warehouse under Loading points](process-guide/img/15-user-loader-warehouse.jpg)

### Record loading
1. **Queues → To load** lists the order trucks ready to load.
2. Press **Record loading**.
3. Pick the truck (queue order first) and the driver.
4. Enter the cases loaded per line. **Item missing? Load an alternative** offers the same supplier's goods.
5. If it loads less than the minimum, pick why (not enough stock at the supplier, order less than a full truck, truck smaller than planned, other).
6. Testfie can enter the agreed transport price here.
7. Attach the delivery note, invoice and gate pass.
8. Press **Confirm loading**.

| To load | Record loading |
|---|---|
| ![To load](process-guide/img/05-to-load.jpg) | ![Record loading](process-guide/img/05-record-loading.jpg) |

**Checks**
- Loading allowance ±10% of the order line. Outside it: "Ask the planner to change the PO".
- Maximum and minimum cases per truck (below).
- The payment rule of section 4.
- A truck on another trip, or a deactivated truck, cannot load.
- A loading that differs from the order shows "Differs from the PO, so this creates …-revNNN (no approval needed)".

### Maximum cases per truck
- Settings & alerts → **Thresholds** → Trucks: Minimum and Maximum cases per truck (default 5,000, no minimum). Directors set it.
- A truck's own limit in Master data wins.
- Checked on the purchase order, at loading, and when a shipment changes truck.

![Truck limits in Thresholds](process-guide/img/05-truck-limits.jpg)

**What changes afterwards**
- A shipment is created with status Loaded.
- Stock does not move yet: it moves when the goods are received.
- Cases not loaded are added to supplier credit.
- Notifications: "Truck loaded" to the office (with "agreed price not recorded yet" when there is none), "Part load" to the planner, "PO revised at loading" to the planner and directors.

### Goods transfers on the Truck desk
**Who:** Testfie and directors. Warehouse managers and loaders keep Logistics → **Goods transfers**. Receiving stays with the receiving warehouse manager or a director.

1. Truck desk → **Goods transfers**. Tiles: To load (and how many need a truck), On the road, Trip costs missing, Unpaid.
2. **New goods transfer** raises one from a warehouse's stock, with the new prices at the receiving warehouse.
3. **To load** is grouped by warehouse: "Waiting to load at Kigali", with how many trucks are in that warehouse's queue (the link opens it on Queues). Press **Assign truck** (the queued trucks come first), then **Load**. Testfie can enter the agreed transport price in the load form.
4. **On the road** shows where the truck is, its last check-in and the driver. **Truck** opens the truck, **Check in** opens the shipment.
5. **Trip costs**: **Enter trip costs** (or No extra costs), **Agreed price**, **Pay**. Several trucks at once: Costs → **Record payment** → Several trucks.
6. **Received** lists the transfers signed for.

**Checks**
- A truck assigned to a transfer waits to load at that warehouse (it is in the warehouse queue, assigned): it can't join a PO queue or another transfer until it is loaded or changed.
- The truck limits and "on a trip" apply as for PO trucks.
- Costs → Fees has a filter: All trips, Purchase orders, Goods transfers.
- Loaders and warehouse managers don't record payments.
- Testfie's Home shows Goods transfers to load and Transfer trip costs missing.

---

## 6. Shipment on the road

**Who:** Testfie follows and records; directors view and edit; warehouses watch arrivals. **Where:** Logistics → **Shipments**.

- Summary: On the road, Delayed, At a border, No check-in.
- Tabs: All, Loading, On the road, At a border, Delayed, No check-in, Arrived, Received.
- Views: **Split** (list and map), **List**, **Map**.
- Search by truck, shipment, PO or driver.

![Shipments, split view](process-guide/img/06-shipments-split.jpg)

![Shipments map](process-guide/img/06-shipments-map.jpg)

**The shipment page** shows the journey, each leg with its checkpoints (time in, time out and who recorded it), truck issues, and the quantities. Buttons: Check in, Edit, Map, Trip costs & landing cost, agreed transport, Receive goods, and Send on as a new shipment (after receiving).

![Shipment page](process-guide/img/06-shipment-page.jpg)

### Check-ins: four ways
| How | Who | What happens |
|---|---|---|
| Driver | Driver on My trip | Start trip, Check in at X, Leave X, Arrived (section 7) |
| By location | Driver's phone, while My trip is open | Inside a stop's circle it checks in; leaving the circle checks out |
| SMS | Driver (or office) | `ARR <stop code> <truck>` or `DEP …` to the SMS number |
| Office | Testfie | **Check in** on the list or map, or **Mark arrived X** / **Mark departed X** on the shipment |

![Office check-in](process-guide/img/06-office-check-in.jpg)

- The list shows how each check-in came in: driver, location, SMS or office.
- Checks: only the driver of that truck or the office can check in ("Not your trip"); a time in the future is refused.
- Directors view check-ins but do not record them.
- Notifications: "Truck dispatched", "Truck at border", "Truck arrived" (to the warehouse and directors).

### Problems
- Testfie: **Log truck issue** on the shipment: Checkpoint, Place, Reason (Breakdown, Clearing documents pending, Border queue, Police / weighbridge, Accident, Driver rest), New due date. Then **Log issue**, later **Mark fixed**.
- The driver reports from the phone (section 7).
- Notification "Truck issue reported" to the office and directors.

![Log truck issue](process-guide/img/06-log-issue.jpg)

### Edit and reroute
**Who:** Testfie, directors.
1. On the shipment press **Edit**.
2. Change the Truck, the Driver or the Route.
3. A route that ends at another warehouse shows the new destination ("was Rwanda – Gisenyi"), and the button reads **Reroute shipment**.

![Edit and reroute](process-guide/img/06-edit-reroute.jpg)

**Checks**
- Only routes that pass where the truck is now are offered.
- A received shipment, or a truck that has arrived, cannot change.
- The new truck must be free, not in a queue, and within the cases per truck limit. The new driver must be free.
- Only the last leg can take another route.

**What changes afterwards**
- The destination and receiving company change; checkpoints already passed stay.
- "Shipment rerouted" goes to the old warehouse, "Shipment coming to you" to the new one, and "Shipment changed" to the office and directors. The driver is told too.
- The audit log keeps before and after.

### Send on as a new shipment
After a warehouse receives, **Send on as a new shipment** sends the goods on from that warehouse (route, free truck, driver, **Create shipment**). Stock leaves the warehouse at once and arrives at the next one on receipt. The landing cost carries over (section 8).

---

## 7. Driver app on the phone

**Who:** drivers (demo: Mawazi K, phone +254702750019, PIN 1234). **Where:** the same web address as the office, on the phone. A driver sees only their own trips.

**Tabs at the bottom:** **Trip**, **My trips**, **Map**, **Profile**.

**Trip**
- Header: "Hi Mawazi", Online or Offline.
- Trip card: shipment, truck, cases, from → to, on time or late, arrival time, **Share location** (then "Location on").
- Next stop and its expected time, the map, and the list of stops with times in and out and who recorded each one.
- One big button at the bottom, in order: **Start trip** → **Check in at X** → **Leave X** → **Arrived at …**.
- **Report a problem**.

| Trip | Undo after a check-in |
|---|---|
| ![Trip](process-guide/img/07-driver-trip.jpg) | ![Undo](process-guide/img/07-driver-undo.jpg) |

**Steps for a check-in**
1. Press the big button (for example **Check in at Gilgil weighbridge**).
2. An **Undo** bar counts down 5 seconds. Undo: nothing is recorded.
3. Then: "Checked in at Gilgil weighbridge". With no signal: "Saved on the phone, sends when there is signal".

**Location**
- **Share location** lets the phone send its position while the app is open (at most every 5 minutes).
- At a stop it starts the same check-in with Undo by itself; leaving the stop records leaving.
- At a border the trip shows the time waited and the usual wait.
- A browser cannot track in the background: the screen must be open.

**Report a problem**
1. Press **Report a problem**.
2. Pick: Breakdown, Border or documents, Police or weighbridge, Accident. Add a note and a new arrival time.
3. Press **Tell the office**. The office gets "Truck issue reported".
4. The big button becomes **Fixed, moving again**.

| Report a problem | Open problem: Fixed, moving again |
|---|---|
| ![Report a problem](process-guide/img/07-driver-problem.jpg) | ![Fixed](process-guide/img/07-driver-fixed.jpg) |

**My trips:** the trip now, then every trip by month (shipment, route, truck, dates, cases, status), with filters All, This month, Done, Cancelled. A past trip shows its route, truck, cases, when it left and arrived, the time on the road, the receipt, and its stops with the times in and out and who recorded each one.

**Map:** the route, the stops passed and the next ones, the truck and you; the big button stays. With no trip on the go it shows the last trip.

| My trips | A past trip, its stops | Map |
|---|---|---|
| ![My trips](process-guide/img/07-driver-my-trips.jpg) | ![A past trip](process-guide/img/07-driver-past-trip.jpg) | ![Map](process-guide/img/07-driver-map.jpg) |

**Profile:** name and phone, trips done and this month, company and usual truck, **Notices** (what the office sent), **Settings**, **Call the office** (once the office phone is set in Settings & alerts), **Sign out**.

**Settings:** Theme (Light, Dark, Phone), location, **Waiting to send** with **Send now**, **Install the app**, the version.

| Profile | Settings |
|---|---|
| ![Profile](process-guide/img/07-driver-profile.jpg) | ![Settings](process-guide/img/07-driver-settings.jpg) |

**Install:** the browser offers "Install BTW"; Settings has **Install the app**. On an iPhone, use Safari's Share, then Add to Home Screen.

**No trip:** a driver with no active trip sees "No trip right now" on the Trip tab, with a link to My trips.

---

## 8. Trip costs and landing cost

**Who:** Testfie, directors. **Where:** Logistics → Truck desk → **Costs**, then **Record costs**. Also from the trip, the truck, or the receive dialog (**Enter trip costs**).

![Truck desk, Costs](process-guide/img/08-costs-tab.jpg)

**Steps**
1. Press **Record costs**, pick the **Truck** (and GRN number, currency).
2. **Common** costs: costs of the whole truck (border, entry cards, offloading). **Add a common cost**.
3. **Product costs**: on a truck with two products or more, each product has its own section (for example a tax on one product). **Add** under that product.
4. **Copy prices from …** copies the last truck on the same route.
5. **No extra costs** when the truck had none.
6. Press **Save costs**.

![Cost sheet with common and product costs](process-guide/img/08-cost-sheet.jpg)

**Checks:** a truck; a name and a price on each cost. Lines already paid are locked. "No extra costs" is cleared if a cost is saved later.

### The landing cost formula
Landing cost per case of a product =

**PO price + (common costs + agreed transport) ÷ all cases on the truck + that product's own costs ÷ that product's cases**

Worked example: a truck carries 1,000 cases, 600 of them product A. PO price of A is USD 10. Common costs USD 100, agreed transport USD 900, a product cost on A of USD 120.

PO 10 + (100 + 900) / 1,000 + 120 / 600 = 10 + 1.00 + 0.20 = **USD 11.20 per case**

- The cost sheet shows the formula per product: Price, Common costs, Product costs, Landing cost (directors).
- For goods sent on from a warehouse, the "PO price" is the landing cost at that warehouse.
- The split of common costs is a setting: Settings & alerts → **Landing cost** (directors and the administrator) → "Common trip costs on each product": **By cases** (default), Full on each product, By value, Equally. Each choice shows the landing cost per case it gives on an example truck, and one worked line shows the formula with the current choice. The same section holds the **Target margin** (20% by default) and the suggested price it gives.

![Landing cost setting](process-guide/img/08-landing-setting.jpg)

**What changes afterwards**
- The landing cost per case per product feeds stock value (11), the suggested selling price (12), damaged goods (13), and missing cases (14).
- Receiving is allowed once the costs are entered or "No extra costs" is marked (9).

---

## 9. Receiving

**Who:** the warehouse manager of the destination (Asie at Gisenyi and Goma, Yonas at Juba), or a director. **Where:** Shipments → the shipment → **Receive goods** (also **Receive** on the list, map and Home once the truck has arrived).

### The trip costs gate
- Until trip costs are entered, the dialog says "**Trip costs are not entered yet.** Ask the transport manager to enter them." and both receive buttons are off.
- Testfie and directors get **No extra costs** and **Enter trip costs** right in the dialog.
- Why: the landing cost must be known before the goods go into stock.

| Warehouse manager: waiting for costs | Director: can enter costs |
|---|---|
| ![Receive gate](process-guide/img/09-receive-gate.jpg) | ![Receive gate, director](process-guide/img/09-receive-gate-director.jpg) |

**Steps**
1. Press **Everything arrived OK**, or **Something is short or damaged**.
2. If something is wrong, per product: Received, Damaged, why (breakage, poor stacking, theft, leakage, border inspection, short-loaded at supplier, other), what happened, photos.
3. **Confirm and sign**: name and signature, then **Confirm receipt**.

![Short or damaged lines](process-guide/img/09-receive-lines.jpg)

**Checks:** received cannot be more than loaded; damaged not more than received; whole cases; a reason and a note on every short or damaged line.

**What changes afterwards**
- **Stock**: good cases (received − damaged) go into the warehouse at their landing cost.
- **Damaged cases** become a "Damaged goods" warehouse expense: damaged cases × landing cost. Only a director can change or remove it.
- **Short (missing) cases** are charged to the transporter: short cases × landing cost, taken off what the transporter is owed (14).
- Notifications: "Delivery discrepancy" to directors, the planner and Testfie when something is short or damaged; otherwise "Delivery acknowledged".

---

## 10. Goods transfers

**Where:** Logistics → **Goods transfers**, and for the transport manager and directors also Truck desk → **Goods transfers** (section 5). A transfer moves stock from one warehouse to another, on a truck, as a shipment.

**Who does what**

| Step | Who | Where |
|---|---|---|
| Raise, with the new prices at the receiving warehouse | directors, the transport manager (any warehouse), the manager of the sending warehouse (Asie, Yonas) | **New goods transfer** |
| Change the new prices | the same people, until it is loaded | **Save prices** on the transfer |
| Assign truck | the same people | the transfer's steps, **Assign truck** (or in the new transfer form) |
| Load | the same people, and the **loaders assigned to the sending warehouse** | **Load on a truck** on the transfer, **Load** on its To load row, or Truck desk → Queues at the warehouse |
| Check in (the truck leaves) | the transport manager, directors, the sending warehouse's people | the shipment page, **Check in** |
| Trip costs | the transport manager, directors | **Trip costs** on the transfer, its row, or its shipment |
| Receive | the manager of the receiving warehouse, directors | **Receive** (section 9) |
| Cancel | the people who raise, while it is To load | **Cancel** |

**Prices at the receiving warehouse**
- Set when the transfer is raised, one per product, in USD. The person raising it types it.
- A sending warehouse manager (for example Yonas at Juba) sets the receiving warehouse's prices this way, only through the transfer. In **Selling prices** a manager still sets only their own warehouse's prices.
- The prices apply when the goods are received, so stock not there yet is not sold at the new price. The audit log shows "Price at <warehouse> set on transfer <ref> by <name>".
- After loading, directors change a price in **Selling prices** as for any other price.

**The landing cost, for information**
- In the new transfer form, next to each price: the **landing cost at the sending warehouse** only. A price below it shows "Below the landing cost".
- On the transfer page: the landing at both warehouses, the new price and the difference, orange when the price is below the landing. The estimate until the trip costs are entered, then the actual landing.
- Who sees it: directors, the transport manager, and the managers of the sending or the receiving warehouse. The trip cost lines stay with directors and the transport manager. Loaders and drivers see no prices.

People without the Group view see the transfers of all their companies. Opening or loading one of another company switches to that company.

**The queue at the warehouse.** The sending warehouse is a loading point (section 5). Its managers see **Trucks waiting at <warehouse>** at the top of Goods transfers and add a truck that arrives. **Load** starts on the assigned truck, else #1 in the queue.

| The manager's queue | The manager loads |
|---|---|
| ![Trucks waiting at Gisenyi](process-guide/img/10-manager-queue.jpg) | ![Load from the queue](process-guide/img/10-manager-load.jpg) |

![Goods transfers](process-guide/img/10-transfers.jpg)

**Steps** (the steps card on the transfer page; the next step has its button)
1. **Raised**: From, To, Whose stock, Note, and for each product the cases (the stock held is shown) and the new price at the receiving warehouse; the truck and driver now or later. **Raise transfer**.
2. **Truck assigned**: **Assign truck**. Trucks on a trip, or over their cases limit, can't be picked.
3. **Loaded**: **Load on a truck**: the assigned truck (or another, or a market truck), the cases loaded. **Loaded, create the shipment**.
4. **On the road**: **Check in** on the shipment when the truck leaves; the driver's My trip and the map show it.
5. **Trip costs entered**: **Enter trip costs**: common costs and costs per product, or **No extra costs**. The transfer page then shows the actual landing at the receiving warehouse: starting cost + transfer costs per case.
6. **Received**: **Receive** at the receiving warehouse (needs the trip costs). No price step: the prices set when raising apply now.

![Transfer page with its steps](process-guide/img/10-transfer-steps.jpg)

| New goods transfer | Load a transfer |
|---|---|
| ![New goods transfer](process-guide/img/10-new-transfer.jpg) | ![Load](process-guide/img/10-load-transfer.jpg) |

**Checks**
- There must be a route between the two warehouses ("Add it in Master data, Routes & checkpoints").
- Only the cases in stock can be sent ("Only N cases of X in stock at Y").
- Every product needs its new price ("Enter the new price at Y for each product").
- A truck on a trip, or over its cases limit, is refused.

**What changes afterwards**
- Stock leaves the sending warehouse at loading and arrives at the receiving warehouse on receipt, with the new prices.
- Notifications: "Goods transfer raised" to the transport manager and directors, "Goods transfer loaded" to the receiving warehouse.

---

## 11. Stock and stock value

**Who:** directors (with values), warehouse managers (their own warehouses; **Stock** opens their stock card, below). **Where:** **Stock**.

- Tiles: Stock value (directors), Cases on hand, In transit, Needs attention.
- One card per warehouse; **By warehouse** or **By product**.
- Columns: on hand and cover (days of sales), in transit, level (Out of stock, Low, Overstock, OK), what to do ("Order more", "Move from …", "Arriving: follow the truck", "Stop ordering; sell or move it"), and for directors landed per case and value.

![Stock, director](process-guide/img/11-stock-director.jpg)

**Stock value** = cases on hand × average cost per case of that product at that warehouse (the running average of the stock card below).

**Warehouse stock control (stock card)**

**Who:** warehouse managers (their own warehouses; Stock opens here), directors (any warehouse). Loaders and drivers don't have it. **Where:** Stock → **Stock card** (the **Stock list** button goes back to the table).

- Pick the warehouse and the month (this month by default). Each product shows Beginning, In, Out, Ending, Average cost and Value.
- Tap a product for its card, as in the StockControl sheet: Beginning balance, every receipt, sale, transfer, damage, return and count with its price, then Ending balance. **Export** gives the sheet's columns.
- **Average cost** is a running weighted average: a receipt or transfer in at its landing price mixes into the average; sales, damage and transfers out leave at the average. A truck's landing per case is divided by the cases loaded, so damaged cases don't raise it; they leave as Damaged at that price.
- Big buttons: Receive, Record sale, Damaged, Transfer, Return, Count / adjust, Expenses, Cash.
- **Month summary:** Gross sales, Cost of goods sold (cases sold × average), Gross profit, Expenses (damaged goods first, then the warehouse expenses, with the new types Distribution cost and Miscellaneous), Net profit. Directors also see every warehouse and the total.
- **Return goods** (from a sale in Sales, or Return on the stock card): pick the cases, up to what is still on the sale. They come back into stock at the cost the sale took them out at; their value comes off the client's balance, and on a paid sale the extra money is paid back in cash.
- **Close month** (directors, after the month has ended): the ending balances are kept and the next month starts from them. Sales, receipts, counts, returns and expenses dated in a closed month are refused; record the correction in an open month.
- The stock list's side panel shows the chosen month's beginning balance.
- A product with no cases shows `-` for its average cost and value.

| Stock card (warehouse manager) | A product's card |
|---|---|
| ![Stock card](process-guide/img/11-stock-warehouse.jpg) | ![A product's card](process-guide/img/11-stock-card.jpg) |

**Count or adjust**
1. **Count / adjust stock** (or on a row).
2. Warehouse, product, and what happened: Stock count, Damaged write-off, Moved out, Extra stock found.
3. Cases and a note, then **Record**.

Checks: a note for damaged and moved out; you cannot take out more than is held; managers only for their own warehouses.

![Count or adjust](process-guide/img/11-count-adjust.jpg)

**Low stock**
- Low = under 14 days of sales; stock-out risk under 7 days; overstock over 60 days; dead stock after 30 days with no sale.
- When a sale or an adjustment takes a product into Low, one "Low stock" notice goes to the directors, the warehouse manager and the planner.

---

## 12. Selling prices and sales

### Selling prices
**Who:** directors. **Where:** not in the menu; open Reports & analytics → Business → Prices and landed cost, then **Selling prices** (address `#/selling-prices`).
1. **Set price** on a row.
2. Applies to all warehouses (company price) or one warehouse, price per case, effective from, note.
3. **Save price**. History is kept.

Tiles show missing prices and prices below the target margin.

![Selling prices](process-guide/img/12-selling-prices.jpg)

### Sales
**Who:** directors; warehouse managers for their own warehouses. **Where:** Stock & sales → **Sales**. Tabs: Sales, Clients.

![Sales](process-guide/img/12-sales.jpg)

**Steps**
1. **New sale** (in Group view, pick the company).
2. Warehouse, Client (pick or type a new one), Type (Cash or Credit).
3. Each line: product, quantity, price. Under the price: **Suggested USD x** = landing cost at this warehouse ÷ (1 − target margin).
4. Amount paid and how (Cash, Mobile money, Bank).
5. **Record sale**.

![New sale with the suggested price](process-guide/img/12-new-sale-suggested.jpg)

**Checks**
- Only the cases in stock can be sold (a director can override, logged).
- Warehouse managers sell at the price the directors set; the price box is locked. A product without a price cannot be sold: "Ask a director to set it".
- Managers sell from their own warehouses, dated within the last 7 days.
- Paid cannot be more than the sale.

**Clients and payments**
- Clients tab: **New client** with credit days (14 by default; only directors change them).
- **Record payment** on a sale that is still owed. "Overdue" means past that client's credit days.

![Clients](process-guide/img/12-clients.jpg)

**What changes afterwards:** stock goes down; a Low stock notice may go out; sales and money owed show in Reports & analytics.

---

## 13. Warehouse expenses

**Who:** warehouse managers (own warehouses), directors. **Where:** Stock & sales → **Warehouse expenses**. Tabs: Expenses, Cash.

![Warehouse expenses](process-guide/img/13-expenses.jpg)

**Steps**
1. **Record an expense**.
2. What was it for: Offloading, Storage, Salary, Rent, Utilities, Damaged goods, Other.
3. Amount and currency, **Tax %**, Warehouse, Date, Reference, Note, Receipt photo.
4. The form shows **Net, Tax and Total**.
5. **Record expense**.

![Expense with Tax %](process-guide/img/13-expense-tax.jpg)

**Checks:** amount above zero; tax 0 to 100%; not in the future, not more than a year ago; a warehouse. An unusual amount asks to confirm.

- Edit or remove: directors, or the person who recorded it.
- "Damaged goods" expenses made by a receipt (section 9) are changed only by a director.

**Cash tab:** cash at start per receiving company and warehouse; **Send to the company account** (bank, slip number and photo). The directors are told: "Cash sent to the company account".

![Cash](process-guide/img/13-cash.jpg)

---

## 14. Transport payments

**Who:** directors and Testfie (transport manager) record agreed prices, costs and payments; only directors approve. **Where:** Logistics → Truck desk → **Costs**. Lists: Fees, Trips, Other costs, By provider, By truck.

![Costs by trip](process-guide/img/14-costs-trips.jpg)

### One payment
Costs has one **Record payment** button; its dialog switches between **One truck** and **Several trucks**.
**Record payment**, then **One truck**: the trip, amount, reference, method, date. The trip's balance goes down.
**Pay** on a trip row, or **Record payment** in the trip, opens it on that trip.

### Several payments, oldest first
1. **Record payment**, then **Several trucks** (**One truck** goes back).
2. Pick the transport provider (it shows how many trucks and how much is owed).
3. Type the **Amount paid**. It is spread over the provider's trucks, oldest first: each truck is paid in full before the next one.
4. Untick a truck or change an amount if needed; **Add another provider** for more.
5. Reference, deposit or payment, paid by, date, once for all.
6. **Save N payments**. All are saved, or none.

![Several trucks](process-guide/img/14-record-payments.jpg)

**Checks:** a provider; at least one truck; a reference; not more than what is owed.

### Missing cases
- Short cases found at receiving are charged to the transporter: short × landing cost.
- It shows as a "Missing cases" line on the trip statement and lowers the balance, in single and several payments.
- It does not change the landing cost.

### Approvals
- A transport payment over USD 500 waits for a director ("Payment needs approval").
- A director opens the trip statement and presses **Approve**.

---

## 15. Master data and Settings

### Master data
**Who:** Kabonge and directors edit; others view the transport lists. **Where:** Admin → **Master data**. Tabs: Companies, Suppliers, Goods, Received by, Providers & trucks, Drivers, Warehouses, Routes & checkpoints.

![Goods](process-guide/img/15-master-goods.jpg)

**Goods in rows, with a unit of measure**
1. **Add goods**, pick the supplier once.
2. One row per item: Category, Brand, Size and unit, Units per case, Package (built for you, for example "24 × 330 ml"), Price per case, SKU (suggested).
3. **Add row** for more, then **Add N goods**. All are saved or none.

![Add goods in rows](process-guide/img/15-add-goods-rows.jpg)

**Delete or deactivate**
- **Deactivate**: stays in the history, no longer offered on new orders.
- **Delete**: removed for good. Refused when the item is used: "Used in 3 purchase orders and 2 sales. Deactivate it instead."

**Suppliers:** several emails; the first is **Main** (To on a purchase order), the others go in CC. **Make main** changes it.

![Suppliers](process-guide/img/15-master-suppliers.jpg)

**Import from Excel** (Companies, Suppliers, Goods, Received by): **Download template**, upload, check the preview, **Import**. All rows or none.

**Warehouses:** add and edit (place search on the map), and **Add route** from a warehouse.

**Routes and checkpoints:** **Add route**, **Add checkpoint**, **Edit route**, **Save timings**. Stops cannot change while trucks are on the route (timings can).

![Routes and checkpoints](process-guide/img/15-master-routes.jpg)

### Settings & alerts
**Where:** Admin → **Settings & alerts** (left menu).

| Section | Who | What |
|---|---|---|
| Profile | Everyone | Details, sign-in and security, preferences |
| Alerts | Everyone | Open exceptions and the inbox, Mark all read |
| My notifications | Everyone | In the app, email and SMS for money news |
| Approvals | Directors | Supplier payments need approval; business rules (read-only) |
| Landing cost | Directors and the administrator | Common trip costs on each product (by cases by default), target margin for suggested prices |
| Exchange rates | Directors | Monthly rates, Review and Approve |
| Bank accounts | Directors | Company bank accounts |
| Thresholds | Directors (planner views) | Cases per truck, plan vs actual, stock bands, expected days |
| Units of measure | Directors | Add unit, Disable, Delete ("12 goods use cl. Disable it instead.") |
| Office phone | Directors | The number drivers call |
| Users & access | Directors | People, roles, companies, warehouses |
| Audit log | Directors | Every change, before and after |
| Integrations | Directors | Service status, SMS check-in tester |

| Alerts | Units of measure |
|---|---|
| ![Alerts](process-guide/img/15-settings-alerts.jpg) | ![Units](process-guide/img/15-settings-units.jpg) |
| **Office phone** | **Users & access** |
| ![Office phone](process-guide/img/15-settings-office.jpg) | ![Users](process-guide/img/15-settings-users.jpg) |

---

## 16. Reports & analytics and Home

### Home per role
- **Directors**: filters (warehouse, period, supplier, route, product, currency), Profit, What is moving (orders, trucks, transport costs, stock, expenses, sales), Decisions (delayed trucks, payments to approve, fees unpaid, not signed for, low stock, sellers below target), loading order by order.
- **Planner**: Plan in force today, What is moving, Decisions, **New purchase order**.
- **Transport manager**: trucks by stage, where the trucks are, fees open, Decisions.
- **Warehouse manager**: Your warehouse (arriving, running late, to sign, damaged or short, open stock, low stock, not selling, goods transfers), arrivals, Decisions.
- **Loader**: Your loading point today (ready to load, waiting, queue, loaded today), To do, the queue.

Screenshots in section 1.

### Reports & analytics
**Where:** Analysis → **Reports & analytics**. Topic tabs, then a chip per report. Each person sees only their reports.

| Topic | Reports (directors) |
|---|---|
| Business | Business overview, Executive report, Prices and landed cost, Companies |
| Plans and orders | Plans and orders, Plan vs actual, Purchase orders |
| Trucks | Loading, Shipments, Fees & expenses |
| Warehouses | Warehouse, Deliveries, Warehouse performance |
| Sales | Sales and clients |
| Money | Supplier balances, Cash and closing |
| Records | Missing records |

- Kabonge: Plans and orders, Trucks (Loading). Testfie: Trucks. Loaders: Loading. Warehouse managers: Warehouse, Deliveries.
- Every list page also has an **Analysis** button that opens its report.

| Business overview | Supplier balances |
|---|---|
| ![Business overview](process-guide/img/16-report-business.jpg) | ![Supplier balances](process-guide/img/16-report-supplier-balances.jpg) |

---

## 17. Points to confirm with the client
These are how the app works today; each may be fine, but it is worth a yes or no.
1. Directors view loading queues and check-ins but do not record them (Testfie and the loaders do).
2. Short cases are charged to the transporter whatever the reason, also "Short-loaded at supplier".
3. Warehouse managers see the suggested price, so they can work out the landing cost from it.
4. The transport payment approval limit (USD 500) has no screen to change it.
5. Purchase order approval is off and is set in the server configuration, not on a screen.
6. Nobody holds the operations, fleet or accounts roles yet, so notices for those roles reach nobody but Testfie and the directors.
