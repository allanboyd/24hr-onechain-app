CREATE TABLE "driver_papers" (
	"id" text PRIMARY KEY NOT NULL,
	"driver_id" text NOT NULL,
	"kind" text NOT NULL,
	"number" text,
	"file_id" text NOT NULL,
	"file_name" text NOT NULL,
	"expires" text,
	"by_user_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "driver_papers_driver_idx" ON "driver_papers" USING btree ("driver_id");