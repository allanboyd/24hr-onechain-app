-- V3-46 (TF-1, user 7 Dec): every truck carries 2,500 to 4,000 cases unless the truck has its own range (Master data).
INSERT INTO "settings" ("key", "value") VALUES ('money', '{"maxTruckCases":4000,"minTruckCases":2500}'::jsonb)
ON CONFLICT ("key") DO UPDATE SET "value" = "settings"."value" || '{"maxTruckCases":4000,"minTruckCases":2500}'::jsonb;
