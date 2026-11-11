ALTER TABLE "container" ADD COLUMN "parent_id" text;--> statement-breakpoint
ALTER TABLE "container" ADD CONSTRAINT "container_parent_id_container_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."container"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "container_parent_idx" ON "container" USING btree ("workspace_id","parent_id");