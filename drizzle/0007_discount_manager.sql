CREATE TYPE "public"."discount_kind" AS ENUM('promo', 'thank_you', 'store_credit');--> statement-breakpoint
CREATE TABLE "thank_you_offer" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"percent_off" integer,
	"amount_off_cents" integer,
	"valid_days" integer DEFAULT 60 NOT NULL,
	"stripe_coupon_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "thank_you_offer_single_row" CHECK ("thank_you_offer"."id" = 1),
	CONSTRAINT "thank_you_offer_exactly_one_discount" CHECK (("thank_you_offer"."percent_off" IS NOT NULL) <> ("thank_you_offer"."amount_off_cents" IS NOT NULL)),
	CONSTRAINT "thank_you_offer_percent_range" CHECK ("thank_you_offer"."percent_off" IS NULL OR "thank_you_offer"."percent_off" BETWEEN 1 AND 100),
	CONSTRAINT "thank_you_offer_amount_positive" CHECK ("thank_you_offer"."amount_off_cents" IS NULL OR "thank_you_offer"."amount_off_cents" > 0),
	CONSTRAINT "thank_you_offer_valid_days_range" CHECK ("thank_you_offer"."valid_days" BETWEEN 1 AND 3650)
);
--> statement-breakpoint
ALTER TABLE "discount_codes" ADD COLUMN "kind" "discount_kind" DEFAULT 'promo' NOT NULL;--> statement-breakpoint
ALTER TABLE "discount_codes" ADD COLUMN "source_order_id" integer;--> statement-breakpoint
ALTER TABLE "discount_codes" ADD COLUMN "activates_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "discount_codes" ADD COLUMN "deactivated_reason" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_code_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_code" text;--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_source_order_id_orders_id_fk" FOREIGN KEY ("source_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_code_id_discount_codes_id_fk" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "discount_codes_stripe_promotion_code_id_idx" ON "discount_codes" USING btree ("stripe_promotion_code_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_codes_one_thank_you_per_order_idx" ON "discount_codes" USING btree ("source_order_id") WHERE "discount_codes"."kind" = 'thank_you';--> statement-breakpoint
CREATE INDEX "discount_codes_due_idx" ON "discount_codes" USING btree ("activates_at") WHERE "discount_codes"."active" = false AND "discount_codes"."deactivated_reason" IS NULL;--> statement-breakpoint
CREATE INDEX "orders_discount_code_id_idx" ON "orders" USING btree ("discount_code_id");--> statement-breakpoint
-- The thank-you offer starts on: 10% off, valid for 60 days. Its Stripe coupon is created with the first code.
INSERT INTO "thank_you_offer" ("id", "enabled", "percent_off", "valid_days") VALUES (1, true, 10, 60) ON CONFLICT ("id") DO NOTHING;
