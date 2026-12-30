/**
 * Saved views (plan W, W5). Who sees a view: its person (`user`), anyone who can see its project (`project`), every
 * org member (`org`). Who changes it: its person; the project's editors; the org's admins. A view the caller cannot
 * see answers 404 like a missing one.
 */
import { isOrgAdmin, notFound, RequestError, type OrgRole } from "@yard/shared";
import { type SavedView, type SavedViewCreate, type SavedViewPatch, ViewQuery } from "@yard/shared/contract";
import { builtInView } from "@yard/shared/views";
import { and, asc, eq, or } from "drizzle-orm";
import type { ApiKeyAuth } from "../api-keys.ts";
import type { Db } from "../../db/client.ts";
import { savedView } from "../../db/schema/index.ts";
import { satisfies, workspaceAccess } from "../workspace-scope.ts";

export type SavedViewRow = typeof savedView.$inferSelect;

interface Caller {
	userId: string;
	orgId: string;
	orgRole: OrgRole;
	key?: ApiKeyAuth;
}

/** Project roles of the caller, looked up once per project. */
function projectRoles(db: Db, caller: Caller) {
	const cache = new Map<string, Promise<Awaited<ReturnType<typeof workspaceAccess>>>>();
	return (projectId: string) => {
		let hit = cache.get(projectId);
		if (!hit) cache.set(projectId, (hit = workspaceAccess(db, caller.userId, projectId, caller.key)));
		return hit;
	};
}

async function standing(db: Db, caller: Caller, row: SavedViewRow, roleOf = projectRoles(db, caller)): Promise<{ see: boolean; edit: boolean }> {
	if (row.orgId !== caller.orgId) return { see: false, edit: false };
	if (row.ownerKind === "user") return { see: row.userId === caller.userId, edit: row.userId === caller.userId };
	// A view scoped to a project is seen only by people who can see that project.
	const project = row.projectId ? await roleOf(row.projectId) : null;
	if (row.projectId && (!project || project.org.id !== caller.orgId)) return { see: false, edit: false };
	if (row.ownerKind === "project") return { see: true, edit: !!project && satisfies(project.role, "edit") };
	return { see: true, edit: isOrgAdmin(caller.orgRole) };
}

export function viewDto(row: SavedViewRow, canEdit: boolean): SavedView {
	return {
		id: row.id,
		orgId: row.orgId,
		projectId: row.projectId,
		ownerKind: row.ownerKind,
		userId: row.userId,
		app: row.app,
		name: row.name,
		layout: row.layout,
		query: ViewQuery.parse(row.query ?? {}),
		builtIn: row.builtIn,
		starred: row.starred,
		pinnedToSidebar: row.pinnedToSidebar,
		position: row.position,
		canEdit,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}

/** The views the caller can see in an org, optionally for one app and project. */
export async function listViews(db: Db, caller: Caller, filter: { app?: SavedViewRow["app"]; projectId?: string } = {}): Promise<SavedView[]> {
	const rows = await db
		.select()
		.from(savedView)
		.where(and(eq(savedView.orgId, caller.orgId), or(eq(savedView.ownerKind, "project"), eq(savedView.ownerKind, "org"), eq(savedView.userId, caller.userId)), filter.app ? eq(savedView.app, filter.app) : undefined, filter.projectId ? eq(savedView.projectId, filter.projectId) : undefined))
		.orderBy(asc(savedView.position), asc(savedView.createdAt));
	const roleOf = projectRoles(db, caller);
	const out: SavedView[] = [];
	for (const row of rows) {
		const s = await standing(db, caller, row, roleOf);
		if (s.see) out.push(viewDto(row, s.edit));
	}
	return out;
}

export async function createView(db: Db, caller: Caller, body: SavedViewCreate): Promise<SavedView> {
	const projectId = body.projectId ?? null;
	if (body.ownerKind === "project" && !projectId) throw new RequestError(400, "project_required", "A project view needs a project.");
	if (projectId) {
		const access = await workspaceAccess(db, caller.userId, projectId, caller.key);
		if (!access || access.org.id !== caller.orgId) throw notFound("workspace_not_found");
		if (body.ownerKind === "project" && !satisfies(access.role, "edit")) throw new RequestError(403, "forbidden", "Only the project's editors can save views for everyone in it.");
	}
	if (body.ownerKind === "org" && !isOrgAdmin(caller.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can save views for the whole org.");
	if (body.builtIn && !builtInView(body.app, body.builtIn)) throw new RequestError(400, "unknown_built_in", `There is no built-in ${body.app} view "${body.builtIn}".`);
	const base = body.builtIn ? builtInView(body.app, body.builtIn) : null;
	const [row] = await db
		.insert(savedView)
		.values({
			orgId: caller.orgId,
			projectId,
			ownerKind: body.ownerKind,
			userId: body.ownerKind === "user" ? caller.userId : null,
			app: body.app,
			name: body.name,
			layout: body.layout ?? base?.layout ?? "list",
			query: ViewQuery.parse(body.query ?? base?.query ?? {}),
			builtIn: body.builtIn ?? null,
			starred: body.starred ?? false,
			pinnedToSidebar: body.pinnedToSidebar ?? false,
			createdBy: caller.userId,
		})
		.returning();
	return viewDto(row!, true);
}

/** The view, if the caller can see it (else 404) and, with `edit`, change it (else 403). */
export async function viewFor(db: Db, caller: Omit<Caller, "orgId" | "orgRole">, viewId: string, membership: (orgId: string) => Promise<{ orgRole: OrgRole } | null>, edit: boolean): Promise<SavedViewRow> {
	const [row] = await db.select().from(savedView).where(eq(savedView.id, viewId));
	const m = row ? await membership(row.orgId) : null;
	if (!row || !m) throw notFound("view_not_found");
	const s = await standing(db, { ...caller, orgId: row.orgId, orgRole: m.orgRole }, row);
	if (!s.see) throw notFound("view_not_found");
	if (edit && !s.edit) throw new RequestError(403, "forbidden", row.ownerKind === "project" ? "Only the project's editors can change this view." : "Only org admins can change this view.");
	return row;
}

export async function patchView(db: Db, row: SavedViewRow, patch: SavedViewPatch): Promise<SavedView> {
	const [next] = await db
		.update(savedView)
		.set({ ...(patch.name !== undefined && { name: patch.name }), ...(patch.layout && { layout: patch.layout }), ...(patch.query && { query: ViewQuery.parse(patch.query) }), ...(patch.starred !== undefined && { starred: patch.starred }), ...(patch.pinnedToSidebar !== undefined && { pinnedToSidebar: patch.pinnedToSidebar }), ...(patch.position !== undefined && { position: patch.position }), updatedAt: new Date() })
		.where(eq(savedView.id, row.id))
		.returning();
	return viewDto(next!, true);
}

export async function deleteView(db: Db, row: SavedViewRow): Promise<void> {
	await db.delete(savedView).where(eq(savedView.id, row.id));
}
