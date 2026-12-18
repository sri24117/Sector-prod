CREATE TABLE IF NOT EXISTS "campaign_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"kind" text DEFAULT 'monthly_pack' NOT NULL,
	"name" text NOT NULL,
	"objective" text NOT NULL,
	"audience" text NOT NULL,
	"lifecycle" text DEFAULT 'active' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"period" text NOT NULL,
	"template_key" text NOT NULL,
	"delivery_mode" text NOT NULL,
	"brief" jsonb NOT NULL,
	"brief_revision" integer DEFAULT 1 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_group_lifecycle_ck" CHECK ("campaign_groups"."lifecycle" in ('active','archived')),
	CONSTRAINT "campaign_group_mode_ck" CHECK ("campaign_groups"."delivery_mode" in ('scripts_only','concierge_rendered')),
	CONSTRAINT "campaign_group_template_ck" CHECK ("campaign_groups"."kind" = 'monthly_pack' and "campaign_groups"."template_key" = 'seven_asset_v1')
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pack_artifact_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"deliverable_id" text NOT NULL,
	"version" integer NOT NULL,
	"source_copy_review_id" text NOT NULL,
	"brief_revision" integer NOT NULL,
	"asset_revision" integer NOT NULL,
	"files" jsonb NOT NULL,
	"manifest_fingerprint" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"production_note" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pack_deliverables" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"campaign_group_id" text NOT NULL,
	"slot_key" text NOT NULL,
	"type" text NOT NULL,
	"source_asset_id" text,
	"quoted_beneficiary_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"assignee_user_id" text,
	"due_date" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pack_delivery_records" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"deliverable_id" text NOT NULL,
	"delivery_kind" text NOT NULL,
	"material_review_id" text NOT NULL,
	"artifact_version_id" text,
	"delivered_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" text NOT NULL,
	"delivery_reference" text NOT NULL,
	"eligibility_at_record_time" jsonb NOT NULL,
	"supersedes_id" text,
	"correction_reason" text,
	CONSTRAINT "pack_delivery_kind_ck" CHECK ("pack_delivery_records"."delivery_kind" in ('text','files'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pack_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"campaign_group_id" text NOT NULL,
	"deliverable_id" text,
	"stage" text NOT NULL,
	"decision" text NOT NULL,
	"brief_revision" integer NOT NULL,
	"asset_id" text,
	"asset_revision" integer,
	"asset_fingerprint" text,
	"artifact_version_id" text,
	"artifact_fingerprint" text,
	"snapshot" jsonb NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text,
	CONSTRAINT "pack_review_stage_ck" CHECK (("pack_reviews"."stage" = 'brief' and "pack_reviews"."deliverable_id" is null) or ("pack_reviews"."stage" in ('copy','final') and "pack_reviews"."deliverable_id" is not null)),
	CONSTRAINT "pack_review_decision_ck" CHECK ("pack_reviews"."decision" in ('approved','changes_requested','withdrawn'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_request_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"operation" text NOT NULL,
	"request_key_hash" text NOT NULL,
	"request_body_hash" text NOT NULL,
	"result_ids" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Candidate keys must precede the composite foreign keys (Drizzle 0.28 emits indexes last).
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_group_id_org" ON "campaign_groups" USING btree ("id","organization_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_artifact_id_org" ON "pack_artifact_versions" USING btree ("id","organization_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_artifact_version_unique" ON "pack_artifact_versions" USING btree ("deliverable_id","version");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_item_id_org" ON "pack_deliverables" USING btree ("id","organization_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_slot_unique" ON "pack_deliverables" USING btree ("campaign_group_id","slot_key");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_source_unique" ON "pack_deliverables" USING btree ("campaign_group_id","source_asset_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_delivery_successor_unique" ON "pack_delivery_records" USING btree ("supersedes_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_delivery_initial_unique" ON "pack_delivery_records" USING btree ("deliverable_id","material_review_id") WHERE "pack_delivery_records"."supersedes_id" is null;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pack_review_id_org" ON "pack_reviews" USING btree ("id","organization_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "workflow_receipt_unique" ON "workflow_request_receipts" USING btree ("organization_id","operation","request_key_hash");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "content_id_org_unique" ON "content_assets" USING btree ("id","organization_id");
DO $$ BEGIN
 ALTER TABLE "campaign_groups" ADD CONSTRAINT "campaign_groups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_artifact_versions" ADD CONSTRAINT "pack_artifact_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_artifact_versions" ADD CONSTRAINT "pack_artifact_versions_deliverable_id_organization_id_pack_deliverables_id_organization_id_fk" FOREIGN KEY ("deliverable_id","organization_id") REFERENCES "public"."pack_deliverables"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_artifact_versions" ADD CONSTRAINT "pack_artifact_versions_source_copy_review_id_organization_id_pack_reviews_id_organization_id_fk" FOREIGN KEY ("source_copy_review_id","organization_id") REFERENCES "public"."pack_reviews"("id","organization_id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_deliverables" ADD CONSTRAINT "pack_deliverables_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_deliverables" ADD CONSTRAINT "pack_deliverables_campaign_group_id_organization_id_campaign_groups_id_organization_id_fk" FOREIGN KEY ("campaign_group_id","organization_id") REFERENCES "public"."campaign_groups"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_deliverables" ADD CONSTRAINT "pack_deliverables_source_asset_id_organization_id_content_assets_id_organization_id_fk" FOREIGN KEY ("source_asset_id","organization_id") REFERENCES "public"."content_assets"("id","organization_id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_deliverables" ADD CONSTRAINT "pack_deliverables_assignee_user_id_organization_id_memberships_user_id_organization_id_fk" FOREIGN KEY ("assignee_user_id","organization_id") REFERENCES "public"."memberships"("user_id","organization_id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_delivery_records" ADD CONSTRAINT "pack_delivery_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_delivery_records" ADD CONSTRAINT "pack_delivery_records_supersedes_id_pack_delivery_records_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."pack_delivery_records"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_delivery_records" ADD CONSTRAINT "pack_delivery_records_deliverable_id_organization_id_pack_deliverables_id_organization_id_fk" FOREIGN KEY ("deliverable_id","organization_id") REFERENCES "public"."pack_deliverables"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_delivery_records" ADD CONSTRAINT "pack_delivery_records_material_review_id_organization_id_pack_reviews_id_organization_id_fk" FOREIGN KEY ("material_review_id","organization_id") REFERENCES "public"."pack_reviews"("id","organization_id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_delivery_records" ADD CONSTRAINT "pack_delivery_records_artifact_version_id_organization_id_pack_artifact_versions_id_organization_id_fk" FOREIGN KEY ("artifact_version_id","organization_id") REFERENCES "public"."pack_artifact_versions"("id","organization_id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_reviews" ADD CONSTRAINT "pack_reviews_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_reviews" ADD CONSTRAINT "pack_reviews_campaign_group_id_organization_id_campaign_groups_id_organization_id_fk" FOREIGN KEY ("campaign_group_id","organization_id") REFERENCES "public"."campaign_groups"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pack_reviews" ADD CONSTRAINT "pack_reviews_deliverable_id_organization_id_pack_deliverables_id_organization_id_fk" FOREIGN KEY ("deliverable_id","organization_id") REFERENCES "public"."pack_deliverables"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "workflow_request_receipts" ADD CONSTRAINT "workflow_request_receipts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_group_org_idx" ON "campaign_groups" USING btree ("organization_id","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pack_artifact_org_idx" ON "pack_artifact_versions" USING btree ("organization_id","deliverable_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pack_item_org_idx" ON "pack_deliverables" USING btree ("organization_id","campaign_group_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pack_delivery_org_idx" ON "pack_delivery_records" USING btree ("organization_id","deliverable_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pack_review_org_idx" ON "pack_reviews" USING btree ("organization_id","campaign_group_id");--> statement-breakpoint
