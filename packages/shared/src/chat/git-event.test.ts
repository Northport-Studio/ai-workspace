import { describe, expect, test } from "bun:test";
import { gitEventText } from "./git-event.ts";

describe("gitEventText", () => {
	test("a push names the criteria still open, and says nothing of them when none is", () => {
		const push = { kind: "pushed" as const, repo: "atlas", branch: "ctr/menu", commits: 2, by: "Alex", onGitHub: false };
		expect(gitEventText({ ...push, criteriaOpen: 3, criteriaTotal: 8 })).toBe("Alex pushed 2 commits to ctr/menu (atlas) · 3 of 8 criteria open");
		expect(gitEventText({ ...push, by: null, criteriaOpen: 1, criteriaTotal: 1 })).toBe("2 commits pushed to ctr/menu (atlas) · 1 of 1 criteria open");
		expect(gitEventText(push)).toBe("Alex pushed 2 commits to ctr/menu (atlas)");
	});
});
