import { index, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { canvasSheet, workspace } from "./project.ts";

/**
 * What the API knows of a live doc (`doc:ydoc:<ws>:<doc>`, plan A26) without opening it: its title and where its
 * bundle is, for lists and search. The doc itself (its Yjs state and `index.md`) is the runner's; this row is a copy,
 * written when the replica changes, and is never read back into the doc.
 */
export const docMeta = pgTable(
	"doc_meta",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** `DocMeta.id`. */
		docId: text("doc_id").notNull(),
		/** The sheet the doc is kept in; null for the workspace's own docs. */
		sheetId: text("sheet_id").references(() => canvasSheet.id, { onDelete: "set null" }),
		title: text("title").notNull().default(""),
		/** The bundle, relative to the workspace (`.yard/docs/<slug>.ydoc`). */
		bundle: text("bundle"),
		/** Size of the doc's Yjs state the last time it was copied, in bytes. */
		stateBytes: integer("state_bytes").notNull().default(0),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.docId] }), index("doc_meta_sheet_idx").on(t.sheetId)],
);

/** The same for a live canvas (`doc:ycanvas:<ws>:<bundle>`, plan A48), keyed by its bundle path. */
export const canvasMeta = pgTable(
	"canvas_meta",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** `.yard/canvas/<name>.ycanvas`. */
		bundle: text("bundle").notNull(),
		title: text("title").notNull().default(""),
		blocks: integer("blocks").notNull().default(0),
		stateBytes: integer("state_bytes").notNull().default(0),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		updatedAt: updatedAt(),
	},
	(t) => [primaryKey({ columns: [t.workspaceId, t.bundle] })],
);
