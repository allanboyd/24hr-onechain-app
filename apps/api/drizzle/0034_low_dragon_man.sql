ALTER TABLE "warehouse_expenses" ADD COLUMN "tax_rate" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouse_expenses" ADD COLUMN "tax_amount" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouse_expenses" ADD COLUMN "ack_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "warehouse_expenses_ack_uq" ON "warehouse_expenses" USING btree ("ack_id");