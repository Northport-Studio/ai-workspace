CREATE TABLE "entity_activity" (
	"workspace_id" text NOT NULL,
	"entity_key" text NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"changed_by" text,
	"signature" text,
	CONSTRAINT "entity_activity_workspace_id_entity_key_pk" PRIMARY KEY("workspace_id","entity_key")
);
--> statement-breakpoint
ALTER TABLE "entity_activity" ADD CONSTRAINT "entity_activity_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_activity" ADD CONSTRAINT "entity_activity_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;