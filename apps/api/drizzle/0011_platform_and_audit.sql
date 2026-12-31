CREATE TABLE "platform_admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"name" varchar(150) NOT NULL,
	"password_hash" text,
	"mfa_secret_encrypted" text,
	"mfa_confirmed_at" timestamp with time zone,
	"mfa_last_step" bigint,
	"enrollment_token_hash" text,
	"enrollment_expires_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_admins_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "platform_impersonations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"reason" varchar(500) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" varchar(20) NOT NULL,
	"actor_id" uuid,
	"actor_label" varchar(255),
	"store_id" uuid,
	"action" varchar(80) NOT NULL,
	"target_type" varchar(40),
	"target_id" varchar(64),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "plan" varchar(30) DEFAULT 'STANDARD' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "moderation_hold" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "size_bytes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_impersonations" ADD CONSTRAINT "platform_impersonations_admin_id_platform_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."platform_admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_impersonations" ADD CONSTRAINT "platform_impersonations_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_admin_id_platform_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."platform_admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_impersonations_lookup_idx" ON "platform_impersonations" USING btree ("admin_id","store_id");--> statement-breakpoint
CREATE INDEX "platform_sessions_admin_idx" ON "platform_sessions" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "audit_logs_store_idx" ON "audit_logs" USING btree ("store_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_logs_time_idx" ON "audit_logs" USING btree ("occurred_at");
--> statement-breakpoint
-- The platform team acts across stores. Like the store scope, the platform
-- scope is set by the application for one transaction only.
CREATE FUNCTION app_is_platform() RETURNS boolean
	LANGUAGE sql STABLE
	AS $$ SELECT coalesce(nullif(current_setting('app.platform_admin_id', true), '') IS NOT NULL, false) $$;
--> statement-breakpoint
CREATE POLICY "stores_platform_read" ON "stores" FOR SELECT USING (app_is_platform());--> statement-breakpoint
CREATE POLICY "stores_platform_update" ON "stores" FOR UPDATE USING (app_is_platform()) WITH CHECK (app_is_platform());--> statement-breakpoint
CREATE POLICY "products_platform_read" ON "products" FOR SELECT USING (app_is_platform());--> statement-breakpoint
CREATE POLICY "products_platform_update" ON "products" FOR UPDATE USING (app_is_platform()) WITH CHECK (app_is_platform());--> statement-breakpoint
CREATE POLICY "orders_platform_read" ON "orders" FOR SELECT USING (app_is_platform());--> statement-breakpoint
CREATE POLICY "product_images_platform_read" ON "product_images" FOR SELECT USING (app_is_platform());--> statement-breakpoint
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "audit_logs_insert" ON "audit_logs" FOR INSERT
	WITH CHECK (app_is_platform() OR "store_id" = app_current_store_id());--> statement-breakpoint
CREATE POLICY "audit_logs_platform_read" ON "audit_logs" FOR SELECT USING (app_is_platform());--> statement-breakpoint
-- Append only, for everyone, the owner of the table included.
CREATE FUNCTION audit_logs_immutable() RETURNS trigger
	LANGUAGE plpgsql
	AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE ON "audit_logs"
	FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();--> statement-breakpoint
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON "audit_logs"
	FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_immutable();--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs" FROM baglu_app;
