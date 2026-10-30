import { index, integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { canvasSheet, workspace } from "./workspace.ts";

/**
 * A doc's public, view-only link (docs/public/features/sharing-and-roles.md → Share a doc outside the organization).
 * The token is looked up by its hash; a sealed copy is kept in the `secret` table (scope `instance`, owner the row's
 * id, name `doc-share`) so the people who manage it can copy it again. A doc has at most one live link: the row
 * whose `revokedAt` is null.
 */
export const docShare = pgTable(
	"doc_share",
	{
		id: id("dsh"),
		/** For revoking every link of an organization at once; access is decided from the workspace row. */
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** The document of docs kept apart the doc was in when shared; null for the workspace's own (`ws:<id>`). The page finds the doc wherever it is now (`docHome`), so a doc merged into the workspace's own keeps its link. */
		sheetId: text("sheet_id").references(() => canvasSheet.id, { onDelete: "set null" }),
		/** `DocMeta.id` in that document. */
		docId: text("doc_id").notNull(),
		tokenHash: text("token_hash").notNull().unique(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		/** Stopped, reset, its doc deleted, or links turned off for the organization. */
		revokedAt: ts("revoked_at"),
		lastViewedAt: ts("last_viewed_at"),
		viewCount: integer("view_count").notNull().default(0),
	},
	(t) => [uniqueIndex("doc_share_live_idx").on(t.workspaceId, t.docId).where(sql`${t.revokedAt} is null`), index("doc_share_org_idx").on(t.orgId)],
);
