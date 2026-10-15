import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { addBlock, readBlocks } from "./ops.ts";
import { resolveSpecFiles, SPEC_BLOCK_CAP } from "./spec-files.ts";

const board = () => {
	const doc = new Y.Doc();
	const hosting = addBlock(doc, { type: "note", title: "Multi runner hosting", file: "canvas/spec-multi-runner-hosting.md", x: 0, y: 0 });
	const proxy = addBlock(doc, { type: "note", title: "Hosting proxy resilience", x: 0, y: 0 });
	return { doc, hosting, proxy, blocks: () => readBlocks(doc) };
};

describe("resolveSpecFiles", () => {
	test("links a note named by its canvas/ path, file name, id or quoted title", () => {
		const { hosting, proxy, blocks } = board();
		expect(resolveSpecFiles(blocks(), "Read canvas/spec-multi-runner-hosting.md.", [], []).blocks).toEqual([hosting.id]);
		expect(resolveSpecFiles(blocks(), "See spec-multi-runner-hosting.md", [], []).blocks).toEqual([hosting.id]);
		expect(resolveSpecFiles(blocks(), `See ${proxy.id}`, [], []).blocks).toEqual([proxy.id]);
		expect(resolveSpecFiles(blocks(), 'See "Hosting proxy resilience" too', [hosting.id], []).blocks).toEqual([hosting.id, proxy.id]);
	});

	test("names what it cannot find and keeps the card's own entries", () => {
		const { hosting, blocks } = board();
		const found = resolveSpecFiles(blocks(), "Use spec-unknown.md", [hosting.id], ["uploads/a.png"]);
		expect(found).toEqual({ blocks: [hosting.id], files: ["uploads/a.png"], unresolved: ["spec-unknown.md"] });
	});

	test("puts blocks past the cap in unresolved", () => {
		const { doc, blocks } = board();
		const ids = Array.from({ length: SPEC_BLOCK_CAP + 2 }, () => addBlock(doc, { type: "note", title: "n", x: 0, y: 0 }).id);
		const found = resolveSpecFiles(blocks(), "", ids, []);
		expect(found.blocks).toHaveLength(SPEC_BLOCK_CAP);
		expect(found.unresolved).toHaveLength(2);
	});
});
