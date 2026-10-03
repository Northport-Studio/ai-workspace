import { boolean, index, integer, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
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

/**
 * A bucket workspace files can live in: the host's (instance) or an
 * organization's own. A workspace is pinned to one (`workspace.storage_bucket_id`)
 * and stays there until someone moves it. The secret key is sealed as
 * `bucket:<id>`. `source: env` is legacy (S3_* imported before it became the
 * account-content bucket); such rows are dropped at boot.
 */
export const storageBucket = pgTable(
	"storage_bucket",
	{
		id: id("bkt"),
		scope: text("scope", { enum: ["instance", "org"] }).notNull(),
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		/** What people pick it by: a location such as "EU (Frankfurt)". */
		name: text("name").notNull(),
		provider: text("provider", { enum: ["r2", "s3", "gcs", "s3c"] }).notNull(),
		endpoint: text("endpoint"),
		region: text("region"),
		bucket: text("bucket").notNull(),
		accessKeyId: text("access_key_id"),
		isDefault: boolean("is_default").notNull().default(false),
		acceptsNew: boolean("accepts_new").notNull().default(true),
		source: text("source", { enum: ["env", "legacy", "added"] }).notNull().default("added"),
		createdAt: createdAt(),
	},
	(t) => [index("storage_bucket_org_idx").on(t.orgId)],
);

/** A workspace being moved from one bucket to another. */
export const storageMigration = pgTable("storage_migration", {
	id: id("smg"),
	workspaceId: text("workspace_id").notNull(),
	fromBucketId: text("from_bucket_id"),
	toBucketId: text("to_bucket_id").notNull(),
	state: text("state", { enum: ["copying", "catchup", "done", "failed"] }).notNull(),
	copied: integer("copied").notNull().default(0),
	total: integer("total").notNull().default(0),
	error: text("error"),
	startedBy: text("started_by"),
	startedAt: createdAt(),
	finishedAt: ts("finished_at"),
});
