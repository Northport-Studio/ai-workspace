/**
 * Objects (plan A4): a project's bundles (prototypes, apps, albums, canvases, docs) as objects, one object's files for
 * the Raw view, and the moves made on a bundle as a whole (rename, trash, restore). The runner owns the files
 * (`objects.*`, `protocol/objects.ts`); here the `object` row is kept in step, and "Made by SHED-41" is a `made_by`
 * link from the object to the item, so the object names its item and the item lists what was made in it.
 * Items and automations are bundles too, but have their own routes (`items.ts`, `automations.ts`): not listed here.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import {
	BundleTree,
	ObjectCreate,
	ObjectDetail,
	ObjectFileContent,
	ObjectFileQuery,
	ObjectList,
	ObjectListQuery,
	ObjectRename,
	type ObjectRefDto,
	type ObjectSummary,
	RawSaveRequest,
	RawSaveResult,
} from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { BUNDLE_KINDS, type BundleKind, kindOfBundleName, parseBundlePath } from "@yard/shared/objects";
import { type BundleInfo, OBJECTS_FEATURE } from "@yard/shared/protocol";
import { eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { item, object } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { madeInItem, makersOf } from "../lib/agent-work.ts";
import { type DocFacts, docFacts } from "../lib/doc-facts.ts";
import { requireFeatureOn } from "../lib/features.ts";
import { projectKeys } from "../lib/items/query.ts";
import { itemOfKey, linkMadeBy } from "../lib/made-by.ts";
import { linksOfObject, type ObjectLinkView, type ObjectRow } from "../lib/objects.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";

import { requireLive, requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["objects"];
const projectParam = z.object({ project: z.string() });
const idParam = z.object({ id: z.string() });

/** Bundle kinds whose objects these routes list and move; items and automations have their own. */
const LISTED: readonly BundleKind[] = ["proto", "app", "album", "canvas", "doc"];
const TRASHED = /^\.yard\/trash\/(.+)-\d{13}$/;

