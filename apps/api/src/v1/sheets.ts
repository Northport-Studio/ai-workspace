import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, compareVersions, ErrorBody, notFound, RequestError } from "@yard/shared";
import { docIds, isKept, pageFragment, readBlocks, readDocs, readSettings } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { CreateSheetBody, DocNameSuggestions, DocNameSuggestionsBody, Library, MigrateDocsResult, Ok, SetSheetAccessBody, SetSheetMemberBody, Sheet, SheetList, SheetMembers, UpdateSheetBody } from "@yard/shared/contract";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { accessChanged } from "../lib/access-changed.ts";
import { canvasSheet, canvasSheetMember, orgMember, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { docNamesPrompt, FIRST_SHEET_NAME, FIRST_TAB_TITLE, parseDocNames, requireDocsRunner, sheetRoom as roomFor } from "../lib/sheets.ts";
import { mergeDocTabs } from "../lib/docs-merge.ts";
import { moveCanvasPins } from "../lib/pins-migration.ts";
import { askOnce, OneShotError } from "../lib/one-shot.ts";
import { sheetInvestigation } from "../lib/chat/investigations.ts";
import { requireLive, requireSheet, requireWorkspace, type SheetRow, sheetAccess, visibleSheets, workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["sheets"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

/** A doc's first words as a card shows them: references by their labels, no Markdown, no block directives. */
function excerpt(markdown: string): string {
	return markdown
		.split("\n")
		.filter((line) => !/^\s*(```|:::|<\?)/.test(line))
		.join(" ")
		.replace(/\[\[[a-z]+:[^\]]*\]\]\(([^)]*)\)/g, "$1")
		.replace(/[#>*_`\[\]()!-]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

export { MIN_SHEETS_VERSION } from "../lib/sheets.ts";

const list = createRoute({ method: "get", path: "/workspaces/{ws}/sheets", tags, summary: "The sheets of the workspace the caller may open (canvases, investigations, documents of docs), its own document first", request: { params: WsParam }, responses: { 200: jsonRes(SheetList), ...errorResponses } });
const library = createRoute({ method: "get", path: "/workspaces/{ws}/library", tags, summary: "The docs and prototypes of the workspace the caller may open, each with the document it is kept in", request: { params: WsParam }, responses: { 200: jsonRes(Library), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/sheets", tags, summary: "Add a canvas to the workspace", request: { params: WsParam, body: jsonBody(CreateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/sheets/{id}", tags, summary: "Rename a sheet or move it", request: { params: IdParam, body: jsonBody(UpdateSheetBody) }, responses: { 200: jsonRes(Sheet), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/sheets/{id}", tags, summary: "Delete a sheet (its files are archived in the workspace's history)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const members = createRoute({ method: "get", path: "/sheets/{id}/members", tags, summary: "Who may open a sheet (a canvas, or a document of docs), and who is on its list", request: { params: IdParam }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const setAccess = createRoute({ method: "put", path: "/sheets/{id}/access", tags, summary: "Open a sheet to the workspace, or restrict it to its list", request: { params: IdParam, body: jsonBody(SetSheetAccessBody) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const setMember = createRoute({ method: "put", path: "/sheets/{id}/members/{user}", tags, summary: "Put someone on a sheet's list, or change their role there", request: { params: IdParam.extend({ user: z.string() }), body: jsonBody(SetSheetMemberBody) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });
const migrateDocs = createRoute({
	method: "post",
	path: "/workspaces/{ws}/migrate-docs",
	tags,
	summary: "Move the workspace's first canvas into docs, once: it becomes a doc, its blocks the workspace's library",
	request: { params: WsParam },
	responses: { 200: jsonRes(MigrateDocsResult), ...errorResponses },
});
const nameSuggestions = createRoute({
	method: "post",
	path: "/workspaces/{ws}/docs/name-suggestions",
	tags,
	summary: "Up to three short titles for a doc, from its first words (a one-shot question to the caller's agent, not stored)",
	request: { params: WsParam, body: jsonBody(DocNameSuggestionsBody) },
	responses: { 200: jsonRes(DocNameSuggestions), 502: jsonRes(ErrorBody, "The agent gave no answer"), 503: jsonRes(ErrorBody, "The agent did not answer in time"), ...errorResponses },
});
const removeMember = createRoute({ method: "delete", path: "/sheets/{id}/members/{user}", tags, summary: "Take someone off a sheet's list", request: { params: IdParam.extend({ user: z.string() }) }, responses: { 200: jsonRes(SheetMembers), ...errorResponses } });

/**
 * Sheets: the documents of a workspace beside its own (`ws:<id>`, its docs and library: no row, always open to the
 * workspace). Each is a canvas, an investigation's record, or a document of docs kept apart (see `lib/docs-merge.ts`).
 * Who may open a sheet is its own to say: a restricted one, and its blocks, never reach people who are not on its
 * list. Adding, renaming and moving canvases takes edit rights on the workspace; deleting one takes a workspace owner
 * or its creator, who also set its access and list.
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
		role: standing.role,
		canManage: standing.canManage,
		createdBy: row.createdBy ? (people.get(row.createdBy) ?? null) : null,
		kind: row.kind,
		investigation: sheetInvestigation(row),
		access: row.access,
	});

	/** What adding a sheet needs: a runner that keeps sheets, the `sheets` directory free, and room for one more. */
	const sheetRoom = async (scope: Awaited<ReturnType<typeof requireWorkspace>>) => {
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		return roomFor(db, scope.workspace.id, runnerId);
	};

	/** Takes a sheet off every canvas and has the runner keep its files in the history. Its row is gone already. */
	const archiveSheet = async (runnerId: string, row: SheetRow, author: { name: string; email: string }) => {
		await rooms.recheck(docIds.sheet(row.workspaceId, row.id), async () => null);
		await rooms.settle(docIds.sheet(row.workspaceId, row.id));
		rooms.drop(docIds.sheet(row.workspaceId, row.id));
		await links.call(runnerId, "doc.archive", { workspaceId: row.workspaceId, sheet: row.id, author }, { timeoutMs: 60_000 });
	};

	/** Open tabs read their list again; each person only ever receives the sheets they may see. */
	const changed = (workspaceId: string) => broker.publish(`ws:${workspaceId}`, "sheets.changed", { workspaceId });

	/** Who is on the list now. */
	const describeMembers = async (sheetId: string): Promise<z.infer<typeof SheetMembers>> => {
		const [sheet] = await db.select({ access: canvasSheet.access }).from(canvasSheet).where(eq(canvasSheet.id, sheetId));
		const rows = await db.select({ userId: canvasSheetMember.userId, role: canvasSheetMember.role, name: user.name, email: user.email }).from(canvasSheetMember).innerJoin(user, eq(user.id, canvasSheetMember.userId)).where(eq(canvasSheetMember.sheetId, sheetId)).orderBy(user.name);
		return { access: sheet?.access ?? "workspace", members: rows };
	};

	/** Everyone with the sheet open is checked again: someone who lost it is dropped from its document, someone whose role changed is joined again with the new one. */
	const recheck = async (sheet: SheetRow) => {
		await rooms.recheck(docIds.sheet(sheet.workspaceId, sheet.id), async (userId) => {
			const access = await sheetAccess(db, userId, sheet.id);
			return access ? { canEdit: canEditWorkspace(access.sheetRole) } : null;
		});
		// The tab's chats (`chat:<id>`) are checked again too, on every socket in the workspace.
		accessChanged(deps.broker, { workspaceId: sheet.workspaceId });
	};

	/** The workspace's own canvas becomes a doc on the runner (once: the runner does nothing when it has docs). */
	const migrateWorkspaceDocs = async (workspaceId: string, runnerId: string): Promise<{ made: number }> => {
		await requireDocsRunner(db, runnerId);
		const result = await links.call(runnerId, "doc.migrateDocs", { workspaceId, container: null, sheet: null, tabs: [{ sheet: null, title: FIRST_TAB_TITLE }] }, { timeoutMs: 120_000 });
		await rooms.settle(docIds.workspace(workspaceId));
		return { made: result.made };
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		// Insight boards from before stats become canvases, once, when the runner is there to write them.
		await deps.monitors.insights.migrateBoards(scope.workspace).catch((err) => console.error(JSON.stringify({ tag: "insight_board_move_failed", workspaceId: scope.workspace.id, error: String(err) })));
		// Docs kept apart from before boards went join the workspace's own document, once, the same way (`lib/docs-merge.ts`).
		await mergeDocTabs(deps, scope.workspace);
		// Canvas context pins from before they went become each person's sidebar pins, once (`lib/pins-migration.ts`).
		await moveCanvasPins(deps, scope.workspace);
		const rows = await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const people = await names(rows.map((r) => r.sheet.createdBy));
		const first: z.infer<typeof Sheet> = { id: null, name: FIRST_SHEET_NAME, docId: docIds.workspace(scope.workspace.id), role: scope.role, canManage: false, createdBy: null, kind: "tab", investigation: null, access: "workspace" };
		return c.json({ sheets: [first, ...rows.map((r) => toDto(r.sheet, r, people))] }, 200);
	});

	v1.openapi(library, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role });
		const runnerId = scope.workspace.runnerId;
		const out: z.infer<typeof Library> = { docs: [], prototypes: [] };
		// The workspace's own document, then each document of docs kept apart that this person may open; a runner that is offline gives none.
		if (runnerId && deps.links.isOnline(runnerId)) {
			// The workspace's document from before docs: its canvas becomes a doc, once, the first time someone who may edit it lists the docs.
			if (canEditWorkspace(scope.role) && (await rooms.read(docIds.workspace(scope.workspace.id), runnerId, (doc) => !readSettings(doc).docsVersion && !readDocs(doc).length).catch(() => false))) {
				await migrateWorkspaceDocs(scope.workspace.id, runnerId).catch((err) => console.error(JSON.stringify({ tag: "docs_migrate_failed", workspaceId: scope.workspace.id, error: String(err) })));
			}
			const places = [{ sheetId: null, docId: docIds.workspace(scope.workspace.id) }, ...rows.filter(({ sheet }) => sheet.kind === "tab").map(({ sheet }) => ({ sheetId: sheet.id, docId: docIds.sheet(scope.workspace.id, sheet.id) }))];
			for (const place of places) {
				const items = await deps.rooms
					.read(place.docId, runnerId, (doc) => ({
						docs: readDocs(doc).map((meta) => {
							const text = excerpt(fragmentToMarkdown(pageFragment(doc, meta.id)));
							return { id: meta.id, title: meta.title || "Untitled", untitled: !meta.title || meta.naming !== "named", archived: !!meta.archived, excerpt: text.slice(0, 220), createdAt: meta.createdAt ?? null, sheetId: place.sheetId };
						}),
						// Newest first: the sidebar shows the same order whichever source it reads.
						prototypes: readBlocks(doc)
							.toSorted((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id))
							.flatMap((block) => {
								if (block.type !== "prototype") return [];
								const shown = block.screens.find((screen) => isKept(screen) && !screen.capture) ?? block.screens[0];
								return [{ id: block.id, title: block.title || "Prototype", archived: !!block.archived, round: block.round, image: shown?.image ?? null, sheetId: place.sheetId }];
							}),
					}))
					.catch(() => null);
				if (items) {
					out.docs.push(...items.docs);
					out.prototypes.push(...items.prototypes);
				}
			}
		}
		return c.json(out, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const position = await sheetRoom(scope);
		const [row] = await db.insert(canvasSheet).values({ workspaceId: scope.workspace.id, name: body.name, position, createdBy: scope.auth.user.id, kind: "canvas" }).returning();
		changed(scope.workspace.id);
		const made = (await sheetAccess(db, scope.auth.user.id, row!.id))!;
		return c.json(toDto(row!, { role: made.sheetRole, canManage: made.canManage }, await names([row!.createdBy])), 200);
	});

	v1.openapi(update, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireSheet(c, c.req.valid("param").id, "edit");
		const row = scope.sheet;
		let next = row;
		await db.transaction(async (tx) => {
			if (body.position !== undefined && body.position !== row.position) {
				// The others close up around it, so positions stay 0, 1, 2… in tab order.
				const others = (await tx.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, row.workspaceId), ne(canvasSheet.id, row.id))).orderBy(canvasSheet.position, canvasSheet.createdAt)).map((r) => r.id);
				others.splice(Math.min(body.position, others.length), 0, row.id);
				for (const [i, id] of others.entries()) await tx.update(canvasSheet).set({ position: i }).where(eq(canvasSheet.id, id));
			}
			const [updated] = body.name !== undefined ? await tx.update(canvasSheet).set({ name: body.name }).where(eq(canvasSheet.id, row.id)).returning() : await tx.select().from(canvasSheet).where(eq(canvasSheet.id, row.id));
			next = updated!;
		});
		changed(row.workspaceId);
		const standing = (await sheetAccess(db, scope.auth.user.id, row.id))!;
		return c.json(toDto(next, { role: standing.sheetRole, canManage: standing.canManage }, await names([next.createdBy])), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "manage");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const row = scope.sheet;
		// An investigation's chat is closed with its tab: its turn stops and nothing more is written in it (its messages stay).
		await deps.chats.shutSheet(row.workspaceId, row.id);
		// Gone from the list first, so nobody can open it again, then off every canvas; the runner keeps the files in the history.
		await db.delete(canvasSheet).where(eq(canvasSheet.id, row.id));
		changed(row.workspaceId);
		await archiveSheet(runnerId, row, { name: scope.auth.user.name, email: scope.auth.user.email });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(members, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "view");
		return c.json(await describeMembers(scope.sheet.id), 200);
	});

	/** The person must be able to open the workspace: a sheet's list is only ever a narrowing of it. */
	const workspacePerson = async (scope: Awaited<ReturnType<typeof requireSheet>>, userId: string) => {
		const [member] = await db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!member || !(await workspaceAccess(db, userId, scope.workspace.id))) throw notFound("member_not_found");
	};

	v1.openapi(setAccess, async (c) => {
		const scope = await requireSheet(c, c.req.valid("param").id, "manage");
		const { access } = c.req.valid("json");
		await db.transaction(async (tx) => {
			await tx.update(canvasSheet).set({ access }).where(eq(canvasSheet.id, scope.sheet.id));
			// Whoever restricts it stays on it.
			if (access === "restricted" && scope.sheet.access !== "restricted" && scope.role !== "owner") {
				await tx.insert(canvasSheetMember).values({ sheetId: scope.sheet.id, userId: scope.auth.user.id, role: "editor" }).onConflictDoNothing();
			}
		});
		changed(scope.sheet.workspaceId);
		await recheck({ ...scope.sheet, access });
		return c.json(await describeMembers(scope.sheet.id), 200);
	});

	v1.openapi(setMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await workspacePerson(scope, userId);
		const { role } = c.req.valid("json");
		await db.insert(canvasSheetMember).values({ sheetId: scope.sheet.id, userId, role }).onConflictDoUpdate({ target: [canvasSheetMember.sheetId, canvasSheetMember.userId], set: { role } });
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet.id), 200);
	});

	v1.openapi(migrateDocs, async (c) => {
		// Opening the workspace's docs is the line: anyone who may edit it may move it to docs, which is done once for everyone.
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		return c.json(await migrateWorkspaceDocs(scope.workspace.id, runnerId), 200);
	});

	v1.openapi(nameSuggestions, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		await deps.limiter.hit(`doc-names:${scope.auth.user.id}`, { max: 60, windowMs: 10 * 60_000 });
		let reply: string;
		try {
			reply = (await askOnce(deps, { runnerId, workspaceId: scope.workspace.id, userId: scope.auth.user.id, prompt: docNamesPrompt(c.req.valid("json").text), timeoutMs: 30_000 })).text;
		} catch (err) {
			// No answer in time is the agent being unavailable for now, not a broken answer.
			if (err instanceof OneShotError && err.status === 504) throw new RequestError(503, "agent_timeout", "The agent did not answer in time. Try again in a moment.");
			throw err;
		}
		const suggestions = parseDocNames(reply);
		if (!suggestions.length) throw new RequestError(502, "no_suggestions", "The agent did not suggest any titles.");
		return c.json({ suggestions }, 200);
	});

	v1.openapi(removeMember, async (c) => {
		const { id, user: userId } = c.req.valid("param");
		const scope = await requireSheet(c, id, "manage");
		await db.delete(canvasSheetMember).where(and(eq(canvasSheetMember.sheetId, scope.sheet.id), eq(canvasSheetMember.userId, userId)));
		changed(scope.sheet.workspaceId);
		await recheck(scope.sheet);
		return c.json(await describeMembers(scope.sheet.id), 200);
	});
}
