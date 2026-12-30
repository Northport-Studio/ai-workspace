// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { PROTO_SCHEMA, type PrototypeManifestV2 } from "@yard/shared/objects";
import type { ObjectSummaryDto, PrototypesClient } from "./client.ts";
import { legacyDir } from "./client.ts";
import { axisTicks, clipAt, PlayerState, PrototypeOpen, roundOf, span } from "./player.svelte.ts";
import { bundleRow, canvasRow, clock, PrototypesListState, shownRows } from "./prototypes-list.svelte.ts";

const manifest: PrototypeManifestV2 = {
	schema: PROTO_SCHEMA,
	title: "Onboarding",
	sources: { files: [], urls: [], blocks: [] },
	rounds: [
		{ round: 1, tracks: [{ id: "screen", kind: "screen", clips: [{ id: "a", kind: "image", src: "r1/a.png", startMs: 0, durationMs: 5000 }] }] },
		{
			round: 2,
			tracks: [
				{
					id: "screen",
					kind: "screen",
					clips: [
						{ id: "welcome", kind: "html", src: "r2/welcome.html", image: "r2/welcome.png", name: "Welcome", startMs: 0, durationMs: 4000 },
						{ id: "pick", kind: "image", src: "r2/pick.png", name: "Pick", startMs: 4000, durationMs: 6000 },
					],
				},
				{ id: "voice", kind: "voice", clips: [{ id: "vo", kind: "audio", src: "r2/vo.mp3", startMs: 1000, durationMs: 3000, transcript: "Hello" }] },
			],
		},
	],
};

const object = (over: Partial<ObjectSummaryDto> = {}): ObjectSummaryDto =>
	({ id: "obj1", projectId: "p1", kind: "proto", refId: ".yard/prototypes/onboarding.yproto", bundleKind: "proto", path: ".yard/prototypes/onboarding.yproto", name: "onboarding.yproto", title: "Onboarding", madeBy: "SHED-41", updatedAt: "2026-12-01T10:00:00.000Z", broken: false, deleted: false, ...over }) as ObjectSummaryDto;

function fakeClient(over: Partial<PrototypesClient> = {}): PrototypesClient {
	return {
		bundles: async () => [object()],
		file: async (_id, path) => ({ path, content: path === "prototype.json" ? JSON.stringify(manifest) : "aGk=", encoding: path === "prototype.json" ? "utf8" : "base64", size: 2, truncated: false, mtimeMs: 0, schema: null }),
		library: async () => [{ id: "blk1", title: "Pricing", archived: false, round: 2, image: "prototypes/pricing/round-2/shots/a.png", sheetId: null }],
		workspaceFileUrl: (project, path) => `https://api.test/v1/workspaces/${project}/file?path=${encodeURIComponent(path)}`,
		workspaceText: async () => JSON.stringify({ ...manifest, schema: PROTO_SCHEMA }),
		...over,
	};
}

describe("timeline helpers", () => {
	test("clipAt finds the clip under the playhead, none in a gap", () => {
		const track = manifest.rounds[1]!.tracks[1]!;
		expect(clipAt(track, 500)).toBeNull();
		expect(clipAt(track, 1000)?.id).toBe("vo");
		expect(clipAt(track, 4000)).toBeNull();
	});
	test("roundOf picks the newest or the named round", () => {
		expect(roundOf(manifest, null).round).toBe(2);
		expect(roundOf(manifest, 1).round).toBe(1);
		expect(roundOf(manifest, 9).round).toBe(2);
	});
	test("span and ticks", () => {
		expect(span({ startMs: 4000, durationMs: 6000 }, 10_000)).toEqual({ x: 40, w: 60 });
		expect(span({ startMs: 0, durationMs: 1 }, 0)).toEqual({ x: 0, w: 0 });
		expect(axisTicks(10_000)).toEqual([0, 2000, 4000, 6000, 8000, 10_000]);
		expect(clock(65_000)).toBe("1:05");
		expect(clock(3_725_000)).toBe("1:02:05");
	});
	test("legacyDir reads the folder from the picture's path", () => {
		expect(legacyDir("prototypes/bulk-select/round-2/shots/library.png")).toBe("prototypes/bulk-select");
		expect(legacyDir(null)).toBeNull();
		expect(legacyDir("uploads/x.png")).toBeNull();
	});
});

