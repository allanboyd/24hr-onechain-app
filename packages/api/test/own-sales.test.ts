// V3-24: who sells where, the directors' price, driver papers.
import { canSell } from '../src/access';
import { driverPaperError, hasFeature, mayDriverPapers, maySell, ownSaleError, paperState, saleKindError, sellsOwnOnly } from '../src/rules';
let failed = 0; const ok = (c: unknown, m: string) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };
const rec = { roles: ['receiver'], warehouseIds: ['w-juba'], loadingPointIds: [], pairs: [] } as never;
ok(canSell(rec, 'w-juba') && !canSell(rec, 'w-kgl'), 'a warehouse manager sells from their own warehouse');
ok(maySell(['receiver']) && sellsOwnOnly(['receiver']) && !sellsOwnOnly(['receiver', 'admin']) && !maySell(['loader']), 'own only, unless another role sells everywhere');
ok(!hasFeature(['receiver'], 'sales') && !hasFeature(['receiver'], 'reports') && !hasFeature(['receiver'], 'selling-prices'), 'no reports, no price setting');
const err = (o: object) => ownSaleError({ kind: 'Cash', paid: 0, lines: [{ productId: 'p', qty: 2, price: 30 }], ...o }, (id) => (id === 'p' ? 30 : null), () => 'Beer');
ok(err({}) === null && err({ kind: 'Credit', paid: 10 }) === null, 'cash and credit at the set price');
ok(saleKindError('Cash') === null && saleKindError('Credit') === null && saleKindError('Batch') === 'Pick cash or credit', 'FX-14: a new sale is cash or credit');
ok(/set by the directors/.test(err({ lines: [{ productId: 'p', qty: 1, price: 29 }] })!) && /no selling price/.test(err({ lines: [{ productId: 'q', qty: 1, price: 29 }] })!) && /cash or credit/.test(err({ kind: 'Batch' })!) && /more than/.test(err({ paid: 61 })!) && /between our companies/.test(err({ counterpartyEntityId: 'e' })!), 'the rest is refused');
ok(mayDriverPapers(['receiver']) && mayDriverPapers(['director']) && !mayDriverPapers(['loader']) && !mayDriverPapers(['driver']), 'who keeps driver papers');
ok(paperState('2026-11-28', '2026-11-29') === 'expired' && paperState('2026-12-29', '2026-11-29') === 'soon' && paperState('2026-12-30', '2026-11-29') === 'ok' && paperState(undefined, '2026-11-29') === 'ok', 'expired, within 30 days, fine');
ok(driverPaperError({ kind: 'ID', fileId: 'f', fileName: 'a.png' }) === null && driverPaperError({ kind: 'X' }) && driverPaperError({ kind: 'ID', fileId: 'f', fileName: 'a', expires: 'soon' }), 'paper fields are checked');
console.log(failed ? `${failed} failed` : 'own sales rules ok'); process.exit(failed ? 1 : 0);
