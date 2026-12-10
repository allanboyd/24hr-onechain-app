-- V3-51: a checkpoint (loading point, warehouse, town, border) may be saved without a pin. No pin = no geofence.
ALTER TABLE "checkpoints" ALTER COLUMN "lat" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "checkpoints" ALTER COLUMN "lng" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "checkpoints" ALTER COLUMN "geog" DROP NOT NULL;