import { describe, expect, test } from "bun:test";
import { lineDiff, merge3, resolveHunks, splitLines } from "./index.ts";

const base = "# Plan\n\nOne\nTwo\nThree\nFour\n";

describe("three-way merge", () => {
	test("changes to different lines merge silently; identical changes count once", () => {
		const ours = "# Plan\n\nOne, first\nTwo\nThree\nFour\n";
		const theirs = "# Plan\n\nOne\nTwo\nThree\nFour, last\n";
		expect(merge3(base, ours, theirs)).toMatchObject({ clean: true, conflicts: 0, text: "# Plan\n\nOne, first\nTwo\nThree\nFour, last\n" });
		expect(merge3(base, ours, ours)).toMatchObject({ clean: true, text: ours });
		const both = merge3(base, `${ours}Five\n`, `${ours}Five\n`);
		expect(both.clean).toBe(true);
		// Only one side changed: that side wins, whichever it is.
		expect(merge3(base, base, theirs).text).toBe(theirs);
		expect(merge3(base, ours, base).text).toBe(ours);
	});

	test("changes to the same lines are a conflict holding all three versions, and nothing is lost", () => {
		const ours = "# Plan\n\nOne\nTwo (ours)\nThree\nFour\n";
		const theirs = "# Plan\n\nOne\nTwo (theirs)\nThree\nFour\nFive\n";
		const result = merge3(base, ours, theirs);
		expect(result.clean).toBe(false);
		expect(result.conflicts).toBe(1);
		expect(result.hunks.find((h) => h.kind === "conflict")).toEqual({ kind: "conflict", base: ["Two\n"], ours: ["Two (ours)\n"], theirs: ["Two (theirs)\n"] });
		// The addition at the end did not touch the conflict: it is merged in whatever is picked.
		expect(resolveHunks(result.hunks, () => "theirs")).toBe(theirs);
		expect(resolveHunks(result.hunks, () => "ours")).toBe("# Plan\n\nOne\nTwo (ours)\nThree\nFour\nFive\n");
		expect(resolveHunks(result.hunks, () => "both")).toBe("# Plan\n\nOne\nTwo (ours)\nTwo (theirs)\nThree\nFour\nFive\n");
		expect(resolveHunks(result.hunks, () => ({ text: "Two (merged)\n" }))).toBe("# Plan\n\nOne\nTwo (merged)\nThree\nFour\nFive\n");
	});

	test("a file without a final newline and an empty base still merge", () => {
		expect(merge3("a\nb", "a\nb\nc", "z\nb").text).toBe("z\nb\nc");
		expect(merge3("", "ours\n", "theirs\n").clean).toBe(false);
		expect(splitLines("a\nb").join("")).toBe("a\nb");
	});

	test("a side's lines against the base: removed and added", () => {
		expect(lineDiff(["a\n", "b\n", "c\n"], ["a\n", "B\n", "c\n", "d\n"])).toEqual([
			{ op: "keep", text: "a\n" },
			{ op: "del", text: "b\n" },
			{ op: "add", text: "B\n" },
			{ op: "keep", text: "c\n" },
			{ op: "add", text: "d\n" },
		]);
	});
});
