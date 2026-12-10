-- V3-51: a supplier has several email addresses (main first); the one address it had becomes the list.
ALTER TABLE "suppliers" ADD COLUMN "emails" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE "suppliers" SET "emails" = ARRAY["email"] WHERE "email" <> '';
