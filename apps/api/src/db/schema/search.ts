import { sql } from "drizzle-orm";
import { customType, index, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { workspace } from "./workspace.ts";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

/**
 * What search reads, one row per thing of a workspace (a doc, a task, a cycle and its goals, a message, a comment, a
 * project, an upload, a calendar entry): its title and plain text. `visible_to` null means everyone in the workspace;
 * otherwise only those people (a private calendar entry, a conversation) may find it.
 */
export const searchDocument = pgTable(
	"search_document",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		entityKey: text("entity_key").notNull(),
		kind: text("kind").notNull(),
		title: text("title").notNull(),
		/** Plain text, capped at 200 KB. */
		body: text("body"),
		/** Who made or last changed it, shown on the result. */
		byName: text("by_name"),
		visibleTo: text("visible_to").array(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		tsv: tsvector("tsv").generatedAlwaysAs(sql`setweight(to_tsvector('simple', coalesce("title", '')), 'A') || setweight(to_tsvector('simple', coalesce("body", '')), 'B')`),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.entityKey] }), index("search_document_tsv_idx").using("gin", t.tsv), index("search_document_kind_idx").on(t.workspaceId, t.kind, t.updatedAt)],
);
