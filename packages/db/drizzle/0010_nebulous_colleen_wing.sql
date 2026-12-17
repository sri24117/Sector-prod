-- Deploy with old API/ops writers stopped. Drizzle runs this migration once in
-- its migration transaction. Rename stored tiers before accepting new Starter.
ALTER TABLE "plan_requests" DROP CONSTRAINT "plan_requests_plan_ck";--> statement-breakpoint
ALTER TABLE "plan_requests" DROP CONSTRAINT "plan_requests_billing_cycle_ck";--> statement-breakpoint
ALTER TABLE "plan_requests" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plan_requests" ADD COLUMN "invoice_subtotal" integer;--> statement-breakpoint
ALTER TABLE "plan_requests" ADD COLUMN "credit_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_requests" ADD COLUMN "credit_source_request_id" text;--> statement-breakpoint
UPDATE "organizations" SET "plan" = CASE "plan"
 WHEN 'starter' THEN 'growth' WHEN 'growth' THEN 'pro' WHEN 'pro' THEN 'max' ELSE "plan" END
 WHERE "plan" IN ('starter', 'growth', 'pro');
--> statement-breakpoint
-- Snapshot old invoice values; do not invent historical payment dates.
UPDATE "plan_requests" SET
 "invoice_subtotal" = CASE WHEN "status" IN ('invoiced','paid','activated') THEN
  CASE "plan" WHEN 'starter' THEN CASE "billing_cycle" WHEN 'annual' THEN 53999 ELSE 5999 END
   WHEN 'growth' THEN CASE "billing_cycle" WHEN 'annual' THEN 116999 ELSE 12999 END
   WHEN 'pro' THEN CASE "billing_cycle" WHEN 'annual' THEN 197999 ELSE 21999 END END
  ELSE NULL END,
 "plan" = CASE "plan" WHEN 'starter' THEN 'growth' WHEN 'growth' THEN 'pro' WHEN 'pro' THEN 'max' ELSE "plan" END;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "plan_requests" ADD CONSTRAINT "plan_requests_credit_source_request_id_plan_requests_id_fk" FOREIGN KEY ("credit_source_request_id") REFERENCES "public"."plan_requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "plan_requests_credit_source_idx" ON "plan_requests" USING btree ("credit_source_request_id") WHERE "plan_requests"."status" <> 'declined';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "plan_requests_credit_org_idx" ON "plan_requests" USING btree ("organization_id") WHERE "plan_requests"."credit_amount" > 0 and "plan_requests"."status" <> 'declined';--> statement-breakpoint
ALTER TABLE "plan_requests" ADD CONSTRAINT "plan_requests_credit_ck" CHECK (("plan_requests"."credit_amount" = 0 and "plan_requests"."credit_source_request_id" is null) or ("plan_requests"."credit_amount" = 1999 and "plan_requests"."credit_source_request_id" is not null and "plan_requests"."organization_id" is not null and "plan_requests"."plan" = 'growth' and "plan_requests"."billing_cycle" = 'monthly'));--> statement-breakpoint
ALTER TABLE "plan_requests" ADD CONSTRAINT "plan_requests_subtotal_ck" CHECK ("plan_requests"."invoice_subtotal" is null or "plan_requests"."invoice_subtotal" >= 0);--> statement-breakpoint
ALTER TABLE "plan_requests" ADD CONSTRAINT "plan_requests_plan_ck" CHECK ("plan_requests"."plan" in ('starter','growth','pro','max'));--> statement-breakpoint
ALTER TABLE "plan_requests" ADD CONSTRAINT "plan_requests_billing_cycle_ck" CHECK (("plan_requests"."plan" = 'starter' and "plan_requests"."billing_cycle" = 'one_time') or ("plan_requests"."plan" in ('growth','pro','max') and "plan_requests"."billing_cycle" in ('monthly','annual')));
