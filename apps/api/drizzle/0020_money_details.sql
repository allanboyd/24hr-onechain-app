CREATE TABLE "bank_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"company_id" text NOT NULL,
	"bank" text NOT NULL,
	"branch" text,
	"account_name" text NOT NULL,
	"number" text NOT NULL,
	"currency" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"by_user_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cash_entries" ADD COLUMN "bank_account_id" text;--> statement-breakpoint
ALTER TABLE "cash_entries" ADD COLUMN "bank_account" text;--> statement-breakpoint
ALTER TABLE "trip_payments" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "trip_payments" ADD COLUMN "method" text;--> statement-breakpoint
ALTER TABLE "trip_payments" ADD COLUMN "paid_on" text;--> statement-breakpoint
ALTER TABLE "trip_payments" ADD COLUMN "cleared_on" text;--> statement-breakpoint
ALTER TABLE "warehouse_expenses" ADD COLUMN "detail" text;