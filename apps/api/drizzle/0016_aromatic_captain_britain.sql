ALTER TABLE "runner" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "others_can_edit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD CONSTRAINT "runner_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runner_owner_idx" ON "runner" USING btree ("owner_id");