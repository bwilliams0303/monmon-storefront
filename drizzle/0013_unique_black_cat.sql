ALTER TYPE "public"."discount_kind" ADD VALUE 'welcome';--> statement-breakpoint
CREATE TABLE "welcome_offer_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"email_hash" text NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"discount_code_id" integer,
	CONSTRAINT "welcome_offer_claims_email_hash_unique" UNIQUE("email_hash")
);
--> statement-breakpoint
ALTER TABLE "discount_codes" ADD COLUMN "issued_to_customer_id" integer;--> statement-breakpoint
ALTER TABLE "welcome_offer_claims" ADD CONSTRAINT "welcome_offer_claims_discount_code_id_discount_codes_id_fk" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_issued_to_customer_id_customers_id_fk" FOREIGN KEY ("issued_to_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;