describe("PlayerState", () => {
	test("opens on the newest round, seeks, steps and stops at the end", () => {
		const loaded: string[] = [];
		const player = new PlayerState(() => ({ load: async (clip) => (loaded.push(clip.id), { url: "x", html: null, phone: null, error: null }) }));
		player.open(manifest);
		expect(player.round?.round).toBe(2);
		expect(player.duration).toBe(10_000);
		expect(player.screen?.id).toBe("welcome");
		expect(loaded).toContain("welcome");
		expect(loaded).toContain("pick");
		player.seek(1500);
		expect(player.playingClips.map((p) => p.clip.id)).toEqual(["vo"]);
		player.next();
		expect(player.t).toBe(4000);
		expect(player.screen?.id).toBe("pick");
		player.prev();
		expect(player.t).toBe(0);
		player.advance(20_000);
		expect(player.t).toBe(10_000);
		expect(player.playing).toBe(false);
		expect(player.screen?.id).toBe("pick");
	});
	test("an old ?screen= link starts on that screen; a round switch goes back to the start", () => {
		const player = new PlayerState(() => null);
		player.open(manifest, "pick");
		expect(player.t).toBe(4000);
		expect(player.selected).toBe("pick");
		player.setRound(1);
		expect(player.t).toBe(0);
		expect(player.screens.map((c) => c.id)).toEqual(["a"]);
	});
});

describe("PrototypeOpen", () => {
	test("finds a bundle by its name", async () => {
		const open = new PrototypeOpen(fakeClient());
		await open.load("p1", "onboarding");
		expect(open.opened?.source).toBe("bundle");
		expect(open.title).toBe("Onboarding");
		expect(open.stage?.label).toBe("In review");
	});
	test("finds a prototype still on the canvas by its block id and reads its folder", async () => {
		const read: string[] = [];
		const open = new PrototypeOpen(fakeClient({ workspaceText: async (_p, path) => (read.push(path), JSON.stringify(manifest)) }));
		await open.load("p1", "blk1");
		expect(open.opened?.source).toBe("canvas");
		expect(read).toEqual(["prototypes/pricing/prototype.json"]);
	});
	test("says when there is no such prototype", async () => {
		const open = new PrototypeOpen(fakeClient());
		await open.load("p1", "nope");
		expect(open.missing).toBe(true);
		expect(open.error).toBeNull();
	});
});

describe("the list", () => {
	test("bundles and canvas prototypes in one list, a moved block once", async () => {
		const list = new PrototypesListState(() => "p1", fakeClient({ library: async () => [
			{ id: "blk1", title: "Pricing", archived: false, round: 2, image: "prototypes/pricing/round-2/shots/a.png", sheetId: null },
			{ id: ".yard/prototypes/onboarding.yproto", title: "dup", archived: false, round: 1, image: null, sheetId: null },
		] }));
		await list.load();
		expect(list.rows.map((r) => [r.source, r.key])).toEqual([["bundle", "onboarding"], ["canvas", "blk1"]]);
		expect(list.rows[0]!.meta).toBe("Round 2 · 2 screens · 0:10");
		expect(list.rows[0]!.image).toBe("data:image/png;base64,aGk=");
		expect(list.rows[1]!.image).toContain("prototypes%2Fpricing");
		list.source = "canvas";
		expect(list.shown.map((r) => r.key)).toEqual(["blk1"]);
	});
	test("archived rows only when asked; search by title or item", () => {
		const rows = [bundleRow(object({ deleted: true }), null), canvasRow({ id: "b", title: "Pricing", archived: false, round: 0, image: null, sheetId: null }, null)];
		expect(shownRows(rows, { source: "all", query: "", archived: false }).map((r) => r.key)).toEqual(["b"]);
		expect(shownRows(rows, { source: "all", query: "shed-41", archived: true }).map((r) => r.key)).toEqual(["onboarding"]);
		expect(rows[1]!.meta).toBe("Being made · on the canvas");
	});
});
