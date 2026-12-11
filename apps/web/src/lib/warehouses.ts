// Warehouse management (doc 08 §3): add / edit / deactivate destination warehouses (Country – Town).
// WH-1 (V3-54): always saved through the API (static master data, directors and the administrator).
import { lookup, masterdata, ref, type ID, type Warehouse } from '@btw/api';

export interface WarehouseInput {
  name: string; country: string; town: string; receivingCompanyId: ID;
  /** V3-51: optional pin (null = none) */ lat: number | null; lng: number | null; radiusM: number; active: boolean;
}
export type WarehouseRow = Warehouse & { lat?: number | null; lng?: number | null; radiusM?: number; active?: boolean };

export function listWarehouses(): WarehouseRow[] {
  return (ref().warehouses as WarehouseRow[]).map((w) => {
    const cp = lookup.checkpoint(w.checkpointId);
    return { ...w, lat: w.lat ?? cp?.lat, lng: w.lng ?? cp?.lng, radiusM: w.radiusM ?? cp?.radiusM, active: w.active ?? true };
  });
}

export const saveWarehouse = (id: ID | null, input: Partial<WarehouseInput>) => masterdata.saveWarehouse(id, input);

export const warehouseLabel = (w: Pick<Warehouse, 'country' | 'town' | 'name'>) => (w.country && w.town ? `${w.country} – ${w.town}` : w.name);
