import { canEditWorkspace, effectiveWorkspaceRole, notFound, type PersonalRunnerPolicy, RequestError, type OrgRole, type WorkspaceRole } from "@yard/shared";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { AuthContext } from "../auth/session.ts";
import type { Db } from "../db/client.ts";
import { canvasBoard, canvasBoardMember, canvasSheet, canvasSheetMember, org, orgMember, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { requireAuth } from "../middleware/auth.ts";
import { type ApiKeyAuth, roleThroughKey } from "./api-keys.ts";
import { overSeatsRefusal, seatLimited } from "./billing.ts";
import { smallestPlanFor, takesSeat } from "@yard/shared";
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
	/** Read-only only because the org is over its plan's seats (billing): a write is `402 plan_required`, not 403. */
	seatLimited?: boolean;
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
	const input = { orgRole, memberRole: member?.role ?? null, orgAccess: row.workspace.orgAccess, personalRunner: personalPolicy(row.runner), userId };
	// An org over its seats: everyone holding one but its keeper is capped at viewer (lib/billing.ts).
	const limited = await seatLimited(db, row.org, userId, orgRole);
	const role = effectiveWorkspaceRole({ ...input, readOnly: limited });
	if (!role) return null;
	return { workspace: row.workspace, org: row.org, orgRole, role, seatLimited: limited && canEditWorkspace(effectiveWorkspaceRole(input)) };
}

export type SheetRow = typeof canvasSheet.$inferSelect;
export type BoardRow = typeof canvasBoard.$inferSelect;

export interface SheetScope extends Omit<WorkspaceScope, "auth"> {
	sheet: SheetRow;
	/** What the person may do on this sheet: their role on its board. */
	sheetRole: WorkspaceRole;
	/** May delete it: workspace owners, and whoever made it while they may still edit its board. */
	canManage: boolean;
}

export interface BoardScope extends Omit<WorkspaceScope, "auth"> {
	board: BoardRow;
	/** What the person may do on this board and its tabs. */
	boardRole: WorkspaceRole;
	/** May change its icon, access and members, or delete it. */
	canManage: boolean;
}

/** The lower of two roles: viewer < editor < owner. */
const lower = (a: WorkspaceRole, b: WorkspaceRole): WorkspaceRole => (a === "viewer" || b === "viewer" ? "viewer" : a === "editor" || b === "editor" ? "editor" : "owner");

/**
 * What a person's workspace standing makes of one board, and so of every tab of it. Workspace owners (org owners and
 * admins among them) always have it, as owners. A board open to the workspace is what the workspace is to them. A
 * restricted one needs a member row (whoever restricts a board is put on its list), and gives the lower of the
 * workspace role and the role on the list. Null: the board is not theirs to see.
 */
export function boardRoleFor(ws: { role: WorkspaceRole; userId: string }, board: Pick<BoardRow, "access" | "createdBy">, member: WorkspaceRole | null): { role: WorkspaceRole; canManage: boolean } | null {
	if (ws.role === "owner") return { role: "owner", canManage: true };
	const creator = board.createdBy === ws.userId;
	if (board.access === "workspace") return { role: ws.role, canManage: creator && canEditWorkspace(ws.role) };
	if (!member) return null;
	const role = lower(ws.role, member);
	return { role, canManage: creator && canEditWorkspace(role) };
}

/**
 * What a person's workspace standing makes of one sheet. Workspace owners always have it, as owners. A sheet open to
 * the workspace is what the workspace is to them; deleting it takes its creator while they may edit. A restricted one
 * needs a member row (whoever restricts it is put on its list) and gives the lower of the workspace role and the role
 * on the list. Null: the sheet is not theirs to see.
 */
export function sheetRoleFor(ws: { role: WorkspaceRole; userId: string }, sheet: Pick<SheetRow, "access" | "createdBy">, member: WorkspaceRole | null): { role: WorkspaceRole; canManage: boolean } | null {
	if (ws.role === "owner") return { role: "owner", canManage: true };
	const creator = sheet.createdBy === ws.userId;
	if (sheet.access === "workspace") return { role: ws.role, canManage: creator && canEditWorkspace(ws.role) };
	if (!member) return null;
	const role = lower(ws.role, member);
	return { role, canManage: creator && canEditWorkspace(role) };
}

/**
 * A user's standing on one board (see `boardRoleFor`), or null when they may not see it: no access to its workspace,
 * not on a restricted board's list, or no such board.
 */
export async function boardAccess(db: Db, userId: string, boardId: string, key?: ApiKeyAuth): Promise<BoardScope | null> {
	const [board] = await db.select().from(canvasBoard).where(eq(canvasBoard.id, boardId));
	if (!board) return null;
	const ws = await workspaceAccess(db, userId, board.workspaceId, key);
	if (!ws) return null;
	const [member] = board.access === "restricted" ? await db.select({ role: canvasBoardMember.role }).from(canvasBoardMember).where(and(eq(canvasBoardMember.boardId, board.id), eq(canvasBoardMember.userId, userId))) : [];
	const standing = boardRoleFor({ role: ws.role, userId }, board, member?.role ?? null);
	return standing ? { ...ws, board, boardRole: standing.role, canManage: standing.canManage } : null;
}

