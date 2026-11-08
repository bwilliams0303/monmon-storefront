ALTER TABLE "collections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "credit_leftovers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "discount_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "images" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "klaviyo_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "newsletter_signups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "package_presets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "password_reset_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_collections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rate_limit_hits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "return_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "return_labels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "returns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "stock_holds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "thank_you_offer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "variants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "welcome_offer_claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Backstop RLS: no policy for anyone except the app's own roles, so any other database role
-- (for example Neon's Data API roles `anonymous` and `authenticated`) sees and changes nothing.
-- RLS is ENABLED, not FORCED, so the table owner (the migration role) still bypasses it.
-- The deployed site connects as the non-owner role `monmon_app` (scripts/db/app-role.sql), which
-- RLS would lock out too, so it gets one explicit allow-everything policy per table.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'monmon_app') THEN
    -- Local and CI databases have no app role yet; the app-role script later sets its login.
    CREATE ROLE monmon_app NOLOGIN;
  END IF;
END
$$;--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY IF EXISTS app_access ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY app_access ON public.%I AS PERMISSIVE FOR ALL TO monmon_app USING (true) WITH CHECK (true)',
      t
    );
  END LOOP;
END
$$;--> statement-breakpoint
-- Nothing is granted to PUBLIC. The owner and monmon_app hold their own explicit grants.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
