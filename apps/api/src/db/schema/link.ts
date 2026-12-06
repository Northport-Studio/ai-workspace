import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import type { LinkRelation } from "@yard/shared/contract";
import { createdAt, id } from "./_columns.ts";
import { user } from "./auth.ts";
import { workspace } from "./workspace.ts";

/**
 * One link between two things of a workspace, fed by every system that writes references: docs on save, comments,
 * messages, tasks, cycles, calendar entries, and Attach. Both ends are entity keys (`entityKey`), so any kind links to
 * any kind; `origin_key` is where it was made, so a writer replaces its own links (removing a mention removes the
 * link) without touching anyone else's.
 */
export const entityLink = pgTable(
	"entity_link",
	{
		id: id("lnk"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		fromKey: text("from_key").notNull(),
		fromKind: text("from_kind").notNull(),
		toKey: text("to_key").notNull(),
		toKind: text("to_kind").notNull(),
		relation: text("relation", { enum: ["mentions", "references", "attached", "started_from"] }).$type<LinkRelation>().notNull(),
		originKey: text("origin_key").notNull(),
		/** The passage it came from, when that matters (a doc selection a project was started from). */
		quote: text("quote"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("entity_link_unique").on(t.workspaceId, t.fromKey, t.toKey, t.relation, t.originKey), index("entity_link_to_idx").on(t.workspaceId, t.toKey), index("entity_link_origin_idx").on(t.workspaceId, t.originKey)],
);
