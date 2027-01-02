import { canEditWorkspace, effectiveWorkspaceRole, notFound, type PersonalRunnerPolicy, RequestError, type OrgRole, type WorkspaceRole } from "@yard/shared";
import { posix } from "node:path";
import { and, eq, isNull, ne } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { AuthContext } from "../auth/session.ts";
import type { Db } from "../db/client.ts";
import { canvasSheet, org, orgMember, runner, user, workspace, workspaceMember } from "../db/schema/index.ts";
import { requireAuth } from "../middleware/auth.ts";
import { type ApiKeyAuth, roleThroughKey } from "./api-keys.ts";
import { requireFeatureOn } from "./features.ts";
import type { OrgRow } from "./scope.ts";

export type WorkspaceRow = typeof workspace.$inferSelect;

/** The cap a personal runner puts on everyone but its owner; null for any other runner. */
export const personalPolicy = (r: Pick<typeof runner.$inferSelect, "scope" | "ownerId" | "othersCanEdit"> | null | undefined): PersonalRunnerPolicy | null =>
	r?.scope === "personal" && r.ownerId ? { ownerId: r.ownerId, othersCanEdit: r.othersCanEdit } : null;

/** How a runner is shown: shared by the instance (standard or pro tier), an organization's, or one person's. */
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

/**
 * A user's standing on a workspace, or null when they have none (not in the org, or no access here). A disabled
 * account has none anywhere: its shells end and its box sessions are refused (`accessChanged` on disabling).
 */
export async function workspaceAccess(db: Db, userId: string, workspaceId: string, key?: ApiKeyAuth): Promise<Omit<WorkspaceScope, "auth"> | null> {
	const [row] = await db
		.select({ workspace, org, orgRole: orgMember.role, runner })
		.from(workspace)
		.innerJoin(org, eq(org.id, workspace.orgId))
		.innerJoin(orgMember, and(eq(orgMember.orgId, org.id), eq(orgMember.userId, userId)))
		.innerJoin(user, and(eq(user.id, orgMember.userId), isNull(user.disabledAt)))
		.leftJoin(runner, eq(runner.id, workspace.runnerId))
		.where(eq(workspace.id, workspaceId));
	if (!row) return null;
	const orgRole = roleThroughKey(key, row.org.id, row.orgRole);
	if (!orgRole) return null;
	const [member] = await db
		.select({ role: workspaceMember.role })
		.from(workspaceMember)
		.where(and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.userId, userId)));
	const input = { orgRole, memberRole: member?.role ?? null, orgAccess: row.workspace.orgAccess, personalRunner: personalPolicy(row.runner), userId };
	const role = effectiveWorkspaceRole(input);
	if (!role) return null;
	return { workspace: row.workspace, org: row.org, orgRole, role };
}

export type SheetRow = typeof canvasSheet.$inferSelect;

export interface SheetScope extends Omit<WorkspaceScope, "auth"> {
	sheet: SheetRow;
	/** What the person may do on this sheet. */
	sheetRole: WorkspaceRole;
	/** May delete it: workspace owners, and whoever made it while they may still edit it. */
	canManage: boolean;
}

/**
 * What a person's workspace standing makes of one sheet: every sheet is open to everyone in the workspace, with their
 * workspace role (there is no per-sheet list since #435). Workspace owners manage every sheet; its creator manages it
 * while they may edit.
 */
export function sheetRoleFor(ws: { role: WorkspaceRole; userId: string }, sheet: Pick<SheetRow, "createdBy">): { role: WorkspaceRole; canManage: boolean } {
	if (ws.role === "owner") return { role: "owner", canManage: true };
	return { role: ws.role, canManage: sheet.createdBy === ws.userId && canEditWorkspace(ws.role) };
}

/**
 * Rows of `canvas_sheet` still in use: an investigation's record (or its tab, from before) and a document of docs kept
 * apart. Extra canvases (kind `canvas`, from when a workspace could have sheets beside its own document) are gone as a
 * feature: their rows and files are kept, but nothing reads them, as if they did not exist.
 */
const liveSheet = ne(canvasSheet.kind, "canvas");

/**
 * A user's standing on one sheet (an investigation, or a document of docs), or null when they have no access to its
 * workspace or it is gone: everything in a workspace is open to its members. The workspace's own document has no row:
 * it is the workspace.
 */
export async function sheetAccess(db: Db, userId: string, sheetId: string, key?: ApiKeyAuth): Promise<SheetScope | null> {
	const [sheet] = await db.select().from(canvasSheet).where(and(eq(canvasSheet.id, sheetId), liveSheet));
	if (!sheet) return null;
	const ws = await workspaceAccess(db, userId, sheet.workspaceId, key);
	if (!ws) return null;
	const mine = sheetRoleFor({ role: ws.role, userId }, sheet);
	return { ...ws, sheet, sheetRole: mine.role, canManage: mine.canManage };
}

/**
 * A user's standing on one chat: their standing on its workspace. A chat that lives on a sheet (`sheetId`: a block's,
 * an investigation's, or a doc's kept in a document of its own) needs that sheet to be there, in the same
 * workspace. Null when they may not open it.
 */
