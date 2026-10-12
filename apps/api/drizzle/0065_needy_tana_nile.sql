CREATE TABLE "org_vault" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"public_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"created_by_runner" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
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
CREATE TABLE "vault_grant" (
	"id" text PRIMARY KEY NOT NULL,
	"vault_id" text NOT NULL,
	"runner_id" text NOT NULL,
	"encryption_public_key" text NOT NULL,
	"wrapped_private_key" text,
	"granted_by_runner" text,
	"approved_by_user" text,
	"wrapped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vault_grant_vault_runner" UNIQUE("vault_id","runner_id")
);
--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "encryption_public_key" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "encryption_key_signature" text;--> statement-breakpoint
ALTER TABLE "org_vault" ADD CONSTRAINT "org_vault_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_vault" ADD CONSTRAINT "org_vault_created_by_runner_runner_id_fk" FOREIGN KEY ("created_by_runner") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sealed_secret" ADD CONSTRAINT "sealed_secret_vault_id_org_vault_id_fk" FOREIGN KEY ("vault_id") REFERENCES "public"."org_vault"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_vault_id_org_vault_id_fk" FOREIGN KEY ("vault_id") REFERENCES "public"."org_vault"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_granted_by_runner_runner_id_fk" FOREIGN KEY ("granted_by_runner") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_approved_by_user_user_id_fk" FOREIGN KEY ("approved_by_user") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "org_vault_org" ON "org_vault" USING btree ("org_id") WHERE "org_vault"."retired_at" is null;--> statement-breakpoint
CREATE INDEX "sealed_secret_vault_idx" ON "sealed_secret" USING btree ("vault_id");--> statement-breakpoint
CREATE INDEX "vault_grant_runner_idx" ON "vault_grant" USING btree ("runner_id");