// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DiffHunk } from "@yard/shared/ui/diff/hunks.ts";
import { reviewLineAt, reviewLines } from "./changes.svelte.ts";

const hunks: DiffHunk[] = [
	{
		header: "@@ -1,3 +1,3 @@",
		lines: [
			{ kind: "ctx", old: 1, new: 1, text: "a" },
			{ kind: "del", old: 2, text: "b" },
			{ kind: "add", new: 2, text: "B" },
			{ kind: "ctx", old: 3, new: 3, text: "c" },
		],
	},
];

describe("W15 diff comments on the item's Changes", () => {
	test("hunks become the rows a comment anchors to, a hunk row first", () => {
		const rows = reviewLines(hunks);
		expect(rows.map((r) => r.type)).toEqual(["hunk", "ctx", "del", "add", "ctx"]);
		expect(rows[2]).toEqual({ type: "del", text: "b", oldNo: 2, newNo: undefined });
	});

	test("a gutter + finds its row by side", () => {
		expect(reviewLineAt(hunks, 2, "old")?.text).toBe("b");
		expect(reviewLineAt(hunks, 2, "new")?.text).toBe("B");
		expect(reviewLineAt(hunks, 3, "new")?.type).toBe("ctx");
		expect(reviewLineAt(hunks, 9, "new")).toBeNull();
	});
});
