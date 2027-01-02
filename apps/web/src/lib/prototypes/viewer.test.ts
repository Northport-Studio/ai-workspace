// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { PROTO_SCHEMA, type ProtoClip, type PrototypeManifestV2 } from "@yard/shared/objects";
import type { ObjectSummaryDto, PrototypesClient } from "./client.ts";
import { legacyDir } from "./client.ts";
import { bundleRow, olderRow, PrototypesListState, shownRows } from "./prototypes-list.svelte.ts";
import { StageView } from "./stage-view.svelte.ts";
import { type ClipMedia, itemsOf, PrototypeOpen, roundOf, ViewerState } from "./viewer.svelte.ts";

const shot = (id: string, src: string, startMs: number): ProtoClip => ({ id, kind: "image", src, startMs, durationMs: 4000 });
const manifest: PrototypeManifestV2 = {
	schema: PROTO_SCHEMA,
	title: "Onboarding",
	sources: { files: [], urls: [], blocks: [] },
	rounds: [
		{ round: 1, tracks: [{ id: "screen", kind: "screen", clips: [shot("welcome", "r1/welcome.png", 0), shot("old", "r1/old.png", 4000)] }] },
		{
			round: 2,
			tracks: [
				{ id: "video", kind: "video", clips: [{ id: "walk", kind: "video", src: "r2/walk.mp4", startMs: 0, durationMs: 3000 }] },
				{ id: "screen", kind: "screen", clips: [shot("pick", "r2/pick.png", 4000), shot("welcome", "r2/welcome.png", 0)] },
			],
		},
	],
};

const object = (over: Partial<ObjectSummaryDto> = {}): ObjectSummaryDto =>
	({ id: "obj1", projectId: "p1", kind: "proto", refId: ".yard/prototypes/onboarding.yproto", bundleKind: "proto", path: ".yard/prototypes/onboarding.yproto", name: "onboarding.yproto", title: "Onboarding", madeBy: "SHED-41", updatedAt: "2026-12-01T10:00:00.000Z", broken: false, deleted: false, ...over }) as ObjectSummaryDto;

function fakeClient(over: Partial<PrototypesClient> = {}): PrototypesClient {
	return {
		bundles: async () => [object()],
		file: async (_id, path) => ({ path, content: path === "prototype.json" ? JSON.stringify(manifest) : "aGk=", encoding: path === "prototype.json" ? "utf8" : "base64", size: 2, truncated: false, mtimeMs: 1000, schema: null }),
		library: async () => [{ id: "blk1", title: "Pricing", archived: false, round: 2, image: "prototypes/pricing/round-2/shots/a.png", sheetId: null }],
		openComments: async () => 2,
		follow: () => () => {},
		workspaceFileUrl: (project, path) => `https://api.test/v1/workspaces/${project}/file?path=${encodeURIComponent(path)}`,
		workspaceText: async () => JSON.stringify(manifest),
		...over,
	};
}

const settled = () => new Promise((r) => setTimeout(r, 0));

describe("ViewerState", () => {
	/** Files that come when they are let go, so the stage's waiting can be looked at. */
	function slow() {
		const waiting = new Map<string, (m: ClipMedia) => void>();
		const viewer = new ViewerState(() => ({ load: (clip) => new Promise((r) => waiting.set(clip.src, r)) }), async () => ({ w: 1000, h: 500 }));
		const give = async (src: string) => {
			waiting.get(src)?.({ url: `data:${src}`, html: null, phone: null, error: null });
			await settled();
		};
		return { viewer, give, waiting };
	}

	test("screens in their order, then the recordings; the newest round unless another is named", () => {
		expect(itemsOf(manifest.rounds[1]!).map((c) => c.id)).toEqual(["welcome", "pick", "walk"]);
		expect(roundOf(manifest, null).round).toBe(2);
		expect(roundOf(manifest, 1).round).toBe(1);
	});

	test("an item picked is looked at at once, and the one before stays on the stage until its picture is in", async () => {
		const { viewer, give } = slow();
		viewer.open(manifest);
		await give("r2/welcome.png");
		expect(viewer.shown?.id).toBe("welcome");
		viewer.select("pick");
		expect(viewer.item?.id).toBe("pick");
		expect(viewer.shown?.id).toBe("welcome");
		expect(viewer.waiting).toBe(true);
		await give("r2/pick.png");
		expect(viewer.shown?.id).toBe("pick");
		expect(viewer.waiting).toBe(false);
		viewer.step(1);
		expect(viewer.item?.id).toBe("walk");
		viewer.step(1);
		expect(viewer.item?.id).toBe("walk");
	});

	test("another round keeps the item and where it was looked at, with that round's own picture", async () => {
		const { viewer, give } = slow();
		viewer.view.setFrame(500, 400);
		viewer.open(manifest, { round: 2, item: "welcome" });
		await give("r2/welcome.png");
		viewer.view.zoomTo(2, 100, 100);
		const at = viewer.view.place;
		viewer.setRound(1);
		await give("r1/welcome.png");
		expect(viewer.shown).toMatchObject({ id: "welcome", round: 1, url: "data:r1/welcome.png" });
		expect(viewer.view.place).toEqual(at);
		// An item the round does not have: the one at its place.
		viewer.setRound(2);
		viewer.select("walk");
		viewer.setRound(1);
		expect(viewer.item?.id).toBe("welcome");
	});

	test("a new round coming in does not take the reader off theirs", () => {
		const { viewer } = slow();
		viewer.open(manifest);
		viewer.refresh({ ...manifest, rounds: [...manifest.rounds, { ...manifest.rounds[0]!, round: 3 }] });
		expect(viewer.round?.round).toBe(2);
		expect(viewer.rounds).toEqual([1, 2, 3]);
	});
});

