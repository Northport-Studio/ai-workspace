ALTER TABLE "photo" ADD COLUMN "gone" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "photo_album" ADD COLUMN "photo_paths" text[] DEFAULT '{}'::text[] NOT NULL;