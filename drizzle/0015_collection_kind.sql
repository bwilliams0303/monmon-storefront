CREATE TYPE "public"."collection_kind" AS ENUM('print', 'cut', 'other');--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "kind" "collection_kind" DEFAULT 'other' NOT NULL;--> statement-breakpoint
INSERT INTO "collections" ("slug", "name", "kind") VALUES ('women', 'Women', 'cut'), ('men', 'Men', 'cut'), ('kids', 'Kids', 'cut'), ('baby', 'Baby', 'cut'), ('dog', 'Dog', 'cut') ON CONFLICT ("slug") DO UPDATE SET "kind" = 'cut';--> statement-breakpoint
UPDATE "collections" SET "kind" = 'print' WHERE "slug" IN ('blossom', 'alpine-deer', 'pine-and-ornament');--> statement-breakpoint
