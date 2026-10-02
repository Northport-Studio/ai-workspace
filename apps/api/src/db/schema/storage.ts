import { pgTable, text } from "drizzle-orm/pg-core";
import { updatedAt } from "./_columns.ts";
import { org } from "./org.ts";

/** An org's own bucket. The secret key lives sealed in `secret` (scope org, name `storage`). */
export const orgStorage = pgTable("org_storage", {
	orgId: text("org_id")
		.primaryKey()
		.references(() => org.id, { onDelete: "cascade" }),
	kind: text("kind", { enum: ["managed", "r2", "s3", "gcs"] }).notNull().default("managed"),
	endpoint: text("endpoint"),
	region: text("region"),
	bucket: text("bucket"),
	accessKeyId: text("access_key_id"),
	updatedAt: updatedAt(),
});
