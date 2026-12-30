/**
 * Photos and albums (plan A37). The index (`photo`) is read from the database; a scan asks the runner's indexer
 * (`photos.scan`, A38) for the project folder's images and videos and brings the rows in step. That scan is the
 * `photos-index` migrator too: there is nothing to move, the rows are rebuildable (delete them and scan again).
 * Trashing a photo hides it from the index; the file is never deleted. An album is a `.yalbum` bundle's object with
 * a `photo_album` row (its cover, its smart query, who it is shared with).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { Album, AlbumCreate, AlbumList, AlbumPatch, AlbumShare, Photo, PhotoEdit, PhotoFavourite, PhotoList, PhotoQuery, PhotoScanResult } from "@yard/shared/contract";
import { OBJECTS_FEATURE, PHOTOS_FEATURE, type PhotoEntry } from "@yard/shared/protocol";
import { and, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { object, photo, photoAlbum } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireFeatureOn } from "../lib/features.ts";
import { itemOfKey, linkMadeBy } from "../lib/made-by.ts";
import { ensureObject } from "../lib/objects.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";
import { liveRunnerWith, runnerCall } from "./objects.ts";

const tags = ["photos"];
const projectParam = z.object({ project: z.string() });
const idParam = z.object({ id: z.string() });
const ThumbQuery = z.object({ size: z.enum(["256", "1024"]).default("256") });
const Thumb = z.object({ content: z.string(), mime: z.literal("image/jpeg") }).meta({ id: "PhotoThumb" });

const list = createRoute({ method: "get", path: "/projects/{project}/photos", tags, summary: "A project's photos, newest first", request: { params: projectParam, query: PhotoQuery }, responses: { 200: jsonRes(PhotoList), ...errorResponses } });
const scan = createRoute({ method: "post", path: "/projects/{project}/photos/scan", tags, summary: "Index the project folder's photos and videos again", request: { params: projectParam }, responses: { 200: jsonRes(PhotoScanResult), ...errorResponses } });
const get = createRoute({ method: "get", path: "/photos/{id}", tags, summary: "One photo", request: { params: idParam }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const thumb = createRoute({ method: "get", path: "/photos/{id}/thumb", tags, summary: "A photo's thumbnail (JPEG, base64)", request: { params: idParam, query: ThumbQuery }, responses: { 200: jsonRes(Thumb), ...errorResponses } });
const edit = createRoute({ method: "post", path: "/photos/{id}/edit", tags, summary: "Change a photo's caption, who shot it or when", request: { params: idParam, body: jsonBody(PhotoEdit) }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const favourite = createRoute({ method: "post", path: "/photos/{id}/favourite", tags, summary: "Star a photo, or not", request: { params: idParam, body: jsonBody(PhotoFavourite) }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/photos/{id}", tags, summary: "Put a photo in the trash (the file stays)", request: { params: idParam }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/photos/{id}/restore", tags, summary: "Take a photo out of the trash", request: { params: idParam }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const albums = createRoute({ method: "get", path: "/projects/{project}/albums", tags, summary: "A project's albums", request: { params: projectParam }, responses: { 200: jsonRes(AlbumList), ...errorResponses } });
const createAlbum = createRoute({ method: "post", path: "/projects/{project}/albums", tags, summary: "Make an album (a `.yalbum` bundle)", request: { params: projectParam, body: jsonBody(AlbumCreate) }, responses: { 200: jsonRes(Album), ...errorResponses } });
const patchAlbum = createRoute({ method: "patch", path: "/albums/{id}", tags, summary: "Change an album's cover or smart query", request: { params: idParam, body: jsonBody(AlbumPatch) }, responses: { 200: jsonRes(Album), ...errorResponses } });
const shareAlbum = createRoute({ method: "post", path: "/albums/{id}/share", tags, summary: "Share an album with a group, or stop", request: { params: idParam, body: jsonBody(AlbumShare) }, responses: { 200: jsonRes(Album), ...errorResponses } });

type PhotoRow = typeof photo.$inferSelect;

const photoDto = (row: PhotoRow, userId: string): z.infer<typeof Photo> => ({
	id: row.id,
	projectId: row.projectId,
	path: row.path,
	kind: row.kind,
	takenAt: row.takenAt?.toISOString() ?? null,
	width: row.width,
	height: row.height,
	durationMs: row.durationMs,
	shotBy: row.shotBy,
	caption: row.caption,
	exif: row.exif ?? null,
	favourite: row.favouriteBy.includes(userId),
	favourites: row.favouriteBy.length,
	deleted: row.deletedAt !== null,
	addedAt: row.createdAt.toISOString(),
});

/** `<takenAt ms>.<id>`: where the next page starts. */
const cursorOf = (row: PhotoRow): string => `${row.takenAt?.getTime() ?? 0}.${row.id}`;
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

