import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";

export const VIEW_APPS = ["items", "inbox", "runs", "chat"] as const;
export const VIEW_LAYOUTS = ["list", "board", "table", "cycles", "dashboard"] as const;
export const VIEW_OWNER_KINDS = ["user", "project", "org"] as const;

/** What a saved view holds: the `ViewQuery` contract (filter tokens, group, sort, columns, board columns). */
export type SavedViewQuery = { q: string; group: string | null; sort: string | null; dir: "asc" | "desc"; columns: string[]; boardColumns: string[] };

/**
 * A saved list, board or table over items, inbox or runs (plan W, W5). `owner_kind` user = one person's
 * (`user_id`); project = shared with the project, edited by its editors; org = shared with the org, edited by admins.
 * `built_in` names the built-in view it overrides (`packages/shared/src/views/builtin.ts`).
 */
export const savedView = pgTable(
	"saved_view",
	{
		id: id("svw"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Null = across all projects. */
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		ownerKind: text("owner_kind", { enum: VIEW_OWNER_KINDS }).notNull().default("user"),
		userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
		app: text("app", { enum: VIEW_APPS }).notNull(),
		name: text("name").notNull(),
		layout: text("layout", { enum: VIEW_LAYOUTS }).notNull().default("list"),
		query: jsonb("query").$type<SavedViewQuery>().notNull(),
		builtIn: text("built_in"),
		starred: boolean("starred").notNull().default(false),
		pinnedToSidebar: boolean("pinned_to_sidebar").notNull().default(false),
		position: integer("position").notNull().default(0),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("saved_view_org_idx").on(t.orgId, t.app), index("saved_view_user_idx").on(t.userId), index("saved_view_project_idx").on(t.projectId)],
);

/** A person's pinned object (`item:…`, `doc:…`, `file:…`, `channel:…`, `view:…`), in their order. */
export const pin = pgTable(
	"pin",
	{
		id: id("pin"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Null = an org-level object. */
		projectId: text("project_id").references(() => project.id, { onDelete: "cascade" }),
		entityKey: text("entity_key").notNull(),
		label: text("label"),
		position: integer("position").notNull().default(0),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("pin_user_entity_unique").on(t.userId, t.entityKey), index("pin_org_user_idx").on(t.orgId, t.userId)],
);
