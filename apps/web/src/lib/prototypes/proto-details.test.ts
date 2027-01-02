// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { bundleSize, insideText } from "./proto-details.ts";
import { ProtoDetails } from "./proto-details.svelte.ts";

describe("Inside", () => {
	test("a folder by its count, a loose file by its name", () => {
		expect(insideText([{ src: "round-1/welcome.html" }, { src: "round-1/record.html" }, { src: "round-1/done.html" }, { src: "title-card.png" }])).toBe("round-1/ 3 · title-card.png");
		expect(insideText([])).toBe("Nothing yet");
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
