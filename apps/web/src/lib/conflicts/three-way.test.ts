// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { parseConflicts } from "#lib/code/conflict-markers.ts";
import { ManualMerge, type ConflictFile } from "#lib/code/manual-merge.svelte.ts";
import { ConflictReview } from "./review.svelte.ts";
import { conflictsOf, fromParts, fromReview, nextOpen, pickOfChoice, progress, stepCard, takenLines } from "./three-way.ts";

const MARKED = ["top\n", "<<<<<<< HEAD\n", "red\n", "||||||| base\n", "grey\n", "=======\n", "green\n", ">>>>>>> main\n", "mid\n", "<<<<<<< HEAD\n", "one\n", "=======\n", "two\n", ">>>>>>> main\n", "end\n"].join("");

describe("three-way hunks", () => {
	test("conflict markers become ours / base / theirs, base null without diff3", () => {
		const hunks = fromParts(parseConflicts(MARKED));
		const clashes = conflictsOf(hunks);
		expect(clashes).toHaveLength(2);
		expect(clashes[0]).toEqual({ kind: "conflict", index: 0, base: ["grey"], ours: ["red"], theirs: ["green"] });
		expect(clashes[1]?.base).toBeNull();
		expect(hunks[0]).toEqual({ kind: "same", lines: ["top"] });
	});

	test("review hunks drop line endings and name a merged stretch's side", () => {
		const hunks = fromReview(
			[
				{ kind: "merged", side: "theirs", lines: ["a\n"] },
				{ kind: "conflict", index: 0, base: ["b\n"], ours: ["c\n"], theirs: ["d\n"] },
			],
			(side) => `side:${side}`,
		);
		expect(hunks[0]).toEqual({ kind: "merged", from: "side:theirs", lines: ["a"] });
		expect(hunks[1]).toEqual({ kind: "conflict", index: 0, base: ["b"], ours: ["c"], theirs: ["d"] });
	});

	test("picks from choices, and what each takes", () => {
		expect(pickOfChoice(undefined)).toBeNull();
		expect(pickOfChoice("both-theirs-first")).toBe("both");
		expect(pickOfChoice({ text: "x" })).toBe("custom");
		const clash = { kind: "conflict" as const, index: 0, base: null, ours: ["o"], theirs: ["t"] };
		expect(takenLines(clash, "both")).toEqual(["o", "t"]);
		expect(takenLines(clash, "custom", "x\ny\n")).toEqual(["x", "y"]);
		expect(takenLines(clash, null)).toBeNull();
	});

	test("progress, cards and the next open clash", () => {
		expect(progress([])).toEqual({ decided: 0, total: 0, done: false });
		expect(progress(["ours", null])).toEqual({ decided: 1, total: 2, done: false });
		expect(progress(["ours", "custom"]).done).toBe(true);
		expect(stepCard(0, 3, -1)).toBe(0);
		expect(stepCard(2, 3, 1)).toBe(2);
		expect(stepCard(1, 3, 1)).toBe(2);
		expect(nextOpen(["ours", null, null], 1)).toBe(2);
		expect(nextOpen([null, "ours", "theirs"], 2)).toBe(0);
		expect(nextOpen(["ours", "theirs"], 1)).toBe(1);
	});
});

describe("take and resolve state", () => {
	const blank: ConflictFile = { loading: false, error: null, binary: false, missing: false, saved: MARKED, picks: {}, editing: null, whole: null, saving: false };

	test("a merge: take per clash, take all, edit, until the file is ready", () => {
		const merge = new ManualMerge({ workspaceId: "ws", container: "c", repo: "r", toast: () => {}, onfinished: () => {} });
		merge.files.set("a.ts", { ...blank });
		expect(merge.left("a.ts")).toBe(2);
		merge.choose("a.ts", 0, "theirs");
		expect(merge.left("a.ts")).toBe(1);
		expect(pickOfChoice(merge.file("a.ts")?.picks[0])).toBe("theirs");
		merge.editConflict("a.ts", 1);
		merge.setConflictText("a.ts", 1, "three\n");
		expect(pickOfChoice(merge.file("a.ts")?.picks[1])).toBe("custom");
		expect(merge.left("a.ts")).toBe(0);
		expect(merge.ready).toBe(true);
		merge.chooseAll("a.ts", "both");
		expect([0, 1].map((i) => pickOfChoice(merge.file("a.ts")?.picks[i]))).toEqual(["both", "both"]);
	});

	test("a saved file's conflict: Mark resolved waits for every clash", () => {
		const review = new ConflictReview("ws", "cf");
		review.detail = { id: "cf", kind: "text", path: "a.txt", text: { base: "a\nb\n", ours: "a\nours\n", theirs: "a\ntheirs\n" } } as unknown as NonNullable<ConflictReview["detail"]>;
		review.choices = [null];
		expect(review.conflictCount).toBe(1);
		expect(review.decided).toBe(false);
		review.choose(0, "theirs");
		expect(review.decided).toBe(true);
		expect(review.result).toBe("a\ntheirs\n");
		review.chooseAll("both");
		expect(review.result).toBe("a\nours\ntheirs\n");
		expect(pickOfChoice(review.choices[0])).toBe("both");
	});
});
