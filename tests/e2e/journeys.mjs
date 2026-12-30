// The journeys. Each takes a shared `ctx` (people + ids carried between journeys).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  OUT, BASE, WEB, API, MAILPIT, PASS, PIN, PHOTO, sleep, sql, person, webSignIn, webGo, phoneSignIn, sign,
  apiLogin, apiToken, apiGet, apiPost, apiPut, overflow, step, startJourney, must, VIEW,
} from './lib.mjs';

// The client's roster (docs/12): Daniel (director, also manages users), Kabonge (planner), Joel (KBL loader), Testfie
// (truck follow-up, records the agreed price after loading), Asie and Yonas (receivers).
export const PH = {
  director: '+254700000001', planner: '+254700000002', joel: '+254700000003', testfie: '+254700000006',
  asie: '+250700000007', yonas: '+211900000008', admin: '+254700000001', michael: '+254700000020',
  peter: '+254702750019', hassan: '+254701811686', moses: '+211911000007', said: '+255711000006',
};
const text = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
const legOf = async (token, legId) => { for (const s of await apiGet(token, '/shipments')) { const l = s.legs.find((x) => x.id === legId); if (l) return { s, l }; } return null; };

// ------------------------------------------------------------------------------------------------
// 5. Role guards
export async function roleGuards(ctx) {
  startJourney('5 · Role guards (web on a computer and on a phone)');
  const w = await person('web-driver');
  await step('driver signs in on the web → My trip (V3-69), no office screens', w, async () => {
    await w.page.fill('#login-user', PH.peter); await w.page.fill('#login-pass', PASS);
    await w.page.click('form button:has-text("Sign in")'); await sleep(2000);
    must(/My trip/.test(await text(w.page)) && !/Use the BTW field app/.test(await text(w.page)), 'no My trip screen');
    for (const hash of ['/plans', '/users', '/finance']) { await webGo(w, hash, 600); must(!(await w.page.locator('.shell aside.side').count()), `office shell shown at ${hash}`); }
  });
  const lo = await person('web-loader');
  await step('loading-point user on the web: loading allowed, users/finance blocked', lo, async () => {
    await webSignIn(lo, PH.joel);
    await webGo(lo, '/loading', 1500); await waitText(lo.page, /Truck desk.*Waiting trucks.*To load/); // the old Loading page is the Truck desk queues
    must(lo.page.url().includes('#/trucks?tab=queues') && !/Not available for your role/.test(await text(lo.page)), 'old /loading link did not open the Truck desk queues for the loader');
    for (const hash of ['/users', '/finance', '/pos/new']) {
      await webGo(lo, hash, 900);
      if (hash === '/finance') { // the old Finance link opens the Truck desk costs; a loader gets the desk without its Costs tab and no money
        const t = await text(lo.page);
        must(!(await lo.page.getByRole('tab', { name: /^Costs/ }).count()) && !/USD|KES/.test(t), 'loader sees transport costs (the Costs tab or amounts)');
        continue;
      }
      must(/no access|not available|isn.t available for your role|Only planners and directors/i.test(await text(lo.page)), `loader reached ${hash}`);
      if (hash === '/pos/new') must(!(await lo.page.locator('button:has-text("Create purchase order")').count()), 'loader can create a purchase order');
    }
  }, { allow: ['403'] });
  const f = await person('phone-director', { kind: 'phone' });
  // Office roles on a phone get the office shell with the phone bottom bar, never the driver's trip screen.
  await step('director on the web app at 390 px (PIN) gets the office shell with the phone bottom bar, no driver screen', f, async () => {
    await phoneSignIn(f, PH.director);
    const bar = f.page.locator('nav.bb');
    await bar.waitFor({ timeout: 15000 });
    const places = await bar.locator('a .lb').allInnerTexts();
    must(places.length >= 3 && await bar.getByRole('button', { name: 'More' }).count(), `bottom bar: ${places.join(', ')}`);
    must(!(await f.page.locator('.drv').count()), 'the driver trip screen is shown to a director');
    const o = await overflow(f.page); must(!o.over, `sideways scroll at 390 px: ${o.culprits.join(', ')}`);
    return places.join(' · ');
  });
  const fp = await person('phone-wrong-pin', { kind: 'phone' });
  await step('wrong PIN on the web sign-in is refused with a clear message', fp, async () => {
    await fp.page.fill('#login-user', PH.asie); await fp.page.fill('#login-pass', '9999');
    await fp.page.click('form button:has-text("Sign in")');
    await fp.page.locator('.error[role=alert]').waitFor({ timeout: 15000 });
    must(/wrong|incorrect/i.test(await text(fp.page)), 'no wrong-PIN message');
    must(!(await fp.page.locator('.drv, .shell aside.side').count()), 'signed in with a wrong PIN');
  }, { allow: ['401', 'Failed to load resource'] });
  for (const p of [w, lo, f, fp]) await p.ctx.close();
}

// ------------------------------------------------------------------------------------------------
// 4. Onboarding: admin creates a driver, sets a PIN; the driver signs in; remote sign-out kicks them.
async function createFieldUser(admin, { name, phone, role = 'Driver' }) {
  const page = admin.page;
  await webGo(admin, '/users', 1500);
  await page.click('button:has-text("New user")'); await sleep(300);
  const d = page.locator('dialog[open]');
  await d.locator('#u-name').fill(name); await d.locator('#u-phone').fill(phone);
  await d.locator('label.chip', { hasText: role }).locator('input').check();
  await d.locator('button:has-text("Create user")').click(); await sleep(1500);
  must(!(await page.locator('dialog[open] .error').count()), await page.locator('dialog[open] .error').innerText().catch(() => 'create failed'));
  await page.locator('tr.clickable', { hasText: name }).click(); await sleep(800);
  await page.locator('dialog[open] button:has-text("Set new PIN")').click(); await sleep(1200);
  const notice = await page.locator('dialog[open] .notice').innerText();
  const pin = notice.match(/:\s*(\d{4,6})\./)?.[1];
  must(pin, `no PIN shown: ${notice}`);
  await page.locator('dialog[open] button:has-text("Cancel")').click().catch(() => {}); await sleep(200);
  return pin;
}
export async function onboarding(ctx) {
  startJourney('4 · Onboarding a driver, remote sign-out');
  const admin = ctx.admin = await person('admin');
  await webSignIn(admin, PH.admin);
  await step('admin creates driver “Moses Lado” (first name shared with loader Moses)', admin, async () => {
    const pinM = await createFieldUser(admin, { name: 'Moses Lado', phone: PH.moses }); ctx.mosesPin = pinM; return `PIN ${pinM}`;
  });
  await admin.page.locator('dialog[open] button:has-text("Cancel")').click().catch(() => {});
  let pin;
  await step('admin creates driver Said Juma and sets a PIN', admin, async () => { pin = ctx.saidPin = await createFieldUser(admin, { name: 'Said Juma', phone: PH.said }); return `PIN ${pin}`; });
  const m = ctx.said = await person('said-phone', { kind: 'phone' });
  await step('Said signs in on the web app (phone) with the new PIN → My trip', m, async () => {
    await phoneSignIn(m, PH.said, pin);
    const t = await text(m.page);
    must(await m.page.locator('.drv').count() && /My trip/.test(t) && !/Phone not linked/.test(t), `not on the driver screen: ${t.slice(0, 160)}`);
  });
  await step('admin sees the phone under Devices and signs it out remotely', admin, async () => {
    await admin.page.locator('dialog[open] button:has-text("Cancel")').click().catch(() => {});
    await webGo(admin, '/users', 1200);
    await admin.page.locator('tr.clickable', { hasText: 'Said Juma' }).click(); await sleep(1200);
    const btn = admin.page.locator('dialog[open] button:has-text("Sign out remotely")');
    must(await btn.count(), 'no device listed');
    await btn.first().click(); await sleep(1000);
    must(await admin.page.locator('dialog[open]', { hasText: 'Signed out' }).count(), 'device not marked signed out');
    await admin.page.locator('dialog[open] button:has-text("Cancel")').click();
  });
  await step('Said’s phone returns to sign-in on its own (no reload)', m, async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 40000) { if (await m.page.locator('#login-user').count()) return `after ${Math.round((Date.now() - t0) / 1000)} s`; await sleep(1000); }
    throw new Error('still signed in 40 s after remote sign-out');
  }, { allow: ['401'] });
  await step('Said can sign in again with his PIN', m, async () => { await phoneSignIn(m, PH.said, pin); must(await m.page.locator('.drv').count() && !(await m.page.locator('#login-user').count()), 'sign-in failed'); });
}

// ------------------------------------------------------------------------------------------------
// 7. Brand page + favicons
export async function brand() {
  startJourney('7 · Brand page and favicons');
  const p = await person('brand');
  await step('/brand/ loads every logo image (no 404s)', p, async () => {
    await p.page.goto(`${BASE}/brand/`); await p.page.waitForLoadState('networkidle');
    const bad = await p.page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute('src')));
    const n = await p.page.evaluate(() => document.images.length);
    must(n > 20, `only ${n} images`); must(!bad.length, `broken: ${bad.slice(0, 5).join(', ')}`);
    return `${n} images`;
  });
  for (const [name, url] of [['web', WEB]]) {
    await step(`${name} app has a favicon that loads`, p, async () => {
      await p.page.goto(url); await sleep(500);
      const href = await p.page.evaluate(() => document.querySelector('link[rel~="icon"]')?.href ?? '');
      must(href, 'no <link rel=icon>');
      const r = await fetch(href); must(r.ok && /image/.test(r.headers.get('content-type') ?? ''), `favicon ${href} → ${r.status}`);
      return href.replace(BASE, '');
    });
  }
  await p.ctx.close();
}

