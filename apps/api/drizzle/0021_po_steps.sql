ALTER TABLE "pos" ADD COLUMN "steps" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos" ADD COLUMN "confirmed" jsonb;--> statement-breakpoint
ALTER TABLE "pos" ADD COLUMN "load_override" jsonb;