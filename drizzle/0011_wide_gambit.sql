ALTER TABLE "stock_holds" ADD COLUMN "client_key_hash" text;--> statement-breakpoint
CREATE INDEX "stock_holds_client_idx" ON "stock_holds" USING btree ("client_key_hash","status","expires_at");