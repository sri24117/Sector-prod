ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "plan_expires_at" timestamp with time zone;