// ------------------------------------------------------------------------------------------------
// 1 (+3). The full chain across people, with offline check-ins and an SMS check-in mid-route.
// every toast shown (a receipt after a price step shows two): one strict innerText would throw and read as ''
const toast = async (page) => (await page.locator('.toast').allInnerTexts().catch(() => [])).map((x) => x.trim()).join(' | ');
// ---- Driver on the web app (phone): My trip, one big action in footer.act, a 5 s Undo before it is sent ----
const actBtn = (page) => page.locator('footer.act button.btn-primary');
/** The driver's action now (“Start trip”, “Check in at X”, “Leave X”, “Arrived at X”), or null (none, undo running, problem open). */
async function actionLabel(page) {
  const b = actBtn(page);
  if (!(await b.count())) return null;
  const t = (await b.first().innerText({ timeout: 2000 }).catch(() => '')).trim();
  return t && !/^(Fixed|Sorted)/.test(t) ? t : null;
}
/** Waits until the action matches `re` (the trip screen refreshes on its own every 15 s). */
async function waitForAction(page, re, timeout = 40000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { const l = await actionLabel(page); if (l && re.test(l)) return l; await sleep(500); }
  throw new Error(`action never matched ${re} (last: ${await actionLabel(page)})`);
}
const AT_DEST = /Waiting for the receiver to sign/;
async function checkIn(p, re, { undoFirst = false } = {}) {
  const page = p.page;
  const label = await waitForAction(page, re);
  if (undoFirst) {
    await actBtn(page).first().click();
    await page.getByRole('button', { name: 'Undo' }).click();
    must(/Cancelled/.test(await toast(page)), 'no "Cancelled" message');
    await sleep(1500);
    must((await actionLabel(page)) === label, 'action changed after undo');
  }
  await actBtn(page).first().click();
  must(await page.getByRole('button', { name: 'Undo' }).count(), 'no undo window after the tap');
  await sleep(5600); // undo window → sent
  await until(async () => (await actionLabel(page)) !== label || AT_DEST.test(await text(page)), `still “${label}” after sending`, 15000);
  return label;
}
/** V3-67: receiving waits for the trip costs: the transport manager enters a line for every truck on its way that has none. */
async function enterTripCosts() {
  const tok = await apiLogin({ username: 'testfie', password: PASS });
  for (const t of await apiGet(tok, '/finance/trips')) {
    if (t.shipment.status === 'Acknowledged' || t.costs.some((c) => c.item || c.kind !== 'Transport')) continue;
    await fetch(`${API}/finance/trips/${t.shipment.id}/cost-sheet`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}`, 'x-entity-id': t.shipment.entityId }, body: JSON.stringify({ currency: 'USD', lines: [{ item: 'Entry cards', qty: 1, unitPrice: 20 }] }) });
  }
}
// ---- Receiver on the web app (phone): Shipments → the shipment → Receive goods (ReceiveDialog) ----
/** The warehouse checkpoints of a person (from their sign-in) */
async function myWarehouseCps(phone) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: phone, password: PASS }) });
  const { user } = await r.json();
  const refd = await apiGet(await apiToken({ username: 'daniel', password: PASS }), '/ref');
  return refd.warehouses.filter((w) => user.warehouseIds.includes(w.id)).map((w) => w.checkpointId);
}
/** Trucks that have arrived at one of `cps` and wait for the receiver: [{ shipment, leg, reg }]. */
async function arrivalsAt(cps) {
  const token = await apiToken({ username: 'daniel', password: PASS });
  const refd = await apiGet(token, '/ref');
  const out = [];
  for (const s of await apiGet(token, '/shipments')) for (const l of s.legs) if (l.status === 'Arrived' && cps.includes(l.toId)) out.push({ s, l, reg: refd.trucks.find((t) => t.id === l.truckId)?.reg });
  return out;
}
/** Receiver: open the shipment and its “Receive goods” dialog. */
async function openReceipt(p, shipmentId) {
  await enterTripCosts();
  await webGo(p, `/shipments/${shipmentId}`, 1200);
  const btn = p.page.getByRole('button', { name: 'Receive goods' });
  await btn.waitFor({ timeout: 15000 });
  await btn.click();
  const d = p.page.locator('dialog.rcv[open]'); await d.waitFor();
  return d;
}
/** Receiver: name, signature, Confirm receipt; waits for “Received: …”. V3-85 (21 Dec): the receipt has no price step
 * any more (a transfer's new prices are set when it is raised); returns the price step's text if one is shown, else ''. */
async function signReceipt(p, d, name = 'Jeanne Uwase', { prices = 'later' } = {}) {
  const page = p.page;
  await d.locator('input[autocomplete=name]').fill(name);
  await sign(page, d.locator('canvas'));
  await d.getByRole('button', { name: 'Confirm receipt' }).click();
  let priceText = '';
  await until(async () => {
    if (/Received: .* cases into stock/.test(await toast(page))) return true;
    if (await d.locator('#rcv-t', { hasText: /^Set prices at/ }).count()) {
      priceText = await d.innerText();
      await d.getByRole('button', { name: prices === 'save' ? 'Save prices' : 'Later' }).click();
      return false; // then the receipt toast
    }
    return false;
  }, async () => `toast: “${await toast(page)}” ${await d.locator('.error').innerText().catch(() => '')}`);
  return priceText;
}
/** Receiver: sign “Everything arrived OK” for every truck already waiting at their warehouses (the seed leaves some), except `keep`. */
async function clearArrivals(p, phone, keep = []) {
  const done = []; const cps = await myWarehouseCps(phone);
  for (const a of await arrivalsAt(cps)) {
    if (keep.includes(a.reg)) continue;
    const d = await openReceipt(p, a.s.id);
    await d.getByRole('button', { name: 'Everything arrived OK' }).click();
    await signReceipt(p, d);
    done.push(a.reg);
  }
  return done;
}
/** The leg of shipment `shipmentId` has arrived (waits for the driver's last tap to reach the server). */
const waitArrived = (token, legId, timeout = 30000) => until(async () => (await legOf(token, legId))?.l.status === 'Arrived', `leg ${legId} never arrived`, timeout, 1000);
/** Hand-over on the web: the warehouse dispatches the onward truck from the open shipment (“Check in” = dispatch, source office). */
async function dispatchFrom(p, shipmentId) {
  await webGo(p, `/shipments/${shipmentId}`, 1500);
  const btn = p.page.locator('button[title^="Dispatch from"]');
  await btn.waitFor({ timeout: 15000 }).catch(() => { throw new Error('no “Check in” (dispatch) button for the warehouse'); });
  await btn.click();
  await until(async () => /dispatched/.test(await toast(p.page)), async () => `toast: “${await toast(p.page)}”`);
}
async function legPasses(token, legId) { const x = await legOf(token, legId); return x?.l.passes ?? []; }
const cpPass = (passes, id) => passes.find((q) => q.checkpointId === id) ?? {};

/** Polls `fn` until it returns a truthy value (or throws `msg` after `timeout`). Replaces fixed sleeps. */
async function until(fn, msg, timeout = 15000, every = 300) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < timeout) { try { last = await fn(); if (last) return last; } catch { /* not yet */ } await sleep(every); }
  throw new Error(typeof msg === 'function' ? await msg() : msg);
}
const waitText = (page, re, timeout = 15000) => until(async () => re.test(await text(page)), async () => `page never showed ${re} (${(await text(page)).slice(0, 160)})`, timeout);
/** The open dialog that contains `has` (text or RegExp). */
const dlg = (page, has) => page.locator('dialog[open]:not(.pofm)', { hasText: has }); // .pofm = the PO form modal, which holds its own dialogs
/** The driver's sync status in the top bar of My trip. */
const SYNC_PILL = '.drv .sync';
/** The PO steps card: each step's label and state (done / now / todo), the block line under it. */
async function poSteps(page) {
  const card = page.locator('section.steps');
  await card.waitFor({ timeout: 15000 });
  const steps = await card.locator('ol > li').evaluateAll((els) => els.map((li) => ({ label: li.querySelector('strong')?.textContent?.trim(), state: ['done', 'now', 'todo'].find((c) => li.classList.contains(c)) ?? li.className })));
  const blk = card.locator('.blk'); // no wait: the block is often (rightly) absent
  const block = (await blk.count()) ? (await blk.innerText({ timeout: 2000 }).catch(() => '')).trim() : '';
  return { steps, block, state: (label) => steps.find((s) => s.label === label)?.state ?? 'missing' };
}

export async function fullChain(ctx) {
  startJourney('1 · Full chain: PO (modal) → sent → supplier confirmed → pro-forma paid → loading → trip (offline, problem, SMS, office) → receipt and costs');
  const admin = ctx.admin ?? (ctx.admin = await person('admin'));
  if (!(await admin.page.locator('.shell aside.side').count())) await webSignIn(admin, PH.admin);
  ctx.hassanPin = '1234'; // Kanyike E is a seeded driver (docs/12 §1) with the demo PIN

  // The seeded BTW top-up (po-6, issued, not loaded) would be Joel's next truck: Kabonge deletes it first (soft delete before
  // loading, docs/09 §4) so the KBL list holds this journey's order and the older PO's truck 4.
  {
    const r = await apiPost('/pos/po-6/delete', { reason: 'E2E: replaced by the journey order' }, await apiLogin({ username: 'kabonge', password: PASS }));
    must(r.status === 200 && r.body.status === 'Deleted', `could not delete the seeded top-up (${r.status})`);
  }
  const token = await apiToken({ username: 'daniel', password: PASS });
  // Master data: KBL gets a second address (Daniel, director), so the send dialog has a main address (To) and a CC.
  {
    const r = await fetch(`${API}/masterdata/suppliers/s-kbl`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${await apiLogin({ username: 'daniel', password: PASS })}` }, body: JSON.stringify({ emails: ['export@kbl.example', 'sales@kbl.example'] }) });
    must(r.ok, `could not add a second KBL address (${r.status} ${(await r.text()).slice(0, 120)})`);
  }
  const planner = await person('planner'); await webSignIn(planner, PH.planner);
  let poRef = '', poHash = '', poId = '', poTotal = 0;

  // ---- 1. Kabonge creates the order in the PO modal; approvals are off, so it is issued at once ----
  await step('Kabonge (planner) creates a PO in the modal: one truck, mixed load (1,200 + 600 cases), issued at once (approvals off)', planner, async () => {
    const page = planner.page;
    await webGo(planner, '/plans', 1000);
    must(/^#\/pos(\?|$)/.test(await page.evaluate(() => location.hash)), 'old #/plans link did not open Purchase orders');
    must((await page.locator('aside.side a:has-text("Purchase orders")').count()) === 1, 'sidebar lacks one "Purchase orders" entry');
    await page.getByRole('button', { name: 'Create purchase order' }).first().click();
    const m = page.locator('dialog.pofm[open]'); await m.waitFor();
    await m.locator('input[placeholder^="e.g. October"]').waitFor();
    must(/KBL/.test(await m.locator('aside.details select').first().evaluate((s) => s.selectedOptions[0]?.text ?? '')), 'supplier is not KBL by default for Kabonge');
    ctx.planTitle = `E2E mixed-load order ${Date.now().toString(36)}`;
    await m.locator('input[placeholder^="e.g. October"]').fill(ctx.planTitle);
    await m.getByRole('button', { name: 'Add truck' }).first().click();
    await m.locator('[aria-label="Quantity, truck 1"]').first().fill('1200');
    await m.locator('[aria-label="Add brand to truck 1"]').click();
    const qty = m.locator('[aria-label="Quantity, truck 1"]'); await until(async () => (await qty.count()) === 2, 'mixed-load line not added');
    await qty.nth(1).fill('600');
    must(!/Create draft|Save draft|Submit for approval|Ready to issue/i.test(await m.innerText()), 'draft / approval wording on the create form although approvals are off');
    must(/Cases\s*1,800/.test((await m.locator('dl.sum').innerText()).replace(/\s+/g, ' ')), `summary does not count 1,800 cases: ${(await m.locator('dl.sum').innerText()).replace(/\s+/g, ' ')}`);
    await m.locator('header').getByRole('button', { name: 'Create purchase order' }).click();
    const done = dlg(page, /Purchase order BTW-PO-\d{4}-\d{4} created/); await done.waitFor({ timeout: 15000 });
    must(/1 truck · 1,800 cases/.test(await done.innerText()), `created message: ${await done.innerText()}`);
    await done.getByRole('button', { name: 'Open the order' }).click();
    await until(async () => /^\/pos\/[^/]+$/.test(await page.evaluate(() => location.hash.slice(1))), 'not on the PO after creating');
    poHash = await page.evaluate(() => location.hash.slice(1)); poId = poHash.split('/')[2];
    await page.locator('h1 .mono').first().waitFor();
    poRef = ctx.poRef = (await page.locator('h1 .mono').first().innerText()).trim();
    must(/^BTW-PO-\d{4}-\d{4}$/.test(poRef), `unexpected PO ref ${poRef}`);
    await waitText(page, /Versions/);
    const t = await text(page);
    must(/Approved automatically/.test(t) && /Not sent/.test(t), 'PO view lacks "Approved automatically" / "Not sent"');
    const po = (await apiGet(token, `/pos/${poId}`)); poTotal = (po.plan?.lines ?? []).reduce((a, l) => a + l.qty * (l.price ?? 0), 0);
    must(po.po.status === 'Issued' && poTotal > 0, `server: status ${po.po.status}, amount ${poTotal}`);
    return `${poRef} · ${poHash} · USD ${poTotal.toLocaleString('en-US')}`;
  });

  // ---- 2. The letter: PDF, and the email to the supplier (main address To, the others CC) ----
  await step('PO letter: the server PDF downloads; "Email to supplier" (main address To, others CC) lands in Mailpit', planner, async () => {
    const page = planner.page;
    must(poHash, 'no PO issued'); await webGo(planner, poHash, 800);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Download PDF' }).first().click()]);
    const file = path.join(OUT, 'po.pdf'); await dl.saveAs(file);
    const buf = readFileSync(file); must(buf.subarray(0, 5).toString() === '%PDF-' && buf.length > 5000, `PDF bad (${buf.length} bytes)`);
    const sup = (await apiGet(token, '/ref')).suppliers.find((s) => s.code === 'KBL');
    const known = (sup?.emails?.length ? sup.emails : [sup?.email]).filter(Boolean).map((x) => x.toLowerCase());
    must(known[0] === 'export@kbl.example' && known.length === 2, `KBL addresses ${known}`);
    const since = Date.now();
    await page.getByRole('button', { name: 'Email to supplier' }).click();
    const sd = page.locator('dialog.spd[open]'); await sd.waitFor();
    must(/export@kbl\.example/i.test(await sd.innerText()), `send dialog lacks the supplier's main address: ${await sd.innerText()}`);
    must(await sd.locator('#spd-cc').count(), 'KBL has two addresses but the send dialog has no CC');
    must(/Email to 2 addresses/.test(await sd.innerText()), `send button: ${(await sd.locator('button.btn-primary').innerText())}`);
    await sd.locator('button.btn-primary').click();
    await sd.waitFor({ state: 'hidden', timeout: 30000 });
    await waitText(page, /Sent \d/); // the "Sent <date>" badge next to the reference
    // Mailpit is shared and PO numbers repeat across databases: match the supplier address + this run's plan title.
    const q = encodeURIComponent(`subject:"${ctx.planTitle}" to:export@kbl.example`);
    const hit = await until(async () => (await (await fetch(`${MAILPIT}/api/v1/search?query=${q}&limit=5`)).json()).messages?.find((m) => Date.parse(m.Created) >= since - 5000 && m.Subject.includes(poRef)),
      `no supplier email for ${poRef} in Mailpit`, 30000, 1000);
    must(hit.Attachments >= 1, 'email has no PDF attachment');
    const toAddr = hit.To.map((x) => x.Address.toLowerCase()), ccAddr = (hit.Cc ?? []).map((x) => x.Address.toLowerCase());
    must(toAddr.length === 1 && toAddr[0] === 'export@kbl.example', `To: ${toAddr}`);
    const others = known.filter((x) => x !== 'export@kbl.example');
    must(others.every((x) => ccAddr.includes(x)), `CC ${ccAddr} lacks ${others.filter((x) => !ccAddr.includes(x))}`);
    return `${buf.length} B PDF · mail “${hit.Subject}” To ${toAddr} CC ${ccAddr.join(', ') || '-'}`;
  });

  // ---- 3. The supplier confirms ----
  await step('Kabonge records "Supplier confirmed" on the steps card', planner, async () => {
    const page = planner.page;
    let s = await poSteps(page);
    must(s.state('Sent') === 'done', `Sent step is ${s.state('Sent')} after emailing`);
    await page.locator('section.steps').getByRole('button', { name: 'Supplier confirmed' }).click();
    const cd = dlg(page, 'Day the supplier confirmed'); await cd.waitFor();
    await cd.locator('textarea').fill('Stock and prices as ordered');
    await cd.getByRole('button', { name: 'Save' }).click();
    await cd.waitFor({ state: 'hidden' });
    await waitText(page, /Supplier confirmed on .* \(recorded by Kabonge\)/);
    s = await poSteps(page);
    must(s.state('Supplier confirmed') === 'done' && s.state('Pro-forma') === 'now', `steps: ${JSON.stringify(s.steps)}`);
    must(/pro-forma is not recorded/.test(s.block), `block: “${s.block}”`);
  });

  // ---- 4. Pro-forma, then "Record payment" next to "not fully paid" for the full amount ----
  await step('pro-forma recorded, then "Record payment" next to "not fully paid" for the full amount: Paid, the block goes', planner, async () => {
    const page = planner.page;
    await page.locator('section.supplier-money').getByRole('button', { name: 'Add pro-forma' }).click();
    const pf = dlg(page, "Add the supplier's pro-forma"); await pf.waitFor();
    await pf.getByLabel(/^Amount/).fill(String(poTotal));
    await pf.getByLabel('Reference').fill('KBL-PF-E2E');
    await pf.getByRole('button', { name: 'Add pro-forma' }).click();
    await pf.waitFor({ state: 'hidden' });
    await until(async () => /not fully paid/.test((await poSteps(page)).block), async () => `block after the pro-forma: “${(await poSteps(page)).block}”`);
    let s = await poSteps(page);
    must(s.state('Pro-forma') === 'done' && s.state('Paid') === 'now', `steps: ${JSON.stringify(s.steps)}`);
    const pay = page.locator('section.steps .blk').getByRole('button', { name: 'Record payment' });
    must(await pay.count(), 'no "Record payment" next to "not fully paid"');
    await pay.click();
    const pd = dlg(page, 'Record a payment'); await pd.waitFor();
    await pd.getByLabel(/^Paid now/).fill(String(poTotal));
    await pd.getByLabel(/^Use supplier credit/).fill('0');
    await pd.getByLabel('Reference').fill('TT-E2E-1');
    await pd.getByRole('button', { name: 'Record payment' }).click();
    await pd.waitFor({ state: 'hidden' });
    await until(async () => (await poSteps(page)).state('Paid') === 'done', async () => `Paid step still ${(await poSteps(page)).state('Paid')} after paying the full amount`);
    s = await poSteps(page);
    must(!s.block, `block still shown after paying: “${s.block}”`);
    must(s.state('Loading') === 'now', `steps: ${JSON.stringify(s.steps)}`);
    const money = (await page.locator('section.supplier-money dl.facts').innerText()).replace(/\s+/g, ' ');
    const usd = `USD ${poTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    must(money.includes(`Pro-forma ${usd}`) && money.includes(`Paid ${usd}`) && money.includes('Still open USD 0.00'), `money card: ${money}`);
    return money.slice(0, 120);
  });

  // ---- 5. An office update: another order saved as rev001 with a reason, then deleted before loading ----
  await step('Kabonge updates a second PO (saved as rev001 with a reason, both versions kept) and deletes it before loading', planner, async () => {
    const page = planner.page;
    await webGo(planner, '/pos/new', 800);
    const m = page.locator('dialog.pofm[open]'); await m.locator('input[placeholder^="e.g. October"]').waitFor();
    await m.locator('input[placeholder^="e.g. October"]').fill(`E2E update ${Date.now().toString(36)}`);
    await m.getByRole('button', { name: 'Add truck' }).first().click();
    await m.locator('[aria-label="Quantity, truck 1"]').first().fill('1000');
    await m.locator('header').getByRole('button', { name: 'Create purchase order' }).click();
    const done = dlg(page, /Purchase order BTW-PO-\d{4}-\d{4} created/); await done.waitFor();
    await done.getByRole('button', { name: 'Open the order' }).click();
    await until(async () => /^\/pos\/[^/]+$/.test(await page.evaluate(() => location.hash.slice(1))), 'not on the second PO');
    const id = (await page.evaluate(() => location.hash.slice(1))).split('/')[2];
    await page.locator('h1 .mono').first().waitFor();
    const ref = (await page.locator('h1 .mono').first().innerText()).trim();
    await page.getByRole('button', { name: 'Edit trucks and goods' }).click();
    const e = page.locator('dialog.pofm[open]'); await e.locator('[aria-label="Quantity, truck 1"]').first().waitFor();
    must(/saves as rev001/.test(await e.innerText()), 'the form does not say it saves as rev001');
    await e.locator('[aria-label="Quantity, truck 1"]').first().fill('900');
    await e.getByRole('button', { name: 'Save update' }).click();
    const rd = dlg(page, 'Reason for the update'); await rd.waitFor();
    must(await rd.getByRole('button', { name: 'Save as rev001' }).isDisabled(), 'saving without a reason is possible');
    await rd.locator('textarea').fill('E2E: supplier short');
    await rd.getByRole('button', { name: 'Save as rev001' }).click();
    const ok = dlg(page, `Saved as ${ref}-rev001`); await ok.waitFor();
    await ok.getByRole('button', { name: 'Open the order' }).click();
    await until(async () => (await page.locator('h1 .mono').first().innerText()).trim() === `${ref}-rev001`, 'not on rev001 after the update');
    await waitText(page, /E2E: supplier short/);
    const v = await text(page);
    must(/1 revision/.test(v) && /1,000/.test(v) && /900/.test(v), 'Versions panel lacks the revision with original and revised quantities');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    const dd = dlg(page, 'Delete purchase order'); await dd.waitFor();
    await dd.locator('textarea, input').first().fill('E2E: raised by mistake');
    await dd.getByRole('button', { name: 'Delete purchase order' }).click();
    await waitText(page, /raised by mistake/);
    must(/Deleted/.test(await text(page)), 'PO not shown as deleted');
    await webGo(planner, '/pos?stage=all', 800);
    const table = page.locator('table').first(); await table.locator('tbody tr').first().waitFor();
    must(!(await table.innerText()).includes(ref), 'deleted PO still in the All list'); // (the "deleted" toast names it too, so read the table only)
    await page.getByRole('tab', { name: /^Deleted/ }).click();
    await until(async () => (await page.locator('table').first().innerText()).includes(ref), `${ref} not under the Deleted tab`);
    return `${ref} → ${ref}-rev001 → deleted (${id})`;
  });

  // ---- 6. Phones (web app at 390 px): Hassan signs in first (no trip yet), Joel loads on the Truck desk, Hassan's phone picks it up ----
  const hassan = ctx.hassan = await person('hassan-phone', { kind: 'phone' });
  await step('Hassan (driver) signs in on the web app (phone, PIN) → My trip, no trip yet', hassan, async () => { await phoneSignIn(hassan, PH.hassan, ctx.hassanPin); must(/all clear/i.test(await text(hassan.page)), `expected the empty state: ${(await text(hassan.page)).slice(0, 160)}`); });
  const joel = await person('joel-phone', { kind: 'phone' });
  await step('Joel (KBL loader) on the Truck desk queues (phone): SSD 879T (Kanyike E) heads the queue, the paid PO truck 1 is to load', joel, async () => {
    const page = joel.page;
    await phoneSignIn(joel, PH.joel);
    await webGo(joel, '/trucks?tab=queues', 1500);
    await waitText(page, /Waiting trucks/);
    const first = page.locator('table tbody tr').first();
    await until(async () => /SSD 879T/.test(await first.innerText()), async () => `first in the queue: ${(await first.innerText().catch(() => '')).replace(/\s+/g, ' ')}`);
    must(/Kanyike E/.test(await first.innerText()), `SSD 879T not with Kanyike E: ${(await first.innerText()).replace(/\s+/g, ' ')}`);
    await page.getByRole('tab', { name: /^To load/ }).click();
    const row = page.locator('tbody tr', { hasText: poRef });
    await until(() => row.count(), `${poRef} not in the trucks to load`);
    const rt = (await row.first().innerText()).replace(/\s+/g, ' ');
    must(await row.first().getByRole('button', { name: 'Record loading' }).count(), `the paid order cannot be loaded yet: ${rt}`);
    return rt.slice(0, 120);
  });
  await step('Joel records the loading with a document photo (no price, docs/12 A-04)', joel, async () => {
    const page = joel.page;
    await page.locator('tbody tr', { hasText: poRef }).first().getByRole('button', { name: 'Record loading' }).click();
    const d = page.locator('dialog[open]', { hasText: 'Record loading' }); await d.waitFor();
    const sel = d.locator('select');
    const truck = await sel.nth(0).evaluate((s) => s.selectedOptions[0]?.text ?? '');
    const drv = await sel.nth(1).evaluate((s) => s.selectedOptions[0]?.text ?? '');
    must(/SSD 879T/.test(truck), `truck is ${truck}, not SSD 879T`);
    must(/Kanyike E/.test(drv), `driver is ${drv}, not Hassan (Kanyike E)`);
    const vals = await d.locator('input[aria-label^="Loaded cases of"]').evaluateAll((els) => els.map((e) => +e.value));
    must(vals.join() === '1200,600', `prefilled ${vals}`);
    await d.locator('input[type=file]').first().setInputFiles(PHOTO);
    await until(async () => /damage-photo\.jpg/.test(await d.innerText()), 'document photo not attached');
    must(!/transport price/i.test(await d.innerText()), 'the loader sees a price');
    await d.getByRole('button', { name: 'Confirm loading' }).click();
    await until(async () => /Loading confirmed/.test(await toast(page)), async () => `toast: “${await toast(page)}” ${await d.locator('[role=alert]').innerText().catch(() => '')}`);
    return await toast(page);
  });
  await step('Hassan’s phone shows the trip without a reload', hassan, async () => { await waitForAction(hassan.page, /Start trip/, 30000); });

  const trip = await (async () => { for (const s of await apiGet(token, '/shipments')) for (const l of s.legs) if (l.driverId === 'd3' && l.status !== 'Acknowledged' && s.poId === poId) return { s, l }; return null; })();
  ctx.chain = { shipmentId: trip?.s.id, legId: trip?.l.id };
  const H = hassan;
  // ---- 7. The trip ----
  await step('Hassan starts the trip and checks in at Gilgil, using Undo once', H, async () => {
    must(ctx.chain.legId, `no shipment for ${poRef} with Hassan`);
    await checkIn(H, /Start trip/);
    await checkIn(H, /Check in at Gilgil/, { undoFirst: true });
    await checkIn(H, /Leave Gilgil/);
    const gil = cpPass(await legPasses(token, ctx.chain.legId), 'cp-gilgil');
    must(gil.arrivedAt && gil.departedAt && gil.source === 'driver', `Gilgil pass ${JSON.stringify(gil)}`);
  });
  await step('Eldoret in and out', H, async () => { await checkIn(H, /Check in at Eldoret/); await checkIn(H, /Leave Eldoret/); });

  await step('offline: two check-ins at Webuye are kept on the phone', H, async () => {
    await H.ctx.setOffline(true); await sleep(300);
    for (const re of [/Check in at Webuye/, /Leave Webuye/]) {
      await waitForAction(H.page, re); await actBtn(H.page).first().click(); await sleep(5600); // the undo window
    }
    await waitForAction(H.page, /Check in at Malaba/, 10000);
    const pill = await H.page.locator(SYNC_PILL).innerText();
    must(/Offline · 2 saved|Waiting to send 2/.test(pill), `pill says “${pill}”`);
    const web = cpPass(await legPasses(token, ctx.chain.legId), 'cp-webuye');
    must(!web.arrivedAt, 'server already has Webuye while the phone is offline');
  }, { allow: ['ERR_INTERNET_DISCONNECTED', 'Failed to fetch', 'net::'] });
  await step('back online: both check-ins sync in one batch, source “driver”', H, async () => {
    const before = Number(sql(`select count(*) from audit_log where path = '/v1/sync/batch' and user_id = (select id from users where phone = '${PH.hassan}')`));
    await H.ctx.setOffline(false); await H.page.evaluate(() => dispatchEvent(new Event('online')));
    await until(async () => /Online/.test(await H.page.locator(SYNC_PILL).innerText()), async () => `still not synced: “${await H.page.locator(SYNC_PILL).innerText()}”`, 20000, 500);
    const web = cpPass(await legPasses(token, ctx.chain.legId), 'cp-webuye');
    must(web.arrivedAt && web.departedAt && web.source === 'driver', `Webuye pass ${JSON.stringify(web)}`);
    const after = Number(sql(`select count(*) from audit_log where path = '/v1/sync/batch' and user_id = (select id from users where phone = '${PH.hassan}')`));
    must(after - before === 1, `${after - before} sync batches after reconnect (expected 1)`);
  });
  await step('Malaba border: arrive, border-wait note, report a problem, then “Fixed, moving again”', H, async () => {
    const page = H.page;
    await checkIn(H, /Check in at Malaba/);
    must(/At the border/.test(await text(page)), 'no border-wait note');
    await page.getByRole('button', { name: /Report a problem/ }).first().click();
    await page.locator('button.reason', { hasText: 'Border or documents' }).click();
    await page.fill('input[placeholder="e.g. waiting for a mechanic"]', 'T1 not stamped');
    await page.getByRole('button', { name: 'Tell the office' }).click();
    const fixed = page.locator('button', { hasText: /^Fixed/ });
    await fixed.first().waitFor({ timeout: 15000 }).catch(() => {});
    must(await fixed.count(), `no “Fixed” button: ${(await text(page)).slice(0, 200)}`);
    const x = await legOf(token, ctx.chain.legId); must(x.l.issues.some((i) => /Border/.test(i.reason) && !i.fixedAt), 'issue not on the server');
    await fixed.first().click();
    await until(async () => !!(await actionLabel(page)), 'action not back after the fix');
    await until(async () => (await legOf(token, ctx.chain.legId)).l.issues.every((i) => i.fixedAt), 'issue not fixed on the server');
    await checkIn(H, /Leave Malaba/);
    return `fixed button: “${(await fixed.first().innerText().catch(() => '')) || 'gone'}”`;
  });
  await step('SMS “ARR KAMPALA KDB456B” from Hassan’s phone number updates his app without reload', H, async () => {
    await waitForAction(H.page, /Check in at Kampala/);
    const r = await apiPost('/dev/sms/inbound', { from: PH.hassan, text: 'arr kampala kdb 456b' });
    must(r.status === 200, `SMS endpoint ${r.status} ${JSON.stringify(r.body)}`);
    const l = await waitForAction(H.page, /Leave Kampala/, 30000);
    const k = cpPass(await legPasses(token, ctx.chain.legId), 'cp-kampala'); must(k.source === 'sms', `Kampala source ${k.source}`);
    return `${l} · reply: ${JSON.stringify(r.body).slice(0, 120)}`;
  });
  await step('Kampala out, Mbarara in and out (driver taps)', H, async () => {
    for (const re of [/Leave Kampala/, /Check in at Mbarara/, /Leave Mbarara/]) await checkIn(H, re);
  });
  const testfie = ctx.testfie = await person('testfie'); await webSignIn(testfie, PH.testfie);
  await step('Testfie (truck follow-up) marks the arrival at the next stop from the office; Hassan’s phone moves on by itself', [testfie, H], async () => {
    const page = testfie.page;
    await webGo(testfie, `/shipments/${ctx.chain.shipmentId}`, 800);
    const mark = page.getByRole('button', { name: /^Mark arrived/ });
    await mark.first().waitFor();
    const label = (await mark.first().innerText()).trim();
    await mark.first().click();
    await until(async () => /source: office/.test(await toast(page)), async () => `toast: “${await toast(page)}”`);
    const passes = await legPasses(token, ctx.chain.legId);
    const off = passes.find((q) => q.source === 'office' && q.arrivedAt);
    must(off, `no office pass on the server: ${JSON.stringify(passes.map((q) => [q.checkpointId, q.source]))}`);
    await waitForAction(H.page, /^Leave /, 30000);
    return `${label} → phone: ${await actionLabel(H.page)}`;
  });
  await step('rest of the route to Asie warehouse Gisenyi', H, async () => { await driveTo(H, /Gisenyi/); });

  // ---- 8. Web: the shipment and its tracking timeline ----
  const director = ctx.director = await person('director'); await webSignIn(director, PH.director);
  await step('web Shipments: the shipment is listed; its timeline shows driver tap, SMS and office sources', director, async () => {
    const page = director.page;
    await webGo(director, '/tracking', 2500); // old link → Shipments map view
    must(page.url().includes('#/shipments?view=map') && await page.locator('.leaflet-container').count(), 'old /tracking link did not open the Shipments map view');
    await webGo(director, '/shipments?show=all', 1500);
    const sh = (await apiGet(token, '/shipments')).find((s) => s.id === ctx.chain.shipmentId);
    await waitText(page, new RegExp(sh.ref));
    await webGo(director, `/shipments/${ctx.chain.shipmentId}`, 1000); // last, so the step's screenshot shows the timeline
    await waitText(page, /driver tap/);
    const t = await text(page);
    must(/driver tap/.test(t) && / SMS/.test(t) && /· office/.test(t), `timeline sources: driver ${/driver tap/.test(t)} · SMS ${/ SMS/.test(t)} · office ${/· office/.test(t)}`);
    must(t.includes(poRef), `shipment page does not name ${poRef}`);
    return sh.ref;
  });

  // ---- 9. Receipt, agreed price, stock and costs ----
  const kglTotals = async () => (await apiGet(token, '/stock')).filter((r) => r.warehouseId === 'w-kgl' && r.entityId === 'e-btw').reduce((a, r) => ({ received: a.received + r.received, damaged: a.damaged + r.damaged }), { received: 0, damaged: 0 });
  let stockBefore = null, cleared = [];
  const asie = ctx.asie = await person('asie-phone', { kind: 'phone' });
  await step('Asie (receiver, phone) receives on the shipment with damage, photo and signature', asie, async () => {
    const page = asie.page;
    await phoneSignIn(asie, PH.asie);
    cleared = await clearArrivals(asie, PH.asie, ['SSD 879T']); // trucks of the seed that wait at Gisenyi are signed for first
    stockBefore = await kglTotals(); // after those, so the delta is this truck only
    await waitArrived(token, ctx.chain.legId);
    await webGo(asie, '/shipments', 1500); // Shipments → the shipment
    const d = await openReceipt(asie, ctx.chain.shipmentId);
    must(/Arrived at .*waiting for the receiver/.test(await text(page)), 'the shipment does not say the truck is waiting for the receiver');
    await d.getByRole('button', { name: 'Something is short or damaged' }).click();
    const dmg = d.locator('label.field:has-text("Damaged") input').first(); await dmg.fill('6'); await dmg.press('Tab');
    await d.locator('label.field:has-text("Why?") select').first().selectOption('Breakage in transit'); // docs/14 ack reasons
    await d.locator('input[placeholder="e.g. 6 crates crushed"]').first().fill('6 crates crushed');
    await d.locator('input[type=file]').setInputFiles(PHOTO);
    await until(async () => /damage-photo\.jpg/.test(await d.innerText()), async () => `photo not uploaded ${await d.locator('.error').innerText().catch(() => '')}`);
    await d.getByRole('button', { name: 'Next' }).click();
    await until(async () => /6 damaged · 0 short/.test(await d.innerText()), 'summary does not say 6 damaged · 0 short');
    await signReceipt(asie, d);
    return cleared.length ? `signed first for ${cleared.join(', ')}` : '';
  });
  await step('Testfie records the agreed transport price (USD 1,650) on the trip', testfie, async () => {
    const page = testfie.page;
    await webGo(testfie, `/shipments/${ctx.chain.shipmentId}`, 800);
    await waitText(page, /Agreed price: not recorded yet/);
    await page.getByRole('button', { name: 'Record agreed price' }).click();
    const d = dlg(page, 'Agreed transport price'); await d.waitFor();
    await d.locator('select[aria-label="Currency"]').selectOption('USD');
    await d.locator('input[aria-label="Agreed price"]').fill('1650');
    await d.getByRole('button', { name: 'Record price' }).click();
    await d.waitFor({ state: 'hidden' }).catch(async () => { throw new Error(await d.locator('.error').innerText().catch(() => 'dialog still open')); });
    await waitText(page, /Agreed transport USD 1,650/);
    const t = (await apiGet(token, '/finance/trips')).find((x) => x.shipment?.id === ctx.chain.shipmentId);
    must(t && t.agreedRecorded !== false && Math.round(t.transport) === 1650, `finance trip transport ${t?.transport} recorded ${t?.agreedRecorded}`);
  });
  await step('web: discrepancy alert, stock up by 1,800 (6 damaged), trip cost on the Truck desk, analytics render', director, async () => {
    const page = director.page;
    const shRef = (await apiGet(token, '/shipments')).find((s) => s.id === ctx.chain.shipmentId)?.ref;
    await webGo(director, '/notifications', 1200); // old link → Settings & alerts · Alerts
    await waitText(page, new RegExp(`6 cases short or damaged · ${shRef}`));
    must(stockBefore, 'no stock baseline (the receipt step failed)');
    const after = await kglTotals();
    must(after.received - stockBefore.received === 1800 && after.damaged - stockBefore.damaged === 6, `stock delta received ${after.received - stockBefore.received} damaged ${after.damaged - stockBefore.damaged}`);
    await webGo(director, '/inventory', 1500); // old link → Stock
    must(page.url().includes('#/stock') && await page.locator('.strip[role=group]').count(), 'old /inventory link did not open Stock with its summary strip');
    await webGo(director, `/shipments/${ctx.chain.shipmentId}`, 800); await waitText(page, /Agreed transport USD 1,650/);
    await webGo(director, '/finance', 2000); // old link → Truck desk, Costs, by trip
    must(page.url().includes('#/trucks?tab=costs') && page.url().includes('by=trips'), `old /finance link landed on ${page.url()}`);
    must(!(await page.locator('.err[role=alert]').count()), 'Truck desk costs error state');
    const sh = (await apiGet(token, '/shipments')).find((s) => s.id === ctx.chain.shipmentId);
    await page.getByPlaceholder(/^Shipment, truck, provider/).fill(sh.ref); // the trip list is paged: find this trip
    const row = page.locator('tbody tr', { hasText: sh.ref });
    await until(() => row.count(), `trip ${sh.ref} not on the Truck desk costs`);
    must(/1,650\.00/.test(await row.first().innerText()), `trip row: ${(await row.first().innerText()).replace(/\s+/g, ' ')}`);
    await webGo(director, '/analytics', 2500); must(!(await page.locator('.err[role=alert]').count()), 'analytics error state');
    must(page.url().includes('#/dashboards/warehouse'), `old /analytics link landed on ${page.url()}`);
    await waitText(page, /Fast and slow products/); // (was "Sales velocity")
    must(sh.status === 'Acknowledged', `shipment ${sh.status}`);
    const po = await apiGet(token, `/pos/${poId}/steps`).catch(() => null);
    return po ? `PO steps: ${po.steps?.map((s) => `${s.label}:${s.state}`).join(', ')}` : '';
  });
  await joel.ctx.close(); await planner.ctx.close();
}

// ------------------------------------------------------------------------------------------------
// 2. Transfer leg: Nairobi → (Gisenyi, unload & reload) → Goma, two drivers, two receipts.
/** Taps the driver's action until My trip says “At <place>. Waiting for the receiver to sign.” */
async function driveTo(p, placeRe, max = 30, deadlineMs = 8 * 60_000) {
  const t0 = Date.now();
  const there = new RegExp(`At [^.]*${placeRe.source}[^.]*\\. Waiting for the receiver to sign`);
  for (let i = 0; i < max; i++) {
    if (there.test(await text(p.page)) && !(await actionLabel(p.page))) return;
    if (Date.now() - t0 > deadlineMs) throw new Error(`not at destination after ${Math.round((Date.now() - t0) / 1000)} s`);
    const l = await waitForAction(p.page, /.+/);
    console.log(`      ${p.name}: ${l}`);
    await checkIn(p, new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  throw new Error('destination not reached');
}
export async function transferLeg(ctx) {
  startJourney('2 · Transfer leg: Nairobi → Gisenyi (unload, reload) → Goma, two drivers');
  const admin = ctx.admin ?? (ctx.admin = await person('admin'));
  if (!(await admin.page.locator('.shell aside.side').count())) await webSignIn(admin, PH.admin);
  if (!ctx.hassanPin) ctx.hassanPin = '1234'; // seeded driver
  if (!ctx.saidPin) ctx.saidPin = await createFieldUser(admin, { name: 'Said Juma', phone: PH.said });
  await admin.page.locator('dialog[open] button:has-text("Cancel")').click().catch(() => {});
  const token = await apiToken({ username: 'daniel', password: PASS });
  const director = ctx.director ?? (ctx.director = await person('director'));
  if (!(await director.page.locator('.shell aside.side').count())) await webSignIn(director, PH.director);

  const testfie = ctx.testfie ?? (ctx.testfie = await person('testfie'));
  if (!(await testfie.page.locator('.shell aside.side').count())) await webSignIn(testfie, PH.testfie);
  const joel = await person('joel-phone-2', { kind: 'phone' });
  await step('Joel records the loading of PO truck 4 (Nairobi → Goma) for Hassan on the Truck desk (phone)', joel, async () => {
    const page = joel.page; await phoneSignIn(joel, PH.joel);
    await webGo(joel, '/trucks?tab=queues&list=load', 1500);
    await waitText(page, /To load/);
    const row = page.locator('tbody tr').filter({ has: page.locator('td:nth-child(2) strong', { hasText: /^4$/ }) }).filter({ has: page.getByRole('button', { name: 'Record loading' }) });
    await until(() => row.count(), async () => `no truck 4 to load: ${(await page.locator('tbody').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
    await row.first().getByRole('button', { name: 'Record loading' }).click();
    const d = page.locator('dialog[open]', { hasText: 'Record loading' }); await d.waitFor();
    must(/Truck No\. 4/.test(await d.innerText()), 'the dialog is not for truck 4');
    await d.locator('select').nth(1).selectOption({ label: 'Kanyike E' });
    await d.getByRole('button', { name: 'Confirm loading' }).click();
    await until(async () => /Loading confirmed/.test(await toast(page)), async () => `toast: “${await toast(page)}” ${await d.locator('[role=alert]').innerText().catch(() => '')}`);
    return await toast(page);
  });
  const sh = await (async () => { for (const x of await apiGet(token, '/shipments')) if (x.legs.some((l) => l.driverId === 'd3' && l.status !== 'Acknowledged')) return x; return null; })();
  must(sh, 'no shipment for Hassan');
  const refb = await apiGet(token, '/ref');
  const reg1 = refb.trucks.find((t) => t.id === sh.legs[0].truckId)?.reg;
  ctx.transfer = { shipmentId: sh.id, reg1 };
  await step('Testfie plans the transfer: “Unload & transfer at Gisenyi warehouse” (directors only view dispatch)', [testfie, director], async () => {
    await webGo(director, `/shipments/${sh.id}`, 1800);
    must(!(await director.page.locator('button:has-text("Unload & transfer at")').count()), 'director offered a dispatch action');
    await webGo(testfie, `/shipments/${sh.id}`, 1800);
    await testfie.page.locator("button", { hasText: /^Unload & transfer at .*Gisenyi/ }).first().click(); await sleep(1500);
    const x = (await apiGet(token, '/shipments')).find((y) => y.id === sh.id); must(x.legs[0].toId === 'cp-gisenyi-wh', `leg 1 ends at ${x.legs[0].toId}`);
  });
  const hassan = ctx.hassan ?? (ctx.hassan = await person('hassan-phone', { kind: 'phone' }));
  if (await hassan.page.locator('#login-user').count()) await phoneSignIn(hassan, PH.hassan, ctx.hassanPin);
  await step('Hassan drives leg 1 to Gisenyi (stops there, not Goma)', hassan, async () => {
    await waitForAction(hassan.page, /Start trip/, 30000);
    await driveTo(hassan, /Gisenyi/);
  });
  const asie = ctx.asie ?? (ctx.asie = await person('asie-phone', { kind: 'phone' }));
  if (await asie.page.locator('#login-user').count()) await phoneSignIn(asie, PH.asie);
  // Chain model: Gisenyi receives into stock; the onward move is a new shipment (“Send on”) with its own truck and driver.
  await step('Asie receives at Gisenyi into stock (“sent on later as a new shipment”)', asie, async () => {
    await waitArrived(token, sh.legs[0].id);
    await clearArrivals(asie, PH.asie, [reg1]);
    const d = await openReceipt(asie, sh.id);
    must(new RegExp(`Receive ${reg1}`).test(await d.innerText()), `the dialog is not for ${reg1}`);
    await d.getByRole('button', { name: 'Everything arrived OK' }).click();
    must(/Goes into stock here, sent on later/.test(await d.innerText()), 'not marked as an intermediate warehouse');
    await signReceipt(asie, d);
  });
  let onward, onwardReg = '';
  // Trucks on a trip in any company (the server refuses them): the send-on dialog should not offer them either.
  const busyAll = async () => { const tf = await apiLogin({ username: 'testfie', password: PASS }); return (await apiGet(tf, '/trucks/busy')).filter((b) => b.why === 'trip').map((b) => refb.trucks.find((t) => t.id === b.truckId)?.reg).filter(Boolean); };
  await step('send-on dialog: no truck that is on a trip (in any company) is offered', testfie, async () => {
    const page = testfie.page;
    await webGo(testfie, `/shipments/${sh.id}`, 1800);
    await page.click('button:has-text("Send on as a new shipment")'); await sleep(800);
    const d = page.locator('dialog[open]');
    const opts = await d.locator('label:has-text("Truck") select option').evaluateAll((os) => os.map((o) => ({ disabled: o.disabled, text: o.textContent })));
    const busy = await busyAll();
    const offered = opts.filter((o) => !o.disabled && busy.some((reg) => o.text.startsWith(`${reg} `)));
    await d.getByRole('button', { name: 'Cancel' }).click();
    must(!offered.length, `offered although on a trip: ${offered.map((o) => o.text).join(', ')}`);
  });
  await step('Testfie sends it on Gisenyi → Goma as a new shipment (trucks over the cases limit not offered), Said driving RAD 310E (or a free truck)', testfie, async () => {
    const page = testfie.page;
    await webGo(testfie, `/shipments/${sh.id}`, 1800);
    await page.click('button:has-text("Send on as a new shipment")'); await sleep(800);
    const d = page.locator('dialog[open]');
    const truckSel = d.locator('label:has-text("Truck") select');
    // V3-72: a truck is judged by its cases limit (Settings or its own), not its capacity: every truck over the limit is disabled
    const opts = await truckSel.locator('option').evaluateAll((os) => os.map((o) => ({ disabled: o.disabled, text: o.textContent })));
    const over = opts.filter((o) => /over the [\d,]+-case limit/.test(o.text));
    must(over.every((o) => o.disabled), `a truck over the cases limit is offered: ${over.filter((o) => !o.disabled).map((o) => o.text).join(', ')}`);
    const busy = await busyAll();
    const free = opts.filter((o) => !o.disabled && !busy.some((reg) => o.text.startsWith(`${reg} `))).map((o) => o.text.split(' · ')[0]);
    onwardReg = free.includes('RAD 310E') ? 'RAD 310E' : free[0];
    must(onwardReg, 'no free truck to send it on');
    await truckSel.selectOption(await truckSel.locator('option', { hasText: onwardReg }).first().getAttribute('value'));
    await d.locator('label:has-text("Driver") select').selectOption({ label: 'Said Juma' });
    const route = d.locator('label:has-text("Route") select');
    const goma = await route.locator('option', { hasText: /Goma/ }).first().getAttribute('value').catch(() => null);
    if (goma) await route.selectOption(goma);
    await d.locator('button:has-text("Create shipment")').click(); await sleep(1800);
    onward = (await apiGet(token, '/shipments')).find((y) => y.parentShipmentId === sh.id);
    must(onward && onward.legs[0].driverId === 'd6' && onward.legs[0].fromId === 'cp-gisenyi-wh', `onward shipment ${JSON.stringify(onward?.legs?.[0] ?? null).slice(0, 160)}`);
    ctx.transfer.onwardId = onward.id;
    return `${onward.ref} · ${onwardReg}`;
  });
  await step('Asie hands it over: on the new shipment, “Check in” dispatches the truck from Gisenyi', asie, async () => {
    must(onward, 'no onward shipment');
    await clearArrivals(asie, PH.asie);
    await dispatchFrom(asie, onward.id);
    const x = await legOf(token, onward.legs[0].id);
    must(x?.l.passes[0]?.departedAt, `server: first stop not left (${x?.l.status})`);
  });
  const said = ctx.said ?? (ctx.said = await person('said-phone', { kind: 'phone' }));
  if (await said.page.locator('#login-user').count()) await phoneSignIn(said, PH.said, ctx.saidPin);
  await step('Said drives leg 2 through the Gisenyi/Goma border to Goma', said, async () => {
    await waitForAction(said.page, /Gisenyi|Goma/, 30000);
    await driveTo(said, /Goma/);
  });
  await step('Asie receives at Goma: final receipt closes the shipment, no price step (V3-85)', asie, async () => {
    must(onward, 'no onward shipment');
    await waitArrived(token, onward.legs[0].id);
    const d = await openReceipt(asie, onward.id);
    await d.getByRole('button', { name: 'Everything arrived OK' }).click();
    must(/Goes into stock now/.test(await d.innerText()), 'not marked final');
    // V3-85: no price step at receipt (it was V3-75 TP-2)
    const priced = await signReceipt(asie, d);
    must(!priced, `a price step at receipt: ${priced.slice(0, 120)}`);
    const all = await apiGet(token, '/shipments');
    for (const id of [sh.id, onward?.id]) {
      const x = all.find((y) => y.id === id);
      must(x?.status === 'Acknowledged' && x.legs.every((l) => l.status === 'Acknowledged'), `shipment ${x?.ref} ${x?.status} / legs ${x?.legs.map((l) => l.status)}`);
    }
  });
  await step('web: the first shipment shows the onward shipment in its journey', director, async () => {
    await webGo(director, `/shipments/${sh.id}`, 1800);
    const t = await text(director.page); must(t.includes(onward?.ref ?? '—') && /Goma/.test(t), 'onward shipment not shown');
  });
  await joel.ctx.close();
}

// ------------------------------------------------------------------------------------------------
// 8. Re-export Asie → Yonas (docs/14 B-03): Asie raises it from Gisenyi stock with the new Juba price (V3-85) and loads it on
// her phone, the driver drives Gisenyi → Juba, Yonas acknowledges into Juba stock and the price applies.
export async function reexport(ctx) {
  startJourney('8 · Re-export: Asie (Gisenyi) → Yonas (Juba)');
  const token = await apiToken({ username: 'daniel', password: PASS });
  const asie = ctx.asie ?? (ctx.asie = await person('asie-phone', { kind: 'phone' }));
  if (await asie.page.locator('#login-user').count()) await phoneSignIn(asie, PH.asie);
  const before = await apiGet(token, '/reexports');
  let order;
  // V3-75 (UI-1..UI-4): the list has tabs, New goods transfer is a wide dialog, the transfer has its own page with Load.
  await step('Asie raises a re-export order of 100 cases from Gisenyi stock (Goods transfers, phone)', asie, async () => {
    const page = asie.page;
    await webGo(asie, '/re-exports', 1500);
    must(await page.getByRole('tablist', { name: 'Goods transfers by progress' }).count(), 'no progress tabs on Goods transfers');
    const add = page.getByRole('button', { name: 'New goods transfer' });
    await until(async () => (await add.count()) && !(await add.isDisabled()), 'no “New goods transfer” (or no stock to send)');
    await add.click();
    const f = page.locator('dialog.nt[open]'); await f.waitFor();
    const from = f.locator('label.field', { hasText: 'From' }).locator('select');
    const gis = await from.locator('option', { hasText: /Gisenyi/ }).first().getAttribute('value');
    await from.selectOption(gis); await sleep(300);
    const to = f.locator('label.field', { hasText: /^To/ }).locator('select');
    await to.selectOption(await to.locator('option', { hasText: /Juba/ }).first().getAttribute('value'));
    await until(async () => /Juba/.test(await f.locator('.road').innerText().catch(() => '')), async () => `no route shown: ${await f.locator('.road').innerText().catch(() => '-')}`);
    const qty = f.locator('input[aria-label^="Cases of"]').first(); await qty.fill('100'); await qty.press('Tab'); await sleep(200);
    must(/Total\s*100\s*cases/.test(await f.locator('.tot').innerText()), `total: ${await f.locator('.tot').innerText()}`);
    // V3-85/V3-94: the new price at Juba is typed now, from the landing cost at Gisenyi shown next to it
    const price = f.locator('input[aria-label^="New price of"]').first();
    await until(async () => /Landing at .*\d/.test(await f.locator('[data-info]').first().innerText().catch(() => '')), 'no landing cost next to the price');
    must(!/estimated|Price there now/.test(await f.locator('[data-info]').first().innerText()), 'V3-94: only the landing at the sending warehouse is shown');
    await price.fill('34.5'); await price.press('Tab');
    // V3-85: the truck and driver are picked with the transfer (or later, from its steps)
    const tk = f.locator('section[aria-label="Truck"] label.field', { hasText: 'Truck' }).locator('select');
    await tk.selectOption(await tk.locator('option', { hasText: 'SSD 879T' }).getAttribute('value'));
    await f.locator('section[aria-label="Truck"] label.field', { hasText: 'Driver' }).locator('select').selectOption({ label: 'Kanyike E' });
    await f.getByRole('button', { name: 'Raise transfer' }).click();
    order = await until(async () => (await apiGet(token, '/reexports')).find((o) => !before.some((b) => b.id === o.id)), async () => `no order raised ${await f.locator('.error').innerText().catch(() => '')}`);
    must(order && order.status === 'Open' && order.lines[0].qty === 100, `order ${JSON.stringify(order)?.slice(0, 160)}`);
    must(order.fromWarehouseId === 'w-kgl', `from ${order.fromWarehouseId}`);
    must(order.truckId && order.driverId, `the truck is not on the transfer ${JSON.stringify(order).slice(0, 160)}`);
    must(order.lines[0].price === 34.5 && order.lines[0].priceById, `the new price is not on the transfer ${JSON.stringify(order.lines)}`);
    await until(() => page.url().includes(`#/re-exports/${order.id}`), `did not open the transfer page (${page.url()})`);
    await waitText(page, new RegExp(order.ref));
    return order.ref;
  });
  await step('Asie loads it on SSD 879T with Kanyike E, no price asked', asie, async () => {
    const page = asie.page;
    must(order, 'no order');
    await webGo(asie, '/re-exports?show=open', 1500); // the list, tab To load: the order is there with its Load button
    const item = page.locator('.dt-cards > li, tbody tr').filter({ hasText: order.ref });
    await until(() => item.count(), `${order.ref} not listed under To load`);
    must(await item.first().getByRole('button', { name: /^Load .* on a truck$/ }).count(), 'no Load on the row');
    await webGo(asie, `/re-exports/${order.id}`, 1500); // the transfer page: the steps card and "Load on a truck" (V3-85)
    must(await page.locator('li[data-step="truck"].done').count(), 'the truck step is not done');
    await page.getByRole('button', { name: 'Load on a truck' }).first().click();
    const f = page.locator('dialog.ld[open]'); await f.waitFor();
    must(!/price/i.test(await f.locator('input, select').evaluateAll((els) => els.map((e) => `${e.getAttribute('placeholder') ?? ''} ${e.getAttribute('aria-label') ?? ''} ${e.closest('label')?.querySelector('span')?.textContent ?? ''}`).join(' '))), 'a price field is shown');
    const truck = f.locator('label.field', { hasText: 'Truck' }).locator('select');
    await truck.selectOption(await truck.locator('option', { hasText: 'SSD 879T' }).getAttribute('value'));
    await f.locator('label.field', { hasText: 'Driver' }).locator('select').selectOption({ label: 'Kanyike E' });
    await f.getByRole('button', { name: 'Loaded, create the shipment' }).click();
    const o = await until(async () => { const x = (await apiGet(token, '/reexports')).find((y) => y.id === order.id); return x.status !== 'Open' && x; }, async () => `order still open ${await f.locator('.error').innerText().catch(() => '')}`);
    must(o.status === 'Loaded' && o.shipmentId, `order ${o.status}`);
    order = o; return o.shipmentId;
  });
  await step('Asie hands it over: on the shipment, “Check in” dispatches SSD 879T from Gisenyi', asie, async () => {
    must(order?.shipmentId, 'no shipment');
    await clearArrivals(asie, PH.asie);
    await dispatchFrom(asie, order.shipmentId);
    const sh = (await apiGet(token, '/shipments')).find((x) => x.id === order.shipmentId);
    must(sh?.legs[0]?.passes[0]?.departedAt, `server: first stop not left (${sh?.status})`);
  });
  const hassan = ctx.hassan ?? (ctx.hassan = await person('hassan-phone', { kind: 'phone' }));
  if (await hassan.page.locator('#login-user').count()) await phoneSignIn(hassan, PH.hassan, ctx.hassanPin ?? PIN);
  await step('Kanyike E drives Gisenyi → Juba', hassan, async () => {
    await waitForAction(hassan.page, /.+/, 30000);
    await driveTo(hassan, /Juba/, 40);
  });
  const yonas = await person('yonas-phone', { kind: 'phone' });
  await step('Yonas receives it into Juba stock (phone); the price set when raised applies (V3-85)', yonas, async () => {
    await phoneSignIn(yonas, PH.yonas);
    const sh0 = (await apiGet(token, '/shipments')).find((x) => x.id === order?.shipmentId);
    must(sh0, 'no shipment');
    await waitArrived(token, sh0.legs[0].id);
    must(!(await apiGet(token, '/selling-prices')).some((x) => x.shipmentId === order.shipmentId), 'the new price is in force before the goods are received');
    const d = await openReceipt(yonas, sh0.id);
    await d.getByRole('button', { name: 'Everything arrived OK' }).click();
    const priced = await signReceipt(yonas, d, 'Yonas');
    must(!priced, `a price step at receipt: ${priced.slice(0, 120)}`);
    const set = await until(async () => { const xs = (await apiGet(token, '/selling-prices')).filter((x) => x.shipmentId === order.shipmentId); return xs.length && xs; }, 'the new price did not apply on receipt');
    must(set.length === 1 && set[0].price === 34.5 && set[0].warehouseId === 'w-juba' && set[0].byUserId === 'u-asie', `prices ${JSON.stringify(set).slice(0, 200)}`);
    const o = (await apiGet(token, '/reexports')).find((x) => x.id === order.id);
    const sh = (await apiGet(token, '/shipments')).find((x) => x.id === order.shipmentId);
    must(sh?.status === 'Acknowledged', `shipment ${sh?.status}`);
    must(o.status === 'Delivered', `order ${o.status}`);
  });
  await yonas.ctx.close();
}

// ------------------------------------------------------------------------------------------------
// 6. Every page at several widths: no horizontal overflow, no console errors/failed requests; visible focus.
async function focusVisible(page, selector, maxTabs = 40) {
  await page.evaluate(() => (document.activeElement)?.blur?.());
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const hit = await page.evaluate((sel) => {
      const el = document.activeElement; if (!el || !el.matches(sel)) return null;
      const cs = getComputedStyle(el);
      return { outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1, shadow: cs.boxShadow !== 'none', tag: el.tagName, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40) };
    }, selector);
    if (hit) return hit;
  }
  return null;
}
const WEB_PAGES = ['/', '/pos', '/pos/new', '/pos/po-1', '/pos/po-1/edit', '/period-plans', '/trucks', '/trucks?tab=queues', '/shipments', '/shipments?view=map', '/stock', '/sales', '/transport-costs', '/transport-costs?tab=trips', '/dashboards/warehouse', '/master', '/notifications', '/users']; // docs/17: the new pages (old routes are covered by the redirect steps)
export async function layoutSweep() {
  startJourney('6 · Layout, errors and keyboard focus on every page');
  for (const [vw, viewport] of [['1440', VIEW.desktop], ['1024', VIEW.laptop], ['390', VIEW.phone]]) {
    const p = await person(`web-${vw}`, { viewport });
    await step(`web @${vw}: sign-in focus ring on “Sign in”`, p, async () => {
      await p.page.fill('#login-user', PH.director);
      const f = await focusVisible(p.page, 'form button'); must(f && (f.outline || f.shadow), `no visible focus on Sign in (${JSON.stringify(f)})`);
    });
    await webSignIn(p, PH.director);
    for (const pg of [...WEB_PAGES, ...(vw === '1440' ? ['/integrations'] : [])]) {
      if (pg === '/integrations') await webSignIn(p, PH.admin);
      await step(`web @${vw} ${pg}`, p, async () => {
        await webGo(p, pg, pg.includes('view=map') || pg.startsWith('/dashboards') ? 3000 : 1500);
        const o = await overflow(p.page); must(!o.over, `page ${o.width}px wide in ${o.viewport}px: ${o.culprits.join(', ')}`);
        must(!(await p.page.locator('.err[role=alert]').count()), 'error state shown');
      });
    }
    await p.ctx.close();
  }
  // Every role on the phone uses the web app: each width, each phone role: no sideways scroll, the menu opens and fits.
  for (const [vw, w] of [['360', 360], ['390', 390], ['414', 414]]) {
    for (const [who, phone] of [['driver', PH.peter], ['loading point', PH.joel], ['receiver', PH.yonas]]) {
      const f = await person(`phone-${vw}-${who.replace(' ', '-')}`, { kind: 'phone', viewport: { width: w, height: 800 } });
      await step(`phone @${vw} ${who}: home + ${who === 'driver' ? 'tabs' : 'menu'} fit, focus visible on the main action`, f, async () => {
        await phoneSignIn(f, phone);
        const driver = !!(await f.page.locator('.drv').count());
        let o = await overflow(f.page); must(!o.over, `home ${o.width}px in ${o.viewport}px: ${o.culprits.join(', ')}`);
        const focus = await focusVisible(f.page, '.btn-accent, .btn-primary, .btn-secondary');
        must(!focus || focus.outline || focus.shadow, `no visible focus on ${focus?.text}`);
        if (driver) {
          // V3-74: the driver menu became bottom tabs (Trip, My trips, Map, Profile): all four fit, each opens without
          // sideways scroll, the main action (when there is a trip) sits inside the screen above the tabs, Profile signs out.
          const tabs = f.page.locator('nav.tabbar a');
          const names = (await tabs.allInnerTexts()).map((x) => x.trim());
          must(names.join('|') === 'Trip|My trips|Map|Profile', `tabs: ${names.join(', ')}`);
          const boxes = await tabs.evaluateAll((as) => as.map((a) => a.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width })));
          must(boxes.every((b) => b.l >= 0 && b.r <= w + 1 && b.w >= 44 && b.b <= 801), `a tab is off screen or under 44 px: ${JSON.stringify(boxes)}`);
          const act = f.page.locator('footer.act .btn-primary').first();
          if (await act.count()) {
            const a = await act.boundingBox(); const bar = await f.page.locator('nav.tabbar').boundingBox();
            must(a && a.x >= 0 && a.x + a.width <= w + 1 && a.y + a.height <= bar.y + 1, `main action ${JSON.stringify(a)} not inside the screen above the tabs ${JSON.stringify(bar)}`);
          }
          for (const t of ['My trips', 'Map', 'Profile']) {
            await tabs.filter({ hasText: t }).first().click(); await sleep(600);
            must((await tabs.filter({ hasText: t }).first().getAttribute('aria-current')) === 'page', `${t} tab not current`);
            o = await overflow(f.page); must(!o.over, `${t} ${o.width}px in ${o.viewport}px: ${o.culprits.join(', ')}`);
          }
          must(await f.page.getByRole('button', { name: 'Sign out' }).count(), 'no Sign out on Profile');
        } else {
          await f.page.locator('nav.bb').getByRole('button', { name: 'More' }).click();
          await sleep(600);
          must(await f.page.locator('.sh[role=dialog]').count(), 'the menu did not open');
          o = await overflow(f.page); must(!o.over, `menu ${o.width}px in ${o.viewport}px: ${o.culprits.join(', ')}`);
        }
        must(!/Reset demo data/.test(await text(f.page)), '“Reset demo data” shown on the live API');
        return `${driver ? 'My trip, 4 tabs' : 'office shell'}${focus ? ` · focus: ${focus.text}` : ' · no primary action on screen'}`;
      });
      await f.ctx.close();
    }
  }
}

