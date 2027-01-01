// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Photo } from "@yard/shared/contract";
import type { PhotosClient } from "./photos-client.ts";
import { deleteWarning, libraryCounts, PhotosState, rangeStart, shotByNames, spanLabel } from "./photos.svelte.ts";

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

describe("the toolbar's filters", () => {
	test("Shot by names, most photos first", () => {
		expect(shotByNames([photo("a", { shotBy: "Ingrid" }), photo("b", { shotBy: "Sam" }), photo("c", { shotBy: "Sam" }), photo("d")])).toEqual(["Sam", "Ingrid"]);
	});

	test("the date chip's span", () => {
		const list = [photo("a", { takenAt: "2026-12-18T10:00:00" }), photo("b", { takenAt: "2026-12-29T10:00:00" })];
		expect(spanLabel(list, "taken")).toBe("18 Dec – 29");
		expect(spanLabel([list[0]!], "taken")).toBe("18 Dec");
		expect(spanLabel([photo("c", { takenAt: "2026-11-30T10:00:00" }), list[0]!], "taken")).toBe("30 Nov – 18 Dec");
		expect(spanLabel([], "taken")).toBeNull();
	});

	test("ranges start at midnight days back, or the year's first day", () => {
		const now = new Date("2026-12-31T15:00:00");
		expect(rangeStart("any", now)).toBeNull();
		expect(new Date(rangeStart("7d", now)!).getDate()).toBe(25);
		expect(new Date(rangeStart("year", now)!).getMonth()).toBe(0);
	});

	test("Library counts and the Delete warning", () => {
		expect(libraryCounts([photo("a", { favourite: true }), photo("b", { kind: "video" }), photo("c", { kind: "mockup" })])).toEqual({ all: 3, favourites: 1, videos: 1, mockups: 1 });
		expect(deleteWarning(3, ["FJB-41"])).toBe("Its 3 comments and the links from FJB-41 go with it.");
		expect(deleteWarning(0, ["A", "B"])).toBe("The links from A and B go with it.");
		expect(deleteWarning(1, [])).toBe("Its comment go with it.");
		expect(deleteWarning(0, [])).toBeNull();
	});

	test("the state filters by who shot it and the range, and counts the whole library", async () => {
		const list = [photo("a", { shotBy: "Sam", takenAt: "2026-12-30T10:00:00" }), photo("b", { shotBy: "Ingrid", takenAt: "2025-06-01T10:00:00", favourite: true })];
		const client = { list: async () => ({ photos: list, nextCursor: null }) } as unknown as PhotosClient;
		const s = new PhotosState(() => ({ project: "prj", place: "all" }), { client });
		await s.load();
		expect(s.counts).toEqual({ all: 2, favourites: 1, videos: 0, mockups: 0 });
		s.shotBy = "Sam";
		expect(s.shown.map((p) => p.id)).toEqual(["a"]);
		s.shotBy = null;
		s.now = new Date("2026-12-31T12:00:00");
		s.range = "year";
		expect(s.shown.map((p) => p.id)).toEqual(["a"]);
	});
});
