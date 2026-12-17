# Language: rules for every word on screen

Every agent and every person follows these rules for text in the web app, the phone app, emails, PDFs and error
messages. `AGENTS.md` points here. `pnpm check:text` checks the parts a script can check.

## 1. Say less
The screen shows what the person needs to act. It does not explain the page, the feature or the rules behind it.

- **No page descriptions.** A page has its title, and nothing under it. Not "Where every truck is, the loading
  queues and what transport costs.", not "What reaches you, and how.", not "Your details, how you sign in, and your
  preferences."
- **No section hints.** A card or section has its title only. No grey line beside or under it that explains what the
  section is for ("How products are classed on Stock and the dashboards...", "Checked on every purchase order and at
  loading...").
- **No "how it works" notes.** No footnotes about who receives what or when a setting applies ("Money news goes to
  directors. Your choices apply if you are given the director role.").
- **No links that point at other pages in prose** ("See the analysis → Reports · Shipments"). Use the page's
  Analysis button or the navigation.
- **No info icons next to page titles.** Keep info icons only on numbers (stat cards) where the number needs a
  definition.
- **No internal states in names.** People and roles show their plain name: "Operations", not "Operations
  (unassigned)".

## 2. What is allowed
- Titles, labels, column headers, button text, values.
- A unit next to an input ("cases", "%", "days").
- One short line under a field only when the person would otherwise enter a wrong value (a format, a limit:
  "At least 8 characters"). Put it in the label when it fits: "New password (at least 8 characters)".
- Empty states: one short line saying what is missing ("No trucks waiting"), plus the action if there is one.
- Errors: what is wrong and how to fix it, in one sentence ("Units per case must be at least 1").
- Confirmations: what will happen, in one sentence, before something that can't be undone.
- Chart legends: a chart may have a legend next to it (the `Legend` component in `components/charts`): a swatch, line
  style or symbol and a short name for what the colour or mark means ("▼ Share lost from the stage before",
  "Behind plan: under 85% of expected"). A legend is a label, not a "how it works" note: no instructions ("Click a
  stage..."), no links to other pages ("Change in Settings & alerts").
- Warnings on a value: one short line in the warning colour when a value needs a second look ("Below the suggested
  USD 17.20").

## 3. How to write it
- Plain words a warehouse clerk or a driver understands. No technical words (latitude, longitude, API, geofence,
  status codes, ids) on screen. "Location", not "Lat, lng".
- Sentence case: "Add route", not "Add Route". Codes and names keep their case (KBL, SSD 879T).
- Short: a label is 1 to 3 words, a button is a verb and a noun ("Add supplier"), a message is one sentence.
- No em dashes (—). Use a comma, a colon or a new sentence. Ranges use "to" or an en dash in numbers (2,500–4,000).
- Empty values show `-`.
- Numbers: thousands with commas (5,300), money with currency first (USD 45.00), dates as "11 Dec 2026", times 15:07.
- No spec codes, issue ids or doc references in product text (V3-52, MD-1, docs/...).
- Same thing, same word everywhere: "Purchase order" (PO in tight spaces), "Period plan", "Truck desk", "Warehouse",
  "Supplier", "Goods", "Case".

## 4. Checking
- `pnpm check:text` (`scripts/check-ui-text.mjs`) fails on: em dashes, spec codes, `§`, `docs/` references,
  a `description` on `PageHeader` (`description=` or `{description}`), and "(unassigned)". It checks text that
  can reach the screen in the web app, the phone app and the API messages; comments, styles, tests and imports
  are skipped. Each finding prints `file:line [rule] text`.
- A new screen is reviewed against section 1 before it is merged.
