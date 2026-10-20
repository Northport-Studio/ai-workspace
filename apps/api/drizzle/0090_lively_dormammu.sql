CREATE TABLE "goal_iteration" (
	"id" text PRIMARY KEY NOT NULL,
	"goal_id" text NOT NULL,
	"index" integer NOT NULL,
	"reason" text NOT NULL,
	"detail" text,
	"phase" text NOT NULL,
	"turn_id" text,
	"fingerprint" text,
	"summary" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"outcome" text
);
--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "design_round_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "stalls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "goal_iteration" ADD CONSTRAINT "goal_iteration_goal_id_goal_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goal_iteration_goal_idx" ON "goal_iteration" USING btree ("goal_id","index");--> statement-breakpoint
CREATE INDEX "goal_iteration_turn_idx" ON "goal_iteration" USING btree ("turn_id");