CREATE TABLE IF NOT EXISTS "write_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"content_asset_id" text,
	"role" text NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "write_messages_role_ck" CHECK ("write_messages"."role" in ('user','assistant')),
	CONSTRAINT "write_messages_kind_ck" CHECK ("write_messages"."kind" in ('message','change'))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "write_messages" ADD CONSTRAINT "write_messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "write_messages" ADD CONSTRAINT "write_message_asset_fk" FOREIGN KEY ("content_asset_id","organization_id") REFERENCES "public"."content_assets"("id","organization_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "write_messages_org_idx" ON "write_messages" USING btree ("organization_id","created_at");
