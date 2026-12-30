import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AlbumList, Photo, PhotoList } from "@yard/shared/contract";
import { object, photo, photoAlbum } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

/**
 * A42: a guest of a project sees only what its shared albums list, never where a photo was taken, and changes
 * nothing. The rows are written straight to the database (the test app has no computer to scan or write bundles).
 */
let t: TestApp;
let owner: TestUser;
let guest: TestUser;
let project: string;
const ids = { shared: "", hidden: "", sharedAlbum: "obj_album_shared", privateAlbum: "obj_album_private" };

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@photos-guest.dev", "Owner");
	const orgId = await t.createOrg(owner, "Northport Build");
	project = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED" });

	const invite = (await (await owner.post(`/v1/orgs/${orgId}/invites`, { email: "client@photos-guest.dev", role: "guest", workspaceId: project, workspaceRole: "viewer" })).json()) as { url: string };
	guest = await t.signUp("client@photos-guest.dev", "Client");
	const accepted = await guest.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`);
	if (accepted.status !== 200) throw new Error(`accepting the guest invite failed: ${accepted.status} ${await accepted.text()}`);

	const db = t.deps.db;
	const made = await db
		.insert(photo)
		.values([
			{ orgId, projectId: project, path: "photos/site/roof.jpg", sha256: "a1", exif: { make: "Pixel", gps: { lat: 51.5, lon: -0.1 } }, width: 4000, height: 3000 },
			{ orgId, projectId: project, path: "photos/site/inside.jpg", sha256: "b2", width: 3000, height: 4000 },
		])
		.returning({ id: photo.id, path: photo.path });
	ids.shared = made.find((p) => p.path === "photos/site/roof.jpg")!.id;
	ids.hidden = made.find((p) => p.path === "photos/site/inside.jpg")!.id;
	await db.insert(object).values([
		{ id: ids.sharedAlbum, orgId, projectId: project, kind: "album", refId: ids.sharedAlbum, path: ".yard/photos/albums/progress.yalbum", title: "Progress for Northport" },
		{ id: ids.privateAlbum, orgId, projectId: project, kind: "album", refId: ids.privateAlbum, path: ".yard/photos/albums/inside.yalbum", title: "Inside" },
	]);
	await db.insert(photoAlbum).values([
		{ objectId: ids.sharedAlbum, sharedGroupId: "Northport", photoPaths: ["photos/site/roof.jpg"] },
		{ objectId: ids.privateAlbum, photoPaths: ["photos/site/inside.jpg"] },
	]);
});
afterAll(() => t.close());

describe("photos for a guest (A42)", () => {
	test("the owner sees every photo and its GPS", async () => {
		const list = (await (await owner.get(`/v1/projects/${project}/photos`)).json()) as PhotoList;
		expect(list.photos.map((p) => p.path).sort()).toEqual(["photos/site/inside.jpg", "photos/site/roof.jpg"]);
		expect(list.photos.find((p) => p.id === ids.shared)?.exif?.gps).toEqual({ lat: 51.5, lon: -0.1 });
	});

	test("a guest lists only the shared album's photos, without GPS", async () => {
		const res = await guest.get(`/v1/projects/${project}/photos`);
		expect(res.status).toBe(200);
		const list = (await res.json()) as PhotoList;
		expect(list.photos.map((p) => p.id)).toEqual([ids.shared]);
		expect(list.photos[0]!.exif?.gps).toBeUndefined();
		expect(list.photos[0]!.exif?.make).toBe("Pixel");
		const one = (await (await guest.get(`/v1/photos/${ids.shared}`)).json()) as Photo;
		expect(one.exif?.gps).toBeUndefined();
	});

	test("a photo outside the shared albums, and the trash, answer as if they did not exist", async () => {
		expect((await guest.get(`/v1/photos/${ids.hidden}`)).status).toBe(404);
		const trash = (await (await guest.get(`/v1/projects/${project}/photos?trashed=true`)).json()) as PhotoList;
		expect(trash.photos).toEqual([]);
	});

	test("a guest opens the shared album but not the private one", async () => {
		const albums = (await (await guest.get(`/v1/projects/${project}/albums`)).json()) as AlbumList;
		expect(albums.albums.map((a) => a.id)).toEqual([ids.sharedAlbum]);
		expect((await guest.get(`/v1/albums/${ids.sharedAlbum}/photos`)).status).toBe(200);
		expect((await guest.get(`/v1/albums/${ids.privateAlbum}/photos`)).status).toBe(404);
	});

	test("a guest changes nothing", async () => {
		expect((await guest.post(`/v1/albums/${ids.sharedAlbum}/photos`, { add: ["photos/site/inside.jpg"] })).status).toBe(403);
		expect((await guest.post(`/v1/albums/${ids.sharedAlbum}/share`, { groupId: null })).status).toBe(403);
		expect((await guest.delete(`/v1/photos/${ids.shared}`)).status).toBe(403);
	});
});
