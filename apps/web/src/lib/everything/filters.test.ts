// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { datePasses, kindPasses, sharedOf } from "./filters.ts";

describe("selection across kinds", () => {
	test("only what every selected thing supports is offered", () => {
		expect(sharedOf([["jira.close", "jira.assign"], ["jira.assign"], ["jira.assign", "x.y"]])).toEqual(["jira.assign"]);
		expect(sharedOf([["a"], []])).toEqual([]);
		expect(sharedOf([])).toEqual([]);
	});
});

describe("Everything's filters", () => {
	test("Files takes every kind that is a file; a mod's chip takes its kind", () => {
		expect(kindPasses({ kind: "upload" }, "files")).toBe(true);
		expect(kindPasses({ kind: "repo" }, "files")).toBe(true);
		expect(kindPasses({ kind: "doc" }, "files")).toBe(false);
		expect(kindPasses({ kind: "entity", entityKind: "jira.issue" }, "mod:jira.issue")).toBe(true);
		expect(kindPasses({ kind: "entity", entityKind: "linear.issue" }, "mod:jira.issue")).toBe(false);
		expect(kindPasses({ kind: "task" }, "all")).toBe(true);
	});

	test("dates count back from now", () => {
		const now = Date.parse("2026-12-06T12:00:00Z");
		expect(datePasses("2026-12-06T01:00:00Z", "today", now)).toBe(true);
		expect(datePasses("2026-12-01T01:00:00Z", "today", now)).toBe(false);
		expect(datePasses("2026-12-01T01:00:00Z", "week", now)).toBe(true);
		expect(datePasses(undefined, "month", now)).toBe(false);
		expect(datePasses(undefined, "any", now)).toBe(true);
	});
});
