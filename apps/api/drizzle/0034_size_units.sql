-- V3-65 (UM-1): units of measure kept by the admin in Settings. A size is stored in base units (products.size_ml);
-- factor = base units in one (ml 1, cl 10, L 1000). Seeded with the three units goods used before, so nothing changes.
CREATE TABLE IF NOT EXISTS "size_units" ("code" text PRIMARY KEY NOT NULL, "factor" double precision DEFAULT 1 NOT NULL, "active" boolean DEFAULT true NOT NULL, "sort" integer DEFAULT 0 NOT NULL);--> statement-breakpoint
INSERT INTO "size_units" ("code", "factor", "active", "sort") VALUES ('ml', 1, true, 1), ('cl', 10, true, 2), ('L', 1000, true, 3) ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
-- a unit a good already uses stays in the list (none expected: products held ml, cl or L)
INSERT INTO "size_units" ("code", "factor", "active", "sort") SELECT DISTINCT "size_unit", 1, true, 100 FROM "products" WHERE "size_unit" NOT IN ('ml', 'cl', 'L') ON CONFLICT ("code") DO NOTHING;
