// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { countChanges, parseDiff, splitDiff, startsClosed } from "./diff.ts";
import { ancestors, eventTouches, treeRows } from "./roots.ts";

const FILES = ["README.md", "apps/web/src/users/UserTable.tsx", "apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "package.json"];

describe("treeRows", () => {
	test("folders first, single-child chains share a row, closed folders hide their children", () => {
		const open = new Set(["apps/web/src"]);
		const { rows, dirs } = treeRows(FILES, (dir) => open.has(dir));
		expect(rows.map((row) => `${"  ".repeat(row.depth)}${row.name}${row.dir ? "/" : ""}`)).toEqual(["apps/web/src/", "  assets/", "  users/", "package.json", "README.md"]);
		expect(rows[0]!.path).toBe("apps/web/src");
		expect(dirs.has("apps/web")).toBe(true);
	});

	test("a kept folder gets its own row", () => {
		const { rows } = treeRows(FILES, () => false, "", (dir) => dir === "apps/web");
		expect(rows.filter((row) => row.dir).map((row) => row.path)).toEqual(["apps/web"]);
	});

	test("a filter keeps matching files and opens everything above them", () => {
		const { rows } = treeRows(FILES, () => false, "bulk");
		expect(rows.map((row) => row.path)).toEqual(["apps/web/src/users", "apps/web/src/users/BulkActionBar.tsx"]);
	});

	test("ancestors", () => {
		expect(ancestors("a/b/c.ts")).toEqual(["a", "a/b"]);
		expect(ancestors("c.ts")).toEqual([]);
	});
});

describe("eventTouches", () => {
	test("matches events to the root they are about", () => {
		expect(eventTouches({ scope: "repo", repo: "atlas" }, { container: null, repo: "atlas" })).toBe(true);
		expect(eventTouches({ scope: "repo", repo: "atlas" }, { container: null, repo: "other" })).toBe(false);
		expect(eventTouches({ scope: "repo", repo: "atlas" }, { container: "bulk", repo: null })).toBe(false);
		expect(eventTouches({ scope: "worktree", container: "bulk", repo: "atlas" }, { container: "bulk", repo: null })).toBe(true);
		expect(eventTouches({ scope: "worktree", container: "bulk", repo: "atlas" }, { container: "other", paths: [] })).toBe(false);
		expect(eventTouches({ scope: "workspace" }, { container: null, paths: ["canvas/a.md"] })).toBe(true);
		expect(eventTouches({ scope: "workspace" }, { container: "bulk", paths: [] })).toBe(false);
	});
});

describe("parseDiff", () => {
	test("numbers both sides and drops the file header", () => {
		const diff = ["diff --git a/a.ts b/a.ts", "index 111..222 100644", "--- a/a.ts", "+++ b/a.ts", "@@ -3,4 +3,5 @@ export function a() {", " keep", "-old", "+new", "+more", " tail", "\\ No newline at end of file", ""].join("\n");
		expect(parseDiff(diff)).toEqual([
			{ type: "hunk", text: "@@ -3,4 +3,5 @@ export function a() {" },
			{ type: "ctx", text: "keep", oldNo: 3, newNo: 3 },
			{ type: "del", text: "old", oldNo: 4 },
			{ type: "add", text: "new", newNo: 4 },
			{ type: "add", text: "more", newNo: 5 },
			{ type: "ctx", text: "tail", oldNo: 5, newNo: 6 },
		]);
	});

	test("an added file, and lines that look like headers inside a hunk", () => {
		const diff = ["diff --git a/n.md b/n.md", "new file mode 100644", "--- /dev/null", "+++ b/n.md", "@@ -0,0 +1,2 @@", "+++ title", "+-- item"].join("\n");
		expect(parseDiff(diff)).toEqual([
			{ type: "hunk", text: "@@ -0,0 +1,2 @@" },
			{ type: "add", text: "++ title", newNo: 1 },
			{ type: "add", text: "-- item", newNo: 2 },
		]);
	});
});

describe("splitDiff", () => {
	// `git diff --no-renames HEAD` followed by `git diff --no-index /dev/null <new file>`, as the runner sends a whole tree.
	const whole = require("node:fs").readFileSync(new URL("./__fixtures__/whole-tree.diff", import.meta.url), "utf8") as string;

	test("one diff per file, paths with spaces included; each one parses to its numstat", () => {
		const files = splitDiff(whole);
		expect([...files.keys()]).toEqual(["README.md", "logo.png", "old.txt", "src dir/new file.ts"]);
		expect(countChanges(parseDiff(files.get("README.md")!))).toEqual({ additions: 2, deletions: 1 });
		expect(countChanges(parseDiff(files.get("old.txt")!))).toEqual({ additions: 0, deletions: 1 });
		expect(countChanges(parseDiff(files.get("src dir/new file.ts")!))).toEqual({ additions: 1, deletions: 0 });
		expect(parseDiff(files.get("logo.png")!)).toEqual([{ type: "hunk", text: "Binary file" }]);
	});

	test("a diff cut short counts fewer lines than its numstat, and a header it cannot read is left out", () => {
		const cut = whole.split("\n").slice(0, 8).join("\n");
		expect(countChanges(parseDiff(splitDiff(cut).get("README.md")!))).toEqual({ additions: 1, deletions: 1 });
		expect([...splitDiff('diff --git "a/tab\\there" "b/tab\\there"\n@@ -0,0 +1 @@\n+x').keys()]).toEqual([]);
	});
});

describe("startsClosed", () => {
	test("lockfiles and large diffs start closed", () => {
		expect(startsClosed({ path: "bun.lock", additions: 3, deletions: 1 })).toBe(true);
		expect(startsClosed({ path: "apps/web/package-lock.json", additions: 1, deletions: 0 })).toBe(true);
		expect(startsClosed({ path: "dist/app.min.js", additions: 1, deletions: 0 })).toBe(true);
		expect(startsClosed({ path: "src/huge.ts", additions: 700, deletions: 200 })).toBe(true);
		expect(startsClosed({ path: "src/lock.ts", additions: 40, deletions: 2 })).toBe(false);
	});
});
