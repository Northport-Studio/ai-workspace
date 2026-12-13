// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { countConflicts, parseConflicts, resolveAll, resolveConflict } from "./conflict-markers.ts";

const FILE = ["head\n", "<<<<<<< HEAD\n", "red\n", "=======\n", "green\n", ">>>>>>> origin/main\n", "middle\n", "<<<<<<< HEAD\n", "one\n", "||||||| base\n", "zero\n", "=======\n", "two\n", ">>>>>>> origin/main\n", "tail\n"].join("");

describe("conflict markers", () => {
	test("reads shared text and both conflict styles", () => {
		const parts = parseConflicts(FILE);
		expect(parts.map((part) => part.kind)).toEqual(["text", "conflict", "text", "conflict", "text"]);
		expect(parts[1]).toMatchObject({ index: 0, ours: "red\n", theirs: "green\n", base: null, oursLabel: "HEAD", theirsLabel: "origin/main" });
		expect(parts[3]).toMatchObject({ index: 1, ours: "one\n", theirs: "two\n", base: "zero\n" });
		expect(countConflicts(FILE)).toBe(2);
	});

	test("settles one conflict and keeps the other exactly as it was", () => {
		const once = resolveConflict(FILE, 0, "theirs");
		expect(once).toBe(FILE.replace("<<<<<<< HEAD\nred\n=======\ngreen\n>>>>>>> origin/main\n", "green\n"));
		expect(countConflicts(once)).toBe(1);
		const twice = resolveConflict(once, 0, "both");
		expect(twice).toBe("head\ngreen\nmiddle\none\ntwo\ntail\n");
		expect(resolveConflict(FILE, 0, { text: "blue\n" })).toContain("head\nblue\nmiddle\n");
		expect(resolveConflict(FILE, 1, "both-theirs-first")).toContain("middle\ntwo\none\ntail\n");
	});

	test("settles a whole file at once, keeping CRLF", () => {
		expect(resolveAll(FILE, "ours")).toBe("head\nred\nmiddle\none\ntail\n");
		const crlf = "a\r\n<<<<<<< HEAD\r\nx\r\n=======\r\ny\r\n>>>>>>> b\r\nz\r\n";
		expect(countConflicts(crlf)).toBe(1);
		expect(resolveAll(crlf, "theirs")).toBe("a\r\ny\r\nz\r\n");
	});

	test("an unclosed marker is plain text", () => {
		const broken = "a\n<<<<<<< HEAD\nx\n=======\ny\n";
		expect(countConflicts(broken)).toBe(0);
		expect(resolveAll(broken, "ours")).toBe(broken);
		// The first opening is not closed before the second one opens: only the second is a conflict.
		expect(countConflicts(`<<<<<<< HEAD\nq\n${FILE}`)).toBe(2);
	});
});