export async function chatAccess(db: Db, userId: string, chat: { workspaceId: string; sheetId: string | null }, key?: ApiKeyAuth): Promise<(Omit<WorkspaceScope, "auth"> & { chatRole: WorkspaceRole }) | null> {
	const ws = await workspaceAccess(db, userId, chat.workspaceId, key);
	if (!ws) return null;
	if (chat.sheetId) {
		const sheet = await sheetAccess(db, userId, chat.sheetId, key);
		if (!sheet || sheet.workspace.id !== chat.workspaceId) return null;
	}
	return { ...ws, chatRole: ws.role };
}

/**
 * The tab a path of the workspace root belongs to: `sheets/<id>/…` (`apps/runner/src/fs/layout.ts`) gives `<id>`;
 * anything else null. Normalised as the runner's jail does, so `./sheets/x` and `a/../sheets/x` are caught too.
 */
export function sheetOfPath(path: string): string | null {
	const clean = posix.normalize(path.replace(/^\/+/, "") || ".");
	return clean.match(/^sheets\/([^/]+)(?:\/|$)/)?.[1] ?? null;
}

/**
 * Files of a tab (`sheets/<id>/…` in the workspace root) need that tab to be this workspace's: a folder left by one that
 * is gone, or another workspace's id, is 404, as for a file that does not exist; a viewer gets 403 on a change. Paths
 * elsewhere pass. Every tab is open to everyone in the workspace (docs/security.md).
 */
export async function requireSheetPath(db: Db, userId: string, workspaceId: string, path: string, need: "view" | "edit", key?: ApiKeyAuth): Promise<void> {
	const id = sheetOfPath(path);
	if (!id) return;
	const access = await sheetAccess(db, userId, id, key);
	if (!access || access.workspace.id !== workspaceId) throw notFound("file_not_found");
	if (need === "edit" && !canEditWorkspace(access.sheetRole)) throw new RequestError(403, "forbidden", "You have view-only access to this canvas.");
}

/** Drops from a listing of the workspace root what lies in the folder of a tab that is not (or no longer) this workspace's. */
export async function withoutHiddenSheets<T>(db: Db, userId: string, ws: { workspaceId: string; role: WorkspaceRole }, items: T[], pathOf: (item: T) => string): Promise<T[]> {
	if (!items.some((item) => sheetOfPath(pathOf(item)))) return items;
	const open = new Set((await visibleSheets(db, userId, ws)).map((s) => s.sheet.id));
	return items.filter((item) => {
		const id = sheetOfPath(pathOf(item));
		return !id || open.has(id);
	});
}

/** The sheets of a workspace a person may see, in tab order, each with their standing on it. */
export async function visibleSheets(db: Db, userId: string, ws: { workspaceId: string; role: WorkspaceRole }): Promise<{ sheet: SheetRow; role: WorkspaceRole; canManage: boolean }[]> {
	const rows = await db.select().from(canvasSheet).where(and(eq(canvasSheet.workspaceId, ws.workspaceId), liveSheet)).orderBy(canvasSheet.position, canvasSheet.createdAt);
	return rows.map((sheet) => ({ sheet, ...sheetRoleFor({ role: ws.role, userId }, sheet) }));
}

/**
 * The caller's access to a sheet, like `requireWorkspace`: none at all is a 404, the same as a sheet that does not
 * exist; too little for the action is a 403. `manage` is deleting it.
 */
export async function requireSheet(c: Context<AppEnv>, sheetId: string, need: "view" | "edit" | "manage" = "view"): Promise<SheetScope & { auth: AuthContext }> {
	const auth = requireAuth(c);
	const access = await sheetAccess(c.get("deps").db, auth.user.id, sheetId, auth.apiKey);
	if (!access) throw notFound("sheet_not_found");

	if (need === "edit" && !canEditWorkspace(access.sheetRole)) throw new RequestError(403, "forbidden", "You have view-only access to this canvas.");
	if (need === "manage" && !access.canManage) throw new RequestError(403, "forbidden", "Only workspace owners and whoever made this canvas can delete it.");
	await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id }, access.sheet.kind);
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
	// A route of one of Yard's features whose mod is off here answers 404 (`features.ts`).
	await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
	return { auth, ...access };
}

/** For actions that need the runner: the workspace must be live on a runner that is connected. */
export function requireLive(scope: Pick<WorkspaceScope, "workspace">, isOnline: (runnerId: string) => boolean): string {
	const { workspace: ws } = scope;
	if (ws.status === "archived") throw new RequestError(409, "workspace_archived", "This workspace is archived.");
	// Setting it up failed: say what went wrong, since waiting does not help.
	if (ws.status === "error") throw new RequestError(409, "workspace_failed", `This project could not be set up on its computer: ${ws.error ?? "no reason was given"}`);
	if (ws.status !== "ready" || !ws.runnerId) throw new RequestError(409, "workspace_not_ready", "This workspace is not ready yet.");
	if (!isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline, so it is read-only.");
	return ws.runnerId;
}
