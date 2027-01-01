/**
 * Saved views and pins (sub-plan W 3.3, steps W1/W5). A view is a saved list, board or table over items, the inbox or
 * runs: its own (`user`), a project's (shared, edited by project editors) or the org's (shared, edited by org admins).
 * Built-in views (`views/builtin.ts`) have no row until someone saves over one (`builtIn`).
 */
import { z } from "zod";

export const ViewApp = z.enum(["items", "inbox", "runs", "chat"]).meta({ id: "ViewApp" });
export type ViewApp = z.infer<typeof ViewApp>;
export const ViewLayout = z.enum(["list", "board", "table", "cycles", "dashboard"]).meta({ id: "ViewLayout" });
export type ViewLayout = z.infer<typeof ViewLayout>;
export const ViewOwnerKind = z.enum(["user", "project", "org"]).meta({ id: "ViewOwnerKind" });
export type ViewOwnerKind = z.infer<typeof ViewOwnerKind>;

/** What a view shows, shared by items, inbox and runs: filter tokens (`item/query.ts`), grouping, sort, columns. */
export const ViewQuery = z
	.object({
		q: z.string().max(500).default(""),
		group: z.string().max(40).nullable().default(null),
		sort: z.string().max(40).nullable().default(null),
		dir: z.enum(["asc", "desc"]).default("desc"),
		columns: z.array(z.string().max(40)).max(40).default([]),
		/** For a board: which groups are columns, in order. */
		boardColumns: z.array(z.string().max(60)).max(40).default([]),
	})
	.meta({ id: "ViewQuery" });
export type ViewQuery = z.infer<typeof ViewQuery>;

export const SavedView = z
	.object({
		id: z.string(),
		orgId: z.string(),
		/** Null: over all projects. */
		projectId: z.string().nullable(),
		ownerKind: ViewOwnerKind,
		userId: z.string().nullable(),
		app: ViewApp,
		name: z.string(),
		layout: ViewLayout,
		query: ViewQuery,
		/** The built-in view this one saves over. */
		builtIn: z.string().nullable(),
		starred: z.boolean(),
		pinnedToSidebar: z.boolean(),
		position: z.number().int(),
		/** Whether the caller may change or delete it. */
		canEdit: z.boolean(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "SavedView" });
export type SavedView = z.infer<typeof SavedView>;

const Name = z.string().trim().min(1).max(80);

export const SavedViewCreate = z
	.object({
		name: Name,
		app: ViewApp,
		layout: ViewLayout.default("list"),
		/** `user` (default): mine. `project` needs `projectId` and edit rights there; `org` needs an org admin. */
		ownerKind: ViewOwnerKind.default("user"),
		projectId: z.string().nullable().optional(),
		query: ViewQuery.optional(),
		builtIn: z.string().max(60).nullable().optional(),
		starred: z.boolean().optional(),
		pinnedToSidebar: z.boolean().optional(),
	})
	.meta({ id: "SavedViewCreate" });
export type SavedViewCreate = z.infer<typeof SavedViewCreate>;

export const SavedViewPatch = z
	.object({
		name: Name.optional(),
		layout: ViewLayout.optional(),
		query: ViewQuery.optional(),
		starred: z.boolean().optional(),
		pinnedToSidebar: z.boolean().optional(),
		position: z.number().int().min(0).optional(),
	})
	.meta({ id: "SavedViewPatch" });
export type SavedViewPatch = z.infer<typeof SavedViewPatch>;

/** A view that ships with Yard (`views/builtin.ts`). */
export const BuiltInView = z
	.object({ id: z.string(), app: ViewApp, name: z.string(), layout: ViewLayout, query: ViewQuery, description: z.string() })
	.meta({ id: "BuiltInView" });
export type BuiltInView = z.infer<typeof BuiltInView>;

export const ViewList = z
	.object({ views: z.array(SavedView), builtIn: z.array(BuiltInView) })
	.meta({ id: "ViewList" });
export type ViewList = z.infer<typeof ViewList>;

/** `item:…`, `doc:…`, `file:…`, `channel:…`, `view:…`. */
export const PinEntityKey = z.string().regex(/^[a-z_]+:[^\s]{1,400}$/).meta({ id: "PinEntityKey" });

export const Pin = z
	.object({ id: z.string(), orgId: z.string(), projectId: z.string().nullable(), entityKey: z.string(), position: z.number().int(), createdAt: z.string() })
	.meta({ id: "Pin" });
export type Pin = z.infer<typeof Pin>;

export const PinCreate = z.object({ entityKey: PinEntityKey, projectId: z.string().nullable().optional() }).meta({ id: "PinCreate" });
export type PinCreate = z.infer<typeof PinCreate>;

export const PinList = z.object({ pins: z.array(Pin) }).meta({ id: "PinList" });

/** The caller's pins in this order; pins left out keep their order after these. */
export const PinReorder = z.object({ orgId: z.string(), ids: z.array(z.string()).max(500) }).meta({ id: "PinReorder" });
export type PinReorder = z.infer<typeof PinReorder>;
