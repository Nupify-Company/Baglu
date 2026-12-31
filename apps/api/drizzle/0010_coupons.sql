CREATE TYPE "public"."coupon_type" AS ENUM('PERCENT', 'FIXED');--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"code" varchar(40) NOT NULL,
	"type" "coupon_type" NOT NULL,
	"value" integer NOT NULL,
	"expires_at" timestamp with time zone,
	"max_uses" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_store_id_unique" UNIQUE("store_id","id"),
	CONSTRAINT "coupons_store_code_unique" UNIQUE("store_id","code"),
	CONSTRAINT "coupons_value_check" CHECK (("coupons"."type" = 'PERCENT' AND "coupons"."value" BETWEEN 1 AND 100) OR ("coupons"."type" = 'FIXED' AND "coupons"."value" > 0)),
	CONSTRAINT "coupons_usage_check" CHECK ("coupons"."used_count" >= 0 AND ("coupons"."max_uses" IS NULL OR ("coupons"."max_uses" > 0 AND "coupons"."used_count" <= "coupons"."max_uses")))
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "coupon_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "coupon_code" varchar(40);--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coupons_store_idx" ON "coupons" USING btree ("store_id","is_active");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_fk" FOREIGN KEY ("store_id","coupon_id") REFERENCES "public"."coupons"("store_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "coupons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coupons" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "coupons_tenant_isolation" ON "coupons"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
