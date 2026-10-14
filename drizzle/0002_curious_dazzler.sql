CREATE TABLE "package_presets" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"length_in" numeric(6, 2) NOT NULL,
	"width_in" numeric(6, 2) NOT NULL,
	"height_in" numeric(6, 2) NOT NULL,
	"weight_oz" numeric(7, 2) NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "package_presets_positive" CHECK ("package_presets"."length_in" > 0 AND "package_presets"."width_in" > 0 AND "package_presets"."height_in" > 0 AND "package_presets"."weight_oz" > 0)
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shippo_transaction_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "label_carrier" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "label_service" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "label_cost_cents" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "label_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipped_email_sent_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "package_presets_single_default_idx" ON "package_presets" USING btree ("is_default") WHERE "package_presets"."is_default";--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shippo_transaction_id_unique" UNIQUE("shippo_transaction_id");