-- V3-57: goods never say "to confirm". "1 L — case size to confirm" keeps "1 L"; a pack that was only "to confirm" becomes
-- empty (the screens show "-"). The pack_confirmed flag is kept: it still tells which case sizes came from the client's list.
UPDATE "products" SET "pack" = btrim(regexp_replace("pack", '\s*[,—–-]?\s*case size to confirm\s*$', '', 'i')) WHERE "pack" ~* 'case size to confirm';
--> statement-breakpoint
UPDATE "products" SET "pack" = '' WHERE btrim("pack") ~* '^to confirm$';
