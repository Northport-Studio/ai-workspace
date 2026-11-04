ALTER TABLE "container_attachment" ADD COLUMN "kept_as" text DEFAULT 'copy' NOT NULL;--> statement-breakpoint
ALTER TABLE "container_attachment" ADD COLUMN "pinned_ref" text;--> statement-breakpoint
ALTER TABLE "container_attachment" ADD COLUMN "origin_path" text;--> statement-breakpoint
ALTER TABLE "container_attachment" ADD COLUMN "origin_version" text;--> statement-breakpoint
ALTER TABLE "container_attachment" ADD COLUMN "added_because" text;