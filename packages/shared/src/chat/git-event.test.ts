import { describe, expect, test } from "bun:test";
import { gitEventText } from "./git-event.ts";

describe("gitEventText", () => {
	test("a push names the criteria still open, and says nothing of them when none is", () => {
		const push = { kind: "pushed" as const, repo: "atlas", branch: "ctr/menu", commits: 2, by: "Alex", onGitHub: false };
		expect(gitEventText({ ...push, openCriteria: "3 of 8 criteria still open" })).toBe("Alex pushed 2 commits to ctr/menu (atlas). 3 of 8 criteria still open");
		expect(gitEventText({ ...push, by: null, openCriteria: "1 of 1 criterion still open" })).toBe("2 commits pushed to ctr/menu (atlas). 1 of 1 criterion still open");
		expect(gitEventText(push)).toBe("Alex pushed 2 commits to ctr/menu (atlas)");
	});
});
