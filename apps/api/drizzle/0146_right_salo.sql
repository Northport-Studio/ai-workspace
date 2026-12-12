CREATE TABLE "crew_skill_model" (
	"workspace_id" text NOT NULL,
	"skill" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"effort" text,
	CONSTRAINT "crew_skill_model_workspace_id_skill_provider_pk" PRIMARY KEY("workspace_id","skill","provider")
);
--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "crew_rule" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "crew_rule" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "crew_skill_model" ADD CONSTRAINT "crew_skill_model_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;