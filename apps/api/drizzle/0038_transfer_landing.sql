-- V3-75: a transfer between warehouses records the sending warehouse's landing per case (USD) per product when it is
-- loaded; a selling price set on receiving a transfer keeps that transfer. Older transfers have no record: the landing
-- falls back to the sending warehouse's landing (landed.ts).
ALTER TABLE "selling_prices" ADD COLUMN "shipment_id" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "transfer_base" jsonb;