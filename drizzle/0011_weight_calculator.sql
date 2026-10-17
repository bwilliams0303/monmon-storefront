ALTER TABLE "order_items" ADD COLUMN "weight_oz" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "length_in" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "width_in" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "height_in" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "actual_weight_oz" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "package_presets" ADD COLUMN "max_contents_oz" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "return_labels" ADD COLUMN "contents" jsonb;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "weight_oz" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "length_in" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "width_in" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "height_in" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "package_presets" ADD CONSTRAINT "package_presets_max_contents_positive" CHECK ("package_presets"."max_contents_oz" IS NULL OR "package_presets"."max_contents_oz" > 0);--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_weight_positive" CHECK ("variants"."weight_oz" IS NULL OR "variants"."weight_oz" > 0);--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_size_positive" CHECK (("variants"."length_in" IS NULL OR "variants"."length_in" > 0) AND ("variants"."width_in" IS NULL OR "variants"."width_in" > 0) AND ("variants"."height_in" IS NULL OR "variants"."height_in" > 0));