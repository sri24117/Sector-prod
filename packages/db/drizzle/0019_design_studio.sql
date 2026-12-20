CREATE TABLE IF NOT EXISTS "brand_files" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"data" "bytea",
	"people" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "brand_files_kind_ck" CHECK ("brand_files"."kind" in ('logo','photo','guide','ai_picture'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "studio_designs" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"content_asset_id" text NOT NULL,
	"format" text NOT NULL,
	"slides" jsonb NOT NULL,
	"approved_brand" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "studio_designs_content_asset_id_unique" UNIQUE("content_asset_id"),
	CONSTRAINT "studio_designs_format_ck" CHECK ("studio_designs"."format" in ('poster','carousel','reel'))
);
--> statement-breakpoint
ALTER TABLE "media_jobs" ADD COLUMN "pages" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brand_files" ADD CONSTRAINT "brand_files_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "studio_designs" ADD CONSTRAINT "studio_designs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "studio_designs" ADD CONSTRAINT "studio_design_asset_fk" FOREIGN KEY ("content_asset_id","organization_id") REFERENCES "public"."content_assets"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brand_files_org_kind_idx" ON "brand_files" USING btree ("organization_id","kind","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "studio_designs_org_idx" ON "studio_designs" USING btree ("organization_id");