/**
 * A user's standing on one sheet, or null when they may not see it: no access to its workspace, not on its restricted
 * list, or no such sheet. Access is the sheet's own (a canvas, or a tab with its docs), never its board's. The first
 * sheet has no row: it is the workspace.
 */
export async function sheetAccess(db: Db, userId: string, sheetId: string, key?: ApiKeyAuth): Promise<SheetScope | null> {
	const [sheet] = await db.select().from(canvasSheet).where(eq(canvasSheet.id, sheetId));
	if (!sheet) return null;
	const ws = await workspaceAccess(db, userId, sheet.workspaceId, key);
	if (!ws) return null;
	const [member] = sheet.access === "restricted" ? await db.select({ role: canvasSheetMember.role }).from(canvasSheetMember).where(and(eq(canvasSheetMember.sheetId, sheet.id), eq(canvasSheetMember.userId, userId))) : [];
	const mine = sheetRoleFor({ role: ws.role, userId }, sheet, member?.role ?? null);
	if (!mine) return null;
	return { ...ws, sheet, sheetRole: mine.role, canManage: mine.canManage };
}

/** The boards of a workspace a person may see, in sidebar order, each with their standing on it. */
export async function visibleBoards(db: Db, userId: string, ws: { workspaceId: string; role: WorkspaceRole }): Promise<{ board: BoardRow; role: WorkspaceRole; canManage: boolean }[]> {
	const rows = await db.select().from(canvasBoard).where(eq(canvasBoard.workspaceId, ws.workspaceId)).orderBy(canvasBoard.position, canvasBoard.createdAt);
	const mine = new Map(
		(await db.select({ boardId: canvasBoardMember.boardId, role: canvasBoardMember.role }).from(canvasBoardMember).innerJoin(canvasBoard, eq(canvasBoard.id, canvasBoardMember.boardId)).where(and(eq(canvasBoard.workspaceId, ws.workspaceId), eq(canvasBoardMember.userId, userId)))).map((r) => [r.boardId, r.role]),
	);
	return rows.flatMap((board) => {
		const standing = boardRoleFor({ role: ws.role, userId }, board, mine.get(board.id) ?? null);
		return standing ? [{ board, ...standing }] : [];
	});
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
 * exist; too little for the action is a 403. `manage` is deleting it.
 */
export async function requireSheet(c: Context<AppEnv>, sheetId: string, need: "view" | "edit" | "manage" = "view"): Promise<SheetScope & { auth: AuthContext }> {
	const auth = requireAuth(c);
	const access = await sheetAccess(c.get("deps").db, auth.user.id, sheetId, auth.apiKey);
	if (!access) throw notFound("sheet_not_found");
	if (need !== "view" && access.seatLimited && !(need === "edit" ? canEditWorkspace(access.sheetRole) : access.canManage)) throw overSeatsRefusal(access.org, smallestPlanFor(await seatCount(c, access.org.id)));
	if (need === "edit" && !canEditWorkspace(access.sheetRole)) throw new RequestError(403, "forbidden", "You have view-only access to this board.");
	if (need === "manage" && !access.canManage) throw new RequestError(403, "forbidden", "Only workspace owners and whoever made this tab can delete it.");
	return { auth, ...access };
}

/**
 * The caller's access to a board, like `requireSheet`: none at all is a 404, the same as a board that does not exist.
 * `manage` is its icon, access, members and deleting it.
 */
export async function requireBoard(c: Context<AppEnv>, boardId: string, need: "view" | "edit" | "manage" = "view"): Promise<BoardScope & { auth: AuthContext }> {
	const auth = requireAuth(c);
	const access = await boardAccess(c.get("deps").db, auth.user.id, boardId, auth.apiKey);
	if (!access) throw notFound("board_not_found");
	if (need !== "view" && access.seatLimited && !(need === "edit" ? canEditWorkspace(access.boardRole) : access.canManage)) throw overSeatsRefusal(access.org, smallestPlanFor(await seatCount(c, access.org.id)));
	if (need === "edit" && !canEditWorkspace(access.boardRole)) throw new RequestError(403, "forbidden", "You have view-only access to this board.");
	if (need === "manage" && !access.canManage) throw new RequestError(403, "forbidden", "Only workspace owners and whoever made this board can change it.");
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
	if (!satisfies(access.role, need) && access.seatLimited) throw overSeatsRefusal(access.org, smallestPlanFor(await seatCount(c, access.org.id)));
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

async function seatCount(c: Context<AppEnv>, orgId: string): Promise<number> {
	const rows = await c.get("deps").db.select({ role: orgMember.role }).from(orgMember).where(eq(orgMember.orgId, orgId));
	return rows.filter((r) => takesSeat(r.role)).length;
}
