// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ProjectTemplate } from "@yard/shared/contract";
import { blankDraft, blocker, counts, countsLine, deriveKey, keyProblem, laterRepos, nextFreeKey, repoMatches, suggestedKey, toInput, withTemplate, type Draft } from "./new-project.ts";

const template = (over: Partial<ProjectTemplate> = {}): ProjectTemplate => ({
	id: "t1",
	orgId: null,
	builtIn: true,
	slug: "game",
	name: "Game",
	description: "",
	parts: ["items", "docs", "automations"],
	repos: [{ kind: "new", name: "gull" }, { kind: "worktree", name: "ferry" }],
	automations: [],
	items: [],
	createdAt: "2026-01-01T00:00:00Z",
	...over,
});

describe("deriveKey", () => {
	test("first letters of the words, or the start of one word", () => {
		expect(deriveKey("Gull")).toBe("GULL");
		expect(deriveKey("Northport website")).toBe("NW");
		expect(deriveKey("shedApp")).toBe("SA");
		expect(deriveKey("2024 plans for the shed")).toBe("PFTS");
		expect(deriveKey("")).toBe("PRJ");
		expect(deriveKey("Å")).toBe("AX");
	});
	test("next free key adds the lowest number", () => {
		expect(nextFreeKey("GULL", new Set())).toBe("GULL");
		expect(nextFreeKey("GULL", new Set(["GULL", "GULL2"]))).toBe("GULL3");
		expect(nextFreeKey("ABCDEF", new Set(["ABCDEF"]))).toBe("ABCDE2");
	});
	test("a typed key is checked before it is sent", () => {
		expect(keyProblem("", new Set())).toBeNull();
		expect(keyProblem("G", new Set())).toContain("2 to 6");
		expect(keyProblem("GULL", new Set(["GULL"]))).toBe("GULL is taken; GULL2 is free");
		expect(suggestedKey("The key GULL is taken; GULL2 is free.")).toBe("GULL2");
		expect(suggestedKey("That key or name was just taken; try again.")).toBeNull();
	});
});

describe("the draft", () => {
	const draft: Draft = {
		...blankDraft("m1", ["a1"]),
		name: " Gull ",
		key: "GULL",
		repos: [
			{ repoId: "r1", name: "ferry", fullName: "o/ferry", defaultBranch: "main", attached: true, branch: "gull/dock" },
			{ repoId: "r2", name: "shed", fullName: "o/shed", defaultBranch: "main", attached: false, branch: "" },
			{ repoId: "r3", name: "site", fullName: "o/site", defaultBranch: "main", attached: true, branch: " " },
		],
		grants: { machines: ["m1", "m2"], agentAccounts: ["a1"], secrets: ["s1", "s2"] },
	};

	test("becomes the request: the first repo is main, the home machine is not granted twice", () => {
		expect(toInput(draft)).toEqual({
			name: "Gull",
			key: "GULL",
			runnerId: "m1",
			parts: ["items", "docs", "files", "channel"],
			repos: [{ repoId: "r1", branch: "gull/dock", main: true }, { repoId: "r3" }],
			grants: { machines: ["m2"], agentAccounts: ["a1"], secrets: ["s1", "s2"] },
		});
	});

	test("counts what it makes", () => {
		expect(counts(draft)).toEqual({ parts: 4, repos: 2, grants: 5 });
		expect(countsLine({ parts: 1, repos: 0, grants: 2 })).toBe("1 part · 0 repos · 2 grants");
	});

	test("says why it cannot be created yet", () => {
		expect(blocker({ ...draft, name: "" }, null)).toBe("Name the project");
		expect(blocker({ ...draft, runnerId: null }, null)).toContain("machine");
		expect(blocker(draft, "GULL is taken")).toBe("GULL is taken");
		expect(blocker({ ...draft, parts: [] }, null)).toContain("part");
		expect(blocker(draft, null)).toBeNull();
	});

	test("a template sets the parts; blank puts the blank ones back", () => {
		const t = template();
		expect(withTemplate(draft, t)).toMatchObject({ templateId: "t1", parts: ["items", "docs", "automations"] });
		expect(withTemplate(draft, null).parts).toEqual(["items", "docs", "files", "channel"]);
		expect(laterRepos(t)).toEqual([{ kind: "new", name: "gull" }]);
		expect(laterRepos(null)).toEqual([]);
	});
});

describe("repoMatches", () => {
	const repo = { name: "ferry-api", fullName: "north/ferry-api" };
	test("an empty search matches every repo", () => expect(repoMatches(repo, "  ")).toBe(true));
	test("matches the name or owner/name, any case", () => {
		expect(repoMatches(repo, "FERRY")).toBe(true);
		expect(repoMatches(repo, "north/")).toBe(true);
		expect(repoMatches(repo, "shed")).toBe(false);
	});
});
