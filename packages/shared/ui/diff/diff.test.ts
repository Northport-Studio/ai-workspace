import { describe, expect, test } from "bun:test";
import { acceptConflict, allResolved, conflictModel, nextConflict, regionAt, resolvedCount, textLines } from "./conflicts.ts";
import { addWords, diffHunks, diffStat, foldRows, nextChange, parseUnified, splitRows, wordDiff, wordPieces } from "./hunks.ts";

const lines = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `line ${i + from}`);

describe("diffHunks", () => {
	test("no change, no hunks", () => {
		expect(diffHunks("a\nb\n", "a\nb\n")).toEqual([]);
	});

	test("one change with three lines of context and git's header", () => {
		const before = lines(10).join("\n") + "\n";
		const after = before.replace("line 5\n", "line five\n");
		const [hunk, ...rest] = diffHunks(before, after);
		expect(rest).toEqual([]);
		expect(hunk!.header).toBe("@@ -2,7 +2,7 @@");
		expect(hunk!.lines.map((l) => l.kind)).toEqual(["ctx", "ctx", "ctx", "del", "add", "ctx", "ctx", "ctx"]);
		expect(hunk!.lines[3]).toMatchObject({ kind: "del", old: 5, text: "line 5" });
		expect(hunk!.lines[4]).toMatchObject({ kind: "add", new: 5, text: "line five" });
	});

	test("far changes make two hunks, near ones share one", () => {
		const before = lines(30).join("\n");
		const far = before.replace("line 2\n", "x\n").replace("line 28", "y");
		expect(diffHunks(before, far)).toHaveLength(2);
		const near = before.replace("line 2\n", "x\n").replace("line 7\n", "y\n");
		expect(diffHunks(before, near)).toHaveLength(1);
	});

	test("added lines shift the new numbers", () => {
		const [hunk] = diffHunks("a\nb\nc\n", "a\nnew\nb\nc\n");
		expect(hunk!.lines.map((l) => [l.kind, l.old, l.new])).toEqual([
			["ctx", 1, 1],
			["add", undefined, 2],
			["ctx", 2, 3],
			["ctx", 3, 4],
		]);
		expect(diffStat([hunk!])).toEqual({ add: 1, del: 0 });
	});
});

describe("parseUnified", () => {
	test("reads hunks and numbers from git diff text", () => {
		const text = ["diff --git a/x b/x", "index 1..2", "--- a/x", "+++ b/x", "@@ -10,3 +10,3 @@ fn", " keep", "-const a = 1;", "+const a = 2;", "\\ No newline at end of file"].join("\n");
		const [hunk] = parseUnified(text);
		expect(hunk!.header).toBe("@@ -10,3 +10,3 @@ fn");
		expect(hunk!.lines).toHaveLength(3);
		expect(hunk!.lines[1]).toMatchObject({ kind: "del", old: 11, words: [[10, 11]] });
		expect(hunk!.lines[2]).toMatchObject({ kind: "add", new: 11, words: [[10, 11]] });
	});
});

describe("word diff", () => {
	test("marks only the changed word", () => {
		const w = wordDiff("--color-surface: var(--surface);", "--color-surface: var(--panel);");
		expect(w.old.map(([s, e]) => "--color-surface: var(--surface);".slice(s, e))).toEqual(["surface"]);
		expect(w.new.map(([s, e]) => "--color-surface: var(--panel);".slice(s, e))).toEqual(["panel"]);
	});

	test("adjacent tokens join into one range", () => {
		const w = wordDiff("return a;", "return blend(a, b);");
		expect(w.new).toEqual([[7, 13], [14, 18]]);
	});

	test("a line that is mostly new gets no marks", () => {
		const [del, add] = addWords([
			{ kind: "del", text: "abc" },
			{ kind: "add", text: "totally different" },
		]);
		expect(del!.words).toBeUndefined();
		expect(add!.words).toBeUndefined();
	});

	test("pieces cut a line at its ranges", () => {
		expect(wordPieces("var(--panel);", [[6, 11]])).toEqual([
			{ text: "var(--", mark: false },
			{ text: "panel", mark: true },
			{ text: ");", mark: false },
		]);
		expect(wordPieces("")).toEqual([{ text: "", mark: false }]);
	});
});

