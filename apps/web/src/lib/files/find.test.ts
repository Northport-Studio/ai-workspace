// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { findFiles, fuzzy, groupMatches, ranges } from "./find.ts";

const paths = ["src/app/main.ts", "src/lib/files/FilePicker.svelte", "docs/plan.md", "src/lib/files/file-picker.svelte.ts", "README.md"];

describe("findFiles", () => {
	test("a name's letters in order; a run and a start of word count more", () => {
		const hits = findFiles(paths, "fpick");
		expect(hits.map((h) => h.name)).toEqual(["file-picker.svelte.ts", "FilePicker.svelte"]);
		expect(hits[0]!.matches).toEqual([[0, 1], [5, 9]]);
		expect(hits[1]!.matches).toEqual([[0, 1], [4, 8]]);
	});
	test("a plain part of the name wins over scattered letters", () => {
		expect(findFiles(paths, "plan")[0]!.path).toBe("docs/plan.md");
	});
	test("a slash matches the whole path; the name's letters are still marked", () => {
		const [hit] = findFiles(paths, "app/main");
		expect(hit!.path).toBe("src/app/main.ts");
		expect(hit!.matches).toEqual([[0, 4]]);
	});
	test("nothing typed lists them as they are, up to the limit", () => {
		expect(findFiles(paths, "", 2).map((h) => h.path)).toEqual(paths.slice(0, 2));
		expect(findFiles(paths, "zzz")).toEqual([]);
	});
	test("fuzzy and ranges", () => {
		expect(fuzzy("ab", "xyz")).toBeNull();
		expect(ranges([1, 2, 3, 7, 9, 10])).toEqual([[1, 4], [7, 8], [9, 11]]);
	});
});

describe("groupMatches", () => {
	test("by file, each line with where the words fall", () => {
		const groups = groupMatches(
			[
				{ path: "src/a.ts", line: 3, text: "const Todo = todo;" },
				{ path: "docs/b.md", line: 1, text: "No todos" },
				{ path: "src/a.ts", line: 9, text: "// TODO" },
			],
			"todo",
		);
		expect(groups.map((g) => [g.path, g.lines.length])).toEqual([["src/a.ts", 2], ["docs/b.md", 1]]);
		expect(groups[0]!.lines[0]!.matches).toEqual([[6, 10], [13, 17]]);
		expect(groupMatches([{ path: "a", line: 1, text: "Todo todo" }], "todo", true)[0]!.lines[0]!.matches).toEqual([[5, 9]]);
	});
});
