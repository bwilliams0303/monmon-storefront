CREATE TYPE "public"."fulfillment_status" AS ENUM('unfulfilled', 'on_hold', 'shipped', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('paid', 'partially_refunded', 'refunded');--> statement-breakpoint
DROP INDEX "orders_status_idx";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_status" "payment_status" DEFAULT 'paid' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "fulfillment_status" "fulfillment_status" DEFAULT 'unfulfilled' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "package_preset_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_package_preset_id_package_presets_id_fk" FOREIGN KEY ("package_preset_id") REFERENCES "public"."package_presets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_payment_status_idx" ON "orders" USING btree ("payment_status");--> statement-breakpoint
CREATE INDEX "orders_fulfillment_status_idx" ON "orders" USING btree ("fulfillment_status");--> statement-breakpoint
-- Backfill from the old single status (and shipped_at) before it is dropped.
UPDATE "orders" SET
	"payment_status" = (CASE "status"
		WHEN 'refunded' THEN 'refunded'
		WHEN 'partially_refunded' THEN 'partially_refunded'
		ELSE 'paid'
	END)::"payment_status",
	"fulfillment_status" = (CASE
		WHEN "status" = 'shipped' THEN 'shipped'
		WHEN "status" = 'canceled' THEN 'canceled'
		WHEN "status" = 'refunded' THEN CASE WHEN "shipped_at" IS NOT NULL THEN 'shipped' ELSE 'canceled' END
		WHEN "status" = 'partially_refunded' THEN CASE WHEN "shipped_at" IS NOT NULL THEN 'shipped' ELSE 'unfulfilled' END
		ELSE 'unfulfilled'
	END)::"fulfillment_status",
	"customer_name" = NULLIF(btrim("shipping_address"->>'name'), '');--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN "status";--> statement-breakpoint
DROP TYPE "public"."order_status";