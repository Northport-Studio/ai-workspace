// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Album, Photo } from "@yard/shared/contract";
import type { PhotosClient } from "./photos-client.ts";
import { aspectOf, dayPlace, durationText, groupByDay, justify, placeFromParams, placeQuery, PhotosState, type PhotosPlace } from "./photos.svelte.ts";

const photo = (id: string, over: Partial<Photo> = {}): Photo => ({
	id,
	projectId: "prj",
	path: `photos/${id}.jpg`,
	kind: "photo",
	takenAt: "2026-12-14T10:00:00Z",
	width: 3000,
	height: 2000,
	durationMs: null,
	shotBy: null,
	caption: null,
	exif: null,
	favourite: false,
	favourites: 0,
	deleted: false,
	addedAt: "2026-12-14T12:00:00Z",
	source: null,
	place: null,
	...over,
});

const album = (id: string, over: Partial<Album> = {}): Album => ({ id, projectId: "prj", title: id, path: `.yard/photos/albums/${id}.yalbum`, coverPhotoId: null, smartQuery: null, sharedGroupId: null, count: 0, deleted: false, updatedAt: "2026-12-14T12:00:00Z", ...over });

function fakeClient(photos: Photo[], albums: Album[] = []) {
	const calls: string[] = [];
	const client: PhotosClient = {
		list: async (_p, q) => (calls.push(`list:${q.trashed ? "trashed" : q.favourite ? "fav" : "all"}`), { photos: q.trashed ? [] : photos, nextCursor: null }),
		scan: async () => ({ indexed: 0, unchanged: photos.length, gone: 0, truncated: false }),
		thumb: async (id) => `data:image/jpeg;base64,${id}`,
		favourite: async (id, favourite) => ({ ...photos.find((p) => p.id === id)!, favourite }),
		edit: async (id, body) => (calls.push(`photo-edit:${id}:${body.save_as ?? ""}`), body.save_as === "copy" ? { ...photos.find((p) => p.id === id)!, id: `${id}_copy`, path: "copy.jpg" } : photos.find((p) => p.id === id)!),
		remove: async (id) => (calls.push(`remove:${id}`), { ...photos.find((p) => p.id === id)!, deleted: true }),
		restore: async (id) => (calls.push(`restore:${id}`), photos.find((p) => p.id === id)!),
		albums: async () => ({ albums }),
		albumPhotos: async (id) => (calls.push(`album:${id}`), { photos: photos.slice(0, 1), nextCursor: null }),
		createAlbum: async (_p, title) => album(title),
		editAlbum: async (id, add) => (calls.push(`edit:${id}:${add.join(",")}`), album(id, { count: add.length })),
		share: async (id, groupId) => album(id, { sharedGroupId: groupId }),
	};
	return { client, calls };
}

