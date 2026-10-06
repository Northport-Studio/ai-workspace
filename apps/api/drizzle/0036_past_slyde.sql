ALTER TABLE "org" ADD COLUMN "private_content" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "private_content" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "content_ref" text;