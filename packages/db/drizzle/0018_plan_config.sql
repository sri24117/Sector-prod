CREATE TABLE IF NOT EXISTS "email_campaign_handoffs" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"content_asset_id" text NOT NULL,
	"revision" integer NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_handoff_provider_ck" CHECK ("email_campaign_handoffs"."provider" in ('mailchimp','brevo'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plan_configs" (
	"plan" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"monthly_price" integer NOT NULL,
	"annual_price" integer NOT NULL,
	"badge" text,
	"limits" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_configs_plan_ck" CHECK ("plan_configs"."plan" in ('free','starter','growth','pro')),
	CONSTRAINT "plan_configs_price_ck" CHECK ("plan_configs"."monthly_price" >= 0 and "plan_configs"."annual_price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "plan_requests" DROP CONSTRAINT "plan_requests_billing_cycle_ck";--> statement-breakpoint
ALTER TABLE "audits" ADD COLUMN "funder_trust" jsonb;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "billing_anchor_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "email_campaign_handoffs" ADD CONSTRAINT "email_campaign_handoffs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "email_campaign_handoffs" ADD CONSTRAINT "email_handoff_asset_fk" FOREIGN KEY ("content_asset_id","organization_id") REFERENCES "public"."content_assets"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_handoff_once" ON "email_campaign_handoffs" USING btree ("organization_id","content_asset_id","revision","provider");--> statement-breakpoint
ALTER TABLE "plan_requests" ADD CONSTRAINT "plan_requests_billing_cycle_ck" CHECK (("plan_requests"."plan" = 'starter' and "plan_requests"."billing_cycle" = 'one_time') or ("plan_requests"."plan" in ('starter','growth','pro','max') and "plan_requests"."billing_cycle" in ('monthly','annual')));--> statement-breakpoint
-- Starting values from the pricing handoff (20 Dec 2026). Edit these rows to change prices or limits without a release.
INSERT INTO "plan_configs" ("plan", "name", "monthly_price", "annual_price", "badge", "limits") VALUES
 ('free', 'Visibility Check', 0, 0, NULL, '{"designVideo":false,"websites":1,"teamMembers":0,"scoreRefresh":"on_request","socialPosts":0,"emailCampaigns":0,"socialCalendar":false,"emailToolConnection":false,"monthlyReport":false,"peerComparison":false,"quarterlyFunderReport":false,"quarterlyReviewCall":false,"fullReport":false,"wordpressFix":false}'),
 ('starter', 'Starter', 1499, 14999, NULL, '{"designVideo":false,"websites":1,"teamMembers":1,"scoreRefresh":"monthly","socialPosts":0,"emailCampaigns":0,"socialCalendar":false,"emailToolConnection":false,"monthlyReport":false,"peerComparison":false,"quarterlyFunderReport":false,"quarterlyReviewCall":false,"fullReport":true,"wordpressFix":true}'),
 ('growth', 'Growth', 3999, 39999, 'Recommended', '{"designVideo":false,"websites":1,"teamMembers":3,"scoreRefresh":"monthly","socialPosts":15,"emailCampaigns":2,"socialCalendar":true,"emailToolConnection":true,"monthlyReport":true,"peerComparison":false,"quarterlyFunderReport":false,"quarterlyReviewCall":false,"fullReport":true,"wordpressFix":true}'),
 ('pro', 'Pro', 7999, 79999, NULL, '{"designVideo":true,"websites":1,"teamMembers":10,"scoreRefresh":"monthly","socialPosts":40,"emailCampaigns":6,"socialCalendar":true,"emailToolConnection":true,"monthlyReport":true,"peerComparison":true,"quarterlyFunderReport":true,"quarterlyReviewCall":true,"fullReport":true,"wordpressFix":true}')
ON CONFLICT ("plan") DO NOTHING;
