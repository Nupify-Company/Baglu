CREATE TYPE "public"."store_type" AS ENUM('APPAREL_FOOTWEAR', 'ELECTRONICS', 'PERFUME');--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "store_type" "store_type" DEFAULT 'APPAREL_FOOTWEAR' NOT NULL;--> statement-breakpoint
-- The default only backfills rows that already exist; new stores must choose a type.
ALTER TABLE "stores" ALTER COLUMN "store_type" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "custom_domain" varchar(253);--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_custom_domain_unique" UNIQUE("custom_domain");