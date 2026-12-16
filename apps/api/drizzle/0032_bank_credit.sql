-- V3-64: a bank may pay the supplier on credit (the bank is the guarantor). The bank's name is kept on the bank credit row
-- (kind "bank-credit") and on the rows that pay the bank back (kind "bank-settle"). The kind column is plain text.
ALTER TABLE "supplier_entries" ADD COLUMN IF NOT EXISTS "bank" text;
