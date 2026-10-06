import { canEditWorkspace, effectiveWorkspaceRole, isValidContainerSlug, notFound, type PersonalRunnerPolicy, RequestError, type OrgRole, type WorkspaceRole } from "@yard/shared";
import { parseDocId } from "@yard/shared/canvas";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { AuthContext } from "../auth/session.ts";
import type { Db } from "../db/client.ts";
import { canvasSheet, canvasSheetMember, org, orgMember, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { requireAuth } from "../middleware/auth.ts";
import { type ApiKeyAuth, roleThroughKey } from "./api-keys.ts";
import type { OrgRow } from "./scope.ts";

export type WorkspaceRow = typeof workspace.$inferSelect;

/** The cap a personal runner puts on everyone but its owner; null for any other runner. */
export const personalPolicy = (r: Pick<typeof runner.$inferSelect, "scope" | "ownerId" | "othersCanEdit"> | null | undefined): PersonalRunnerPolicy | null =>
	r?.scope === "personal" && r.ownerId ? { ownerId: r.ownerId, othersCanEdit: r.othersCanEdit } : null;

/** How a runner is shown: shared by Yard (on a paid plan or not), an organization's, or one person's. */
export const runnerKind = (r: Pick<typeof runner.$inferSelect, "scope" | "tier"> | null | undefined): "official" | "official-pro" | "org" | "personal" =>
	r?.scope === "personal" ? "personal" : r?.scope === "org" ? "org" : r?.tier === "pro" ? "official-pro" : "official";

export interface WorkspaceScope {
	auth: AuthContext;
	org: OrgRow;
	orgRole: OrgRole;
	workspace: WorkspaceRow;
	role: WorkspaceRole;
}

export type Need = "view" | "edit" | "own";

/** A user's standing on a workspace, or null when they have none (not in the org, or no access here). */
export async function workspaceAccess(db: Db, userId: string, workspaceId: string, key?: ApiKeyAuth): Promise<Omit<WorkspaceScope, "auth"> | null> {
	const [row] = await db
		.select({ workspace, org, orgRole: orgMember.role, runner })
		.from(workspace)
		.innerJoin(org, eq(org.id, workspace.orgId))
		.innerJoin(orgMember, and(eq(orgMember.orgId, org.id), eq(orgMember.userId, userId)))
		.leftJoin(runner, eq(runner.id, workspace.runnerId))
		.where(eq(workspace.id, workspaceId));
	if (!row) return null;
	const orgRole = roleThroughKey(key, row.org.id, row.orgRole);
	if (!orgRole) return null;
	const [member] = await db
		.select({ role: workspaceMember.role })
		.from(workspaceMember)
		.where(and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.userId, userId)));
	const role = effectiveWorkspaceRole({ orgRole, memberRole: member?.role ?? null, orgAccess: row.workspace.orgAccess, personalRunner: personalPolicy(row.runner), userId });
	return role ? { workspace: row.workspace, org: row.org, orgRole, role } : null;
}

export type SheetRow = typeof canvasSheet.$inferSelect;

export interface SheetScope extends Omit<WorkspaceScope, "auth"> {
	sheet: SheetRow;
	/** What the person may do on this sheet. */
	sheetRole: WorkspaceRole;
	/** May change its name, place, access and members, or delete it. */
	canManage: boolean;
}

/** The lower of two roles: viewer < editor < owner. */
const lower = (a: WorkspaceRole, b: WorkspaceRole): WorkspaceRole => (a === "viewer" || b === "viewer" ? "viewer" : a === "editor" || b === "editor" ? "editor" : "owner");

/**
 * What a person's workspace standing makes of one sheet. Workspace owners (org owners and admins among them) always
 * have it, as owners. A sheet open to the workspace is what the workspace is to them. A restricted one needs a member
 * row (its creator counts as an editor of it), and gives the lower of the workspace role and the sheet role. Null:
 * the sheet is not theirs to see.
 */
export function sheetRoleFor(ws: { role: WorkspaceRole; userId: string }, sheet: Pick<SheetRow, "access" | "createdBy">, member: WorkspaceRole | null): { role: WorkspaceRole; canManage: boolean } | null {
	if (ws.role === "owner") return { role: "owner", canManage: true };
	const creator = sheet.createdBy === ws.userId;
	if (sheet.access === "workspace") return { role: ws.role, canManage: creator && canEditWorkspace(ws.role) };
	const own = member ?? (creator ? "editor" : null);
	if (!own) return null;
	return { role: lower(ws.role, own), canManage: creator && canEditWorkspace(ws.role) };
}

/**
 * A user's standing on one sheet (see `sheetRoleFor`), or null when they may not see it: no access to its
 * workspace, not on a restricted sheet's list, or no such sheet. The first sheet has no row: it is the workspace.
 */
