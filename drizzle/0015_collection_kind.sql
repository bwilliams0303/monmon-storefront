CREATE TYPE "public"."collection_kind" AS ENUM('print', 'cut', 'other');--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "kind" "collection_kind" DEFAULT 'other' NOT NULL;--> statement-breakpoint
UPDATE "collections" SET "kind" = 'cut' WHERE "slug" IN ('women', 'men', 'kids', 'baby', 'dog');--> statement-breakpoint
UPDATE "collections" SET "kind" = 'print' WHERE "slug" IN ('blossom', 'alpine-deer', 'pine-and-ornament');--> statement-breakpoint
INSERT INTO "collections" ("slug", "name", "kind") VALUES ('dog', 'Dog', 'cut') ON CONFLICT ("slug") DO NOTHING;
