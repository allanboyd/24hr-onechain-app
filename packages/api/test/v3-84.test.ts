// V3-84: the receive dialog asks for transfer prices only when the shipment is a transfer. A truck from the supplier
// (no sending warehouse) has no transfer view: asking for it gave a 404 in the console on every receipt.
import { isTransfer } from '../src/transfers';

let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

ok(isTransfer({ fromWarehouseId: 'w-kgl' }), 'goods transfer or goods sent on (left a warehouse): a transfer');
ok(!isTransfer({ fromWarehouseId: null }), 'truck from the supplier (null): not a transfer');
ok(!isTransfer({}), 'shipment without the field (older data): not a transfer');
ok(!isTransfer(null), 'no shipment: not a transfer');

console.log(fails ? `\n${fails} FAILED` : '\nall V3-84 checks passed');
process.exitCode = fails ? 1 : 0;
