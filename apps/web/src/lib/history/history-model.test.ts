// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { parseUnified } from "@yard/shared/ui/diff/hunks.ts";
import { hunkTexts, revertDone, revertWords } from "./history-model.ts";

const DIFF = [
	"diff --git a/src/a.ts b/src/a.ts",
	"index 111..222 100644",
	"--- a/src/a.ts",
	"+++ b/src/a.ts",
	"@@ -1,3 +1,3 @@",
	" one",
	"-two",
	"+TWO",
	" three",
	"@@ -10,2 +10,3 @@ function f",
	" ten",
	"+ten and a half",
	" eleven",
	"\\ No newline at end of file",
	"",
].join("\n");

describe("a file's hunks for revert", () => {
	test("each hunk as the diff shows it, without the file's head, in the DiffView's order", () => {
		const hunks = hunkTexts(DIFF);
		expect(hunks).toEqual(["@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n", "@@ -10,2 +10,3 @@ function f\n ten\n+ten and a half\n eleven\n\\ No newline at end of file\n"]);
		expect(parseUnified(DIFF).map((h) => h.header)).toEqual(hunks.map((h) => h.split("\n")[0]));
	});
	test("a diff with no hunk (a binary file) has none", () => {
		expect(hunkTexts("diff --git a/x.png b/x.png\nBinary files differ\n")).toEqual([]);
	});
});

describe("what a revert says", () => {
	test("asks with the file or the change named", () => {
		expect(revertWords({ sha: "abc1234def", mode: "hunk", path: "src/a.ts", index: 1 }).title).toBe("Revert this change in src/a.ts?");
		expect(revertWords({ sha: "abc1234def", mode: "file", path: "src/a.ts" }).confirm).toBe("Revert file");
		expect(revertWords({ sha: "abc1234def", mode: "restore" }).danger).toBe(true);
	});
	test("once done, says what changed and what was left", () => {
		expect(revertDone({ sha: "abc1234def", mode: "file", path: "src/a.ts" }, { sha: "f00", skipped: 1 })).toBe("Reverted src/a.ts from abc1234 (1 part changed since were left)");
		expect(revertDone({ sha: "abc1234def", mode: "revert" }, { sha: null })).toBe("Nothing changed: the project already reads that way.");
	});
});
