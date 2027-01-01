import type { ConflictActor } from "@yard/shared/protocol";
import { boolean, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { ts } from "./_columns.ts";
import { workspace } from "./project.ts";

/**
 * Two writers changed one file of a workspace and their changes could not be
 * merged. The runner keeps the versions themselves beside the files; this row
 * is what the API knows of it: for listing, notifying and authorising, and so
 * a conflict is still listed while the runner is away.
 */
export const fileConflict = pgTable(
	"file_conflict",
	{
		/** Made by the runner (`cfl_…`), so its records and this row share one id. */
		id: text("id").primaryKey(),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** A project's slug when the file is in one; null for the workspace's own files. */
		container: text("container"),
		path: text("path").notNull(),
		/** A note's title, when the file is one. */
		title: text("title"),
		kind: text("kind", { enum: ["text", "image", "binary"] }).notNull(),
		source: text("source", { enum: ["save", "sync-back", "transfer", "canvas", "sync"] }).notNull(),
		blockId: text("block_id"),
		ours: jsonb("ours").$type<ConflictActor>().notNull(),
		theirs: jsonb("theirs").$type<ConflictActor>().notNull(),
		hasBase: boolean("has_base").notNull().default(false),
		status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
		resolution: text("resolution", { enum: ["ours", "theirs", "both", "merged", "superseded"] }),
		resolvedBy: text("resolved_by"),
		resolvedAt: ts("resolved_at"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [index("file_conflict_workspace_idx").on(t.workspaceId, t.status)],
);
