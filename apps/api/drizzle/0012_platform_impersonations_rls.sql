-- An impersonation row is visible and changeable only to the platform admin it
-- belongs to, set by the application for one transaction only.
CREATE FUNCTION app_platform_admin_id() RETURNS uuid
	LANGUAGE sql STABLE
	AS $$ SELECT nullif(current_setting('app.platform_admin_id', true), '')::uuid $$;
--> statement-breakpoint
ALTER TABLE "platform_impersonations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "platform_impersonations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "platform_impersonations_own" ON "platform_impersonations"
	USING ("admin_id" = app_platform_admin_id())
	WITH CHECK ("admin_id" = app_platform_admin_id());
