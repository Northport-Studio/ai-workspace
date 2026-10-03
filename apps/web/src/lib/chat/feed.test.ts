// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { activitySummary, mergeLiveText } from "./feed.ts";

describe("mergeLiveText", () => {
	test("skips the pieces the fresh copy already has and appends the rest", () => {
		// The socket delivered "is ", "a ", "reply" while the request was out; the server had answered after "a ".
		expect(mergeLiveText("Here is a ", ["is ", "a ", "reply"])).toBe("Here is a reply");
		// Everything that arrived was already in the copy.
		expect(mergeLiveText("Here is a reply", ["a ", "reply"])).toBe("Here is a reply");
		// Nothing of it was.
		expect(mergeLiveText("Here ", ["is ", "a "])).toBe("Here is a ");
		expect(mergeLiveText("", [])).toBe("");
	});

	test("prefers the longest overlap when a piece repeats", () => {
		expect(mergeLiveText("ha ha ", ["ha ", "ha ", "ho"])).toBe("ha ha ho");
	});
});

describe("activitySummary", () => {
	test("counts steps by kind in one line", () => {
		const steps = (kinds: string) => kinds.split("").map((k) => ({ kind: ({ r: "read", e: "edit", x: "run", s: "search", o: "other" } as const)[k as "r"]! }));
		expect(activitySummary(steps("rrreex"))).toBe("Read 3 files, edited 2, ran 1 command");
		expect(activitySummary(steps("e"))).toBe("Edited 1 file");
		expect(activitySummary(steps("xxs"))).toBe("Ran 2 commands, searched 1 time");
		expect(activitySummary(steps("o"))).toBe("1 step");
		expect(activitySummary([])).toBe("No steps");
	});
});
