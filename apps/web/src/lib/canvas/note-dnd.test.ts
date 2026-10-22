// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { Block } from "@yard/shared/canvas";

const { referenceTo } = await import("./note-dnd.ts");
const block = (fields: Record<string, unknown>) => ({ id: "blk_aaaaaaaaaaaaaaaaaaaaaaaaaa", x: 0, y: 0, title: "", ...fields }) as unknown as Block;

describe("what a doc writes to point at a canvas block", () => {
	test("every kind of block can be pointed at by its id, through its kind's conversion", () => {
		for (const type of ["note", "prototype", "tree", "stat", "goal", "context", "code"]) expect(referenceTo(block({ type }), "It")).toEqual({ kind: "block", target: "blk_aaaaaaaaaaaaaaaaaaaaaaaaaa", title: "It" });
	});
	test("a picture, a link and a repository are named by what they are", () => {
		expect(referenceTo(block({ type: "image", file: "uploads/a.png" }), "")).toMatchObject({ kind: "image", target: "uploads/a.png" });
		expect(referenceTo(block({ type: "link", url: "https://example.com" }), "")).toMatchObject({ kind: "link", target: "https://example.com" });
		expect(referenceTo(block({ type: "repo", slug: "atlas", title: "atlas" }), "")).toMatchObject({ kind: "repo", target: "atlas" });
	});
	test("what stands for nothing of its own is not pointed at", () => {
		for (const type of ["chatlog", "setup", "mirror"]) expect(referenceTo(block({ type }), "")).toBeNull();
	});
});