describe("StageView", () => {
	const opened = (pw: number, ph: number) => {
		const v = new StageView();
		v.setFrame(1000, 600);
		v.setPicture(pw, ph);
		return v;
	};

	test("a picture larger than the stage opens whole, a small one at its own size, a very tall one on its width", () => {
		const big = opened(4000, 2000);
		expect(big.place.w).toBeLessThanOrEqual(1000);
		expect(big.place.x).toBeGreaterThanOrEqual(0);
		const small = opened(200, 100);
		expect(small.percent).toBe(100);
		expect(small.place).toMatchObject({ x: 400, y: 250 });
		const tall = opened(1000, 9000);
		expect(tall.place.y).toBeGreaterThan(0);
		expect(tall.place.w).toBeGreaterThan(900);
	});

	test("zooming keeps the point under the pointer; every corner can be brought onto the stage", () => {
		const v = opened(4000, 2000);
		const before = (300 - v.place.x) / v.place.w;
		v.zoomTo(3, 300, 200);
		expect((300 - v.place.x) / v.place.w).toBeCloseTo(before, 5);
		for (const area of [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]) {
			v.reveal(area);
			const [x, y] = [v.place.x + area.x * v.place.w, v.place.y + area.y * v.place.h];
			expect(x >= 0 && x <= 1000 && y >= 0 && y <= 600).toBe(true);
		}
	});

	test("a marked area is the same part of the picture at any zoom, cut at its edges", () => {
		const v = opened(2000, 1000);
		v.zoomTo(1);
		v.panBy(-v.place.x, -v.place.y);
		expect(v.areaOf(500, 250, 200, 100, true)).toEqual({ x: 0.1, y: 0.1, w: 0.15, h: 0.15 });
		v.zoomTo(2, 0, 0);
		expect(v.areaOf(400, 200, 1000, 500, true)).toEqual({ x: 0.1, y: 0.1, w: 0.15, h: 0.15 });
		v.fit();
		expect(v.areaOf(-50, -50, v.place.x + v.place.w / 2, v.place.y + v.place.h / 2, true)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
		expect(v.areaOf(1, 1, 1, 1, false)).toBeNull();
	});
});

describe("PrototypeOpen", () => {
	test("finds a bundle by its name, and one made before bundles by its id, reading its folder", async () => {
		const open = new PrototypeOpen(fakeClient());
		await open.load("p1", "onboarding");
		expect(open.opened?.source).toBe("bundle");
		expect(open.title).toBe("Onboarding");
		const read: string[] = [];
		const older = new PrototypeOpen(fakeClient({ workspaceText: async (_p, path) => (read.push(path), JSON.stringify(manifest)) }));
		await older.load("p1", "blk1");
		expect(older.opened?.source).toBe("folder");
		expect(read).toEqual(["prototypes/pricing/prototype.json"]);
		expect(legacyDir("uploads/x.png")).toBeNull();
	});

	test("says when there is no such prototype; a file cut short says so instead of drawing broken", async () => {
		const open = new PrototypeOpen(fakeClient());
		await open.load("p1", "nope");
		expect(open.missing).toBe(true);
		const client = fakeClient();
		const cut = new PrototypeOpen({ ...client, file: async (id, path) => ({ ...(await client.file(id, path)), truncated: path !== "prototype.json" }) });
		await cut.load("p1", "onboarding");
		expect((await cut.media!.load(manifest.rounds[0]!.tracks[0]!.clips[0]!)).error).toContain("too large");
	});
});

describe("the list", () => {
	test("bundles and older prototypes in one list, a moved one once, with what each holds and where it stands", async () => {
		const list = new PrototypesListState(fakeClient({ library: async () => [
			{ id: "blk1", title: "Pricing", archived: false, round: 2, image: "prototypes/pricing/round-2/shots/a.png", sheetId: null },
			{ id: ".yard/prototypes/onboarding.yproto", title: "dup", archived: false, round: 1, image: null, sheetId: null },
		] }));
		await list.load("p1");
		expect(list.shown.map((r) => r.key)).toEqual(["onboarding", "blk1"]);
		expect(list.shown[0]).toMatchObject({ meta: "2 rounds · 2 screens", state: { label: "2 open comments" }, updatedAt: "1970-01-01T00:00:01.000Z" });
		expect(list.shown[0]!.image).toStartWith("data:image/png");
		// Left and opened again: what it showed last time is there at once.
		const again = new PrototypesListState(fakeClient({ bundles: () => new Promise(() => {}) }));
		void again.load("p1");
		expect(again.loaded).toBe(true);
		expect(again.shown).toHaveLength(2);
	});

	test("the last changed first; archived ones only when asked; the search reads the item too", () => {
		const at = (mtime: string) => ({ manifest, error: null, updatedAt: mtime });
		const a = bundleRow(object(), at("2026-12-01T00:00:00Z"));
		const b = bundleRow(object({ id: "obj2", name: "b.yproto", title: "B", madeBy: null }), at("2026-12-05T00:00:00Z"));
		const gone = olderRow({ id: "x", title: "Gone", archived: true, round: 1, image: null, sheetId: null }, null);
		expect(shownRows([a, b, gone], { query: "", archived: false }).map((r) => r.id)).toEqual(["obj2", "obj1"]);
		expect(shownRows([a, b, gone], { query: "", archived: true })).toHaveLength(3);
		expect(shownRows([a, b, gone], { query: "shed-41", archived: false }).map((r) => r.id)).toEqual(["obj1"]);
	});
});
