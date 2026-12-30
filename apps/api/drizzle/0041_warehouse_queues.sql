-- V3-93: warehouses are loading points for goods transfers. A truck assigned to an open goods transfer now has an
-- "Assigned" entry in the queue of the sending warehouse (one source for the queue and the busy-truck rule). Transfers
-- assigned before this get theirs here; nothing else changes (no new column).
INSERT INTO "waiting_entries" ("id", "entity_id", "loading_point_id", "truck_id", "driver_id", "arrived_at", "position", "status")
SELECT 'wl-rx-' || o."id", o."entity_id", o."from_warehouse_id", o."truck_id", coalesce(o."driver_id", ''), o."created_at", 0, 'Assigned'
FROM "reexport_orders" o
WHERE o."status" = 'Open' AND o."truck_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "waiting_entries" w WHERE w."truck_id" = o."truck_id" AND w."status" IN ('Waiting', 'Assigned'))
ON CONFLICT ("id") DO NOTHING;
