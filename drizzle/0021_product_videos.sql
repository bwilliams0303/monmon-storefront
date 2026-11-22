CREATE TYPE "public"."video_upload_status" AS ENUM('uploading', 'processing', 'failed');--> statement-breakpoint
CREATE TABLE "video_uploads" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"variant_id" integer,
	"alt" text DEFAULT '' NOT NULL,
	"file_name" text NOT NULL,
	"source_key" text NOT NULL,
	"status" "video_upload_status" DEFAULT 'uploading' NOT NULL,
	"job_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "video_uploads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "images" ADD COLUMN "video_url" text;--> statement-breakpoint
ALTER TABLE "video_uploads" ADD CONSTRAINT "video_uploads_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_uploads" ADD CONSTRAINT "video_uploads_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "video_uploads_product_id_idx" ON "video_uploads" USING btree ("product_id");--> statement-breakpoint
-- Same backstop as 0019: one policy per table, for the site's own role only (src/lib/db/rls.test.ts).
CREATE POLICY app_access ON "video_uploads" AS PERMISSIVE FOR ALL TO monmon_app USING (true) WITH CHECK (true);
