import { describe, expect, test } from "bun:test";
import { openUnblocked } from "./merge-queue.ts";

/** What the merge queue reads of a project's criteria. */
const row = (patch: Partial<Parameters<typeof openUnblocked>[0]> = {}): Parameters<typeof openUnblocked>[0] => ({
	criteriaAcceptedAt: null,
	criteriaDone: 11,
	criteriaTotal: 18,
	criteriaSkipped: [],
	criteriaOpen: [],
	criteriaBreakdown: null,
	...patch,
});
const count = (done: number, total: number, skipped = 0) => ({ done, total, skipped });
const breakdown = (must: ReturnType<typeof count>) => ({ marked: true, priorities: { must, should: count(4, 7), nice: count(0, 2) }, areas: [], tags: [] });

describe("what holds a project out of the merge queue", () => {
	test("without priorities, every open criterion", () => {
		expect(openUnblocked(row())).toBe(7);
	});

	test("in a ranked spec, only the open must-haves; one blocked by the base branch does not count", () => {
		expect(openUnblocked(row({ criteriaBreakdown: breakdown(count(7, 9)) }))).toBe(2);
		const blocked = { text: "All tests pass", reason: "blocked by base branch", blocked: null, priority: "must" as const };
		const should = { text: "Undo", reason: "blocked by base branch", blocked: null, priority: "should" as const };
		expect(openUnblocked(row({ criteriaBreakdown: breakdown(count(7, 9)), criteriaOpen: [blocked, should] }))).toBe(1);
		expect(openUnblocked(row({ criteriaBreakdown: breakdown(count(9, 9)) }))).toBe(0);
	});

	test("accepted as is: nothing holds", () => {
		expect(openUnblocked(row({ criteriaAcceptedAt: new Date(), criteriaBreakdown: breakdown(count(7, 9)) }))).toBe(0);
	});
});
