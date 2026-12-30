-- Runtime role: no login, not a superuser, cannot bypass row-level security.
-- The API session switches to it, so every query on a tenant table is filtered
-- by the policies below. Migrations and fixtures keep using the owner role.
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'baglu_app') THEN
		CREATE ROLE baglu_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
	END IF;
	IF NOT pg_has_role(current_user, 'baglu_app', 'USAGE') THEN
		EXECUTE format('GRANT baglu_app TO %I', current_user);
	END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO baglu_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO baglu_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO baglu_app;
--> statement-breakpoint
-- The request scope is set per transaction with set_config(..., true).
-- When it is not set the functions return NULL and no tenant row matches.
CREATE FUNCTION app_current_store_id() RETURNS uuid
	LANGUAGE sql STABLE
	AS $$ SELECT NULLIF(current_setting('app.current_store_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_current_user_id() RETURNS uuid
	LANGUAGE sql STABLE
	AS $$ SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid $$;
--> statement-breakpoint
ALTER TABLE "store_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "store_settings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "store_banners" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "store_banners" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "categories" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "product_categories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "product_categories" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "product_variants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "product_variants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "product_images" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "product_images" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_movements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_movements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "store_members" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "store_members" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stores" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stores" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "store_settings_tenant_isolation" ON "store_settings"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "store_banners_tenant_isolation" ON "store_banners"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "categories_tenant_isolation" ON "categories"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "products_tenant_isolation" ON "products"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "product_categories_tenant_isolation" ON "product_categories"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "product_variants_tenant_isolation" ON "product_variants"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "product_images_tenant_isolation" ON "product_images"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
CREATE POLICY "inventory_movements_tenant_isolation" ON "inventory_movements"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
-- A user may list their own memberships before choosing a store.
CREATE POLICY "store_members_tenant_isolation" ON "store_members"
	USING ("store_id" = app_current_store_id() OR "user_id" = app_current_user_id())
	WITH CHECK ("store_id" = app_current_store_id());
--> statement-breakpoint
-- A store is visible to its members (and to the active tenant scope).
CREATE POLICY "stores_tenant_isolation" ON "stores"
	USING (
		"id" = app_current_store_id()
		OR EXISTS (
			SELECT 1 FROM "store_members" m
			WHERE m."store_id" = "stores"."id" AND m."user_id" = app_current_user_id()
		)
	)
	WITH CHECK ("id" = app_current_store_id());
