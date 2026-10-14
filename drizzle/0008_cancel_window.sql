ALTER TABLE "orders" ADD COLUMN "cancel_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "canceled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_refund_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_email_sent_at" timestamp with time zone;