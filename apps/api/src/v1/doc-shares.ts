import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { DocId } from "@yard/shared/canvas";
import { DocShareState, OrgDocShares, SharedDocs } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { type DocShareRow, liveShare, liveSharesOf, mintShare, revokeShares, shareToken, shareUrl } from "../lib/doc-share/shares.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { docHome } from "../lib/sheets.ts";
import { requireLive, requireWorkspace, sheetAccess, type WorkspaceScope } from "../lib/workspace-scope.ts";

const tags = ["docs"];
const DocParam = z.object({ ws: z.string(), doc: DocId });

const get = createRoute({ method: "get", path: "/workspaces/{ws}/docs/{doc}/share", tags, summary: "A doc's view-only public link, if it has one, and whether the caller may change it", request: { params: DocParam }, responses: { 200: jsonRes(DocShareState), ...errorResponses } });
const put = createRoute({ method: "put", path: "/workspaces/{ws}/docs/{doc}/share", tags, summary: "Share a doc with a view-only link anyone can open without signing in (or answer the one it has)", request: { params: DocParam }, responses: { 200: jsonRes(DocShareState), ...errorResponses } });
const reset = createRoute({ method: "post", path: "/workspaces/{ws}/docs/{doc}/share/reset", tags, summary: "End a doc's public link and make a new one", request: { params: DocParam }, responses: { 200: jsonRes(DocShareState), ...errorResponses } });
const stop = createRoute({ method: "delete", path: "/workspaces/{ws}/docs/{doc}/share", tags, summary: "Stop sharing a doc: its public link answers \"not valid\" from now on", request: { params: DocParam }, responses: { 200: jsonRes(DocShareState), ...errorResponses } });
const listShared = createRoute({ method: "get", path: "/workspaces/{ws}/doc-shares", tags, summary: "The docs of the workspace the caller may open that have a public link", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(SharedDocs), ...errorResponses } });
const orgCount = createRoute({ method: "get", path: "/orgs/{org}/doc-shares", tags, summary: "How many public links to docs the organization has (admins)", request: { params: z.object({ org: z.string() }) }, responses: { 200: jsonRes(OrgDocShares), ...errorResponses } });

/**
 * View-only links to docs, for people outside the organization (docs/public/features/sharing-and-roles.md → Share a
 * doc outside the organization). Anyone who may open the doc sees whether it is shared; the link itself, and making,
 * resetting or ending it, are for people who may edit the workspace, and on a doc kept apart (a restricted document)
 * for those who may change its access. The page the link opens is `lib/doc-share/page.ts`.
 */
