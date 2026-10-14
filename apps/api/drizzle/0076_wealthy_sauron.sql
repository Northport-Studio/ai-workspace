CREATE TABLE "review_digest" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"base" text NOT NULL,
	"base_sha" text,
	"head_sha" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"digest" jsonb,
	"explanations" jsonb,
	"explanation_status" text DEFAULT 'none' NOT NULL,
	"explanation_item_id" text,
	"error" text,
	"computed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_read" (
	"user_id" text NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"change_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "review_changes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "review_digest" ADD CONSTRAINT "review_digest_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_digest" ADD CONSTRAINT "review_digest_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_read" ADD CONSTRAINT "review_read_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_read" ADD CONSTRAINT "review_read_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_read" ADD CONSTRAINT "review_read_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "review_digest_head_idx" ON "review_digest" USING btree ("container_id","repo_id","base","head_sha");--> statement-breakpoint
CREATE INDEX "review_digest_repo_idx" ON "review_digest" USING btree ("container_id","repo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_read_change_idx" ON "review_read" USING btree ("user_id","container_id","repo_id","change_id");