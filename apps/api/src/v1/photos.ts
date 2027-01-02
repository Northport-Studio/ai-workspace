/**
 * Photos and albums (plan A37). The index (`photo`) is read from the database; a scan asks the runner's indexer
 * (`photos.scan`, A38) for the project folder's images and videos and brings the rows in step. That scan is the
 * `photos-index` migrator too: there is nothing to move, the rows are rebuildable (delete them and scan again).
 * Trashing a photo hides it from the index; the file is never deleted. An album is a `.yalbum` bundle's object with
 * a `photo_album` row (its cover, its smart query, who it is shared with, and a mirror of the photos it lists).
 *
 * Guests (A42) see only the albums shared with a group and the photos those albums list, never where a photo was
 * taken (EXIF GPS is left out of everything a guest reads), and change nothing but their own stars.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { Album, AlbumCreate, AlbumList, AlbumPatch, AlbumPhotosEdit, AlbumShare, Photo, PhotoEdit, PhotoFavourite, PhotoList, PhotoQuery, PhotoScanResult } from "@yard/shared/contract";
import { AlbumBundle } from "@yard/shared/objects";
import { OBJECTS_FEATURE, PHOTO_EDIT_FEATURE, PHOTOS_FEATURE, type PhotoEntry } from "@yard/shared/protocol";
import { and, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { machine, object, photo, photoAlbum } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireFeatureOn } from "../lib/features.ts";
import { placeOf } from "../lib/places.ts";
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
const edit = createRoute({ method: "post", path: "/photos/{id}/edit", tags, summary: "Change a photo's caption, who shot it or when; crop, turn or straighten it (a copy, or in place keeping the original)", request: { params: idParam, body: jsonBody(PhotoEdit) }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const favourite = createRoute({ method: "post", path: "/photos/{id}/favourite", tags, summary: "Star a photo, or not", request: { params: idParam, body: jsonBody(PhotoFavourite) }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/photos/{id}", tags, summary: "Put a photo in the trash (the file stays)", request: { params: idParam }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/photos/{id}/restore", tags, summary: "Take a photo out of the trash", request: { params: idParam }, responses: { 200: jsonRes(Photo), ...errorResponses } });
const albums = createRoute({ method: "get", path: "/projects/{project}/albums", tags, summary: "A project's albums", request: { params: projectParam }, responses: { 200: jsonRes(AlbumList), ...errorResponses } });
const createAlbum = createRoute({ method: "post", path: "/projects/{project}/albums", tags, summary: "Make an album (a `.yalbum` bundle)", request: { params: projectParam, body: jsonBody(AlbumCreate) }, responses: { 200: jsonRes(Album), ...errorResponses } });
const patchAlbum = createRoute({ method: "patch", path: "/albums/{id}", tags, summary: "Change an album's cover or smart query", request: { params: idParam, body: jsonBody(AlbumPatch) }, responses: { 200: jsonRes(Album), ...errorResponses } });
const shareAlbum = createRoute({ method: "post", path: "/albums/{id}/share", tags, summary: "Share an album with a group, or stop", request: { params: idParam, body: jsonBody(AlbumShare) }, responses: { 200: jsonRes(Album), ...errorResponses } });
const albumPhotos = createRoute({ method: "get", path: "/albums/{id}/photos", tags, summary: "An album's photos, in its order (a smart collection: what its query finds)", request: { params: idParam }, responses: { 200: jsonRes(PhotoList), ...errorResponses } });
const editAlbumPhotos = createRoute({ method: "post", path: "/albums/{id}/photos", tags, summary: "Add photos to an album or take them out (the files stay where they are)", request: { params: idParam, body: jsonBody(AlbumPhotosEdit) }, responses: { 200: jsonRes(Album), ...errorResponses } });

type PhotoRow = typeof photo.$inferSelect;

/** What a guest may read of a photo's EXIF: everything but where it was taken. */
export function exifFor(exif: PhotoRow["exif"], guest: boolean): PhotoRow["exif"] {
	if (!exif || !guest || !exif.gps) return exif ?? null;
	const { gps: _gps, ...rest } = exif;
	return rest;
}

export type PhotoSource = NonNullable<z.infer<typeof Photo>["source"]>;

