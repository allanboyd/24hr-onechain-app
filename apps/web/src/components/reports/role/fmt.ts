// V3-89: number formats of the role reports (money currency first, thousands with commas, shares as %).
import { fmtNum } from '@btw/ui';
import { compact } from '../../charts/scale';

export const money = (n: number, exact = false) => `USD ${exact ? fmtNum(n, Math.abs(n) < 1000 && n % 1 !== 0 ? 2 : 0) : compact(n)}`;
export const num = (n: number) => fmtNum(Math.round(n));
export const share = (f: number, dp = 0) => `${(f * 100).toFixed(dp)}%`;
export const signed = (f: number) => `${f > 0 ? '+' : ''}${(f * 100).toFixed(1)}%`;
