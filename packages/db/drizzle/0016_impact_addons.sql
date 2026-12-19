CREATE TABLE IF NOT EXISTS "organization_addons" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"addon" text NOT NULL,
	"active_from" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "impact_programs" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"csr_area" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "impact_indicators" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"program_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"unit" text NOT NULL,
	"target" numeric(16, 2),
	"measurement_method" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "impact_indicators_kind_check" CHECK ("impact_indicators"."kind" in ('activity', 'output', 'outcome')),
	CONSTRAINT "impact_indicators_unit_check" CHECK ("impact_indicators"."unit" in ('count', 'inr', 'percent'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "impact_results" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"indicator_id" text NOT NULL,
	"month" text NOT NULL,
	"value" numeric(16, 2) NOT NULL,
	"source_label" text NOT NULL,
	"note" text,
	"entered_by" text NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "impact_results_month_check" CHECK ("impact_results"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "impact_results_value_check" CHECK ("impact_results"."value" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "impact_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"kind" text NOT NULL,
	"template" text NOT NULL,
	"period_from" text NOT NULL,
	"period_to" text NOT NULL,
	"params" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"html" text,
	"pdf" "bytea",
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "organization_profiles" ADD COLUMN IF NOT EXISTS "csr1_registration_no" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "organization_addons" ADD CONSTRAINT "organization_addons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "impact_programs" ADD CONSTRAINT "impact_programs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "impact_indicators" ADD CONSTRAINT "impact_indicators_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "impact_indicators" ADD CONSTRAINT "impact_indicators_program_id_impact_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."impact_programs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "impact_results" ADD CONSTRAINT "impact_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "impact_results" ADD CONSTRAINT "impact_results_indicator_id_impact_indicators_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."impact_indicators"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "impact_reports" ADD CONSTRAINT "impact_reports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "organization_addons_org_addon_uq" ON "organization_addons" USING btree ("organization_id","addon");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "impact_programs_org_idx" ON "impact_programs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "impact_indicators_org_program_idx" ON "impact_indicators" USING btree ("organization_id","program_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "impact_results_indicator_month_uq" ON "impact_results" USING btree ("indicator_id","month");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "impact_results_org_month_idx" ON "impact_results" USING btree ("organization_id","month");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "impact_reports_org_created_idx" ON "impact_reports" USING btree ("organization_id","created_at");
