import { describe, expect, test } from "bun:test";
import { boardOutline, outlineRows } from "./board-outline.ts";
import { Block } from "./model.ts";

let n = 0;
const block = (input: Record<string, unknown>): Block => Block.parse({ x: 0, y: (n += 10), w: 200, ...input });

const shape = (rows: ReturnType<typeof boardOutline>[number]["rows"]): unknown[] => rows.map((r) => (r.children.length ? [r.id, shape(r.children)] : r.id));

describe("board outline", () => {
	test("sections in a fixed order, groups with their blocks nested, screens under their prototype, excerpts under their repository", () => {
		const blocks = [
			block({ id: "link1", type: "link", title: "Thread", url: "https://example.com" }),
			block({ id: "note1", type: "note", title: "Loose" }),
			block({ id: "g1", type: "context", title: "UI rules" }),
			block({ id: "inner", type: "context", title: "Inner", parent: "g1" }),
			block({ id: "note2", type: "note", title: "Tokens", parent: "g1" }),
			block({ id: "note3", type: "note", title: "Deep", parent: "inner" }),
			block({ id: "repo1", type: "repo", repoId: "r", slug: "atlas", title: "northport/atlas" }),
			block({ id: "code1", type: "code", repoBlockId: "repo1", repoId: "r", path: "src/a.ts" }),
			block({ id: "spec1", type: "spec", title: "Bulk select" }),
			block({ id: "proto1", type: "prototype", title: "Library", screens: [{ id: "s1", name: "Grid", page: "prototypes/x/round-1/grid.html", image: "prototypes/x/round-1/shots/grid.png" }] }),
			block({ id: "stat1", type: "stat", title: "Signups" }),
			block({ id: "flow1", type: "flow", monitorId: "flw_abc123", title: "Checkout" }),
			block({ id: "img1", type: "image", title: "Sketch", file: "uploads/a.png" }),
		];
		const outline = boardOutline(blocks);
		expect(outline.map((s) => [s.id, s.blocks])).toEqual([
			["specs", 1],
			["prototypes", 1],
			["repos", 2],
			["groups", 4],
			["notes", 2],
			["links", 1],
			["stats", 1],
			["monitors", 1],
		]);
		const of = (id: string) => shape(outline.find((s) => s.id === id)!.rows);
		expect(of("groups")).toEqual([["g1", [["inner", ["note3"]], "note2"]]]);
		expect(of("prototypes")).toEqual([["proto1", ["proto1:s1"]]]);
		expect(of("repos")).toEqual([["repo1", ["code1"]]]);
		expect(of("notes")).toEqual(["note1", "img1"]);
		// Depth follows the nesting; a folded group keeps its blocks out of the drawn rows.
		expect(outlineRows(outline).find((r) => r.id === "note3")!.depth).toBe(2);
		expect(outlineRows(outline, new Set(["g1"])).map((r) => r.id)).not.toContain("note2");
	});

	test("archived blocks, what is in an archived group, project and setup cards and turned-off mirrors are left out", () => {
		const outline = boardOutline([
			block({ id: "gone", type: "note", title: "Old", archived: { at: "2026-01-01T00:00:00Z" } }),
			block({ id: "g", type: "context", title: "Old group", archived: { at: "2026-01-01T00:00:00Z" } }),
			block({ id: "kept", type: "note", title: "Was inside", parent: "g" }),
			block({ id: "setup", type: "setup", kind: "repo" }),
			block({ id: "m", type: "mirror", source: { doc: "ws:w", block: "x" }, hidden: true }),
		]);
		// The archived group is not listed; the block that was in it is, on its own.
		expect(outline.map((s) => [s.id, shape(s.rows)])).toEqual([["notes", ["kept"]]]);
	});

	test("an excerpt whose repository block is in a group is listed on its own, and a group loop does not hang", () => {
		const outline = boardOutline([
			block({ id: "g", type: "context", title: "Group" }),
			block({ id: "repo", type: "repo", repoId: "r", slug: "atlas", title: "atlas", parent: "g" }),
			block({ id: "code", type: "code", repoBlockId: "repo", repoId: "r", path: "a.ts" }),
			block({ id: "a", type: "context", title: "A", parent: "b" }),
			block({ id: "b", type: "context", title: "B", parent: "a" }),
		]);
		expect(shape(outline.find((s) => s.id === "repos")!.rows)).toEqual(["code"]);
		const ids = outlineRows(outline).map((r) => r.id);
		expect(ids.filter((id) => id === "a")).toHaveLength(1);
		expect(ids.filter((id) => id === "b")).toHaveLength(1);
	});
});

describe("files by kind", () => {
	test("uploads first, then each kind, Research for what is filed under it; specs and monitors only when there are some", () => {
		const { filesByKind } = require("./board-outline.ts") as typeof import("./board-outline.ts");
		const groups = filesByKind(
			[
				block({ id: "up", type: "image", title: "new.png", file: "uploads/new.png", filed: false, createdAt: "2026-10-13T10:00:00Z" }),
				block({ id: "old", type: "file", title: "old.pdf", file: "uploads/old.pdf", filed: false, createdAt: "2026-10-01T10:00:00Z" }),
				block({ id: "img", type: "image", title: "hero.png", file: "uploads/hero.png" }),
				block({ id: "res", type: "note", title: "Editors", folder: "Research/editors" }),
				block({ id: "n", type: "note", title: "Plain" }),
				block({ id: "spec", type: "spec", title: "Spec" }),
				block({ id: "gone", type: "note", title: "Gone", archived: { at: "2026-01-01T00:00:00Z" } }),
			],
			"2026-10-05T00:00:00Z",
		);
		expect(groups.map((g) => [g.id, g.count])).toEqual([
			["uploads", 2],
			["images", 1],
			["files", 0],
			["notes", 1],
			["links", 0],
			["code", 0],
			["research", 1],
			["prototypes", 0],
			["repos", 0],
			["projects", 0],
			["specs", 1],
		]);
		expect(groups[0]!.blocks.map((b) => b.id)).toEqual(["up", "old"]);
		expect(groups[0]!.fresh).toBe(1);
	});
});
