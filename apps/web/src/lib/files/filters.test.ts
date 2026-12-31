// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { datePasses, focusOfRef, kindPasses, modKindWord, parseFileFilter, type RowKind, sharedOf } from "./filters.ts";

describe("a mod's kind, with no code for it in the app", () => {
	test("⌘K names it and a result's link lands on its row under its own chip", () => {
		expect(modKindWord("jira.issue")).toBe("Issue");
		expect(modKindWord("acme.time-entry")).toBe("Time entry");
		expect(modKindWord("task")).toBeNull();
		const rows: { key: string; kind: RowKind; title: string; entityKind?: string }[] = [
			{ key: "task:tsk_1", kind: "task", title: "Ship it" },
			{ key: "jira.issue:PRJ-12", kind: "entity", entityKind: "jira.issue", title: "Login fails on Safari" },
		];
		const focus = focusOfRef(rows, "jira.issue:PRJ-12");
		expect(focus).toEqual({ filter: "mod:jira.issue", query: "Login fails on Safari" });
		expect(kindPasses(rows[1]!, focus!.filter)).toBe(true);
		expect(focusOfRef(rows, "task:tsk_1")).toEqual({ filter: "task", query: "Ship it" });
		expect(focusOfRef(rows, "jira.issue:gone")).toBeNull();
	});
});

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

describe("the Files filter bar (A14)", () => {
	test("reads kind, modified, tag, is:starred and free text", () => {
		expect(parseFileFilter("kind:doc modified:week tag:draft is:starred sync:kept plan notes")).toEqual({ kinds: ["doc"], modified: "week", tags: ["draft"], starred: true, sync: "kept", text: "plan notes" });
	});

	test("an empty bar asks for nothing", () => {
		expect(parseFileFilter("   ")).toEqual({ kinds: [], modified: "any", tags: [], starred: false, sync: null, text: "" });
	});

	test("unknown tokens stay as text, repeats count once, case is ignored in keys and values", () => {
		expect(parseFileFilter("KIND:Folder kind:folder kind:nope size:big Modified:TODAY tag: is:open")).toEqual({ kinds: ["folder"], modified: "today", tags: [], starred: false, sync: null, text: "kind:nope size:big tag: is:open" });
	});
});
