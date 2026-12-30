// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { rawFiles, ViewRawState, type RawReader } from "./view-raw.svelte.ts";

const reader: RawReader = {
	tree: async () => ({
		files: [
			{ path: "notes.md", dir: false, size: 10, schema: null },
			{ path: "assets", dir: true, size: 0, schema: null },
			{ path: "item.json", dir: false, size: 40, schema: "item" },
			{ path: "logo.png", dir: false, size: 900, schema: null },
		],
	}),
	file: async (_id, path) => (path === "logo.png" ? { content: "iVBO", encoding: "base64", truncated: false } : { content: `body of ${path}`, encoding: "utf8", truncated: false }),
};

describe("view raw", () => {
	test("the identity file first, then by path; folders left out", () => {
		expect(rawFiles([{ path: "b", dir: false, size: 1, schema: null }, { path: "a", dir: true, size: 0, schema: null }, { path: "c", dir: false, size: 1, schema: "x" }]).map((f) => f.path)).toEqual(["c", "b"]);
	});

	test("Raw opens on the identity file and switches files", async () => {
		const state = new ViewRawState(reader);
		state.setObject("obj_1");
		await state.toggle();
		expect(state.raw).toBe(true);
		expect(state.path).toBe("item.json");
		expect(state.text).toBe("body of item.json");
		await state.open("logo.png");
		expect(state.text).toBe("");
		expect(state.note).toContain("binary");
		await state.toggle();
		expect(state.raw).toBe(false);
	});

	test("no object, no Raw; another object closes it", async () => {
		const state = new ViewRawState(reader);
		await state.toggle(true);
		expect(state.raw).toBe(false);
		const off = state.setObject("obj_1");
		await state.toggle(true);
		state.setObject("obj_2");
		expect(state.raw).toBe(false);
		expect(state.files).toEqual([]);
		off();
		expect(state.objectId).toBe("obj_2");
	});
});
