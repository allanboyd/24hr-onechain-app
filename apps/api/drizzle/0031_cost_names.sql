-- V3-59 CN-1: cost names without the country or side. "Parking money Rwanda side" and "Parking money Congo side" are
-- both "Parking money" (two lines on one truck stay two lines), "Entry cards Uganda to Rwanda" is "Entry cards". A per-case
-- line keeps its product: "Tax clearance Congo side · Primus 24 x 50 cl" is "Tax clearance · Primus 24 x 50 cl".
-- Only the name changes: amounts, quantities, prices and groups stay as they are. Same pattern as plainCostName (money.ts).
UPDATE "trip_costs" SET "item" = btrim(regexp_replace("item", '(\s*[,(-]\s*|\s+)(from\s+)?(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi)(\s+side|\s+to\s+(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi))\)?(?=\s+·\s|\s*$)', '', 'i'))
WHERE "item" ~* '(\s*[,(-]\s*|\s+)(from\s+)?(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi)(\s+side|\s+to\s+(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi))\)?(?=\s+·\s|\s*$)' AND btrim(regexp_replace("item", '(\s*[,(-]\s*|\s+)(from\s+)?(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi)(\s+side|\s+to\s+(kenya|uganda|rwanda|congo|drc|tanzania|south\s+sudan|burundi))\)?(?=\s+·\s|\s*$)', '', 'i')) <> '';
