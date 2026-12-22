-- V3-87: the stock card of the client sheet. The running average is worked out from stock_moves and shipments in date
-- order on every read (packages/api/src/stockcard.ts), so no existing row is changed or copied here: the "backfill" is
-- the read itself. A closed month stores its ending balance per company x warehouse x product; a customer return keeps
-- its own record (the cases come back as a stock move 'returned' whose ref is the sale). Safe to run more than once.
CREATE TABLE IF NOT EXISTS "stock_month_closes" (
	"warehouse_id" text NOT NULL,
	"month" text NOT NULL,
	"by_user_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_month_closes_warehouse_id_month_pk" PRIMARY KEY("warehouse_id","month")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stock_month_balances" (
	"entity_id" text NOT NULL,
	"warehouse_id" text NOT NULL,
	"product_id" text NOT NULL,
	"month" text NOT NULL,
	"qty" integer NOT NULL,
	"avg" double precision NOT NULL,
	"value" double precision NOT NULL,
	CONSTRAINT "stock_month_balances_entity_id_warehouse_id_product_id_month_pk" PRIMARY KEY("entity_id","warehouse_id","product_id","month")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_month_balances_wh_idx" ON "stock_month_balances" USING btree ("warehouse_id","month");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sale_returns" (
	"id" text PRIMARY KEY NOT NULL,
	"ref" text NOT NULL,
	"entity_id" text NOT NULL,
	"sale_id" text NOT NULL,
	"warehouse_id" text NOT NULL,
	"client_id" text,
	"at" timestamp with time zone NOT NULL,
	"lines" jsonb NOT NULL,
	"value" double precision NOT NULL,
	"currency" text NOT NULL,
	"refund" double precision DEFAULT 0 NOT NULL,
	"note" text,
	"by_user_id" text NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sale_returns_sale_idx" ON "sale_returns" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sale_returns_wh_idx" ON "sale_returns" USING btree ("warehouse_id","at");
