// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ProtoClip } from "@yard/shared/objects";
import { bundleSize, filterClips, insideText, kindCounts, kindItems, protoSubtitle, roundSummary, screensFolder, stageBadges } from "./proto-details.ts";
import { ProtoDetails } from "./proto-details.svelte.ts";

const clip = (id: string, kind: ProtoClip["kind"], src: string, startMs = 0): ProtoClip => ({ id, kind, src, startMs, durationMs: 1000 }) as ProtoClip;
const screens = [clip("a", "html", "round-1/welcome.html"), clip("b", "html", "round-1/record.html", 1000), clip("c", "html", "round-1/done.html", 2000)];
const card = clip("t", "image", "title-card.png");

describe("the round's kinds", () => {
	test("counts, Segmented items and the filter", () => {
		const counts = kindCounts([...screens, card]);
		expect(counts.all).toBe(4);
		expect(counts.html).toBe(3);
		expect(kindItems(counts).map((i) => i.label)).toContain("HTML 3");
		expect(filterClips([...screens, card], "image")).toEqual([card]);
		expect(filterClips([...screens, card], "all")).toHaveLength(4);
	});

	test("the summary reads as a sentence", () => {
		expect(roundSummary(kindCounts([...screens, card]))).toBe("3 HTML screens and an image");
		expect(roundSummary(kindCounts([]))).toBe("Nothing in this round yet");
	});
});

describe("Inside and the filmstrip's folder", () => {
	test("a folder by its count, a loose file by its name", () => {
		expect(insideText([...screens, card])).toBe("round-1/ 3 · title-card.png");
		expect(insideText([])).toBe("Nothing yet");
	});

	test("one folder for all the screens, or none", () => {
		expect(screensFolder(screens)).toBe("round-1/");
		expect(screensFolder([...screens, card])).toBeNull();
	});
});

describe("stage badges", () => {
	test("the step of the screen, after the recordings playing", () => {
		const rec = clip("v", "video", "rec.mp4");
		expect(stageBadges(screens[1]!, screens, [{ clip: rec }])).toEqual(["rec.mp4", "Step 2 of 3 · record.html"]);
		expect(stageBadges(screens[0]!, [screens[0]!], [])).toEqual(["welcome.html"]);
		expect(stageBadges(null, screens, [])).toEqual([]);
	});
});

describe("bundle size", () => {
	test("files only, .meta left out, biggest kind first, newest time", () => {
		const s = bundleSize([
			{ path: "round-1", dir: true, size: 0, schema: null },
			{ path: "round-1/a.html", dir: false, size: 2048, schema: null, mtimeMs: 10 },
			{ path: "title.png", dir: false, size: 4096, schema: null, mtimeMs: 30 },
			{ path: ".meta/comments.json", dir: false, size: 99999, schema: null, mtimeMs: 50 },
			{ path: "notes.txt", dir: false, size: 10, schema: null },
		]);
		expect(s.files).toBe(3);
		expect(s.bytes).toBe(6154);
		expect(s.breakdown.startsWith("images")).toBe(true);
		expect(s.editedMs).toBe(30);
	});

	test("the subtitle", () => {
		expect(protoSubtitle(1, 2, 9, null)).toBe("Prototype · round 1 of 2 · 9 files");
		expect(protoSubtitle(1, 1, 1, "Ingrid")).toBe("Prototype · round 1 · 1 file · by Ingrid");
		expect(protoSubtitle(null, 0, null, null)).toBe("Prototype");
	});
});

describe("ProtoDetails", () => {
	test("reads the tree and the copies once per bundle; a failure leaves its part out", async () => {
		let trees = 0;
		const details = new ProtoDetails({
			tree: async () => (trees++, { files: [{ path: "a.html", dir: false, size: 100, schema: null }] }),
			copies: async () => {
				throw new Error("offline");
			},
		});
		await details.load("prj_1", "obj_1", "protos/a.proto");
		await details.load("prj_1", "obj_1", "protos/a.proto");
		expect(trees).toBe(1);
		expect(details.size?.bytes).toBe(100);
		expect(details.copies).toEqual([]);
		await details.load(null, null, null);
		expect(details.size).toBeNull();
	});
});
