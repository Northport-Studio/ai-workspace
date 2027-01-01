CREATE TABLE "item_description" (
	"id" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"version" integer NOT NULL,
	"body" text NOT NULL,
	"author_user_id" text,
	"via" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_description_item_version" UNIQUE("item_id","version")
);
--> statement-breakpoint
ALTER TABLE "item_description" ADD CONSTRAINT "item_description_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_description" ADD CONSTRAINT "item_description_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Every description there is now becomes its first version; `item.body` stays as it is.
INSERT INTO "item_description" ("id", "item_id", "version", "body", "author_user_id", "via", "created_at")
SELECT 'idv_' || substr(md5(random()::text || i."id"), 1, 26), i."id", 1, i."body", i."created_by", 'migrate', i."updated_at"
FROM "item" i
WHERE i."body" IS NOT NULL AND btrim(i."body") <> '';