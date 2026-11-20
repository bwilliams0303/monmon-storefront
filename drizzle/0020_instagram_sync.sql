CREATE TABLE "instagram_auth" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"token_encrypted" text NOT NULL,
	"refreshed_at" timestamp with time zone NOT NULL,
	"seed_hash" text,
	"last_sync_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "instagram_auth" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "social_posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"ig_media_id" text NOT NULL,
	"permalink" text NOT NULL,
	"media_type" text NOT NULL,
	"url_400" text NOT NULL,
	"url_800" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_posts_ig_media_id_unique" UNIQUE("ig_media_id")
);
--> statement-breakpoint
ALTER TABLE "social_posts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Same backstop as 0019: one policy per table, for the site's own role only (src/lib/db/rls.test.ts).
CREATE POLICY app_access ON "instagram_auth" AS PERMISSIVE FOR ALL TO monmon_app USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY app_access ON "social_posts" AS PERMISSIVE FOR ALL TO monmon_app USING (true) WITH CHECK (true);