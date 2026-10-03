CREATE TABLE "hoster" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"org_id" text,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"domain" text,
	"tls_mode" text,
	"version" text,
	"capabilities" jsonb,
	"last_seen_at" timestamp with time zone,
	"device_public_key" text,
	"device_machine_id_hash" text,
	"device_hostname" text,
	"device_pinned_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hoster_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "hoster" ADD CONSTRAINT "hoster_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hoster" ADD CONSTRAINT "hoster_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hoster_org_idx" ON "hoster" USING btree ("org_id");