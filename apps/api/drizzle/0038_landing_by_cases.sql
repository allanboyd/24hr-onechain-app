-- V3-72 (user, 17 Dec): landing cost = PO price + (common costs + agreed transport) ÷ all cases on the truck + the
-- product's own costs ÷ its cases, the "By cases" split, now the default. A stored "Full on each product" was the old
-- default; switch it to by cases unless the audit log shows a director chose it on purpose. Other choices stay.
UPDATE "settings" SET "value" = jsonb_set("value", '{commonSplit}', '"cases"')
WHERE "key" = 'money' AND "value"->>'commonSplit' = 'full'
  AND NOT EXISTS (
    SELECT 1 FROM "audit_log"
    WHERE "record_type" = 'settings' AND "record_id" = 'money' AND "summary" = 'Common trip costs on each product: full on each product'
  );
