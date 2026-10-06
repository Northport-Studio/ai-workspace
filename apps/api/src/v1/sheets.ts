import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, compareVersions, notFound, RequestError } from "@yard/shared";
import { docIds } from "@yard/shared/canvas";
import { CreateSheetBody, Ok, SetSheetMemberBody, Sheet, SheetList, SheetMembers, UpdateSheetBody } from "@yard/shared/contract";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { canvasSheet, canvasSheetMember, container, orgMember, runner, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { FIRST_SHEET_NAME } from "../lib/sheets.ts";
import { requireLive, requireSheet, requireWorkspace, type SheetRow, sheetAccess, visibleSheets, workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["sheets"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

/** Runners from this version on keep sheets (`DocRef.sheet`, `doc.archive`). An older one would open the workspace canvas instead. */
export const MIN_SHEETS_VERSION = "0.11.0";
const MAX_SHEETS = 50;

const list = createRoute({ method: "get", path: "/workspaces/{ws}/sheets", tags, summary: "The sheets of the workspace canvas the caller may open, the first one first", request: { params: WsParam }, responses: { 200: jsonRes(SheetList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/sheets", tags, summary: "Add a sheet to the workspace canvas", request: { params: WsParam, body: jsonBody(CreateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/sheets/{id}", tags, summary: "Rename a sheet, move it, or change who may open it", request: { params: IdParam, body: jsonBody(UpdateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/sheets/{id}", tags, summary: "Delete a sheet (its files are archived in the workspace's history)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const members = createRoute({ method: "get", path: "/sheets/{id}/members", tags, summary: "Who is on a sheet's list", request: { params: IdParam }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const setMember = createRoute({ method: "put", path: "/sheets/{id}/members/{user}", tags, summary: "Put someone on a sheet's list, or change their role there", request: { params: IdParam.extend({ user: z.string() }), body: jsonBody(SetSheetMemberBody) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const removeMember = createRoute({ method: "delete", path: "/sheets/{id}/members/{user}", tags, summary: "Take someone off a sheet's list", request: { params: IdParam.extend({ user: z.string() }) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });

/**
 * Sheets: more canvases in one workspace, shown as tabs. The first sheet is the workspace canvas (no row, always
 * open to the workspace); each other one is a document of its own, so a restricted sheet's blocks never reach
 * people who are not on its list. Workspace owners and editors add sheets; renaming and moving takes edit rights
 * on the sheet; access, members and deleting take a workspace owner or the sheet's creator.
 */
export function registerSheetRoutes(v1: App, deps: AppDeps): void {
	const { db, broker, links, rooms } = deps;

	const names = async (ids: (string | null)[]) => {
		const wanted = [...new Set(ids.filter((id): id is string => !!id))];
		const rows = wanted.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted)) : [];
		return new Map(rows.map((r) => [r.id, r]));
	};

	const toDto = (row: SheetRow, standing: { role: z.infer<typeof Sheet>["role"]; canManage: boolean }, people: Map<string, { id: string; name: string }>): z.infer<typeof Sheet> => ({
		id: row.id,
		name: row.name,
		docId: docIds.sheet(row.workspaceId, row.id),
		access: row.access,
		role: standing.role,
		canManage: standing.canManage,
		createdBy: row.createdBy ? (people.get(row.createdBy) ?? null) : null,
	});

	/** Open tabs read their list again; each person only ever receives the sheets they may see. */
	const changed = (workspaceId: string) => broker.publish(`ws:${workspaceId}`, "sheets.changed", { workspaceId });

	/** Who is on the list now. */
	const describeMembers = async (row: SheetRow): Promise<z.infer<typeof SheetMembers>> => {
		const rows = await db.select({ userId: canvasSheetMember.userId, role: canvasSheetMember.role, name: user.name, email: user.email }).from(canvasSheetMember).innerJoin(user, eq(user.id, canvasSheetMember.userId)).where(eq(canvasSheetMember.sheetId, row.id)).orderBy(user.name);
		return { access: row.access, members: rows };
	};

	/**
	 * Everyone with the sheet open is checked again: someone who lost it is dropped from its document, someone whose
	 * role there changed is joined again by their tab with the new one.
	 */
	const recheck = async (row: SheetRow) => {
		const runnerId = (await deps.workspaces.where(row.workspaceId))?.runnerId ?? null;
		await rooms.recheck(
			docIds.sheet(row.workspaceId, row.id),
			async (userId) => {
				const access = await sheetAccess(db, userId, row.id);
				return access ? { canEdit: canEditWorkspace(access.sheetRole) } : null;
			},
			runnerId,
		);
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const people = await names(rows.map((r) => r.sheet.createdBy));
		const first: z.infer<typeof Sheet> = { id: null, name: FIRST_SHEET_NAME, docId: docIds.workspace(scope.workspace.id), access: "workspace", role: scope.role, canManage: false, createdBy: null };
		return c.json({ sheets: [first, ...rows.map((r) => toDto(r.sheet, r, people))] }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const [host] = await db.select({ version: runner.version }).from(runner).where(eq(runner.id, runnerId));
		if (!host?.version || compareVersions(host.version, MIN_SHEETS_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This workspace's runner${host?.version ? ` (${host.version})` : ""} is too old for sheets. Update it to ${MIN_SHEETS_VERSION} or later.`);
		// `~/sheets` is where sheets live: a project of that name from before sheets would be in the way.
		const [clash] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, "sheets")));
		if (clash) throw new RequestError(409, "sheets_dir_taken", "A project in this workspace is called “sheets”, which is where sheets are kept. Rename or delete that project first.");
		const [{ n, last } = { n: 0, last: -1 }] = await db.select({ n: sql<number>`count(*)::int`, last: sql<number>`coalesce(max(${canvasSheet.position}), -1)::int` }).from(canvasSheet).where(eq(canvasSheet.workspaceId, scope.workspace.id));
		if (n >= MAX_SHEETS) throw new RequestError(409, "too_many_sheets", `A workspace can have at most ${MAX_SHEETS + 1} sheets.`);
		const [row] = await db.insert(canvasSheet).values({ workspaceId: scope.workspace.id, name: c.req.valid("json").name, position: last + 1, createdBy: scope.auth.user.id }).returning();
		changed(scope.workspace.id);
		const standing = (await sheetAccess(db, scope.auth.user.id, row!.id))!;
		return c.json(toDto(row!, { role: standing.sheetRole, canManage: standing.canManage }, await names([row!.createdBy])), 200);
	});

	v1.openapi(update, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireSheet(c, c.req.valid("param").id, body.access !== undefined ? "manage" : "edit");
		const row = scope.sheet;
		let next = row;
		await db.transaction(async (tx) => {
			if (body.position !== undefined && body.position !== row.position) {
				// The others close up around it, so positions stay 0, 1, 2… in tab order.
				const others = (await tx.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, row.workspaceId), ne(canvasSheet.id, row.id))).orderBy(canvasSheet.position, canvasSheet.createdAt)).map((r) => r.id);
				const at = Math.min(body.position, others.length);
				others.splice(at, 0, row.id);
				for (const [i, id] of others.entries()) await tx.update(canvasSheet).set({ position: i }).where(eq(canvasSheet.id, id));
			}
			const patch = { ...(body.name !== undefined ? { name: body.name } : {}), ...(body.access !== undefined ? { access: body.access } : {}) };
			const [updated] = Object.keys(patch).length ? await tx.update(canvasSheet).set(patch).where(eq(canvasSheet.id, row.id)).returning() : await tx.select().from(canvasSheet).where(eq(canvasSheet.id, row.id));
			next = updated!;
			// Whoever restricts a sheet stays on it.
			if (body.access === "restricted" && row.access !== "restricted" && scope.role !== "owner") {
				await tx.insert(canvasSheetMember).values({ sheetId: row.id, userId: scope.auth.user.id, role: "editor" }).onConflictDoNothing();
			}
		});
		changed(row.workspaceId);
		if (body.access !== undefined && body.access !== row.access) await recheck(next);
		const standing = (await sheetAccess(db, scope.auth.user.id, row.id))!;
		return c.json(toDto(next, { role: standing.sheetRole, canManage: standing.canManage }, await names([next.createdBy])), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "manage");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const row = scope.sheet;
		// Gone from the list first, so nobody can open it again, then off every canvas; the runner keeps the files in the history.
		await db.delete(canvasSheet).where(eq(canvasSheet.id, row.id));
		changed(row.workspaceId);
		await rooms.recheck(docIds.sheet(row.workspaceId, row.id), async () => null, runnerId);
		await rooms.settle(docIds.sheet(row.workspaceId, row.id));
		rooms.drop(docIds.sheet(row.workspaceId, row.id));
		await links.call(runnerId, "doc.archive", { workspaceId: row.workspaceId, sheet: row.id, author: { name: scope.auth.user.name, email: scope.auth.user.email } }, { timeoutMs: 60_000 });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(members, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "view");
		return c.json(await describeMembers(scope.sheet), 200);
	});

	/** The person must be able to open the workspace: a sheet's list is only ever a narrowing of it. */
	const workspacePerson = async (scope: Awaited<ReturnType<typeof requireSheet>>, userId: string) => {
		const [member] = await db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!member || !(await workspaceAccess(db, userId, scope.workspace.id))) throw notFound("member_not_found");
	};

	v1.openapi(setMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await workspacePerson(scope, userId);
		const { role } = c.req.valid("json");
		await db.insert(canvasSheetMember).values({ sheetId: scope.sheet.id, userId, role }).onConflictDoUpdate({ target: [canvasSheetMember.sheetId, canvasSheetMember.userId], set: { role } });
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet), 200);
	});

	v1.openapi(removeMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await db.delete(canvasSheetMember).where(and(eq(canvasSheetMember.sheetId, scope.sheet.id), eq(canvasSheetMember.userId, userId)));
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet), 200);
	});
}
