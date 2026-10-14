ALTER TABLE "orders" ADD COLUMN "view_token" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_view_token_unique" UNIQUE("view_token");