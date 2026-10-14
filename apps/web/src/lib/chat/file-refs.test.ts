// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { chatRelativePath, FileIndex, parseFileRef } from "./file-refs.ts";

describe("parseFileRef", () => {
	test("reads a path, without `./` and with the line it points at", () => {
		expect(parseFileRef("test.md")).toEqual({ path: "test.md" });
		expect(parseFileRef("./src/a.ts")).toEqual({ path: "src/a.ts" });
		expect(parseFileRef("src/a.ts:12")).toEqual({ path: "src/a.ts", line: 12 });
		expect(parseFileRef("src/a.ts:12:5")).toEqual({ path: "src/a.ts", line: 12 });
		expect(parseFileRef("src/a.ts:12-20")).toEqual({ path: "src/a.ts", line: 12 });
		expect(parseFileRef("src/a.ts#L10")).toEqual({ path: "src/a.ts", line: 10 });
		expect(parseFileRef("src/a.ts#L10-L20")).toEqual({ path: "src/a.ts", line: 10 });
		expect(parseFileRef("/home/ws/task/a.ts")).toEqual({ path: "/home/ws/task/a.ts" });
		expect(parseFileRef("~/task/a.ts")).toEqual({ path: "~/task/a.ts" });
		// The sentence's own full stop or comma.
		expect(parseFileRef("README.md.")).toEqual({ path: "README.md" });
		expect(parseFileRef("src/routes/[org]/+page.svelte")).toEqual({ path: "src/routes/[org]/+page.svelte" });
	});

	test("is null for what cannot be a file", () => {
		for (const text of ["", "  ", "npm test", "https://example.com/a.md", "mailto:a@b.c", "//cdn/x.js", "#L10", "src/", "../secret", "a/../b", "*.md", "a|b", "FOO=1", "~", "`x`", "x".repeat(500)]) expect(parseFileRef(text)).toBeNull();
	});
});

describe("FileIndex", () => {
	const container = new FileIndex(
		[
			{ id: "", files: ["spec.md", "test.md", "notes/plan.md", "Makefile"] },
			{ id: "atlas", files: ["README.md", "src/grid/AssetGrid.tsx", "src/index.ts", "yard-changes.md"] },
			{ id: "docs", files: ["README.md", "src/index.ts"] },
		],
		"bulk-select",
	);

	test("a file of the container, by its path, with `./`, with a line", () => {
		expect(container.resolve("test.md")).toEqual({ root: "", path: "test.md" });
		expect(container.resolve("./notes/plan.md")).toEqual({ root: "", path: "notes/plan.md" });
		expect(container.resolve("spec.md:7")).toEqual({ root: "", path: "spec.md", line: 7 });
		expect(container.resolve("spec.md#L7")).toEqual({ root: "", path: "spec.md", line: 7 });
		expect(container.resolve("Makefile")).toEqual({ root: "", path: "Makefile" });
	});

	test("a file of a worktree, as `<repo>/path`", () => {
		expect(container.resolve("atlas/src/grid/AssetGrid.tsx:40")).toEqual({ root: "atlas", path: "src/grid/AssetGrid.tsx", line: 40 });
		expect(container.resolve("docs/README.md")).toEqual({ root: "docs", path: "README.md" });
	});

	test("absolute and home paths count from the container's directory", () => {
		expect(container.resolve("/home/ws-1/bulk-select/test.md")).toEqual({ root: "", path: "test.md" });
		expect(container.resolve("/data/workspaces/ws_1/bulk-select/atlas/src/index.ts:3")).toEqual({ root: "atlas", path: "src/index.ts", line: 3 });
		expect(container.resolve("~/bulk-select/notes/plan.md")).toEqual({ root: "", path: "notes/plan.md" });
		// Another container's file with the same name is not this one's.
		expect(container.resolve("/home/ws-1/other-task/test.md")).toBeNull();
		expect(container.resolve("/etc/passwd")).toBeNull();
	});

	test("a name without its directory is linked when exactly one file ends with it", () => {
		expect(container.resolve("AssetGrid.tsx")).toEqual({ root: "atlas", path: "src/grid/AssetGrid.tsx" });
		expect(container.resolve("grid/AssetGrid.tsx")).toEqual({ root: "atlas", path: "src/grid/AssetGrid.tsx" });
		expect(container.resolve("yard-changes.md")).toEqual({ root: "atlas", path: "yard-changes.md" });
		// Two worktrees have one: which is meant is not known.
		expect(container.resolve("README.md")).toBeNull();
		expect(container.resolve("src/index.ts")).toBeNull();
		// Only a whole name matches, and a bare word needs to be a file of the container itself.
		expect(container.resolve("Grid.tsx")).toBeNull();
		expect(container.resolve("index")).toBeNull();
	});

	test("words that merely look like files, commands and URLs are not linked", () => {
		for (const text of ["missing.md", "node.js", "npm test", "https://example.com/test.md", "src/", "notes", "../test.md"]) expect(container.resolve(text)).toBeNull();
		expect(new FileIndex([]).resolve("test.md")).toBeNull();
	});

	test("the workspace home: its own files, also by absolute path", () => {
		const home = new FileIndex([{ id: "", files: ["canvas/blk_1.md", "notes.md"] }]);
		expect(home.resolve("notes.md")).toEqual({ root: "", path: "notes.md" });
		expect(home.resolve("~/notes.md")).toEqual({ root: "", path: "notes.md" });
		expect(home.resolve("/home/ws-1/canvas/blk_1.md:2")).toEqual({ root: "", path: "canvas/blk_1.md", line: 2 });
		expect(home.resolve("/home/ws-1/missing.md")).toBeNull();
	});
});

describe("chatRelativePath", () => {
	test("an absolute path in the box is read from the workspace home", () => {
		expect(chatRelativePath("/home/yws-k62f1mt0/workspace/prototypes/ast-diff/round-3/shots/go.png", null)).toBe("prototypes/ast-diff/round-3/shots/go.png");
		expect(chatRelativePath("~/workspace/uploads/a.png", null)).toBe("uploads/a.png");
	});
	test("in a project, only a path in its own directory", () => {
		expect(chatRelativePath("/home/yws-1/workspace/fix-x/uploads/a.png", "fix-x")).toBe("uploads/a.png");
		expect(chatRelativePath("/home/yws-1/workspace/other/uploads/a.png", "fix-x")).toBeNull();
	});
	test("relative paths stay, anything else is refused", () => {
		expect(chatRelativePath("./uploads/a.png", null)).toBe("uploads/a.png");
		expect(chatRelativePath("/etc/passwd", null)).toBeNull();
		expect(chatRelativePath("/home/yws-1/workspace/../x.png", null)).toBeNull();
		expect(chatRelativePath("~/x.png", null)).toBeNull();
	});
});
