ALTER TABLE "store_settings" ADD COLUMN "payment_methods" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "delivery_info" text;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "opening_hours" jsonb;