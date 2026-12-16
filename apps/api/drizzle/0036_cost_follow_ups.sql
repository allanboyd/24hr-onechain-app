-- V3-70: a truck marked "No extra costs" (counts as trip costs entered); missing (short) cases of a receipt charged to the
-- transport provider of the trip (one per receipt).
ALTER TABLE "legs" ADD COLUMN IF NOT EXISTS "no_extra_costs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "transport_deductions" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"shipment_id" text NOT NULL,
	"ack_id" text NOT NULL,
	"provider_id" text,
	"cases" integer NOT NULL,
	"amount_usd" double precision NOT NULL,
	"note" text NOT NULL,
	"by_user_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transport_deductions_shipment_idx" ON "transport_deductions" USING btree ("shipment_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "transport_deductions_ack_uq" ON "transport_deductions" USING btree ("ack_id");
