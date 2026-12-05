// V3-41: the maximum cases per truck (Settings & alerts → Thresholds).
import { defaultConfig, defaultMoneySettings, loadingCheck, maxTruckCasesError, truckCasesError } from '../src/rules';
let failed = 0; const ok = (c: unknown, m: string) => { if (!c) { failed++; console.log('FAIL', m); } else console.log('ok  ', m); };
const lines = [{ truckNo: 1, qty: 1500 }, { truckNo: 1, qty: 600 }, { truckNo: 2, qty: 1800 }];
ok(truckCasesError(lines, 0) === undefined, 'no limit when the setting is 0');
ok(truckCasesError(lines, 2000) === 'Truck 1: above 2,000 cases, the most a truck may carry', 'the brands on one truck add up');
ok(truckCasesError(lines, 1700) === 'Truck 1, 2: above 1,700 cases, the most a truck may carry', 'every truck above it is named');
ok(truckCasesError(lines, 2000, [{ truckNo: 1, qty: 2100 }]) === undefined && /Truck 1: above 2,000/.test(truckCasesError([{ truckNo: 1, qty: 2200 }], 2000, [{ truckNo: 1, qty: 2100 }]) ?? ''), 'an update leaves an unchanged truck alone');
ok(maxTruckCasesError(2000) === undefined && maxTruckCasesError(0) === undefined && !!maxTruckCasesError(-1) && !!maxTruckCasesError(1.5) && !!maxTruckCasesError(''), 'the setting is a whole number from 0');
const ld = [{ planLineId: 'a', productId: 'p', orderedQty: 2000 }];
const cfg = { ...defaultConfig.loading, allowancePct: 5 };
ok(loadingCheck(ld, { a: 2000 }, [], 0, cfg, { maxCases: 2000 }).error === undefined, 'a loading at the limit passes');
ok(loadingCheck(ld, { a: 2010 }, [], 0, cfg, { maxCases: 2000 }).error === 'Truck: above 2,000 cases, the most a truck may carry', 'a loading above it is refused');
ok(loadingCheck(ld, { a: 2010 }, [], 0, cfg).error === undefined, 'no limit set: the allowance alone decides');
ok(defaultMoneySettings.maxTruckCases === 5000, 'a truck carries at most 5,000 cases until it is changed');
console.log(failed ? `${failed} failed` : 'truck cases ok'); process.exit(failed ? 1 : 0);
