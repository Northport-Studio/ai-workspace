import { expect, test } from "bun:test";
import catFile from "./__fixtures__/cat-file-batch.txt" with { type: "text" };
import catFileStdin from "./__fixtures__/cat-file-batch.stdin.txt" with { type: "text" };
import rawNumstat from "./__fixtures__/diff-raw-numstat.txt" with { type: "text" };
import grepOut from "./__fixtures__/grep-w-n.txt" with { type: "text" };
import { parseCatFileBatch, parseGrep, parseRawNumstat } from "./git.ts";

test("git diff --raw --numstat -z -M: statuses, renames, binaries and counts", () => {
	const files = parseRawNumstat(rawNumstat);
	expect(files.map((f) => [f.status, f.path, f.oldPath, f.additions, f.deletions, f.binary])).toEqual([
		["M", "bin.dat", null, 0, 0, true],
		["R", "new-name.txt", "old-name.txt", 0, 0, false],
		["M", "src/a.ts", null, 1, 1, false],
		["D", "src/b.ts", null, 0, 1, false],
		["A", "src/with space.ts", null, 1, 0, false],
	]);
	const renamed = files.find((f) => f.status === "R")!;
	expect(renamed.similarity).toBe(100);
	expect(renamed.oldBlob).toBe(renamed.newBlob);
	expect(files.find((f) => f.status === "D")!.newBlob).toBeNull();
});

test("git cat-file --batch: contents by sha, multibyte text and missing objects", () => {
	const shas = catFileStdin.split("\n").filter(Boolean);
	const blobs = parseCatFileBatch(catFile, [...shas, "0000000000000000000000000000000000000001"]);
	expect(blobs.get("2046f73ba7bfe5271a79021acef8e7a4e490046f")).toBe("export const a = 1;\n// héllo\n");
	expect(blobs.get("04ec35a6dc0776b83fdb3d9d238007c7dea360c8")).toBe("x\ny\nz\n");
	expect(blobs.get("fa49b077972391ad58037050f2a75f74e3671e92")).toBe("new file\n");
	expect(blobs.has("0000000000000000000000000000000000000001")).toBe(false);
});

test("git grep -w -n at a commit: path, line and the whole line", () => {
	const matches = parseGrep(grepOut, "7cfde901ea0f86db45c056cbb7dd654c8473ff99");
	expect(matches).toHaveLength(4);
	expect(matches[3]).toEqual({ path: "src/with space.ts", line: 2, text: "export const a = protectedProcedure.query(() => 1);" });
});
