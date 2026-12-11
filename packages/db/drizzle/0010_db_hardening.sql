-- Database hardening (docs/specs/database.md). Hand-written, like 0009.
-- §2 score scale
ALTER TABLE "audits" ADD COLUMN "score_model" text DEFAULT 'quick-2026-10' NOT NULL;--> statement-breakpoint
ALTER TABLE "audits" ADD CONSTRAINT "audits_score_range_ck" CHECK ("audits"."score" between 0 and 100);--> statement-breakpoint
ALTER TABLE "research_audits" ADD COLUMN "score_model" text;--> statement-breakpoint
ALTER TABLE "research_audits" ADD CONSTRAINT "research_audits_score_range_ck" CHECK (
  coalesce("seo_score", 0) between 0 and 100 and coalesce("aio_score", 0) between 0 and 100
  and coalesce("uiux_score", 0) between 0 and 100 and coalesce("brand_score", 0) between 0 and 100
  and coalesce("overall_score", 0) between 0 and 100);--> statement-breakpoint
-- §3 AI drafting approval queue
ALTER TABLE "content_assets" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_assets" ADD CONSTRAINT "content_assets_status_ck" CHECK ("content_assets"."status" in ('draft','approved','exported'));--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"content_asset_id" text,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_tokens_ck" CHECK ("input_tokens" >= 0 and "output_tokens" >= 0)
);--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_content_asset_id_content_assets_id_fk" FOREIGN KEY ("content_asset_id") REFERENCES "public"."content_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_org_created_idx" ON "ai_usage" USING btree ("organization_id","created_at");--> statement-breakpoint
-- §4 session revocation
ALTER TABLE "sessions" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "revoked_reason" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_revoked_reason_ck" CHECK ("sessions"."revoked_reason" is null or "sessions"."revoked_reason" in ('logout','logout_all','password_reset','membership_removed','admin'));--> statement-breakpoint
CREATE INDEX "sessions_user_active_idx" ON "sessions" USING btree ("user_id") WHERE revoked_at is null;--> statement-breakpoint
-- §5 indexes
DROP INDEX IF EXISTS "audits_org_idx";--> statement-breakpoint
CREATE INDEX "audits_org_created_idx" ON "audits" USING btree ("organization_id","created_at");--> statement-breakpoint
DROP INDEX IF EXISTS "content_org_idx";--> statement-breakpoint
CREATE INDEX "content_org_created_idx" ON "content_assets" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "content_org_status_created_idx" ON "content_assets" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "calendar_content_asset_idx" ON "calendar_items" USING btree ("content_asset_id");--> statement-breakpoint
CREATE INDEX "compliance_alerts_account_open_idx" ON "compliance_alerts" USING btree ("account_id") WHERE resolved_at is null;--> statement-breakpoint
CREATE INDEX "remediation_org_finding_created_idx" ON "remediation_logs" USING btree ("organization_id","finding_id","created_at");
