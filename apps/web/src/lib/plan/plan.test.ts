// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CycleDto, TaskDto } from "@yard/shared/contract";
import { barOf, currentCycle, cycleWindow, dayOf, draftOf, filterTasks, fromLabel, neighbours, NO_FILTER, range, ruleOf, statsLine, statsOf } from "./plan.svelte.ts";

const cycle = (over: Partial<CycleDto>): CycleDto => ({ id: "cyc_1", workspaceId: "ws_1", kind: "cycle", name: "C", number: null, scheduled: false, startsOn: "2026-11-30", endsOn: "2026-12-13", phases: [], rolledOverAt: null, rolledIn: null, briefDocId: null, goals: [], done: 0, all: 0, archivedAt: null, createdAt: "", ...over });
const task = (over: Partial<TaskDto>): TaskDto => ({ id: "t", number: 1, ref: "T-1", title: "Task", body: null, status: "todo", assignee: null, cycleId: "cyc_1", cycleGoalId: null, area: null, plannedOn: null, dueOn: null, effort: null, impact: null, project: null, position: 0, rolledFrom: null, rolledCount: 0, createdBy: { id: "u", name: "U" }, createdAt: "", doneAt: null, ...over });

describe("plan", () => {
	test("dates read short, and the day of a running cycle", () => {
		expect(range("2026-11-30", "2026-12-13")).toBe("Nov 30 – Dec 13");
		expect(range("2026-11-16", "2026-11-29")).toBe("Nov 16 – 29");
		expect(dayOf(cycle({}), "2026-12-06")).toBe("day 7 of 14");
		expect(dayOf(cycle({}), "2026-12-14")).toBeNull();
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

	test("the cycles around one: the last folded, the next two; events stand alone", () => {
		const cycles = ["10", "11", "12", "13", "14"].map((n, i) => cycle({ id: n, startsOn: `2026-0${i + 1}-01`, endsOn: `2026-0${i + 1}-28` }));
		const shown = cycleWindow(cycles, "11");
		expect([shown.past?.id, shown.current?.id, shown.next.map((c) => c.id)]).toEqual(["10", "11", ["12", "13"]]);
		expect(cycleWindow(cycles, "10").past).toBeNull();
		expect(cycleWindow([...cycles, cycle({ id: "e", kind: "event" })], "e")).toEqual({ past: null, current: expect.objectContaining({ id: "e" }), next: [] });
		expect([neighbours(cycles, "14").prev?.id, neighbours(cycles, "14").next]).toEqual(["13", null]);
	});

	test("phases, points and today on the bar", () => {
		const bar = barOf(
			cycle({
				phases: [
					{ id: "1", kind: "phase", name: "Build", from: "2026-11-30", to: "2026-12-08" },
					{ id: "2", kind: "phase", name: "Freeze", from: "2026-12-09", to: "2026-12-10" },
					{ id: "3", kind: "point", name: "Demo", from: "2026-12-10", at: "15:00" },
					{ id: "4", kind: "point", name: "Ship", from: "2026-12-11" },
				],
			}),
			"2026-12-06",
		);
		expect(bar.phases.map((p) => [p.phase.name, Math.round(p.left), Math.round(p.width)])).toEqual([["Build", 0, 64], ["Freeze", 64, 14]]);
		expect(bar.points.map((p) => [p.phase.name, p.row])).toEqual([["Demo", 0], ["Ship", 1]]);
		expect(Math.round(bar.today!)).toBe(46);
		expect(barOf(cycle({}), "2027-01-01").today).toBeNull();
	});

	test("progress, filters and where a task came from", () => {
		const tasks = [task({ id: "a", status: "done" }), task({ id: "b", status: "doing", rolledFrom: { id: "c", name: "Cycle 23", number: 23 }, assignee: { id: "me", name: "Me" } }), task({ id: "c", status: "review", title: "Invoice page" }), task({ id: "d", status: "dropped" })];
		expect(statsOf(tasks)).toEqual({ done: 1, all: 3, doing: 1, review: 1, rolled: 1 });
		expect(statsLine(statsOf(tasks))).toBe("1 doing · 1 in review · 1 rolled over");
		expect(filterTasks(tasks, { ...NO_FILTER, mine: true }, "me").map((t) => t.id)).toEqual(["b"]);
		expect(filterTasks(tasks, { ...NO_FILTER, query: "invoice" }, "me").map((t) => t.id)).toEqual(["c"]);
		expect(fromLabel(tasks[1]!)).toBe("From 23");
		expect(fromLabel(tasks[0]!)).toBeNull();
	});

	test("the schedule form's choices become rules and back", () => {
		const draft = draftOf(null, "2026-12-06");
		expect(draft).toMatchObject({ choice: "biweekly", anchorOn: "2026-12-07" });
		expect(ruleOf(draft)).toEqual({ cadence: "weekly", every: 2, weekday: 1, monthDay: null, nth: null, anchorOn: "2026-12-07" });
		expect(ruleOf({ ...draft, choice: "monthly_weekday", weekday: 4, nth: 1 })).toMatchObject({ cadence: "monthly_weekday", weekday: 4, nth: 1, every: 1 });
		expect(ruleOf({ ...draft, choice: "custom", unit: "months", every: 3, monthDay: 15 })).toMatchObject({ cadence: "monthly_date", every: 3, monthDay: 15 });
		const back = draftOf({ schedule: { rule: { cadence: "weekly", every: 3, weekday: 2, monthDay: null, nth: null, anchorOn: "2026-12-01" }, nameStyle: "number", unfinished: "roll", phaseTemplate: [], nextNumber: 1, summary: "", updatedAt: "" }, preview: [] });
		expect(back).toMatchObject({ choice: "custom", unit: "weeks", every: 3, weekday: 2 });
	});
});