export async function sheetAccess(db: Db, userId: string, sheetId: string, key?: ApiKeyAuth): Promise<SheetScope | null> {
	const [sheet] = await db.select().from(canvasSheet).where(eq(canvasSheet.id, sheetId));
	if (!sheet) return null;
	const ws = await workspaceAccess(db, userId, sheet.workspaceId, key);
	if (!ws) return null;
	const [member] = sheet.access === "restricted" ? await db.select({ role: canvasSheetMember.role }).from(canvasSheetMember).where(and(eq(canvasSheetMember.sheetId, sheet.id), eq(canvasSheetMember.userId, userId))) : [];
	const standing = sheetRoleFor({ role: ws.role, userId }, sheet, member?.role ?? null);
	return standing ? { ...ws, sheet, sheetRole: standing.role, canManage: standing.canManage } : null;
}

/**
 * May this person open a canvas document (a workspace canvas, a sheet, a project's canvas), and change it? With the
 * runner that holds it. The same answer for the API's live rooms and for a private runner's (`direct.docAccess`).
 */
export async function docAccess(db: Db, userId: string, docId: string): Promise<{ runnerId: string; canEdit: boolean } | null> {
	const ref = parseDocId(docId);
	if (!ref || (ref.container !== null && !isValidContainerSlug(ref.container))) return null;
	// A sheet: only for people who may open that sheet, of that workspace.
	if (ref.sheet) {
		const access = await sheetAccess(db, userId, ref.sheet);
		if (!access || access.workspace.id !== ref.workspaceId || access.workspace.status !== "ready" || !access.workspace.runnerId) return null;
		return { runnerId: access.workspace.runnerId, canEdit: canEditWorkspace(access.sheetRole) };
	}
	const access = await workspaceAccess(db, userId, ref.workspaceId);
	if (!access || access.workspace.status !== "ready" || !access.workspace.runnerId) return null;
	return { runnerId: access.workspace.runnerId, canEdit: canEditWorkspace(access.role) };
}

/** The sheets of a workspace a person may see, in tab order, each with their standing on it. */
export async function visibleSheets(db: Db, userId: string, ws: { workspaceId: string; role: WorkspaceRole }): Promise<{ sheet: SheetRow; role: WorkspaceRole; canManage: boolean }[]> {
	const rows = await db.select().from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.workspaceId)).orderBy(canvasSheet.position, canvasSheet.createdAt);
	const mine = new Map(
		(await db.select({ sheetId: canvasSheetMember.sheetId, role: canvasSheetMember.role }).from(canvasSheetMember).innerJoin(canvasSheet, eq(canvasSheet.id, canvasSheetMember.sheetId)).where(and(eq(canvasSheet.workspaceId, ws.workspaceId), eq(canvasSheetMember.userId, userId)))).map((r) => [r.sheetId, r.role]),
	);
	return rows.flatMap((sheet) => {
		const standing = sheetRoleFor({ role: ws.role, userId }, sheet, mine.get(sheet.id) ?? null);
		return standing ? [{ sheet, ...standing }] : [];
	});
}

/**
 * The caller's access to a sheet, like `requireWorkspace`: none at all is a 404, the same as a sheet that does not
 * exist; too little for the action is a 403. `manage` is renaming, moving, access, members and deleting.
 */
export async function requireSheet(c: Context<AppEnv>, sheetId: string, need: "view" | "edit" | "manage" = "view"): Promise<SheetScope & { auth: AuthContext }> {
	const auth = requireAuth(c);
	const access = await sheetAccess(c.get("deps").db, auth.user.id, sheetId, auth.apiKey);
	if (!access) throw notFound("sheet_not_found");
	if (need === "edit" && !canEditWorkspace(access.sheetRole)) throw new RequestError(403, "forbidden", "You have view-only access to this sheet.");
	if (need === "manage" && !access.canManage) throw new RequestError(403, "forbidden", "Only workspace owners and whoever made this sheet can change it.");
	return { auth, ...access };
}

export const satisfies = (role: WorkspaceRole, need: Need): boolean => (need === "view" ? true : need === "edit" ? canEditWorkspace(role) : role === "owner");

/**
 * The caller's access to a workspace. No access at all is a 404 — the same
 * answer as a workspace that does not exist — so ids cannot be probed.
 * Access that is too weak for the action is a 403.
 */
export async function requireWorkspace(c: Context<AppEnv>, workspaceId: string, need: Need = "view"): Promise<WorkspaceScope> {
	const auth = requireAuth(c);
	const access = await workspaceAccess(c.get("deps").db, auth.user.id, workspaceId, auth.apiKey);
	if (!access) throw notFound("workspace_not_found");
	if (!satisfies(access.role, need)) throw new RequestError(403, "forbidden", need === "own" ? "Only workspace owners can do this." : "You have view-only access to this workspace.");
	return { auth, ...access };
}

/** For actions that need the runner: the workspace must be live on a runner that is connected. */
export function requireLive(scope: Pick<WorkspaceScope, "workspace">, isOnline: (runnerId: string) => boolean): string {
	const { workspace: ws } = scope;
	if (ws.status === "archived") throw new RequestError(409, "workspace_archived", "This workspace is archived.");
	if (ws.status !== "ready" || !ws.runnerId) throw new RequestError(409, "workspace_not_ready", "This workspace is not ready yet.");
	if (!isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The runner for this workspace is offline, so it is read-only.");
	return ws.runnerId;
}
