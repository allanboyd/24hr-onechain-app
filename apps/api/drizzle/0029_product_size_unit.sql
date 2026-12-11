-- V3-52 (MD-5): the unit a goods size is shown in (ml, cl, L); size_ml stays the number every calculation uses.
ALTER TABLE "products" ADD COLUMN "size_unit" text DEFAULT 'ml' NOT NULL;--> statement-breakpoint
UPDATE "products" SET "size_unit" = 'L' WHERE "size_ml" >= 1000 AND "size_ml" % 1000 = 0;
