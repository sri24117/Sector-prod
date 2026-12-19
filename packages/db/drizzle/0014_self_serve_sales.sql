CREATE TABLE IF NOT EXISTS "invoice_counters" (
	"series" text PRIMARY KEY NOT NULL,
	"last_number" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payments" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"plan_request_id" text NOT NULL,
	"provider" text DEFAULT 'razorpay' NOT NULL,
	"provider_order_id" text NOT NULL,
	"provider_payment_id" text,
	"livemode" boolean NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"review_reason" text,
	"currency" text DEFAULT 'INR' NOT NULL,
	"taxable_paise" integer NOT NULL,
	"cgst_paise" integer NOT NULL,
	"sgst_paise" integer NOT NULL,
	"igst_paise" integer NOT NULL,
	"total_paise" integer NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_email" text NOT NULL,
	"buyer_gstin" text,
	"buyer_state_code" text NOT NULL,
	"invoice_number" text,
	"invoiced_at" timestamp with time zone,
	"seller" jsonb,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_status_ck" CHECK ("payments"."status" in ('created','paid','needs_review','abandoned')),
	CONSTRAINT "payments_amounts_ck" CHECK ("payments"."taxable_paise" >= 0 and "payments"."cgst_paise" >= 0 and "payments"."sgst_paise" >= 0 and "payments"."igst_paise" >= 0 and "payments"."total_paise" = "payments"."taxable_paise" + "payments"."cgst_paise" + "payments"."sgst_paise" + "payments"."igst_paise"),
	CONSTRAINT "payments_paid_ck" CHECK ("payments"."status" <> 'paid' or ("payments"."provider_payment_id" is not null and "payments"."paid_at" is not null and "payments"."invoice_number" is not null))
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "read_only_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "payments" ADD CONSTRAINT "payments_plan_request_id_plan_requests_id_fk" FOREIGN KEY ("plan_request_id") REFERENCES "public"."plan_requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payments_provider_order_idx" ON "payments" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payments_provider_payment_idx" ON "payments" USING btree ("provider","provider_payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payments_invoice_number_idx" ON "payments" USING btree ("invoice_number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payments_org_created_idx" ON "payments" USING btree ("organization_id","created_at");