describe("folds, split rows and navigation", () => {
	const [hunk] = diffHunks(lines(20).join("\n"), lines(20).join("\n").replace("line 2\n", "two\n").replace("line 19", "nineteen"), 20);

	test("long unchanged stretches fold, short ones show", () => {
		const rows = foldRows(hunk!.lines, 3);
		const fold = rows.find((r) => r.type === "fold");
		expect(fold).toMatchObject({ type: "fold", count: 10 });
		expect(foldRows(hunk!.lines, 3, true).every((r) => r.type === "line")).toBe(true);
	});

	test("split rows pair deletions with additions", () => {
		const rows = splitRows([
			{ kind: "ctx", old: 1, new: 1, text: "a" },
			{ kind: "del", old: 2, text: "b" },
			{ kind: "add", new: 2, text: "B" },
			{ kind: "add", new: 3, text: "C" },
		]);
		expect(rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([
			["a", "a"],
			["b", "B"],
			[null, "C"],
		]);
	});

	test("n and p move between change starts and wrap", () => {
		const first = nextChange([hunk!], null, 1)!;
		const second = nextChange([hunk!], first, 1)!;
		expect(second.line).toBeGreaterThan(first.line);
		expect(nextChange([hunk!], second, 1)).toEqual(first);
		expect(nextChange([hunk!], first, -1)).toEqual(second);
	});
});

describe("conflicts", () => {
	const FILE = ["head\n", "<<<<<<< HEAD\n", "ours 1\n", "=======\n", "theirs 1\n", "theirs 2\n", ">>>>>>> main\n", "mid\n", "<<<<<<< HEAD\n", "ours 2\n", "=======\n", "theirs 3\n", ">>>>>>> main\n", "tail\n"].join("");

	test("reads ours, theirs and the ranges", () => {
		const m = conflictModel("a.ts", FILE);
		expect(textLines(m.ours)).toEqual(["head", "ours 1", "mid", "ours 2", "tail"]);
		expect(textLines(m.theirs)).toEqual(["head", "theirs 1", "theirs 2", "mid", "theirs 3", "tail"]);
		expect(m.conflicts).toEqual([
			{ id: "c0", oursRange: [1, 2], theirsRange: [1, 3], resultRange: [1, 7] },
			{ id: "c1", oursRange: [3, 4], theirsRange: [4, 5], resultRange: [8, 13] },
		]);
		expect(m.oursLabel).toBe("HEAD");
		expect(m.theirsLabel).toBe("main");
		expect(regionAt(m.conflicts, "theirs", 2)?.id).toBe("c0");
	});

	test("accept theirs, then ours: ranges shift and all are resolved", () => {
		let m = conflictModel("a.ts", FILE);
		m = acceptConflict(m, "c0", "theirs");
		expect(m.conflicts[0]).toMatchObject({ resultRange: [1, 3], resolved: true });
		expect(m.conflicts[1]!.resultRange).toEqual([4, 9]);
		expect(allResolved(m.conflicts)).toBe(false);
		expect(resolvedCount(m.conflicts)).toBe(1);
		m = acceptConflict(m, "c1", "ours");
		expect(m.result).toBe("head\ntheirs 1\ntheirs 2\nmid\nours 2\ntail\n");
		expect(allResolved(m.conflicts)).toBe(true);
	});

	test("accept both keeps ours first", () => {
		const m = acceptConflict(conflictModel("a.ts", FILE), "c1", "both");
		expect(m.result.endsWith("mid\nours 2\ntheirs 3\ntail\n")).toBe(true);
		expect(m.result.startsWith("head\n<<<<<<< HEAD\n")).toBe(true);
	});

	test("next and previous skip resolved conflicts and wrap", () => {
		const m = acceptConflict(conflictModel("a.ts", FILE), "c0", "ours");
		expect(nextConflict(m.conflicts, null, 1)).toBe("c1");
		expect(nextConflict(m.conflicts, "c1", 1)).toBe("c1");
		expect(nextConflict(m.conflicts, "c1", -1)).toBe("c1");
		const done = acceptConflict(m, "c1", "theirs");
		expect(nextConflict(done.conflicts, null, 1)).toBeNull();
	});
});
