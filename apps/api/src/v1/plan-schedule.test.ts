import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { CycleDto, CycleList, CyclePreviewList, PlanScheduleView, TaskDto, TaskList } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { cycle, planSchedule, runner, workspace } from "../db/schema/index.ts";
import { ensureCycles } from "../lib/plan-schedule.ts";
import { PlanJobs } from "../lib/plan-jobs.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("plan: schedule and rollover", () => {
	let t: TestApp;
	let alex: TestUser;
	let orgId: string;
	let runnerId: string;
	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.23.0" }).returning();
		runnerId = host!.id;
	});
	afterAll(() => t.close());

	let n = 0;
	async function newWorkspace(): Promise<string> {
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: `ws-${++n}`, name: `WS ${n}`, status: "ready", runnerId, createdBy: alex.id }).returning();
		return ws!.id;
	}
	/** Every 2 weeks from Monday 2026-11-16: cycles Nov 16–29, Nov 30–Dec 13, Dec 14–27, Dec 28–Jan 10. */
	const biweekly = { rule: { cadence: "weekly", every: 2, weekday: 1, anchorOn: "2026-11-16" } };
	const scheduled = async (ws: string) => (await t.deps.db.select().from(cycle).where(eq(cycle.workspaceId, ws))).filter((c) => c.scheduled).sort((a, b) => a.startsOn.localeCompare(b.startsOn));

	test("preview, then a schedule makes the current cycle and the next two, once", async () => {
		const ws = await newWorkspace();
		expect(await json<PlanScheduleView>(alex.get(`/v1/workspaces/${ws}/plan-schedule`))).toEqual({ schedule: null, preview: [] });
		const shown = await json<CyclePreviewList>(alex.post(`/v1/workspaces/${ws}/plan-schedule/preview`, biweekly));
		expect(shown.summary).toBe("Every 2 weeks, starting Monday");
		expect(shown.cycles).toHaveLength(3);

		const view = await json<PlanScheduleView>(alex.put(`/v1/workspaces/${ws}/plan-schedule`, { ...biweekly, phaseTemplate: [{ kind: "point", name: "Demo", fromDay: 12, at: "15:00" }] }));
		expect(view.schedule).toMatchObject({ summary: "Every 2 weeks, starting Monday", nameStyle: "number", unfinished: "roll" });
		expect(view.preview).toHaveLength(3);
		const made = await scheduled(ws);
		expect(made.map((c) => c.name)).toEqual(["Cycle 1", "Cycle 2", "Cycle 3"]);
		expect(made[0]!.phases).toEqual([{ id: "p1", kind: "point", name: "Demo", from: (await import("@yard/shared/plan")).addDays(made[0]!.startsOn, 11), at: "15:00" }]);
		expect(view.schedule!.nextNumber).toBe(4);

		// Running again, through the list, makes nothing new.
		const list = await json<CycleList>(alex.get(`/v1/workspaces/${ws}/cycles`));
		expect(list.cycles.filter((c) => c.scheduled)).toHaveLength(3);
		expect(await ensureCycles(t.deps.db, ws)).toBe(false);
	});

	test("roll: open tasks of an ended cycle move to the next one, done tasks stay; undo puts them back", async () => {
		const ws = await newWorkspace();
		await alex.put(`/v1/workspaces/${ws}/plan-schedule`, biweekly);
		await t.deps.db.delete(cycle).where(eq(cycle.workspaceId, ws));
		await t.deps.db.update(planSchedule).set({ nextNumber: 1 }).where(eq(planSchedule.workspaceId, ws));
		expect(await ensureCycles(t.deps.db, ws, "2026-11-20")).toBe(true);
		const [first] = await scheduled(ws);
		expect(first).toMatchObject({ startsOn: "2026-11-16", endsOn: "2026-11-29", name: "Cycle 1" });
		const goal = await json<CycleDto>(alex.post(`/v1/cycles/${first!.id}/goals`, { area: "Web", title: "Checkout" }));
		const open = await json<TaskDto>(alex.post(`/v1/workspaces/${ws}/tasks`, { title: "Open", status: "doing", cycleId: first!.id, cycleGoalId: goal.goals[0]!.id }));
		const done = await json<TaskDto>(alex.post(`/v1/workspaces/${ws}/tasks`, { title: "Done", status: "done", cycleId: first!.id }));

		expect(await ensureCycles(t.deps.db, ws, "2026-12-01")).toBe(true);
		const cycles = await scheduled(ws);
		expect(cycles.map((c) => c.name)).toEqual(["Cycle 1", "Cycle 2", "Cycle 3", "Cycle 4"]);
		const tasks = (await json<TaskList>(alex.get(`/v1/workspaces/${ws}/tasks`))).tasks;
		const moved = tasks.find((x) => x.id === open.id)!;
		expect(moved).toMatchObject({ cycleId: cycles[1]!.id, cycleGoalId: null, rolledCount: 1, rolledFrom: { id: first!.id, name: "Cycle 1", number: 1 } });
		expect(tasks.find((x) => x.id === done.id)!.cycleId).toBe(first!.id);
		const second = (await json<CycleList>(alex.get(`/v1/workspaces/${ws}/cycles`))).cycles.find((c) => c.id === cycles[1]!.id)!;
		expect(second.rolledIn).toEqual({ count: 1, from: { id: first!.id, name: "Cycle 1", number: 1 } });

		// Twice is the same as once.
		expect(await ensureCycles(t.deps.db, ws, "2026-12-01")).toBe(false);

		expect(await json<{ moved: number }>(alex.post(`/v1/cycles/${first!.id}/rollover/undo`, {}))).toEqual({ moved: 1 });
		const back = (await json<TaskList>(alex.get(`/v1/workspaces/${ws}/tasks`))).tasks.find((x) => x.id === open.id)!;
		expect(back).toMatchObject({ cycleId: first!.id, rolledFrom: null, rolledCount: 0 });
	});

	test("a task moved by hand after rolling over is no longer rolled", async () => {
		const ws = await newWorkspace();
		await alex.put(`/v1/workspaces/${ws}/plan-schedule`, biweekly);
		await t.deps.db.delete(cycle).where(eq(cycle.workspaceId, ws));
		await ensureCycles(t.deps.db, ws, "2026-11-20");
		const [first] = await scheduled(ws);
		const task = await json<TaskDto>(alex.post(`/v1/workspaces/${ws}/tasks`, { title: "Open", cycleId: first!.id }));
		await ensureCycles(t.deps.db, ws, "2026-12-01");
		const third = (await scheduled(ws))[2]!;
		const moved = await json<TaskDto>(alex.patch(`/v1/tasks/${task.id}`, { cycleId: third.id }));
		expect(moved.rolledFrom).toBeNull();
		expect(await json<{ moved: number }>(alex.post(`/v1/cycles/${first!.id}/rollover/undo`, {}))).toEqual({ moved: 0 });
	});

	test("backlog and keep", async () => {
		for (const unfinished of ["backlog", "keep"] as const) {
			const ws = await newWorkspace();
			await alex.put(`/v1/workspaces/${ws}/plan-schedule`, { ...biweekly, unfinished });
			await t.deps.db.delete(cycle).where(eq(cycle.workspaceId, ws));
			await ensureCycles(t.deps.db, ws, "2026-11-20");
			const [first] = await scheduled(ws);
			const task = await json<TaskDto>(alex.post(`/v1/workspaces/${ws}/tasks`, { title: "Open", cycleId: first!.id }));
			await ensureCycles(t.deps.db, ws, "2026-12-01");
			const after = (await json<TaskList>(alex.get(`/v1/workspaces/${ws}/tasks`))).tasks.find((x) => x.id === task.id)!;
			expect(after.cycleId).toBe(unfinished === "backlog" ? null : first!.id);
			expect(after.rolledCount).toBe(0);
			expect((await scheduled(ws))[0]!.rolledOverAt).not.toBeNull();
		}
	});

	test("a new schedule keeps the current cycle and re-dates the ones that have not started, with their tasks", async () => {
		const ws = await newWorkspace();
		await alex.put(`/v1/workspaces/${ws}/plan-schedule`, biweekly);
		const before = await scheduled(ws);
		const [current, next] = before;
		const task = await json<TaskDto>(alex.post(`/v1/workspaces/${ws}/tasks`, { title: "Planned", cycleId: next!.id }));
		await alex.put(`/v1/workspaces/${ws}/plan-schedule`, { rule: { cadence: "monthly_date", monthDay: 1, anchorOn: "2026-01-01" } });
		const after = await scheduled(ws);
		expect(after[0]).toMatchObject({ id: current!.id, startsOn: current!.startsOn, endsOn: current!.endsOn });
		const moved = after.find((c) => c.id === next!.id)!;
		expect(moved.startsOn).toBe((await import("@yard/shared/plan")).addDays(current!.endsOn, 1));
		expect(moved.endsOn.slice(8)).not.toBe(next!.endsOn.slice(8));
		expect((await json<TaskList>(alex.get(`/v1/workspaces/${ws}/tasks`))).tasks.find((x) => x.id === task.id)!.cycleId).toBe(next!.id);
		// No two scheduled cycles overlap.
		for (let i = 1; i < after.length; i++) expect(after[i]!.startsOn > after[i - 1]!.endsOn).toBe(true);
	});

	test("saving a cycle's phases as the template", async () => {
		const ws = await newWorkspace();
		await alex.put(`/v1/workspaces/${ws}/plan-schedule`, biweekly);
		const [current] = await scheduled(ws);
		await alex.patch(`/v1/cycles/${current!.id}`, { phases: [{ id: "x", kind: "phase", name: "Build", from: current!.startsOn, to: current!.endsOn }], saveAsTemplate: true });
		const view = await json<PlanScheduleView>(alex.get(`/v1/workspaces/${ws}/plan-schedule`));
		expect(view.schedule!.phaseTemplate).toEqual([{ kind: "phase", name: "Build", fromDay: 1, toDay: 14 }]);
	});

	test("the hourly job makes cycles for workspaces with a schedule", async () => {
		const ws = await newWorkspace();
		await alex.put(`/v1/workspaces/${ws}/plan-schedule`, biweekly);
		await t.deps.db.delete(cycle).where(eq(cycle.workspaceId, ws));
		const changed = await new PlanJobs(t.deps).tick();
		expect(changed).toContain(ws);
		expect(await scheduled(ws)).toHaveLength(3);
	});
});