/** `sources`: the machines photos came from, by id (`sourcesOf`). A guest sees neither the machine nor the place. */
export const photoDto = (row: PhotoRow, userId: string, guest = false, sources?: ReadonlyMap<string, PhotoSource>): z.infer<typeof Photo> => ({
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
	exif: exifFor(row.exif, guest) ?? null,
	source: !guest && row.sourceMachineId ? (sources?.get(row.sourceMachineId) ?? null) : null,
	place: guest ? null : placeOf(row.exif?.gps?.lat, row.exif?.gps?.lon),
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

	/** The machines the rows came from, by id, for `photoDto`. */
	async function sourcesOf(rows: PhotoRow[]): Promise<Map<string, PhotoSource>> {
		const ids = [...new Set(rows.map((r) => r.sourceMachineId).filter((x): x is string => !!x))];
		if (!ids.length) return new Map();
		const found = await db.select({ id: machine.id, name: machine.name, displayName: machine.displayName, kind: machine.kind }).from(machine).where(inArray(machine.id, ids));
		return new Map(found.map((m) => [m.id, { id: m.id, name: m.displayName ?? m.name, kind: m.kind ?? "computer" }]));
	}
	/** The DTOs of rows, with the machines they came from. */
	const dtos = async (rows: PhotoRow[], userId: string, guest = false) => {
		const sources = guest ? undefined : await sourcesOf(rows);
		return rows.map((r) => photoDto(r, userId, guest, sources));
	};
	const dto = async (row: PhotoRow, userId: string, guest = false) => (await dtos([row], userId, guest))[0]!;

	/** The paths of the photos the project's shared albums list: all a guest may see. */
	async function sharedPaths(projectId: string): Promise<string[]> {
		const rows = await db
			.select({ paths: photoAlbum.photoPaths })
			.from(photoAlbum)
			.innerJoin(object, eq(object.id, photoAlbum.objectId))
			.where(and(eq(object.projectId, projectId), isNull(object.deletedAt), isNotNull(photoAlbum.sharedGroupId)));
		return [...new Set(rows.flatMap((r) => r.paths))];
	}

	const isGuest = (access: { orgRole: string }) => access.orgRole === "guest";
	const guestsChangeNothing = () => new RequestError(403, "forbidden", "Guests can look at shared albums, not change them.");

	/** The photo and the caller's standing in its project; none at all is a 404, like a photo that does not exist. */
	async function photoFor(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(photo).where(eq(photo.id, id));
		const access = row && (await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey));
		if (!row || !access) throw notFound("photo_not_found");
		await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
		const guest = isGuest(access);
		// A guest sees a photo only through an album shared with them: any other answers like one that does not exist.
		if (guest && (row.deletedAt || !(await sharedPaths(row.projectId)).includes(row.path))) throw notFound("photo_not_found");
		if (need === "edit" && guest) throw guestsChangeNothing();
		if (need === "edit" && !canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		return { row, guest, scope: { auth, ...access } };
	}

	async function albumFor(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(object).where(and(eq(object.id, id), eq(object.kind, "album")));
		const access = row?.projectId ? await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey) : null;
		if (!row || !access) throw notFound("album_not_found");
		await requireFeatureOn(c, { orgId: access.org.id, workspaceId: access.workspace.id, userId: auth.user.id });
		const guest = isGuest(access);
		if (guest) {
			const [a] = await db.select({ shared: photoAlbum.sharedGroupId }).from(photoAlbum).where(eq(photoAlbum.objectId, row.id));
			if (!a?.shared || row.deletedAt) throw notFound("album_not_found");
			if (need === "edit") throw guestsChangeNothing();
		}
		if (need === "edit" && !canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		return { row, guest, scope: { auth, ...access } };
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
			count: r.a?.smartQuery ? 0 : (r.a?.photoPaths.length ?? 0),
			deleted: r.o.deletedAt !== null,
			updatedAt: (r.a && r.a.updatedAt > r.o.updatedAt ? r.a.updatedAt : r.o.updatedAt).toISOString(),
		};
	}

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const q = c.req.valid("query");
		const guest = isGuest(scope);
		const where = [eq(photo.projectId, scope.workspace.id), q.trashed ? isNotNull(photo.deletedAt) : isNull(photo.deletedAt)];
		if (guest) {
			// Guests: only what the shared albums list, and never the trash.
			const paths = await sharedPaths(scope.workspace.id);
			if (q.trashed || !paths.length) return c.json({ photos: [], nextCursor: null }, 200);
			where.push(inArray(photo.path, paths));
		}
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
			// Compared with an expression, which drizzle does not encode: postgres-js refuses a `Date` there.
			const at = sql`${new Date(ms).toISOString()}::timestamptz`;
			where.push(or(lt(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`, at), and(eq(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`, at), lt(photo.id, id)))!);
		}
		const rows = await db
			.select()
			.from(photo)
			.where(and(...where))
			.orderBy(desc(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`), desc(photo.id))
			.limit(q.limit + 1);
		const page = rows.slice(0, q.limit);
		return c.json({ photos: await dtos(page, scope.auth.user.id, guest), nextCursor: rows.length > q.limit ? cursorOf(page[page.length - 1]!) : null }, 200);
	});

	v1.openapi(scan, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = liveRunnerWith(links, scope, PHOTOS_FEATURE);
		const found = await runnerCall(() => links.call(runnerId, "photos.scan", { workspaceId: scope.workspace.id }, { timeoutMs: 10 * 60_000 }));
		const existing = await db.select({ id: photo.id, path: photo.path, sha256: photo.sha256, deletedAt: photo.deletedAt, sourceMachineId: photo.sourceMachineId }).from(photo).where(eq(photo.projectId, scope.workspace.id));
		const byPath = new Map(existing.map((e) => [e.path, e]));
		// A row from before 0.74.0 learns its source when the scan sees it again, so it counts as changed once.
		const changed = found.photos.filter((p) => {
			const e = byPath.get(p.path);
			return e?.sha256 !== p.sha256 || (!e.sourceMachineId && !!(p.source ?? runnerId));
		});
		// A source the runner names must be a machine Yard knows (a stale id would break the foreign key).
		const named = [...new Set(changed.map((p) => p.source ?? runnerId))];
		const knownMachines = new Set(named.length ? (await db.select({ id: machine.id }).from(machine).where(inArray(machine.id, named))).map((m) => m.id) : []);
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
			sourceMachineId: knownMachines.has(p.source ?? runnerId) ? (p.source ?? runnerId) : null,
		});
		for (let i = 0; i < changed.length; i += 500) {
			// A changed file keeps its row (caption, stars, trash); what the file says is read again.
			await db
				.insert(photo)
				.values(changed.slice(i, i + 500).map(values))
				.onConflictDoUpdate({
					target: [photo.projectId, photo.path],
					set: { sha256: sql`excluded.sha256`, kind: sql`excluded.kind`, takenAt: sql`excluded.taken_at`, exif: sql`excluded.exif`, width: sql`excluded.width`, height: sql`excluded.height`, durationMs: sql`excluded.duration_ms`, shotBy: sql`coalesce(${photo.shotBy}, excluded.shot_by)`, sourceMachineId: sql`coalesce(${photo.sourceMachineId}, excluded.source_machine_id)`, updatedAt: sql`now()` },
				});
		}
		// Files that are gone go to the trash (not when the scan stopped short: the rest was not looked at).
		let gone = 0;
		if (!found.truncated) {
			const present = new Set(found.photos.map((p) => p.path));
			const goneIds = existing.filter((e) => !present.has(e.path) && !e.deletedAt).map((e) => e.id);
			for (let i = 0; i < goneIds.length; i += 500) {
				const ids = goneIds.slice(i, i + 500);
				await db.update(photo).set({ deletedAt: new Date(), gone: true }).where(and(eq(photo.projectId, scope.workspace.id), inArray(photo.id, ids)));
			}
			gone = goneIds.length;
		}
		return c.json({ indexed: changed.length, unchanged: found.photos.length - changed.length, gone, truncated: found.truncated }, 200);
	});

	v1.openapi(get, async (c) => {
		const { row, guest, scope } = await photoFor(c, c.req.valid("param").id, "view");
		return c.json(await dto(row, scope.auth.user.id, guest), 200);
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
		// The crop tool (A41): the runner makes the image in the box; the row follows the file it wrote.
		const turned = (body.rotate ?? 0) !== 0 || (body.straighten ?? 0) !== 0;
		if (body.crop || turned) {
			if (row.kind !== "photo") throw new RequestError(400, "not_supported", "Only photos can be cropped or turned.");
			const runnerId = liveRunnerWith(links, scope, PHOTO_EDIT_FEATURE);
			const saveAs = body.save_as ?? "copy";
			const made = await runnerCall(() =>
				links.call(runnerId, "photos.edit", { workspaceId: scope.workspace.id, path: row.path, rotate: body.rotate ?? 0, straighten: body.straighten ?? 0, crop: body.crop ?? null, saveAs }, { timeoutMs: 5 * 60_000 }),
			);
			const fields = { sha256: made.sha256, width: made.width, height: made.height, updatedAt: new Date() };
			if (saveAs === "replace") {
				const [updated] = await db.update(photo).set(fields).where(eq(photo.id, row.id)).returning();
				return c.json(await dto(updated!, scope.auth.user.id), 200);
			}
			// The copy is a photo of its own: what the original says about itself (when, who, where) comes along.
			const [copy] = await db
				.insert(photo)
				.values({ orgId: row.orgId, projectId: row.projectId, path: made.path, kind: "photo", takenAt: row.takenAt, exif: row.exif, durationMs: null, shotBy: row.shotBy, caption: row.caption, ...fields })
				.onConflictDoUpdate({ target: [photo.projectId, photo.path], set: { ...fields, deletedAt: null, gone: false } })
				.returning();
			return c.json(await dto(copy!, scope.auth.user.id), 200);
		}
		const set: Partial<typeof photo.$inferInsert> = {};
		if (body.caption !== undefined) set.caption = body.caption || null;
		if (body.shotBy !== undefined) set.shotBy = body.shotBy || null;
		if (body.takenAt !== undefined) set.takenAt = body.takenAt ? new Date(body.takenAt) : null;
		if (Object.keys(set).length === 0) return c.json(await dto(row, scope.auth.user.id), 200);
		const [updated] = await db.update(photo).set(set).where(eq(photo.id, row.id)).returning();
		return c.json(await dto(updated!, scope.auth.user.id), 200);
	});

	v1.openapi(favourite, async (c) => {
		// Starring is the caller's own mark: anyone who can see the photo may.
		const { row, guest, scope } = await photoFor(c, c.req.valid("param").id, "view");
		const me = scope.auth.user.id;
		const on = c.req.valid("json").favourite;
		const [updated] = await db
			.update(photo)
			.set({ favouriteBy: on ? sql`array_append(array_remove(${photo.favouriteBy}, ${me}), ${me})` : sql`array_remove(${photo.favouriteBy}, ${me})` })
			.where(eq(photo.id, row.id))
			.returning();
		return c.json(await dto(updated!, me, guest), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "edit");
		const [updated] = await db.update(photo).set({ deletedAt: row.deletedAt ?? new Date(), gone: false }).where(eq(photo.id, row.id)).returning();
		return c.json(await dto(updated!, scope.auth.user.id), 200);
	});

	v1.openapi(restore, async (c) => {
		const { row, scope } = await photoFor(c, c.req.valid("param").id, "edit");
		const [updated] = await db.update(photo).set({ deletedAt: null, gone: false }).where(eq(photo.id, row.id)).returning();
		return c.json(await dto(updated!, scope.auth.user.id), 200);
	});

	v1.openapi(albums, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const where = [eq(object.projectId, scope.workspace.id), eq(object.kind, "album"), isNull(object.deletedAt)];
		// Guests: the shared albums only.
		if (isGuest(scope)) where.push(isNotNull(photoAlbum.sharedGroupId));
		const rows = await db
			.select({ id: object.id })
			.from(object)
			.leftJoin(photoAlbum, eq(photoAlbum.objectId, object.id))
			.where(and(...where))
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

	v1.openapi(albumPhotos, async (c) => {
		const { row, guest, scope } = await albumFor(c, c.req.valid("param").id, "view");
		const projectId = row.projectId!;
		const [a] = await db.select().from(photoAlbum).where(eq(photoAlbum.objectId, row.id));
		const me = scope.auth.user.id;
		if (a?.smartQuery && !guest) {
			// A smart collection: what its query finds, newest first.
			const s = a.smartQuery;
			const where = [eq(photo.projectId, projectId), isNull(photo.deletedAt)];
			if (s.kind) where.push(eq(photo.kind, s.kind));
			if (s.favourite !== undefined) where.push(s.favourite ? sql`${me} = any(${photo.favouriteBy})` : sql`not (${me} = any(${photo.favouriteBy}))`);
			if (s.from) where.push(gte(photo.takenAt, new Date(s.from)));
			if (s.to) where.push(lte(photo.takenAt, new Date(s.to)));
			if (s.under) where.push(ilike(photo.path, `${escapeLike(s.under.replace(/\/+$/, ""))}/%`));
			if (s.camera) where.push(ilike(sql`coalesce(${photo.exif}->>'model', '')`, `%${escapeLike(s.camera)}%`));
			if (s.q) {
				const like = `%${escapeLike(s.q)}%`;
				where.push(or(ilike(photo.path, like), ilike(photo.caption, like), ilike(photo.shotBy, like))!);
			}
			const rows = await db
				.select()
				.from(photo)
				.where(and(...where))
				.orderBy(desc(sql`coalesce(${photo.takenAt}, 'epoch'::timestamptz)`), desc(photo.id))
				.limit(500);
			return c.json({ photos: await dtos(rows, me, guest), nextCursor: null }, 200);
		}
		const paths = a?.photoPaths ?? [];
		if (!paths.length) return c.json({ photos: [], nextCursor: null }, 200);
		const rows = await db
			.select()
			.from(photo)
			.where(and(eq(photo.projectId, projectId), isNull(photo.deletedAt), inArray(photo.path, paths)));
		const order = new Map(paths.map((p, i) => [p, i]));
		rows.sort((x, y) => (order.get(x.path) ?? 0) - (order.get(y.path) ?? 0));
		return c.json({ photos: await dtos(rows, me, guest), nextCursor: null }, 200);
	});

	v1.openapi(editAlbumPhotos, async (c) => {
		const { row, scope } = await albumFor(c, c.req.valid("param").id, "edit");
		if (!row.path) throw new RequestError(409, "album_not_bundled", "This album has no bundle yet.");
		const body = c.req.valid("json");
		const ids = [...new Set([...body.add, ...body.remove])];
		const found = ids.length ? await db.select({ id: photo.id, path: photo.path }).from(photo).where(and(eq(photo.projectId, row.projectId!), inArray(photo.id, ids))) : [];
		const pathOf = new Map(found.map((f) => [f.id, f.path]));
		// Another project's photo answers like one that does not exist.
		if (ids.some((id) => !pathOf.has(id))) throw notFound("photo_not_found");
		const runnerId = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		const file = await runnerCall(() => links.call(runnerId, "objects.read", { workspaceId: scope.workspace.id, bundle: row.path!, path: "album.json" }, { timeoutMs: 60_000 }));
		let album: AlbumBundle;
		try {
			album = AlbumBundle.parse(JSON.parse(file.encoding === "utf8" ? file.content : Buffer.from(file.content, "base64").toString("utf8")));
		} catch {
			throw new RequestError(409, "album_invalid", "The album's album.json is not a valid album: fix it in Raw view first.");
		}
		if (album.smart) throw new RequestError(409, "album_smart", "A smart collection shows what its query finds: change the query instead.");
		const removing = new Set(body.remove.map((id) => pathOf.get(id)!));
		const kept = album.photos.filter((p) => !removing.has(p.path));
		const have = new Set(kept.map((p) => p.path));
		for (const id of body.add) {
			const path = pathOf.get(id)!;
			if (!have.has(path) && !removing.has(path)) {
				kept.push({ path });
				have.add(path);
			}
		}
		const next: AlbumBundle = { ...album, photos: kept, cover: album.cover && have.has(album.cover) ? album.cover : (kept[0]?.path ?? null) };
		const saved = await runnerCall(() =>
			links.call(runnerId, "objects.write", { workspaceId: scope.workspace.id, bundle: row.path!, path: "album.json", content: `${JSON.stringify(next, null, 2)}\n`, encoding: "utf8", baseMtimeMs: file.mtimeMs }, { timeoutMs: 60_000 }),
		);
		if (!saved.ok) throw new RequestError(409, saved.reason === "conflict" ? "album_changed" : "album_invalid", saved.reason === "conflict" ? "Someone changed the album just now: try again." : saved.errors.map((e) => e.message).join("; ") || "The computer refused the album.");
		const paths = kept.map((p) => p.path);
		await db
			.insert(photoAlbum)
			.values({ objectId: row.id, photoPaths: paths })
			.onConflictDoUpdate({ target: photoAlbum.objectId, set: { photoPaths: paths, updatedAt: new Date() } });
		return c.json(await albumDto(row.id), 200);
	});
}