export function registerPhotoRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	/** The photo and the caller's standing in its project; none at all is a 404, like a photo that does not exist. */
	async function photoFor(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(photo).where(eq(photo.id, id));
		const access = row && (await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey));
		if (!row || !access) throw notFound("photo_not_found");
		await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
		if (need === "edit" && !canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		return { row, scope: { auth, ...access } };
	}

	async function albumFor(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(object).where(and(eq(object.id, id), eq(object.kind, "album")));
		const access = row?.projectId ? await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey) : null;
		if (!row || !access) throw notFound("album_not_found");
		await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
		if (need === "edit" && !canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		return { row, scope: { auth, ...access } };
	}

	async function albumDto(objectId: string): Promise<z.infer<typeof Album>> {
		const [r] = await db.select({ o: object, a: photoAlbum }).from(object).leftJoin(photoAlbum, eq(photoAlbum.objectId, object.id)).where(eq(object.id, objectId));
		if (!r) throw notFound("album_not_found");
		return {
			id: r.o.id,
			projectId: r.o.projectId ?? "",
			title: r.o.title ?? "Album",
			path: r.o.path,
			coverPhotoId: r.a?.coverPhotoId ?? null,
			smartQuery: r.a?.smartQuery ?? null,
			sharedGroupId: r.a?.sharedGroupId ?? null,
			deleted: r.o.deletedAt !== null,
			updatedAt: (r.a && r.a.updatedAt > r.o.updatedAt ? r.a.updatedAt : r.o.updatedAt).toISOString(),
		};
	}

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const q = c.req.valid("query");
		const where = [eq(photo.projectId, scope.workspace.id), q.trashed ? isNotNull(photo.deletedAt) : isNull(photo.deletedAt)];
		if (q.kind) where.push(eq(photo.kind, q.kind));
		if (q.favourite !== undefined) where.push(q.favourite ? sql`${scope.auth.user.id} = any(${photo.favouriteBy})` : sql`not (${scope.auth.user.id} = any(${photo.favouriteBy}))`);
		if (q.from) where.push(gte(photo.takenAt, new Date(q.from)));
		if (q.to) where.push(lte(photo.takenAt, new Date(q.to)));
		if (q.under) where.push(ilike(photo.path, `${escapeLike(q.under.replace(/\/+$/, ""))}/%`));
		if (q.q) {
			const like = `%${escapeLike(q.q)}%`;
			where.push(or(ilike(photo.path, like), ilike(photo.caption, like), ilike(photo.shotBy, like))!);
		}
		if (q.before) {
			const [ms, id] = [Number(q.before.slice(0, q.before.indexOf("."))), q.before.slice(q.before.indexOf(".") + 1)];
			if (!Number.isFinite(ms) || !id) throw new RequestError(400, "invalid_cursor", "That page cursor is not one of ours.");
			const at = new Date(ms);
			where.push(or(lt(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`, at), and(eq(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`, at), lt(photo.id, id)))!);
		}
		const rows = await db
			.select()
			.from(photo)
			.where(and(...where))
			.orderBy(desc(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`), desc(photo.id))
			.limit(q.limit + 1);
		const page = rows.slice(0, q.limit);
		return c.json({ photos: page.map((r) => photoDto(r, scope.auth.user.id)), nextCursor: rows.length > q.limit ? cursorOf(page[page.length - 1]!) : null }, 200);
	});

	v1.openapi(scan, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = liveRunnerWith(links, scope, PHOTOS_FEATURE);
		const found = await runnerCall(() => links.call(runnerId, "photos.scan", { workspaceId: scope.workspace.id }, { timeoutMs: 10 * 60_000 }));
		const existing = await db.select({ id: photo.id, path: photo.path, sha256: photo.sha256, deletedAt: photo.deletedAt }).from(photo).where(eq(photo.projectId, scope.workspace.id));
		const byPath = new Map(existing.map((e) => [e.path, e]));
		const changed = found.photos.filter((p) => byPath.get(p.path)?.sha256 !== p.sha256);
		const values = (p: PhotoEntry) => ({
			orgId: scope.org.id,
			projectId: scope.workspace.id,
			path: p.path,
			sha256: p.sha256,
			kind: p.kind,
			takenAt: p.takenAt ? new Date(p.takenAt) : null,
			exif: p.exif,
			width: p.width,
			height: p.height,
			durationMs: p.durationMs,
			shotBy: p.shotBy,
		});
		for (let i = 0; i < changed.length; i += 500) {
			// A changed file keeps its row (caption, stars, trash); what the file says is read again.
			await db
				.insert(photo)
				.values(changed.slice(i, i + 500).map(values))
				.onConflictDoUpdate({
					target: [photo.projectId, photo.path],
					set: { sha256: sql`excluded.sha256`, kind: sql`excluded.kind`, takenAt: sql`excluded.taken_at`, exif: sql`excluded.exif`, width: sql`excluded.width`, height: sql`excluded.height`, durationMs: sql`excluded.duration_ms`, shotBy: sql`coalesce(${photo.shotBy}, excluded.shot_by)`, updatedAt: sql`now()` },
				});
		}
		// Files that are gone go to the trash (not when the scan stopped short: the rest was not looked at).
		let gone = 0;
		if (!found.truncated) {
			const present = new Set(found.photos.map((p) => p.path));
			const goneIds = existing.filter((e) => !present.has(e.path) && !e.deletedAt).map((e) => e.id);
			for (let i = 0; i < goneIds.length; i += 500) {
				const ids = goneIds.slice(i, i + 500);
				await db.update(photo).set({ deletedAt: new Date() }).where(and(eq(photo.projectId, scope.workspace.id), inArray(photo.id, ids)));
			}
			gone = goneIds.length;
		}
		return c.json({ indexed: changed.length, unchanged: found.photos.length - changed.length, gone, truncated: found.truncated }, 200);
	});

	v1.openapi(get, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "view");
		return c.json(photoDto(row, scope.auth.user.id), 200);
	});

	v1.openapi(thumb, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "view");
		const runnerId = liveRunnerWith(links, scope, PHOTOS_FEATURE);
		const size = Number(c.req.valid("query").size) as 256 | 1024;
		const made = await runnerCall(() => links.call(runnerId, "photos.thumb", { workspaceId: scope.workspace.id, path: row.path, size }, { timeoutMs: 60_000 }));
		return c.json({ content: made.content, mime: made.mime }, 200);
	});

	v1.openapi(edit, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const set: Partial<typeof photo.$inferInsert> = {};
		if (body.caption !== undefined) set.caption = body.caption || null;
		if (body.shotBy !== undefined) set.shotBy = body.shotBy || null;
		if (body.takenAt !== undefined) set.takenAt = body.takenAt ? new Date(body.takenAt) : null;
		if (Object.keys(set).length === 0) return c.json(photoDto(row, scope.auth.user.id), 200);
		const [updated] = await db.update(photo).set(set).where(eq(photo.id, row.id)).returning();
		return c.json(photoDto(updated!, scope.auth.user.id), 200);
	});

	v1.openapi(favourite, async (c) => {
		// Starring is the caller's own mark: anyone who can see the photo may.
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "view");
		const me = scope.auth.user.id;
		const on = c.req.valid("json").favourite;
		const [updated] = await db
			.update(photo)
			.set({ favouriteBy: on ? sql`array_append(array_remove(${photo.favouriteBy}, ${me}), ${me})` : sql`array_remove(${photo.favouriteBy}, ${me})` })
			.where(eq(photo.id, row.id))
			.returning();
		return c.json(photoDto(updated!, me), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "edit");
		const [updated] = await db.update(photo).set({ deletedAt: row.deletedAt ?? new Date() }).where(eq(photo.id, row.id)).returning();
		return c.json(photoDto(updated!, scope.auth.user.id), 200);
	});

	v1.openapi(restore, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "edit");
		const [updated] = await db.update(photo).set({ deletedAt: null }).where(eq(photo.id, row.id)).returning();
		return c.json(photoDto(updated!, scope.auth.user.id), 200);
	});

	v1.openapi(albums, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const rows = await db
			.select({ id: object.id })
			.from(object)
			.where(and(eq(object.projectId, scope.workspace.id), eq(object.kind, "album"), isNull(object.deletedAt)))
			.orderBy(desc(object.updatedAt))
			.limit(500);
		return c.json({ albums: await Promise.all(rows.map((r) => albumDto(r.id))) }, 200);
	});

	v1.openapi(createAlbum, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		const body = c.req.valid("json");
		const made = body.madeBy ? await itemOfKey(db, scope.auth, scope.org.id, body.madeBy) : null;
		const info = await runnerCall(() =>
			links.call(runnerId, "objects.create", {
				workspaceId: scope.workspace.id,
				kind: "album",
				title: body.title,
				...(made ? { madeBy: { item: made.key, at: new Date().toISOString() } } : {}),
				...(body.smartQuery ? { identity: { smart: body.smartQuery } } : {}),
			}),
		);
		const objectId = await ensureObject(db, { kind: "album", refId: info.id ?? info.path, orgId: scope.org.id, projectId: scope.workspace.id, title: info.title, path: info.path });
		await db
			.insert(photoAlbum)
			.values({ objectId, smartQuery: body.smartQuery ?? null })
			.onConflictDoUpdate({ target: photoAlbum.objectId, set: { smartQuery: body.smartQuery ?? null } });
		if (made) await linkMadeBy(db, { orgId: scope.org.id, objectId, made, userId: scope.auth.user.id });
		return c.json(await albumDto(objectId), 200);
	});

	v1.openapi(patchAlbum, async (c) => {
		const { row } = await albumFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		if (body.coverPhotoId) {
			const [cover] = await db.select({ id: photo.id }).from(photo).where(and(eq(photo.id, body.coverPhotoId), eq(photo.projectId, row.projectId!)));
			if (!cover) throw notFound("photo_not_found");
		}
		const set: Partial<typeof photoAlbum.$inferInsert> = {};
		if (body.coverPhotoId !== undefined) set.coverPhotoId = body.coverPhotoId;
		if (body.smartQuery !== undefined) set.smartQuery = body.smartQuery;
		await db
			.insert(photoAlbum)
			.values({ objectId: row.id, ...set })
			.onConflictDoUpdate({ target: photoAlbum.objectId, set: { ...set, updatedAt: new Date() } });
		return c.json(await albumDto(row.id), 200);
	});

	v1.openapi(shareAlbum, async (c) => {
		const { row, scope } = await albumFor(c, c.req.valid("param").id, "edit");
		const { groupId } = c.req.valid("json");
		const set = { sharedGroupId: groupId, sharedBy: groupId ? scope.auth.user.id : null };
		await db
			.insert(photoAlbum)
			.values({ objectId: row.id, ...set })
			.onConflictDoUpdate({ target: photoAlbum.objectId, set: { ...set, updatedAt: new Date() } });
		return c.json(await albumDto(row.id), 200);
	});
}
