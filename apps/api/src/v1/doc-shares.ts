import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, mimeFor, notFound, RequestError } from "@yard/shared";
import { DocId, getDoc, pageFragment, readBlocks } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { DocShareState, OrgDocShares, SharedDocs } from "@yard/shared/contract";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { docShare, org, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { canStreamFiles, readRunnerFile, SINGLE_FRAME_FILE_BYTES } from "../lib/file-stream.ts";
import { audit } from "../lib/admin.ts";
import { renderBody, renderShareMessage, renderSharedDocPage, type SharedDoc, shareCsp } from "../lib/doc-share/page.ts";
import { type DocShareRow, hashShareToken, liveShare, liveSharesOf, mintShare, revokeShares, SHARE_TOKEN, shareToken, shareUrl } from "../lib/doc-share/shares.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { docHome } from "../lib/sheets.ts";
import { requireLive, requireWorkspace, sheetAccess, type WorkspaceScope } from "../lib/workspace-scope.ts";
import { clientIp } from "../middleware/auth.ts";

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
 * resetting or ending it, are for people who may edit the workspace, and on a doc kept apart (a document of docs of its own)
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

	/** Open tabs read which docs are shared again (the globe on their rows, the chip on the doc). */
	const changed = (workspaceId: string) => deps.broker.publish(`ws:${workspaceId}`, "doc_shares.changed", { workspaceId });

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
		changed(scope.workspace.id);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "doc_share.created", targetKind: "doc", targetId: doc, payload: { workspaceId: scope.workspace.id, shareId: made.id } });
		return c.json(await describe(scope, made, true), 200);
	});

	v1.openapi(reset, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const { scope, row, place } = await manage(c, ws, doc);
		if (row) await revokeShares(db, secrets, [row]);
		const made = await make(scope, place.sheetId, doc);
		changed(scope.workspace.id);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "doc_share.reset", targetKind: "doc", targetId: doc, payload: { workspaceId: scope.workspace.id, shareId: made.id, previous: row?.id ?? null } });
		return c.json(await describe(scope, made, true), 200);
	});

	v1.openapi(stop, async (c) => {
		const { ws, doc } = c.req.valid("param");
		const { scope, row } = await manage(c, ws, doc);
		if (row) {
			await revokeShares(db, secrets, [row]);
			changed(scope.workspace.id);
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

// ---------------------------------------------------------------------------
// The page a link opens, outside /v1: `/d/<token>` and its pictures
// ---------------------------------------------------------------------------

/** Per address: plenty for people reading and reloading, not for walking through tokens. */
const READ_LIMIT = { max: 120, windowMs: 60_000 };
const PICTURE_LIMIT = { max: 600, windowMs: 60_000 };

/** What every answer under `/d/` carries: never indexed, never framed, never cached, no referrer. */
const PAGE_HEADERS = { "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

const NOT_VALID = { heading: "This link isn't valid any more", text: "Ask whoever shared it with you for a new link." };
const UNAVAILABLE = { heading: "This doc can't be shown right now", text: "Try again later." };
const TOO_MANY = { heading: "Too many requests", text: "Try again in a minute." };

class Gone extends Error {}
class Unavailable extends Error {}

/**
 * The page of a doc shared with a view-only link (docs/public/features/sharing-and-roles.md → Share a doc outside
 * the organization). Unknown, stopped and turned-off links all answer the same 404 page, so a token tells nothing about
 * whether a doc exists. The doc is read from the live document each time, so the page is always the current text.
 */
export function registerDocShareHtmlRoutes(app: App, deps: AppDeps): void {
	const { db, links, rooms, secrets } = deps;

	const page = (c: Context<AppEnv>, status: 200 | 404 | 429 | 503, body: string) => c.body(body, status, { ...PAGE_HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": shareCsp() });

	/** The live link a token names, with its workspace, and the doc as it reads now. */
	const open = async (token: string) => {
		if (!SHARE_TOKEN.test(token)) throw new Gone();
		const [found] = await db
			.select({ share: docShare, ws: workspace, allowed: org.allowPublicDocLinks })
			.from(docShare)
			.innerJoin(workspace, eq(workspace.id, docShare.workspaceId))
			.innerJoin(org, eq(org.id, docShare.orgId))
			.where(and(eq(docShare.tokenHash, await hashShareToken(token)), isNull(docShare.revokedAt)));
		if (!found || !found.allowed || found.ws.status === "archived" || found.ws.orgId !== found.share.orgId) throw new Gone();
		const { share, ws } = found;
		const runnerId = ws.runnerId;
		if (ws.status !== "ready" || !runnerId || !links.isOnline(runnerId)) throw new Unavailable();
		const home = await docHome(db, rooms, runnerId, ws.id, share.docId).catch(() => {
			throw new Unavailable();
		});
		if (!home) {
			// The doc was deleted: its link ends with it.
			await revokeShares(db, secrets, [share]);
			throw new Gone();
		}
		const doc = await rooms
			.read(home.docId, runnerId, (ydoc): SharedDoc | null => {
				const meta = getDoc(ydoc, share.docId);
				if (!meta) return null;
				return { title: meta.title, markdown: fragmentToMarkdown(pageFragment(ydoc, meta.id)), blocks: new Map(readBlocks(ydoc).map((b) => [b.id, b])), prefix: home.prefix };
			})
			.catch(() => {
				throw new Unavailable();
			});
		if (!doc) throw new Gone();
		return { share, ws, runnerId, doc };
	};

	/** Answers a failure with its page, never an error dump. */
	const answer = async (c: Context<AppEnv>, render: () => Promise<Response>): Promise<Response> => {
		try {
			return await render();
		} catch (err) {
			if (err instanceof Gone) return page(c, 404, renderShareMessage(NOT_VALID));
			if (err instanceof RequestError && err.status === 429) return page(c, 429, renderShareMessage(TOO_MANY));
			if (!(err instanceof Unavailable)) console.error(JSON.stringify({ tag: "doc_share_page_failed", error: String(err).slice(0, 400) }));
			return page(c, 503, renderShareMessage(UNAVAILABLE));
		}
	};

	app.get("/d/:token", (c) =>
		answer(c, async () => {
			await deps.limiter.hit(`doc-share-read-ip:${clientIp(c)}`, READ_LIMIT);
			const token = c.req.param("token");
			const { share, ws, doc } = await open(token);
			await db
				.update(docShare)
				.set({ viewCount: sql`${docShare.viewCount} + 1`, lastViewedAt: new Date() })
				.where(eq(docShare.id, share.id));
			return page(c, 200, renderSharedDocPage({ doc, token, workspaceName: ws.name, readAt: new Date() }));
		}),
	);

	// A picture the shared doc shows, and nothing else of the workspace.
	app.get("/d/:token/files/*", (c) =>
		answer(c, async () => {
			await deps.limiter.hit(`doc-share-picture-ip:${clientIp(c)}`, PICTURE_LIMIT);
			const token = c.req.param("token");
			const prefix = `/d/${token}/files/`;
			const at = c.req.path.indexOf(prefix);
			let path: string;
			try {
				path = at === -1 ? "" : decodeURIComponent(c.req.path.slice(at + prefix.length));
			} catch {
				throw new Gone();
			}
			const { ws, runnerId, doc } = await open(token);
			if (!renderBody(doc, token).images.has(path)) throw new Gone();
			const root = { workspaceId: ws.id, scope: "workspace" as const };
			const refused = (err: unknown) => {
				throw (err as { code?: string }).code === "not_found" ? new Gone() : new Unavailable();
			};
			// Streamed when the runner can: one link frame carries 16 MB. Else one read, never a cut-off image.
			const body = canStreamFiles(links, runnerId)
				? await readRunnerFile(links, runnerId, root, path).then((file) => file.body, refused)
				: await links.call(runnerId, "fs.read", { root, path, encoding: "base64", maxBytes: SINGLE_FRAME_FILE_BYTES }, { timeoutMs: 60_000 }).then((file) => (file.truncated ? refused(file) : Buffer.from(file.content, "base64")), refused);
			const type = mimeFor(path);
			return c.body(body, 200, {
				...PAGE_HEADERS,
				"Content-Type": type,
				"Content-Disposition": "inline",
				// Uploaded files are untrusted: an SVG opened on its own must not run script from this origin.
				"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
			});
		}),
	);
}
