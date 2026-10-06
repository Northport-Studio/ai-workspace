// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { flatten, fuzzyScore, rank, SECTION_LIMIT, type PaletteCommand } from "./rank.ts";

const command = (section: string, title: string, extra: Partial<PaletteCommand> = {}): PaletteCommand => ({ id: `${section}:${title}`, section, title, run: () => {}, ...extra });

const COMMANDS: PaletteCommand[] = [
	command("Projects", "Asset grid keyboard navigation", { suggested: true }),
	command("Projects", "Billing export", { suggested: true }),
	command("Projects", "Old onboarding", { hint: "closed" }),
	command("Blocks", "Release notes"),
	command("Settings", "Workspace settings · Runner", { keywords: "workspace" }),
	command("Settings", "Runners", { keywords: "organization machines" }),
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
		expect(rank(COMMANDS, " ").map((section) => section.section)).toEqual(["Projects", "Actions"]);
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
		const found = titles("runner");
		expect(found.slice(0, 2).sort()).toEqual(["Runners", "Workspace settings · Runner"]);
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
