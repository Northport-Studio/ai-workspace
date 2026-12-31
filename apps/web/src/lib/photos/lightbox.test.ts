// @ts-expect-error bun:test types are not in the web tsconfig
import { describe, expect, test } from "bun:test";
import type { CommentThread, Photo } from "@yard/shared/contract";
import { anchorGroups } from "#lib/comments/anchors.ts";
import { ObjectComments, type ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
import { counterText, LightboxState, pinsOf, stripWindow } from "./lightbox.svelte.ts";
import type { PhotosClient } from "./photos-client.ts";
import { PhotosState } from "./photos.svelte.ts";

const thread = (id: string, x: number, y: number, createdAt: string, resolved = false) => ({ id, anchor: { kind: "region", x, y, w: 0, h: 0 }, createdAt, resolved }) as unknown as CommentThread;

const photo = (i: number): Photo => ({ id: `p${i}`, projectId: "prj", path: `site/${i}.jpg`, kind: "photo", takenAt: null, width: 400, height: 300, durationMs: null, shotBy: null, caption: null, exif: null, favourite: false, favourites: 0, deleted: false, addedAt: "2026-12-30T00:00:00Z", source: null, place: null });

describe("lightbox helpers", () => {
	test("pins are numbered in the order they were made", () => {
		const pins = pinsOf(anchorGroups([thread("b", 0.5, 0.5, "2026-12-02"), thread("a", 0.1, 0.2, "2026-12-01"), thread("c", 0.5, 0.5, "2026-12-03", true)]));
		expect(pins.map((p) => [p.n, p.x, p.y, p.open])).toEqual([
			[1, 0.1, 0.2, 1],
			[2, 0.5, 0.5, 1],
		]);
	});
	test("counter and filmstrip window", () => {
		expect(counterText(11, 148)).toBe("12 of 148");
		expect(counterText(-1, 3)).toBe("");
		const list = Array.from({ length: 20 }, (_, i) => i);
		expect(stripWindow(list, 0).start).toBe(0);
		expect(stripWindow(list, 10)).toEqual({ items: [6, 7, 8, 9, 10, 11, 12, 13, 14], start: 6 });
		expect(stripWindow(list, 19).start).toBe(11);
	});
});

describe("LightboxState", () => {
	const make = () => {
		const never = <T>() => new Promise<T>(() => {});
		const client = { thumb: async (id: string) => `data:${id}`, edit: async (id: string) => ({ ...photo(Number(id.slice(1))), id: `${id}c`, path: "site/copy.jpg" }) } as unknown as PhotosClient;
		const photos = new PhotosState(() => ({ project: "prj", place: "all" }), { client });
		photos.photos = [photo(1), photo(2), photo(3)];
		const comments = new ObjectComments({ list: async () => ({ threads: [], objectId: "obj_1", projectId: "prj" }), start: never, reply: never, resolve: never, remove: never } as unknown as ObjectCommentsClient);
		const lb = new LightboxState({ photos, project: () => "prj", client, comments, files: { object: async () => ({ id: "obj_1", path: "x", kind: "file" }), versions: async () => ({ path: "x", file: "x", versions: [] }) as never } });
		return { lb, photos };
	};
	test("opens, steps round, zooms", async () => {
		const { lb } = make();
		lb.open("p3");
		expect(lb.counter).toBe("3 of 3");
		lb.next();
		expect(lb.id).toBe("p1");
		lb.prev();
		expect(lb.id).toBe("p3");
		lb.zoomIn();
		lb.zoomIn();
		expect(lb.zoom).toBe(2);
		lb.zoomReset();
		expect(lb.zoom).toBe(1);
		lb.close();
		expect(lb.photo).toBeNull();
	});
	test("pins are put down only while the Comments tab is open", async () => {
		const { lb } = make();
		lb.open("p1");
		await new Promise((r) => setTimeout(r, 0));
		lb.pinAt(100, 75, 400, 300);
		expect(lb.comments.pending).toBeNull();
		lb.setTab("comments");
		lb.pinAt(100, 75, 400, 300);
		expect(lb.comments.pending?.anchor).toEqual({ kind: "region", x: 0.25, y: 0.25, w: 0, h: 0 });
		expect(lb.comments.pending?.label).toBe("Pin 1");
	});
	test("crop: presets, turns, and a copy that opens", async () => {
		const { lb, photos } = make();
		lb.open("p1");
		lb.startCrop();
		expect(lb.edit).toBeNull();
		lb.setAspect("1:1");
		expect(lb.crop.w * 400).toBeCloseTo(lb.crop.h * 300);
		lb.turn();
		expect(lb.frame).toEqual({ width: 300, height: 400 });
		expect(lb.edit?.rotate).toBe(90);
		await lb.save("replace");
		expect(lb.confirmReplace).toBe(true);
		lb.confirmReplace = false;
		await lb.save("copy");
		expect(lb.cropping).toBe(false);
		expect(lb.id).toBe("p1c");
		expect(photos.photos.map((p) => p.id)).toEqual(["p1c", "p1", "p2", "p3"]);
	});
});
