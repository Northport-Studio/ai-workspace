// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { splitForQueue } from "./queue-split.ts";

type Container = components["schemas"]["Container"];
const count = (done: number, total: number) => ({ done, total, skipped: 0 });
const made = (title: string, criteria: Record<string, unknown>) => ({ title, slug: title, status: "done", criteria: { done: 0, total: 0, skipped: [], open: [], acceptedAt: null, ...criteria } }) as unknown as Container;
const ranked = { priorities: { must: count(0, 2), should: count(0, 1), nice: count(0, 0) }, areas: [], tags: [] };
const split = (...list: Container[]) => splitForQueue(list, "/o/w/a");

describe("who can go to the merge queue", () => {
	test("a project with open must-haves is held, named with its count and a link; the others stay in order", () => {
		const { ready, held } = split(made("a", { done: 1, total: 1 }), made("b", { total: 3, breakdown: ranked }), made("c", {}));
		expect(ready.map((item) => item.title)).toEqual(["a", "c"]);
		expect(held).toEqual([{ title: "b", count: "2 must-haves open", href: "/o/w/a/c/b?tab=plan&criteria=must-open" }]);
	});

	test("a spec without priorities counts every open criterion", () => {
		expect(split(made("a", { done: 1, total: 3 })).held[0]!.count).toBe("2 criteria open");
	});

	test("open shoulds alone hold nothing", () => {
		const breakdown = { ...ranked, priorities: { ...ranked.priorities, must: count(2, 2) } };
		expect(split(made("a", { done: 2, total: 3, breakdown })).held).toEqual([]);
	});

	test("accepted as it is: ready", () => {
		expect(split(made("a", { total: 3, breakdown: ranked, acceptedAt: "2026-11-03T00:00:00Z" })).held).toEqual([]);
	});

	test("must-haves blocked by the base branch do not count, as in the API; other open ones still do", () => {
		const blocked = { text: "x", reason: null, priority: "must", blocked: { count: 1, branch: "main" } };
		const byReason = { text: "y", reason: "blocked by base branch", priority: "must" };
		expect(split(made("a", { total: 3, breakdown: ranked, open: [blocked, byReason] })).held).toEqual([]);
		expect(split(made("a", { total: 3, breakdown: ranked, open: [blocked, { text: "z", reason: null, priority: "must" }] })).held[0]!.count).toBe("1 must-have open");
		// A should blocked by the base branch takes nothing off the must-haves.
		expect(split(made("a", { total: 3, breakdown: ranked, open: [{ ...blocked, priority: "should" }] })).held[0]!.count).toBe("2 must-haves open");
	});
});
