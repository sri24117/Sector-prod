ALTER TABLE "pack_delivery_records" RENAME COLUMN "created_at" TO "recorded_at";--> statement-breakpoint
ALTER TABLE "campaign_groups" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_deliverables" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;