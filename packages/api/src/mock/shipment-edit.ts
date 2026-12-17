// V3-66: the demo's shipment edit (same rule as the API, ../shipment-edit.ts). Lazily imported by mock-client.ts so it
// stays out of the apps' entry chunks.
import * as m from './db';
import * as seed from './seed';
import * as A from '../access';
import { editShipment, type ShipmentEditInput } from '../shipment-edit';
import type { ID, Shipment } from '../types';

type Err = (msg: string, code: number) => Error;
type Audit = (method: string, path: string, x: { recordType: string; recordId: string; entityId: ID; summary: string; before: unknown; after: unknown }) => void;
export function edit(c: { sh: Shipment; me: A.Subject; httpErr: Err; forbid: (msg: string) => Error; log: Audit; cpName: (id: ID) => string }, input: ShipmentEditInput) {
  const { sh } = c;
  if (!A.canEditShipment(c.me)) throw c.forbid('Only the truck follow-up officer or a director changes a shipment');
  const off = (pid: ID) => (m.db.providers.find((p) => p.id === pid) as { active?: boolean } | undefined)?.active === false;
  const res = editShipment(sh, input, {
    routes: m.db.routes, warehouses: seed.warehouses, drivers: m.db.drivers, checkpointName: c.cpName,
    trucks: m.db.trucks.map((t) => ({ ...t, inactive: t.active === false || off(t.providerId) })),
    legs: m.db.shipments.flatMap((s) => s.legs),
    queued: m.db.waiting.filter((w) => w.status !== 'Loaded').map((w) => ({ truckId: w.truckId, place: seed.suppliers.find((s) => s.id === w.loadingPointId)?.city ?? '' })),
    limits: m.db.moneySettings, // V3-72: the cases limit of Settings, as at loading
  });
  if ('error' in res) throw c.httpErr(res.error, res.status);
  sh.status = m.deriveShipmentStatus(sh);
  const link = `#/shipments/${sh.id}`, managers = (wh: ID) => A.warehouseManagers(m.people(), wh).map((u) => u.id);
  const moved = res.changes.find((x) => x.field === 'destination');
  if (moved) {
    m.notifyUsers(managers(res.fromWarehouseId), 'Shipment rerouted', `${sh.ref} (${m.truckReg(res.leg.truckId)}) no longer comes to ${moved.from}. It now goes to ${moved.to}`, undefined, sh.entityId);
    m.notifyUsers(managers(res.toWarehouseId), 'Shipment coming to you', `${sh.ref} (${m.truckReg(res.leg.truckId)}) was rerouted to ${moved.to}. You receive it`, link, sh.entityId);
  } else m.notifyUsers(managers(sh.warehouseId), 'Shipment changed', res.summary, link, sh.entityId);
  m.notify('Shipment changed', res.summary, link, ['operations', 'fleet', 'director'], sh.entityId);
  c.log('PATCH', `/shipments/${sh.id}`, { recordType: 'shipment', recordId: sh.id, entityId: sh.entityId, summary: res.summary, before: res.before, after: res.after });
  return sh;
}