export function registerDocShareRoutes(v1: App, deps: AppDeps): void {
	const { db, links, rooms, secrets } = deps;

	/** Where the doc is and whether the caller may change its link. A doc that is not there, or not theirs to open, is a 404. */
	const placeOf = async (scope: WorkspaceScope, docId: string, row: DocShareRow | null): Promise<{ sheetId: string | null; canManage: boolean }> => {
		const ws = scope.workspace;
		let sheetId = row?.sheetId ?? null;
		if (ws.status === "ready" && ws.runnerId && links.isOnline(ws.runnerId)) {
			const home = await docHome(db, rooms, ws.runnerId, ws.id, docId);
			if (!home) {
				// The doc was deleted: its link ends with it.
				if (row) await revokeShares(db, secrets, [row]);
				throw notFound("doc_not_found");
			}
			sheetId = home.sheetId;
		}
		let canManage = canEditWorkspace(scope.role) && ws.status !== "archived";
		if (sheetId) {
			const access = await sheetAccess(db, scope.auth.user.id, sheetId, scope.auth.apiKey);
			if (!access || access.workspace.id !== ws.id) throw notFound("doc_not_found");
			canManage &&= access.canManage && canEditWorkspace(access.sheetRole);
		}
		return { sheetId, canManage };
	};

	const describe = async (scope: WorkspaceScope, row: DocShareRow | null, canManage: boolean): Promise<z.infer<typeof DocShareState>> => {
		const allowed = scope.org.allowPublicDocLinks;
		if (!row) return { share: null, canManage, allowed };
		const [maker] = row.createdBy ? await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.id, row.createdBy)) : [];
		const token = canManage ? await shareToken(secrets, row) : null;
		return {
			share: { url: token ? shareUrl(deps.env.PUBLIC_API_URL, token) : null, createdAt: row.createdAt.toISOString(), createdBy: maker ?? null, viewCount: row.viewCount, lastViewedAt: row.lastViewedAt?.toISOString() ?? null },
			canManage,
			allowed,
		};
	};

	/** For changing a link: edit rights on the workspace, a live runner (to find the doc), and the right to manage it. */
	const manage = async (c: Context<AppEnv>, ws: string, docId: string) => {
		const scope = await requireWorkspace(c, ws, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		const row = await liveShare(db, scope.workspace.id, docId);
		const place = await placeOf(scope, docId, row);
		if (!place.canManage) throw new RequestError(403, "forbidden", "Only people who can change who opens this doc can share it.");
		return { scope, row, place };
	};

	const make = async (scope: WorkspaceScope, sheetId: string | null, docId: string) => {
		if (!scope.org.allowPublicDocLinks) throw new RequestError(403, "public_links_disabled", "Public links to docs are turned off for this organization.");
		const { row } = await mintShare(db, secrets, { orgId: scope.org.id, workspaceId: scope.workspace.id, sheetId, docId, createdBy: scope.auth.user.id });
		return row;
	};

	v1.openapi(get, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const row = await liveShare(db, scope.workspace.id, doc);
		const place = await placeOf(scope, doc, row);
		return c.json(await describe(scope, row, place.canManage), 200);
	});

	v1.openapi(put, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const { scope, row, place } = await manage(c, ws, doc);
		if (row) return c.json(await describe(scope, row, true), 200);
		const made = await make(scope, place.sheetId, doc);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "doc_share.created", targetKind: "doc", targetId: doc, payload: { workspaceId: scope.workspace.id, shareId: made.id } });
		return c.json(await describe(scope, made, true), 200);
	});

	v1.openapi(reset, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const { scope, row, place } = await manage(c, ws, doc);
		if (row) await revokeShares(db, secrets, [row]);
		const made = await make(scope, place.sheetId, doc);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "doc_share.reset", targetKind: "doc", targetId: doc, payload: { workspaceId: scope.workspace.id, shareId: made.id, previous: row?.id ?? null } });
		return c.json(await describe(scope, made, true), 200);
	});

	v1.openapi(stop, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const { scope, row } = await manage(c, ws, doc);
		if (row) {
			await revokeShares(db, secrets, [row]);
			await audit(deps, c, { actorId: scope.auth.user.id, action: "doc_share.stopped", targetKind: "doc", targetId: doc, payload: { workspaceId: scope.workspace.id, shareId: row.id } });
		}
		return c.json(await describe(scope, null, true), 200);
	});

	v1.openapi(listShared, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await liveSharesOf(db, { workspaceId: scope.workspace.id });
		// A doc kept apart is told about only to people who may open it.
		const sheets = [...new Set(rows.flatMap((r) => (r.sheetId ? [r.sheetId] : [])))];
		const open = new Set<string>();
		for (const id of sheets) if (await sheetAccess(db, scope.auth.user.id, id, scope.auth.apiKey)) open.add(id);
		return c.json({ docIds: rows.filter((r) => !r.sheetId || open.has(r.sheetId)).map((r) => r.docId) }, 200);
	});

	v1.openapi(orgCount, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		return c.json({ live: (await liveSharesOf(db, { orgId: scope.org.id })).length }, 200);
	});
}

/** An admin turned public links off: every live link of the organization ends at once. */
export async function revokeOrgShares(deps: Pick<AppDeps, "db" | "secrets">, orgId: string): Promise<number> {
	const rows = await liveSharesOf(deps.db, { orgId });
	await revokeShares(deps.db, deps.secrets, rows);
	return rows.length;
}
