-- The public storefront is anonymous, so there is no signed-in user whose
-- membership could reveal a store. A public request names the store it wants by
-- slug; only an ACTIVE store matching that exact slug becomes visible, and only
-- for the transaction that set it. Rows of the store's own tables still need
-- the store scope, which the application sets after the lookup.
CREATE FUNCTION app_public_store_slug() RETURNS text
	LANGUAGE sql STABLE
	AS $$ SELECT NULLIF(current_setting('app.public_store_slug', true), '') $$;
--> statement-breakpoint
CREATE POLICY "stores_public_lookup" ON "stores"
	FOR SELECT
	USING ("slug" = app_public_store_slug() AND "status" = 'ACTIVE');