describe("photos helpers", () => {
	test("aspect, duration", () => {
		expect(aspectOf({ width: 3000, height: 2000, kind: "photo" })).toBe(1.5);
		expect(aspectOf({ width: null, height: null, kind: "video" })).toBeCloseTo(16 / 9);
		expect(durationText(42_000)).toBe("0:42");
		expect(durationText(3_725_000)).toBe("1:02:05");
		expect(durationText(null)).toBeNull();
	});

	test("groups by day, newest first, with Today and Yesterday", () => {
		const now = new Date("2026-12-15T09:00:00");
		const days = groupByDay([photo("a", { takenAt: "2026-12-13T10:00:00" }), photo("b", { takenAt: "2026-12-15T08:00:00" }), photo("c", { takenAt: "2026-12-14T08:00:00" })], "taken", now);
		expect(days.map((d) => d.label)).toEqual(["Today", "Yesterday", "Sunday 13 December"]);
	});

	test("a day's place is the one most of its photos say, with how many others", () => {
		const at = (id: string, place: string | null) => photo(id, { takenAt: "2026-12-15T08:00:00", place });
		expect(dayPlace([at("a", "Bergen, Norway"), at("b", "Bergen, Norway"), at("c", "Voss, Norway"), at("d", null)])).toBe("Bergen, Norway and 1 more");
		expect(dayPlace([at("a", "Oslo, Norway")])).toBe("Oslo, Norway");
		expect(dayPlace([at("a", null)])).toBeNull();
		expect(groupByDay([at("a", "Oslo, Norway")], "taken", new Date("2026-12-15T09:00:00"))[0]!.place).toBe("Oslo, Norway");
	});

	test("justified rows fill the width but the last keeps its height", () => {
		const rows = justify(["a", "b", "c", "d", "e"].map((id) => photo(id)), 800, 150);
		expect(rows[0]!.full).toBe(true);
		const r0 = rows[0]!;
		const width = r0.tiles.reduce((s, t) => s + t.ar * r0.height, 0) + 4 * (r0.tiles.length - 1);
		expect(Math.abs(width - 800)).toBeLessThan(r0.tiles.length + 1);
		expect(rows.at(-1)!.height).toBe(150);
		expect(rows.flatMap((r) => r.tiles).length).toBe(5);
	});

	test("places in the address", () => {
		const back = (p: PhotosPlace) => placeFromParams(new URLSearchParams(placeQuery(p).slice(1)));
		expect(back("all")).toBe("all");
		expect(back("deleted")).toBe("deleted");
		expect(back({ album: "obj_1" })).toEqual({ album: "obj_1" });
	});
});

describe("PhotosState", () => {
	test("loads, filters by kind and search, selects a day", async () => {
		const { client } = fakeClient([photo("a", { caption: "North wall" }), photo("b", { kind: "video" })]);
		const s = new PhotosState(() => ({ project: "prj", place: "all" }), { client });
		await s.load();
		expect(s.shown.length).toBe(2);
		s.kind = "video";
		expect(s.shown.map((p) => p.id)).toEqual(["b"]);
		s.kind = "all";
		s.query = "north";
		expect(s.shown.map((p) => p.id)).toEqual(["a"]);
		s.query = "";
		s.selectDay(s.days[0]!);
		expect(s.selected.size).toBe(2);
		s.selectDay(s.days[0]!);
		expect(s.selected.size).toBe(0);
	});

	test("delete moves to Recently deleted with an Undo that restores", async () => {
		const { client, calls } = fakeClient([photo("a"), photo("b")]);
		let undo: (() => void) | undefined;
		const s = new PhotosState(() => ({ project: "prj", place: "all" }), { client, notify: (_t, _tone, u) => (undo = u) });
		await s.load();
		s.toggle("a");
		await s.remove();
		expect(s.photos.map((p) => p.id)).toEqual(["b"]);
		expect(s.deletedCount).toBe(1);
		undo?.();
		await new Promise((r) => setTimeout(r, 0));
		expect(calls).toContain("restore:a");
	});

	test("an album's photos, adding the selection to one", async () => {
		const { client, calls } = fakeClient([photo("a"), photo("b")], [album("site")]);
		const s = new PhotosState(() => ({ project: "prj", place: { album: "site" } }), { client });
		await s.loadAlbums();
		await s.load();
		expect(calls).toContain("album:site");
		expect(s.title).toBe("site");
		s.toggle("a");
		await s.addToAlbum("site");
		expect(calls).toContain("edit:site:a");
		expect(s.albums[0]!.count).toBe(1);
		expect(s.selected.size).toBe(0);
	});

	test("thumbnails are asked for once", async () => {
		let asked = 0;
		const { client } = fakeClient([photo("a")]);
		const s = new PhotosState(() => ({ project: "prj", place: "all" }), { client: { ...client, thumb: async (id) => (asked++, id) } });
		s.want("a");
		s.want("a");
		await new Promise((r) => setTimeout(r, 0));
		expect(asked).toBe(1);
		expect(s.thumbs.get("a")).toBe("a");
	});
});
