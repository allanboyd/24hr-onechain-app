ALTER TABLE "shipments" ADD COLUMN "grn" text;--> statement-breakpoint
ALTER TABLE "trip_costs" ADD COLUMN "item" text;--> statement-breakpoint
ALTER TABLE "trip_costs" ADD COLUMN "qty" double precision;--> statement-breakpoint
ALTER TABLE "trip_costs" ADD COLUMN "unit_price" double precision;