const list = createRoute({ method: "get", path: "/projects/{project}/objects", tags, summary: "A project's objects (its bundles), of one kind or all", request: { params: projectParam, query: ObjectListQuery }, responses: { 200: jsonRes(ObjectList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/projects/{project}/objects", tags, summary: "Make a prototype, app or album (made in an item when `madeBy` names one)", request: { params: projectParam, body: jsonBody(ObjectCreate) }, responses: { 200: jsonRes(ObjectDetail), ...errorResponses } });
const get = createRoute({ method: "get", path: "/objects/{id}", tags, summary: "An object, what made it and what it made", request: { params: idParam }, responses: { 200: jsonRes(ObjectDetail), ...errorResponses } });
const tree = createRoute({ method: "get", path: "/objects/{id}/tree", tags, summary: "An object's files (the Raw view)", request: { params: idParam }, responses: { 200: jsonRes(BundleTree), ...errorResponses } });
const readFile = createRoute({ method: "get", path: "/objects/{id}/file", tags, summary: "One file of an object", request: { params: idParam, query: ObjectFileQuery }, responses: { 200: jsonRes(ObjectFileContent), ...errorResponses } });
const writeFile = createRoute({
	method: "put",
	path: "/objects/{id}/file",
	tags,
	summary: "Save one file of an object from Raw (checked against its schema; `ok: false` says why it was not written)",
	request: { params: idParam, query: ObjectFileQuery, body: jsonBody(RawSaveRequest) },
	responses: { 200: jsonRes(RawSaveResult), ...errorResponses },
});
const rename = createRoute({ method: "post", path: "/objects/{id}/rename", tags, summary: "Rename an object's bundle", request: { params: idParam, body: jsonBody(ObjectRename) }, responses: { 200: jsonRes(ObjectDetail), ...errorResponses } });
const trash = createRoute({ method: "post", path: "/objects/{id}/trash", tags, summary: "Put an object in the project's trash", request: { params: idParam }, responses: { 200: jsonRes(ObjectDetail), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/objects/{id}/restore", tags, summary: "Take an object out of the trash", request: { params: idParam }, responses: { 200: jsonRes(ObjectDetail), ...errorResponses } });

/** The bundle kind of an object's path, a trashed one's too. */
function bundleKindOf(path: string | null): BundleKind | null {
	if (!path) return null;
	const trashed = TRASHED.exec(path);
	return trashed ? kindOfBundleName(trashed[1]!) : (parseBundlePath(path)?.kind ?? null);
}

/** What the runner refuses, as the API says it: a refusal about the bundle's state is a 409, a read-only file a 403. */
export async function runnerCall<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (err) {
		const code = (err as { code?: string }).code;
		const message = err instanceof Error ? err.message : "The computer refused.";
		// A runner before 0.78 keeps no bundles on a layout v1 home; a newer one does, on either layout.
		if (code === "layout_v1") throw new RequestError(409, code, "This project's computer runs an older Yard that cannot keep this here: update it, then try again.");
		if (code === "exists" || code === "managed_elsewhere") throw new RequestError(409, code, message);
		if (code === "read_only") throw new RequestError(403, code, message);
		if (code === "unknown_method") throw outdated();
		throw err;
	}
}

const outdated = () => new RequestError(409, "runner_outdated", "This project's computer is too old for objects: update it (yard update on its machine).");

/** The project's runner, when it is connected and has `feature` (`objects@1`, `photos@1`). */
export function liveRunnerWith(links: AppDeps["links"], scope: Parameters<typeof requireLive>[0], feature: string): string {
	const runnerId = requireLive(scope, (id) => links.isOnline(id));
	if (!(links.capabilities(runnerId)?.features ?? []).includes(feature)) throw outdated();
	return runnerId;
}

export function registerObjectRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	/** The project's runner, when it is connected and new enough for `objects.*`. */
	const runnerOf = (scope: Parameters<typeof requireLive>[0]): string => liveRunnerWith(links, scope, OBJECTS_FEATURE);

	/** The object and the caller's standing in its project; none at all is a 404, like an object that does not exist. */
	async function objectFor(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(object).where(eq(object.id, id));
		const access = row?.projectId && bundleKindOf(row.path) ? await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey) : null;
		if (!row || !access) throw notFound("object_not_found");
		await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
		if (need === "edit" && !canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		return { row, scope: { auth, ...access } };
	}

	/** The items among link ends, by id: their keys (`SHED-41`). */
	async function itemKeys(ids: string[]): Promise<Map<string, string>> {
		if (ids.length === 0) return new Map();
		const rows = await db.select({ id: item.id, number: item.number, projectId: item.projectId }).from(item).where(inArray(item.id, ids));
		const keys = await projectKeys(
			db,
			rows.map((r) => r.projectId),
		);
		return new Map(rows.map((r) => [r.id, itemKey(keys.get(r.projectId) ?? null, r.number)]));
	}

	async function refs(views: ObjectLinkView[]): Promise<ObjectRefDto[]> {
		const keys = await itemKeys(views.filter((v) => v.object.kind === "item").map((v) => v.object.refId));
		const paths = views.length ? await db.select({ id: object.id, path: object.path }).from(object).where(inArray(object.id, views.map((v) => v.object.id))) : [];
		const pathOf = new Map(paths.map((p) => [p.id, p.path]));
		return views.map((v) => ({ ...v.object, path: pathOf.get(v.object.id) ?? null, key: keys.get(v.object.refId) ?? null }));
	}

	const summary = (row: ObjectRow, madeBy: string | null, broken = false, movedTo: BundleInfo["movedTo"] = null, facts?: DocFacts): ObjectSummary => {
		const path = row.path ?? "";
		const name = path.slice(path.lastIndexOf("/") + 1);
		return {
			id: row.id,
			projectId: row.projectId ?? "",
			kind: row.kind,
			refId: row.refId,
			bundleKind: bundleKindOf(row.path) ?? "doc",
			path,
			name,
			title: row.title ?? name,
			madeBy,
			updatedAt: row.updatedAt.toISOString(),
			broken,
			deleted: row.deletedAt !== null,
			archived: row.archivedAt !== null,
			movedTo: row.archivedAt !== null ? (movedTo ?? null) : null,
			excerpt: facts?.excerpt ?? null,
			author: facts?.author ?? null,
			research: facts?.research ?? false,
		};
	};

	async function detail(row: ObjectRow, broken = false): Promise<z.infer<typeof ObjectDetail>> {
		const out = (await linksOfObject(db, row.orgId, row.id, "out")).filter((l) => l.relation === "made_by");
		const incoming = (await linksOfObject(db, row.orgId, row.id, "in")).filter((l) => l.relation === "made_by");
		const madeByObjects = await refs(out);
		const made = await refs(incoming);
		return { ...summary(row, madeByObjects.find((r) => r.key)?.key ?? null, broken), madeByObjects, made };
	}


	/**
	 * Upserts the rows of bundles the runner listed: one statement per 500. A bundle the runner says is archived keeps
	 * (or gets) `archived_at`; one it says is not loses it. A runner too old to say leaves `archived_at` as it was.
	 * `updated_at` is when the thing changed (`changedAt`, else its folder's time), not when somebody listed it.
	 */
	async function upsertBundles(orgId: string, projectId: string, bundles: BundleInfo[], changedAt?: (b: BundleInfo) => Date | null): Promise<Map<string, ObjectRow>> {
		const out = new Map<string, ObjectRow>();
		const archivedAt = sql`case when excluded.archived_at is null then null else coalesce("object"."archived_at", excluded.archived_at) end`;
		for (let i = 0; i < bundles.length; i += 500) {
			const chunk = bundles.slice(i, i + 500);
			const says = chunk.some((b) => b.archived !== undefined);
			const rows = await db
				.insert(object)
				.values(chunk.map((b) => ({ orgId, projectId, kind: BUNDLE_KINDS[b.kind].objectKind, refId: b.id ?? b.path, path: b.path, title: b.title, archivedAt: b.archived ? new Date() : null, updatedAt: changedAt?.(b) ?? (b.mtimeMs ? new Date(b.mtimeMs) : new Date()) })))
				.onConflictDoUpdate({ target: [object.orgId, object.kind, object.refId], set: { path: sql`excluded.path`, title: sql`excluded.title`, deletedAt: null, ...(says ? { archivedAt } : {}), updatedAt: sql`excluded.updated_at` } })
				.returning();
			for (const r of rows) out.set(r.path ?? "", r);
		}
		return out;
	}


	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = runnerOf(scope);
		const { kind } = c.req.valid("query");
		if (kind && !LISTED.includes(kind)) return c.json({ objects: [], truncated: false }, 200);
		const listed = await runnerCall(() => links.call(runnerId, "objects.list", { workspaceId: scope.workspace.id, ...(kind ? { kind } : {}) }, { timeoutMs: 60_000 }));
		const bundles = listed.bundles.filter((b) => LISTED.includes(b.kind));
		const docs = bundles.flatMap((b) => (b.kind === "doc" && b.id ? [b.id] : []));
		const facts = await docFacts(deps, { projectId: scope.workspace.id, runnerId, userId: scope.auth.user.id, docs });
		const factsOf = (b: BundleInfo) => (b.kind === "doc" && b.id ? facts.get(b.id) : undefined);
		const rows = await upsertBundles(scope.org.id, scope.workspace.id, bundles, (b) => factsOf(b)?.updatedAt ?? null);
		// Brought home from an item's folder: made in that item (once per object).
		const brought = bundles.flatMap((b) => (b.from && rows.get(b.path) ? [{ from: b.from, id: rows.get(b.path)!.id }] : []));
		for (const b of brought) await (await madeInItem(db, scope.workspace.id, b.from))?.link(b.id);
		const makers = await makersOf(db, scope.workspace.id, brought.map((b) => b.id));
		const objects = bundles.flatMap((b) => {
			const row = rows.get(b.path);
			return row ? [summary(row, b.madeBy?.item ?? makers.get(row.id)?.key ?? null, b.broken, b.movedTo, factsOf(b))] : [];
		});
		return c.json({ objects, truncated: listed.truncated }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = runnerOf(scope);
		const body = c.req.valid("json");
		const made = body.madeBy ? await itemOfKey(db, scope.auth, scope.org.id, body.madeBy) : null;
		const info = await runnerCall(() =>
			links.call(runnerId, "objects.create", {
				workspaceId: scope.workspace.id,
				kind: body.kind,
				title: body.title,
				...(body.name ? { stem: body.name } : {}),
				...(made ? { madeBy: { item: made.key, at: new Date().toISOString() } } : {}),
			}),
		);
		const [row] = [...(await upsertBundles(scope.org.id, scope.workspace.id, [info])).values()];
		if (!row) throw new RequestError(500, "object_failed", "The object was made but could not be recorded.");
		if (made) await linkMadeBy(db, { orgId: scope.org.id, objectId: row.id, made, userId: scope.auth.user.id });
		return c.json(await detail(row, info.broken), 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await objectFor(c, c.req.valid("param").id, "view");
		return c.json(await detail(row), 200);
	});

	/** The object's bundle on its runner; a trashed one has none to open. */
	async function open(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const { row, scope } = await objectFor(c, id, need);
		if (row.deletedAt || !row.path || !parseBundlePath(row.path)) throw new RequestError(409, "object_trashed", "This object is in the trash: restore it first.");
		return { row, scope, runnerId: runnerOf(scope), bundle: row.path };
	}

	v1.openapi(tree, async (c) => {
		const { row, scope, runnerId, bundle } = await open(c, c.req.valid("param").id, "view");
		const t = await runnerCall(() => links.call(runnerId, "objects.tree", { workspaceId: scope.workspace.id, bundle }, { timeoutMs: 60_000 }));
		return c.json({ object: summary(row, t.bundle.madeBy?.item ?? null, t.bundle.broken, t.bundle.movedTo), files: t.files, truncated: t.truncated }, 200);
	});

	v1.openapi(readFile, async (c) => {
		const { scope, runnerId, bundle } = await open(c, c.req.valid("param").id, "view");
		const { path } = c.req.valid("query");
		const file = await runnerCall(() => links.call(runnerId, "objects.read", { workspaceId: scope.workspace.id, bundle, path }, { timeoutMs: 60_000 }));
		return c.json({ path, ...file }, 200);
	});

	v1.openapi(writeFile, async (c) => {
		const { scope, runnerId, bundle } = await open(c, c.req.valid("param").id, "edit");
		const { path } = c.req.valid("query");
		const body = c.req.valid("json");
		const saved = await runnerCall(() =>
			links.call(runnerId, "objects.write", { workspaceId: scope.workspace.id, bundle, path, content: body.content, encoding: body.encoding, ...(body.baseMtimeMs !== undefined ? { baseMtimeMs: body.baseMtimeMs } : {}) }, { timeoutMs: 60_000 }),
		);
		return c.json(saved, 200);
	});

	/** Points the row at the bundle's new place (its ref follows the path when the bundle has no id of its own). */
	async function moveRow(row: ObjectRow, info: Pick<BundleInfo, "id" | "path" | "title"> | null, trashedPath?: string): Promise<ObjectRow> {
		const set =
			info !== null
				? { path: info.path, title: info.title, refId: info.id ?? info.path, deletedAt: null, updatedAt: new Date() }
				: { path: trashedPath ?? row.path, deletedAt: new Date(), updatedAt: new Date() };
		const [updated] = await db.update(object).set(set).where(eq(object.id, row.id)).returning();
		return updated ?? row;
	}

	v1.openapi(rename, async (c) => {
		const { row, scope, runnerId, bundle } = await open(c, c.req.valid("param").id, "edit");
		const info = await runnerCall(() => links.call(runnerId, "objects.rename", { workspaceId: scope.workspace.id, bundle, stem: c.req.valid("json").name }));
		return c.json(await detail(await moveRow(row, info), info.broken), 200);
	});

	v1.openapi(trash, async (c) => {
		const { row, scope, runnerId, bundle } = await open(c, c.req.valid("param").id, "edit");
		const { trashed } = await runnerCall(() => links.call(runnerId, "objects.trash", { workspaceId: scope.workspace.id, bundle }));
		return c.json(await detail(await moveRow(row, null, trashed)), 200);
	});

	v1.openapi(restore, async (c) => {
		const { row, scope } = await objectFor(c, c.req.valid("param").id, "edit");
		if (!row.deletedAt || !row.path || !TRASHED.test(row.path)) throw new RequestError(409, "not_trashed", "This object is not in the trash.");
		const runnerId = runnerOf(scope);
		const trashed = row.path;
		const info = await runnerCall(() => links.call(runnerId, "objects.restore", { workspaceId: scope.workspace.id, trashed }));
		return c.json(await detail(await moveRow(row, info), info.broken), 200);
	});
}

