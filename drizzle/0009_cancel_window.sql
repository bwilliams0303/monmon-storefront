ALTER TABLE "orders" ADD COLUMN "cancel_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "canceled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_refund_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_email_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "store_credit_return_code_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_store_credit_return_code_id_discount_codes_id_fk" FOREIGN KEY ("store_credit_return_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;