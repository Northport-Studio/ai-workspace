// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CycleDto, TaskDto } from "@yard/shared/contract";
import { addDays, currentCycle, doneIn, weekIndex, weeksOf } from "./plan.svelte.ts";

const cycle = (over: Partial<CycleDto>): CycleDto => ({ id: "cyc_1", workspaceId: "ws_1", kind: "cycle", name: "C", startsOn: "2026-11-02", endsOn: "2026-11-27", milestones: [], briefDocId: null, goals: [], done: 0, all: 0, archivedAt: null, createdAt: "", ...over });

describe("plan weeks", () => {
	test("one column per week from the start, the current one marked, key dates in their week", () => {
		const weeks = weeksOf(cycle({ milestones: [{ label: "Code freeze", on: "2026-11-20" }] }), "2026-11-12");
		expect(weeks.map((w) => [w.from, w.to])).toEqual([["2026-11-02", "2026-11-08"], ["2026-11-09", "2026-11-15"], ["2026-11-16", "2026-11-22"], ["2026-11-23", "2026-11-27"]]);
		expect(weeks.map((w) => w.current)).toEqual([false, true, false, false]);
		expect(weeks.map((w) => w.past)).toEqual([true, false, false, false]);
		expect(weeks[2]!.milestones.map((m) => m.label)).toEqual(["Code freeze"]);
		expect(weekIndex(weeks, "2026-11-23")).toBe(3);
		expect(weekIndex(weeks, null)).toBe(-1);
	});

	test("an event shorter than a week has no weeks", () => {
		expect(weeksOf(cycle({ kind: "event", startsOn: "2026-12-10", endsOn: "2026-12-11" }))).toEqual([]);
		expect(weeksOf(cycle({ kind: "event", startsOn: "2026-12-01", endsOn: "2026-12-14" }), "2027-01-01")).toHaveLength(2);
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
	});

	test("the current cycle is the running one, else the next, else the latest", () => {
		const a = cycle({ id: "a", startsOn: "2026-10-05", endsOn: "2026-10-30" });
		const b = cycle({ id: "b", startsOn: "2026-11-02", endsOn: "2026-11-27" });
		const offsite = cycle({ id: "e", kind: "event", startsOn: "2026-11-10", endsOn: "2026-11-11" });
		expect(currentCycle([b, offsite, a], "2026-11-10")?.id).toBe("b");
		expect(currentCycle([b, a], "2026-10-31")?.id).toBe("b");
		expect(currentCycle([b, a], "2027-01-01")?.id).toBe("b");
		expect(currentCycle([], "2027-01-01")).toBeNull();
	});

	test("a past week shows the tasks done in it and their merged pull requests", () => {
		const [week] = weeksOf(cycle({}), "2026-12-01");
		const task = (over: Partial<TaskDto>): TaskDto => ({ id: "t", number: 1, ref: "T-1", title: "", body: null, status: "done", assignee: null, cycleId: "cyc_1", cycleGoalId: null, area: null, plannedOn: null, dueOn: null, effort: null, impact: null, project: null, agent: null, docId: null, repoIds: [], position: 0, createdBy: { id: "u", name: "U" }, createdAt: "", doneAt: "2026-11-04T10:00:00.000Z", ...over });
		const pulls = [{ number: 7, url: "https://x/7", state: "merged" as const }, { number: 8, url: "https://x/8", state: "open" as const }];
		const done = doneIn([task({ project: { id: "ctr", slug: "s", title: "S", status: "ready", agentState: "idle", pulls } }), task({ id: "later", doneAt: "2026-11-20T10:00:00.000Z" }), task({ id: "open", status: "doing", doneAt: null })], week!);
		expect(done.tasks.map((t) => t.id)).toEqual(["t"]);
		expect(done.pulls).toEqual([{ number: 7, url: "https://x/7", task: "T-1" }]);
	});
});
