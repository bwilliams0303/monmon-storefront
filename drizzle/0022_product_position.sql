ALTER TABLE "products" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Keep the store's order as it is today (newest first) so nothing moves on deploy.
UPDATE "products" SET "position" = ranked."rn" FROM (SELECT "id", (row_number() OVER (ORDER BY "created_at" DESC, "id" DESC) - 1)::integer AS "rn" FROM "products") AS ranked WHERE "products"."id" = ranked."id";
