CREATE TABLE "crew_skill" (
	"workspace_id" text NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"hint" text,
	"position" integer NOT NULL,
	CONSTRAINT "crew_skill_workspace_id_key_pk" PRIMARY KEY("workspace_id","key")
);
--> statement-breakpoint
CREATE TABLE "crew_skill_agent" (
	"workspace_id" text NOT NULL,
	"skill" text NOT NULL,
	"position" integer NOT NULL,
	"agent_id" text NOT NULL,
	"model" text,
	"effort" text,
	CONSTRAINT "crew_skill_agent_workspace_id_skill_position_pk" PRIMARY KEY("workspace_id","skill","position")
);
--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "crew_rule" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "crew_rule" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "crew_skill" ADD CONSTRAINT "crew_skill_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crew_skill_agent" ADD CONSTRAINT "crew_skill_agent_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crew_skill_agent" ADD CONSTRAINT "crew_skill_agent_agent_id_workspace_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE cascade ON UPDATE no action;