CREATE TYPE "public"."return_reason" AS ENUM('changed_mind', 'damaged', 'wrong_item', 'other');--> statement-breakpoint
CREATE TYPE "public"."return_resolution" AS ENUM('store_credit', 'card_refund');--> statement-breakpoint
CREATE TABLE "credit_leftovers" (
	"order_id" integer PRIMARY KEY NOT NULL,
	"discount_code_id" integer,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "return_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"return_id" integer NOT NULL,
	"order_item_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "return_items_quantity_positive" CHECK ("return_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "return_labels" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"request_id" uuid NOT NULL,
	"admin_email" text NOT NULL,
	"claimed_at" timestamp with time zone,
	"shippo_transaction_id" text,
	"carrier" text,
	"service" text,
	"cost_cents" integer,
	"tracking_number" text,
	"tracking_url" text,
	"label_url" text,
	"email_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "return_labels_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "return_labels_shippo_transaction_id_unique" UNIQUE("shippo_transaction_id")
);
--> statement-breakpoint
CREATE TABLE "returns" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"request_id" uuid NOT NULL,
	"refund_key" uuid DEFAULT gen_random_uuid() NOT NULL,
	"admin_email" text NOT NULL,
	"reason" "return_reason" NOT NULL,
	"resolution" "return_resolution" NOT NULL,
	"item_cents" integer NOT NULL,
	"discount_cents" integer NOT NULL,
	"tax_cents" integer NOT NULL,
	"shipping_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer NOT NULL,
	"note" text,
	"restock" boolean NOT NULL,
	"restocked" boolean DEFAULT false NOT NULL,
	"discount_code_id" integer,
	"stripe_refund_id" text,
	"claimed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"email_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "returns_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "returns_refund_key_unique" UNIQUE("refund_key"),
	CONSTRAINT "returns_amounts_nonnegative" CHECK ("returns"."item_cents" >= 0 AND "returns"."discount_cents" >= 0 AND "returns"."tax_cents" >= 0 AND "returns"."shipping_cents" >= 0 AND "returns"."total_cents" >= 0),
	CONSTRAINT "returns_one_payout" CHECK (NOT ("returns"."discount_code_id" IS NOT NULL AND "returns"."stripe_refund_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "credit_leftovers" ADD CONSTRAINT "credit_leftovers_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_leftovers" ADD CONSTRAINT "credit_leftovers_discount_code_id_discount_codes_id_fk" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_return_id_returns_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."returns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_labels" ADD CONSTRAINT "return_labels_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "returns" ADD CONSTRAINT "returns_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "returns" ADD CONSTRAINT "returns_discount_code_id_discount_codes_id_fk" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "return_items_return_item_idx" ON "return_items" USING btree ("return_id","order_item_id");--> statement-breakpoint
CREATE INDEX "return_items_order_item_id_idx" ON "return_items" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "return_labels_order_id_idx" ON "return_labels" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "returns_order_id_idx" ON "returns" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "returns_discount_code_id_idx" ON "returns" USING btree ("discount_code_id");--> statement-breakpoint
-- Hand-written: more units can never be returned than were bought, even when many requests run at
-- once. The trigger locks the order item's row, so concurrent inserts take turns and each sees the
-- earlier ones. (drizzle-kit cannot generate triggers, so this part is not in the schema file.)
CREATE FUNCTION "return_items_check_quantity"() RETURNS trigger AS $$
DECLARE
	bought integer;
	already integer;
BEGIN
	SELECT "quantity" INTO bought FROM "order_items" WHERE "id" = NEW."order_item_id" FOR UPDATE;
	SELECT COALESCE(SUM("quantity"), 0) INTO already FROM "return_items"
		WHERE "order_item_id" = NEW."order_item_id" AND "id" <> NEW."id";
	IF already + NEW."quantity" > bought THEN
		RAISE EXCEPTION 'More units returned than bought for order item %', NEW."order_item_id"
			USING ERRCODE = 'check_violation';
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "return_items_check_quantity" BEFORE INSERT OR UPDATE OF "quantity", "order_item_id" ON "return_items"
	FOR EACH ROW EXECUTE FUNCTION "return_items_check_quantity"();
