CREATE TABLE "machine_org" (
	"machine_id" text NOT NULL,
	"org_id" text NOT NULL,
	"role" text DEFAULT 'primary' NOT NULL,
	"fill_policy" text DEFAULT 'keep_newest' NOT NULL,
	"warn_at_gb" integer DEFAULT 50,
	"evict_after_days" integer DEFAULT 14,
	"cellular" boolean DEFAULT false,
	CONSTRAINT "machine_org_machine_id_org_id_pk" PRIMARY KEY("machine_id","org_id")
);
--> statement-breakpoint
CREATE TABLE "machine_pin" (
	"id" text PRIMARY KEY NOT NULL,
	"machine_id" text NOT NULL,
	"project_id" text NOT NULL,
	"path" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_pin_path" UNIQUE("machine_id","project_id","path")
);
--> statement-breakpoint
CREATE TABLE "machine_project" (
	"machine_id" text NOT NULL,
	"project_id" text NOT NULL,
	"keep" boolean NOT NULL,
	CONSTRAINT "machine_project_machine_id_project_id_pk" PRIMARY KEY("machine_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "sync_peer_state" (
	"id" text PRIMARY KEY NOT NULL,
	"machine_id" text NOT NULL,
	"project_id" text NOT NULL,
	"vector" jsonb NOT NULL,
	"last_seen_at" timestamp with time zone,
	"bytes_used" bigint,
	"bytes_free" bigint,
	"state" text,
	CONSTRAINT "sync_peer_state_machine_project" UNIQUE("machine_id","project_id")
);
--> statement-breakpoint
ALTER TABLE "runner" RENAME TO "machine";--> statement-breakpoint
ALTER TABLE "machine" RENAME CONSTRAINT "runner_token_hash_unique" TO "machine_token_hash_unique";--> statement-breakpoint
ALTER TABLE "machine" RENAME CONSTRAINT "runner_setup_token_hash_unique" TO "machine_setup_token_hash_unique";--> statement-breakpoint
ALTER TABLE "direct_ticket" DROP CONSTRAINT "direct_ticket_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "machine" DROP CONSTRAINT "runner_org_id_org_id_fk";
--> statement-breakpoint
ALTER TABLE "machine" DROP CONSTRAINT "runner_token_rotated_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "machine" DROP CONSTRAINT "runner_owner_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "machine" DROP CONSTRAINT "runner_created_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "runner_device_change" DROP CONSTRAINT "runner_device_change_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "runner_promotion" DROP CONSTRAINT "runner_promotion_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_apps_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "container" DROP CONSTRAINT "container_remote_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "hosting_domain" DROP CONSTRAINT "hosting_domain_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "published_port" DROP CONSTRAINT "published_port_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "hosted_instance" DROP CONSTRAINT "hosted_instance_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "flow_run" DROP CONSTRAINT "flow_run_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "action" DROP CONSTRAINT "action_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "action_run" DROP CONSTRAINT "action_run_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "action_settings" DROP CONSTRAINT "action_settings_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "org_vault" DROP CONSTRAINT "org_vault_created_by_runner_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "vault_grant" DROP CONSTRAINT "vault_grant_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "vault_grant" DROP CONSTRAINT "vault_grant_granted_by_runner_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "remote_run" DROP CONSTRAINT "remote_run_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "runner_need_check" DROP CONSTRAINT "runner_need_check_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "workspace_runner" DROP CONSTRAINT "workspace_runner_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "run_default" text DEFAULT 'own_machine' NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "wake_offline_boxes" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "kind" text DEFAULT 'computer';--> statement-breakpoint
ALTER TABLE "machine_org" ADD CONSTRAINT "machine_org_machine_id_machine_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_org" ADD CONSTRAINT "machine_org_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_pin" ADD CONSTRAINT "machine_pin_machine_id_machine_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_pin" ADD CONSTRAINT "machine_pin_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_pin" ADD CONSTRAINT "machine_pin_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_project" ADD CONSTRAINT "machine_project_machine_id_machine_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_project" ADD CONSTRAINT "machine_project_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_peer_state" ADD CONSTRAINT "sync_peer_state_machine_id_machine_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_peer_state" ADD CONSTRAINT "sync_peer_state_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "direct_ticket" ADD CONSTRAINT "direct_ticket_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine" ADD CONSTRAINT "machine_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine" ADD CONSTRAINT "machine_token_rotated_by_user_id_fk" FOREIGN KEY ("token_rotated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine" ADD CONSTRAINT "machine_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine" ADD CONSTRAINT "machine_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_device_change" ADD CONSTRAINT "runner_device_change_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_promotion" ADD CONSTRAINT "runner_promotion_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_apps_runner_id_machine_id_fk" FOREIGN KEY ("apps_runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "container" ADD CONSTRAINT "container_remote_runner_id_machine_id_fk" FOREIGN KEY ("remote_runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosting_domain" ADD CONSTRAINT "hosting_domain_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_port" ADD CONSTRAINT "published_port_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_settings" ADD CONSTRAINT "action_settings_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_vault" ADD CONSTRAINT "org_vault_created_by_runner_machine_id_fk" FOREIGN KEY ("created_by_runner") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_granted_by_runner_machine_id_fk" FOREIGN KEY ("granted_by_runner") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run" ADD CONSTRAINT "remote_run_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_need_check" ADD CONSTRAINT "runner_need_check_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_runner" ADD CONSTRAINT "workspace_runner_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_remote_machine_id_machine_id_fk" FOREIGN KEY ("remote_machine_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;
