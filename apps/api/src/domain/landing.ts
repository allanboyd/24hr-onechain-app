// V3-67: what the landing cost per product needs, read once: every shipment (onward legs carry the one before), every
// trip cost, the plans and orders (PO price per case), and the common cost split and target margin from Settings.
import { eq } from 'drizzle-orm';
import { DEFAULT_SPLIT } from '@btw/api/landed';
import { defaultMoneySettings } from '@btw/api/rules';
import type { MoneySettings } from '@btw/api/types';
import { db, schema as t } from '../db/client';
import type { RefService } from './ref.service';
import { loadShipments, map } from './store';

export async function moneySettingsNow(): Promise<MoneySettings> {
  const [r] = await db.select().from(t.settings).where(eq(t.settings.key, 'money'));
  return { ...defaultMoneySettings, ...(r?.value as Partial<MoneySettings> | undefined) };
}

export async function landingData(ref: RefService, shipments?: Awaited<ReturnType<typeof loadShipments>>) {
  const { bundle } = await ref.get();
  const [shs, costs, plans, pos, money] = await Promise.all([shipments ?? loadShipments(db), db.select().from(t.tripCosts), db.select().from(t.plans), db.select().from(t.pos), moneySettingsNow()]);
  return {
    shipments: shs, costs: costs.map(map.cost), plans: plans.map(map.plan), pos: pos.map(map.po), priceList: bundle.priceList as never, products: bundle.products as never,
    split: money.commonSplit ?? DEFAULT_SPLIT, targetMargin: money.targetMargin ?? 0.2,
  };
}
