// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { boostOf, countKinds, flatten, fuzzyScore, kindOf, parseScope, rank, SECTION_LIMIT, type PaletteCommand } from "./rank.ts";

const command = (section: string, title: string, extra: Partial<PaletteCommand> = {}): PaletteCommand => ({ id: `${section}:${title}`, section, title, run: () => {}, ...extra });

const COMMANDS: PaletteCommand[] = [
	command("Work", "Asset grid keyboard navigation", { suggested: true }),
	command("Work", "Billing export", { suggested: true }),
	command("Work", "Old onboarding", { hint: "closed" }),
	command("Blocks", "Release notes"),
	command("Settings", "Workspace settings · Computer", { keywords: "workspace" }),
	command("Settings", "Computers", { keywords: "organization machines" }),
	command("Actions", "New note", { suggested: true }),
	command("Actions", "Connect repository", { suggested: true, keywords: "github git" }),
];

const titles = (query: string) => flatten(rank(COMMANDS, query)).map((item) => item.title);

describe("fuzzyScore", () => {
	test("each letter in order, anywhere", () => {
		expect(fuzzyScore("Asset grid keyboard navigation", "agk")).not.toBeNull();
		expect(fuzzyScore("Asset grid", "gda")).toBeNull();
		expect(fuzzyScore("anything", "")).toBe(0);
	});

	test("a run of letters beats the same letters scattered", () => {
		expect(fuzzyScore("Billing", "bill")!).toBeGreaterThan(fuzzyScore("Ba Im Lo La", "bill")!);
	});

	test("word starts beat letters inside words", () => {
		expect(fuzzyScore("New note", "nn")!).toBeGreaterThan(fuzzyScore("Announce", "nn")!);
	});
});

describe("rank", () => {
	test("nothing typed: the recent projects, then the quick actions", () => {
		expect(rank(COMMANDS, " ").map((section) => section.section)).toEqual(["Work", "Actions"]);
		expect(titles("")).toEqual(["Asset grid keyboard navigation", "Billing export", "New note", "Connect repository"]);
	});

	test("part of a project's title finds it first", () => {
		expect(titles("billing")[0]).toBe("Billing export");
		expect(titles("asset grid")[0]).toBe("Asset grid keyboard navigation");
	});

	test("closed projects and blocks are found too", () => {
		expect(titles("onboard")).toEqual(["Old onboarding"]);
		expect(titles("release")).toEqual(["Release notes"]);
	});

	test("a match in the title counts before one in the section or keywords", () => {
		const found = titles("computer");
		expect(found.slice(0, 2).sort()).toEqual(["Computers", "Workspace settings · Computer"]);
		expect(titles("github")).toEqual(["Connect repository"]);
	});

	test("the sections follow their best match", () => {
		expect(rank(COMMANDS, "note").map((section) => section.section)[0]).toBe("Actions");
	});

	test("each section is cut short while searching", () => {
		const many = Array.from({ length: 20 }, (_, i) => command("Blocks", `Note ${i}`));
		expect(rank(many, "note")[0]!.items.length).toBe(SECTION_LIMIT);
	});
});

describe("scopes and boosts (plan 7)", () => {
	const NOW = Date.parse("2026-12-06T12:00:00Z");

	test("a / prefix narrows to a chip by any start of its name", () => {
		expect(parseScope("/f hero")).toEqual({ scope: "file", rest: "hero" });
		expect(parseScope("/people sam")).toEqual({ scope: "person", rest: "sam" });
		expect(parseScope("/pro")).toEqual({ scope: "project", rest: "" });
		expect(parseScope("/zzz x")).toEqual({ scope: null, rest: "/zzz x" });
		expect(parseScope("hero")).toEqual({ scope: null, rest: "hero" });
	});

	test("a row's kind is its own, else its section's", () => {
		expect(kindOf(command("Projects", "Billing"))).toBe("project");
		expect(kindOf(command("Settings", "Computers"))).toBe("action");
		expect(kindOf(command("Everywhere", "Spec", { kind: "file" }))).toBe("file");
	});

	test("of two equal matches the recent one and the open project's go first", () => {
		const old = command("Docs", "Plan A", { at: "2026-01-01T00:00:00Z" });
		const fresh = command("Docs", "Plan B", { at: "2026-12-06T11:00:00Z" });
		expect(flatten(rank([old, fresh], "plan", { now: NOW })).map((c) => c.title)).toEqual(["Plan B", "Plan A"]);
		const here = command("Docs", "Plan C", { project: "p1" });
		expect(flatten(rank([old, here], "plan", { now: NOW, openProject: "p1" }))[0]!.title).toBe("Plan C");
		expect(boostOf(old, { now: NOW })).toBeLessThan(0.01);
	});

	test("the chips count what matches", () => {
		const counts = countKinds([command("Projects", "Billing"), command("Docs", "Billing notes"), command("Actions", "New note")], "bill");
		expect(counts).toMatchObject({ all: 2, project: 1, doc: 1, action: 0 });
	});
});