// ------------------------------------------------------------------------------------------------
// 8. V3-69: a driver uses the web app on the phone (PWA) instead of the field app. Dawit G (ETS truck 18) gets a login
// with a PIN, has a trip, and drives it on the web: start, check-ins, one offline, a problem and its fix, the destination.
export async function driverWeb(ctx) {
  startJourney('8 · Driver on the web app (PWA): Dawit drives a trip');
  const DAWIT = { phone: '+254706513759', driverId: 'd-ets-18', truckId: 't-ets-18' };
  const token = await apiToken({ username: 'daniel', password: PASS });
  const admin = ctx.admin ?? (ctx.admin = await person('admin'));
  if (!ctx.admin.signedIn) { await webSignIn(admin, PH.admin); ctx.admin.signedIn = true; }
  let pin;
  await step('admin gives Dawit G (driver) a login with a PIN', admin, async () => { pin = await createFieldUser(admin, { name: 'Dawit G', phone: DAWIT.phone }); return `PIN ${pin}`; });
  // Dawit gets a trip on the road: the office would assign it on the Truck desk; here an unused trip of another driver moves to him.
  let legId = '', shipmentId = '';
  await step('a trip on the road is assigned to Dawit (KCK 755X)', null, async () => {
    const busy = new Set(['d1', 'd3', 'd6']);
    for (const s of await apiGet(token, '/shipments')) for (const l of s.legs) if (!legId && l.status === 'In transit' && !busy.has(l.driverId) && l.passes.length >= 4 && l.passes.filter((q) => q.departedAt).length < l.passes.length - 2 && !l.issues.some((i) => !i.fixedAt)) { legId = l.id; shipmentId = s.id; }
    must(legId, 'no trip on the road to give to Dawit');
    sql(`update legs set driver_id = '${DAWIT.driverId}', truck_id = '${DAWIT.truckId}' where id = '${legId}'`);
    return `${shipmentId} / ${legId}`;
  });
  const OFFICE = '+254700123456';
  await step('director sets the office phone (Settings, money): drivers can call it from My trip', null, async () => {
    const r = await apiPut('/settings/money', { officePhone: OFFICE }, await apiLogin({ username: 'daniel', password: PASS }));
    must(r.status < 300, `PUT /settings/money ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  });
  // V3-71: My trip shares the phone's location while it is open (the browser asks once; here it is granted)
  const d = await person('dawit-web-phone', { kind: 'phone', permissions: ['geolocation'] });
  await step('Dawit signs in on the web with his phone number and PIN → My trip, no sidebar', d, async () => {
    await phoneSignIn(d, DAWIT.phone, pin);
    await d.page.locator('.drv').waitFor({ timeout: 15000 }); await sleep(300);
    const t = await text(d.page);
    must(/My trip/.test(t) && /KCK 755X/.test(t), `no trip for Dawit: ${t.slice(0, 200)}`);
    must(!(await d.page.locator('.shell aside.side').count()), 'office sidebar shown to a driver');
    const o = await overflow(d.page); must(!o.over, `sideways scroll at 390 px: ${o.culprits.join(', ')}`);
  }, { allow: ['401'] }); // the password try before the PIN
  const btn = () => d.page.locator('footer.act button.btn-primary');
  const label = async () => ((await btn().count()) ? (await btn().innerText()).trim() : '');
  const passes = async () => (await legOf(token, legId)).l.passes;
  await step('Dawit checks in at the next stop (undo once first); the server has it, source driver', d, async () => {
    const l = await label(); must(/^Check in at|^Leave|^Start trip/.test(l), `action: ${l}`);
    await btn().click(); await d.page.getByRole('button', { name: 'Undo' }).click(); await sleep(400);
    must(/Cancelled/.test(await toast(d.page)), 'no "Cancelled" message');
    const filled = (ps) => ps.reduce((a, q) => a + (q.arrivedAt ? 1 : 0) + (q.departedAt ? 1 : 0), 0);
    const before = filled(await passes());
    await btn().click(); await sleep(5800);
    const after = await passes();
    must(filled(after) === before + 1 && after.some((q) => q.source === 'driver'), `server: ${filled(after) - before} new check-ins (expected 1)`);
    const next = await label(); must(next && next !== l, `the action did not move on: ${l} → ${next}`);
    return `${l} → ${next}`;
  });
  await step('Profile has “Call the office” with the office phone (V3-74: the menu moved to the Profile tab)', d, async () => {
    await d.page.locator('nav.tabbar a', { hasText: 'Profile' }).click();
    const call = d.page.locator(`a[href="tel:${OFFICE}"]`, { hasText: 'Call the office' });
    await until(() => call.count(), 'no “Call the office” link on Profile', 20000);
    await d.page.locator('nav.tabbar a', { hasText: 'Trip' }).first().click(); await d.page.locator('footer.act').waitFor({ timeout: 10000 }); await sleep(400);
  });
  await step('location: “Location on”, a position is stored; at the next stop a check-in by location (Undo window) is sent, source geofence', d, async () => {
    const page = d.page;
    await waitText(page, /Location on/);
    if (/^Leave /.test((await label()) ?? '')) { await btn().click(); await sleep(5800); await until(async () => !/^Leave /.test((await label()) ?? ''), 'still at the stop'); }
    const next = page.locator('.stops li.next').first();
    await next.waitFor({ timeout: 15000 });
    const [cp, lat, lng] = await Promise.all(['data-cp', 'data-lat', 'data-lng'].map((a) => next.getAttribute(a)));
    must(cp && lat && lng, `the next stop has no place on the map (${cp})`);
    // first a fix on the road before the stop (sends a position), then one at the stop (checks in by location)
    await d.ctx.setGeolocation({ latitude: +lat + 0.3, longitude: +lng + 0.3, accuracy: 20 });
    await until(() => Number(sql(`select count(*) from positions where leg_id = '${legId}'`)) > 0, 'no position stored for the leg', 20000, 1000);
    await d.ctx.setGeolocation({ latitude: +lat, longitude: +lng, accuracy: 20 });
    await until(async () => /by location · sending in \d+ s/.test(await page.locator('footer.act').innerText()), async () => `no check-in by location: ${(await page.locator('footer.act').innerText()).replace(/\s+/g, ' ')}`, 20000);
    must(await page.getByRole('button', { name: 'Undo' }).count(), 'no Undo for the check-in by location');
    await sleep(6500);
    const ps = await until(async () => { const q = (await passes()).find((x) => x.checkpointId === cp); return q?.arrivedAt && q; }, `${cp} not checked in on the server`, 15000);
    must(ps.source === 'geofence', `source ${ps.source}`);
    return `${cp} by location · positions ${sql(`select count(*) from positions where leg_id = '${legId}'`)}`;
  });
  await step('offline: a check-in is kept on the phone, then sent when back online', d, async () => {
    await d.ctx.setOffline(true); await sleep(300);
    const l = await label(); await btn().click(); await sleep(5800);
    must(/Offline · 1 saved/.test(await d.page.locator('.sync').innerText()), `pill: ${await d.page.locator('.sync').innerText()}`);
    await d.ctx.setOffline(false); await d.page.evaluate(() => dispatchEvent(new Event('online')));
    await until(async () => /Online/.test(await d.page.locator('.sync').innerText()), 'not sent after reconnect', 20000);
    return `${l} sent after reconnect`;
  }, { allow: ['ERR_INTERNET_DISCONNECTED', 'Failed to fetch', 'net::'] });
  await step('Dawit reports a breakdown, the office has it; then “Fixed, moving again”', d, async () => {
    await d.page.getByRole('button', { name: /Report a problem/ }).click();
    await d.page.locator('button.reason', { hasText: 'Breakdown' }).click();
    await d.page.fill('input[placeholder="e.g. waiting for a mechanic"]', 'Flat tyre');
    await d.page.getByRole('button', { name: 'Tell the office' }).click();
    await until(async () => (await legOf(token, legId)).l.issues.some((i) => /Breakdown: Flat tyre/.test(i.reason) && !i.fixedAt), 'issue not on the server');
    await d.page.getByRole('button', { name: /Fixed, moving again/ }).click();
    await until(async () => (await legOf(token, legId)).l.issues.every((i) => i.fixedAt), 'issue not fixed on the server');
  });
  await step('Dawit drives to the destination: “Waiting for the receiver to sign”', d, async () => {
    const seen = [];
    for (let i = 0; i < 30; i++) { const l = await label(); if (!l) break; must(l !== seen.at(-1), `the same action twice: ${l}`); seen.push(l); await btn().click(); await sleep(5800); }
    must(/Waiting for the receiver to sign/.test(await text(d.page)), `not at the destination after ${seen.join(' → ')}`);
    const ps = await passes(); const last = ps.at(-1);
    must(last.arrivedAt && last.source === 'driver', `last stop on the server ${JSON.stringify(last)}`);
    return seen.join(' → ');
  });
  // V3-74: the tabs. Dawit is also given a finished (received) trip of another driver, so My trips has a past trip.
  let pastId = '';
  await step('V3-74 My trips: the trip just driven first, then his finished trip; another driver\'s trips never show', d, async () => {
    pastId = sql(`select l.id from legs l where l.status = 'Acknowledged' and l.driver_id not in ('d1','d3','d6','${DAWIT.driverId}') and exists (select 1 from acks a where a.leg_id = l.id) order by l.planned_arrival desc limit 1`).trim();
    must(pastId, 'no finished trip to give to Dawit');
    sql(`update legs set driver_id = '${DAWIT.driverId}' where id = '${pastId}'`);
    await d.page.locator('nav.tabbar a', { hasText: 'My trips' }).click();
    await d.page.locator('a.trip').first().waitFor({ timeout: 15000 });
    const n = Number(sql(`select count(*) from legs where driver_id = '${DAWIT.driverId}'`));
    const rows = await d.page.locator('a.trip').count();
    must(rows === n, `My trips shows ${rows}, the database has ${n} trips for Dawit`);
    must((await d.page.locator('a.trip').first().getAttribute('data-leg')) === legId, 'the trip just driven is not first');
    const api = await apiGet(await apiLogin({ phone: DAWIT.phone, pin }), '/field/driver/trips');
    must(api.trips.every((t) => t.leg.driverId === DAWIT.driverId), 'the API lists another driver\'s trip');
    const o = await overflow(d.page); must(!o.over, `sideways scroll at 390 px: ${o.culprits.join(', ')}`);
    return `${rows} trips`;
  });
  await step('V3-74 a finished trip opens read-only: stops with who recorded each one, time on the road, the receipt', d, async () => {
    await d.page.locator(`a.trip[data-leg="${pastId}"]`).click();
    await d.page.locator('.stops').waitFor({ timeout: 15000 });
    const t = await text(d.page);
    must(/Received/.test(t) && /Signed by/.test(t) && /On the road/.test(t), `no receipt or road time: ${t.slice(0, 300)}`);
    const by = await d.page.locator('.stops .by').allInnerTexts();
    must(by.length && by.every((x) => ['You', 'Location', 'Office', 'SMS', 'GPS'].includes(x.trim())), `who recorded: ${by.join(',')}`);
    must(!(await d.page.locator('footer.act').count()), 'an action on a finished trip');
    await d.page.getByRole('button', { name: 'Back' }).click(); await d.page.waitForURL(/#\/trips$/, { timeout: 5000 });
    return [...new Set(by)].join(', ');
  });
  await step('V3-74 Map tab: the trip full screen; Profile: trips done; Settings: location on, nothing waiting', d, async () => {
    await d.page.locator('nav.tabbar a', { hasText: 'Map' }).click();
    await d.page.locator('.trip-map.tall').waitFor({ timeout: 15000 });
    await d.page.locator('nav.tabbar a', { hasText: 'Profile' }).click();
    await waitText(d.page, /Trips done/);
    await d.page.getByRole('link', { name: /Settings/ }).click();
    await waitText(d.page, /Waiting to send/);
    const set = await d.page.locator('main').innerText();
    must(/Nothing waiting/.test(set), `data still waiting: ${set.slice(0, 200)}`);
    must(/On/.test(await d.page.locator('section[aria-label=Location]').innerText()), 'location not on in Settings');
  });
  await step('V3-74 the office cannot open My trips (403)', null, async () => {
    const r = await fetch(`${API}/field/driver/trips`, { headers: { authorization: `Bearer ${await apiLogin({ username: 'kabonge', password: PASS })}` } });
    must(r.status === 403, `planner got ${r.status}`);
  });
  await d.ctx.close();
}
