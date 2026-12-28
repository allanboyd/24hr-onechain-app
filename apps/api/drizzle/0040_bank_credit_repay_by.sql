-- V3-91: the day a bank credit must be repaid ("Repay by"), on the bank credit row (kind "bank-credit"). Credits recorded
-- before this have none: the Purchase planner report then takes the credit date + 90 days and marks it estimated.
ALTER TABLE "supplier_entries" ADD COLUMN IF NOT EXISTS "repay_by" text;
