-- V3-68: tax on warehouse expenses, and the "Damaged goods" expense recorded from a receipt.
-- amount stays the amount before tax; tax_rate (0 to 100) and tax_amount (same currency) are new; amount_usd is the total
-- with tax (older rows have no tax, so nothing changes for them). ack_id links the damage expense to its receipt: one per receipt.
ALTER TABLE "warehouse_expenses" ADD COLUMN IF NOT EXISTS "tax_rate" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouse_expenses" ADD COLUMN IF NOT EXISTS "tax_amount" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouse_expenses" ADD COLUMN IF NOT EXISTS "ack_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "warehouse_expenses_ack_uq" ON "warehouse_expenses" USING btree ("ack_id");
