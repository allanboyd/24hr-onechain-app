-- V3-67: a trip cost line can belong to one product of the truck (empty = common to the truck).
ALTER TABLE "trip_costs" ADD COLUMN IF NOT EXISTS "product_id" text;
