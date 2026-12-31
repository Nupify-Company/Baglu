CREATE TYPE "public"."option_kind" AS ENUM('GENERIC', 'SIZE_BR');--> statement-breakpoint
CREATE TYPE "public"."product_condition" AS ENUM('NEW', 'USED');--> statement-breakpoint
CREATE TABLE "product_option_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"kind" "option_kind" DEFAULT 'GENERIC' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "option_groups_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "option_groups_position_check" CHECK ("product_option_groups"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_option_values" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"value" varchar(60) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "option_values_group_id_uq" UNIQUE("store_id","group_id","id"),
	CONSTRAINT "option_values_position_check" CHECK ("product_option_values"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "variant_options" (
	"store_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"option_value_id" uuid NOT NULL,
	CONSTRAINT "variant_options_store_id_variant_id_group_id_pk" PRIMARY KEY("store_id","variant_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "variants_product_size_uq";--> statement-breakpoint
ALTER TABLE "products" DROP CONSTRAINT "products_price_finite_check";--> statement-breakpoint
ALTER TABLE "products" DROP CONSTRAINT "products_price_check";--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "variants_size_check";--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "variants_price_finite_check";--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "variants_price_check";--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "suggested_option_groups" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "attribute_fields" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "sku" varchar(100);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "condition" "product_condition" DEFAULT 'NEW' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "warranty" varchar(200);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "price_cents" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "price_on_request" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "compare_at_price_cents" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "attributes" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "combination_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "price_override_cents" integer;--> statement-breakpoint
ALTER TABLE "product_option_groups" ADD CONSTRAINT "product_option_groups_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_option_groups" ADD CONSTRAINT "option_groups_product_fk" FOREIGN KEY ("store_id","product_id") REFERENCES "public"."products"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_option_values" ADD CONSTRAINT "product_option_values_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_option_values" ADD CONSTRAINT "option_values_group_fk" FOREIGN KEY ("store_id","group_id") REFERENCES "public"."product_option_groups"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_options" ADD CONSTRAINT "variant_options_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_options" ADD CONSTRAINT "variant_options_variant_fk" FOREIGN KEY ("store_id","variant_id") REFERENCES "public"."product_variants"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_options" ADD CONSTRAINT "variant_options_value_fk" FOREIGN KEY ("store_id","group_id","option_value_id") REFERENCES "public"."product_option_values"("store_id","group_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "option_groups_product_name_uq" ON "product_option_groups" USING btree ("store_id","product_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "option_values_group_value_uq" ON "product_option_values" USING btree ("store_id","group_id",lower("value"));--> statement-breakpoint
-- Carry existing data over to the generic model. RLS is forced on these tables,
-- so it is lifted only for this backfill and restored right after.
ALTER TABLE "products" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_variants" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "products" SET "price_cents" = round("price" * 100)::integer, "compare_at_price_cents" = CASE WHEN "compare_at_price" IS NULL THEN NULL ELSE round("compare_at_price" * 100)::integer END;--> statement-breakpoint
UPDATE "product_variants" SET "price_override_cents" = CASE WHEN "price_override" IS NULL THEN NULL ELSE round("price_override" * 100)::integer END;--> statement-breakpoint
INSERT INTO "product_option_groups" ("store_id", "product_id", "name", "kind") SELECT DISTINCT "store_id", "product_id", 'Tamanho', 'SIZE_BR'::"option_kind" FROM "product_variants";--> statement-breakpoint
INSERT INTO "product_option_values" ("store_id", "group_id", "value") SELECT DISTINCT v."store_id", g."id", CASE WHEN v."size_br" = trunc(v."size_br") THEN trunc(v."size_br")::text ELSE v."size_br"::text END FROM "product_variants" v JOIN "product_option_groups" g ON g."store_id" = v."store_id" AND g."product_id" = v."product_id";--> statement-breakpoint
INSERT INTO "variant_options" ("store_id", "variant_id", "group_id", "option_value_id") SELECT v."store_id", v."id", g."id", ov."id" FROM "product_variants" v JOIN "product_option_groups" g ON g."store_id" = v."store_id" AND g."product_id" = v."product_id" JOIN "product_option_values" ov ON ov."store_id" = g."store_id" AND ov."group_id" = g."id" AND ov."value" = CASE WHEN v."size_br" = trunc(v."size_br") THEN trunc(v."size_br")::text ELSE v."size_br"::text END;--> statement-breakpoint
UPDATE "product_variants" v SET "combination_key" = vo."option_value_id"::text FROM "variant_options" vo WHERE vo."store_id" = v."store_id" AND vo."variant_id" = v."id";--> statement-breakpoint
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_variants" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "gender";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "price";--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "compare_at_price";--> statement-breakpoint
ALTER TABLE "product_variants" DROP COLUMN "size_br";--> statement-breakpoint
ALTER TABLE "product_variants" DROP COLUMN "price_override";--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_store_sku_uq" UNIQUE("store_id","sku");--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_product_combination_uq" UNIQUE("store_id","product_id","combination_key");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_price_check" CHECK (("products"."price_on_request" AND "products"."price_cents" IS NULL AND "products"."compare_at_price_cents" IS NULL) OR (NOT "products"."price_on_request" AND "products"."price_cents" IS NOT NULL AND "products"."price_cents" >= 0 AND ("products"."compare_at_price_cents" IS NULL OR "products"."compare_at_price_cents" >= "products"."price_cents")));--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_price_check" CHECK ("product_variants"."price_override_cents" IS NULL OR "product_variants"."price_override_cents" >= 0);--> statement-breakpoint
DROP TYPE "public"."shoe_gender";
ALTER TABLE "product_option_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_option_groups" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "product_option_groups_tenant_isolation" ON "product_option_groups"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());--> statement-breakpoint
ALTER TABLE "product_option_values" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_option_values" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "product_option_values_tenant_isolation" ON "product_option_values"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());--> statement-breakpoint
ALTER TABLE "variant_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "variant_options" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "variant_options_tenant_isolation" ON "variant_options"
	USING ("store_id" = app_current_store_id())
	WITH CHECK ("store_id" = app_current_store_id());
