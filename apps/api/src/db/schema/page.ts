import { index, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { container } from "./agent.ts";
import { workspace } from "./workspace.ts";

/**
 * Yard's facts about one page of a project (a file under `pages/`, docs/public/features/pages.md): who may open its
 * link and which version the link shows. The file, its title and its versions live on the runner (the project's
 * history repo); a row is made the first time a page is shared or commented on. A page without one is "Only this
 * project". Access is decided from the project's row, never from what a request says.
 */
export const page = pgTable(
	"page",
	{
		/** `pag_…`: the id in the private link `/p/<id>`. */
		id: id("pag"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** `pages/…`, as in the project's directory. */
		path: text("path").notNull(),
		/** The last title the runner read: what the link page shows while the runner is away. */
		title: text("title"),
		/** Who can open the link: nobody but the project (`project`), the workspace, or the workspace and `page_member`s. */
		visibility: text("visibility", { enum: ["project", "workspace", "people"] })
			.notNull()
			.default("project"),
		/** The version the link shows; null: always the latest. */
		pinnedSha: text("pinned_sha"),
		sharedBy: text("shared_by").references(() => user.id, { onDelete: "set null" }),
		sharedAt: ts("shared_at"),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("page_container_path_idx").on(t.containerId, t.path), index("page_workspace_idx").on(t.workspaceId)],
);

/** People added to a page under "Only people I add": members of the page's organization, workspace access or not. */
export const pageMember = pgTable(
	"page_member",
	{
		pageId: text("page_id")
			.notNull()
			.references(() => page.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
		addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.pageId, t.userId] }), index("page_member_user_idx").on(t.userId)],
);
