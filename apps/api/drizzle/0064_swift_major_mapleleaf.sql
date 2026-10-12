CREATE TABLE "sealed_secret" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"vault_id" text NOT NULL,
	"envelope" text NOT NULL,
	"digest" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sealed_secret_owner_name_vault" UNIQUE("scope","owner_id","name","vault_id")
);
--> statement-breakpoint
ALTER TABLE "sealed_secret" ADD CONSTRAINT "sealed_secret_vault_id_org_vault_id_fk" FOREIGN KEY ("vault_id") REFERENCES "public"."org_vault"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sealed_secret_vault_idx" ON "sealed_secret" USING btree ("vault_id");