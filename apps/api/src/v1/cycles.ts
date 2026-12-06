import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { CreateCycleBody, CycleDto, CycleList, CyclePreviewList, GoalBody, ImportCycleBody, Ok, PlanScheduleBody, PlanScheduleView, PreviewScheduleBody, ReorderBody, UndoRolloverResult, UpdateCycleBody } from "@yard/shared/contract";
import { applyTemplate, describe, preview, toTemplate } from "@yard/shared/plan";
import { and, asc, eq, isNotNull, isNull, max, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { cycle, cycleGoal, orgMember, planSchedule, task, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { cycleDtos, cycleWritten, parseSprintSheet, type CycleRow } from "../lib/plan.ts";
import { linksGone } from "../lib/links.ts";
import { ensureCycles, ruleOf, saveSchedule, scheduleDto, todayUtc, undoRollover as undoRolloverOf } from "../lib/plan-schedule.ts";
import { unindex } from "../lib/search.ts";
import { requireWorkspace, workspaceAccess, type WorkspaceScope } from "../lib/workspace-scope.ts";

const tags = ["plan"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/cycles", tags, summary: "Cycles and events of a workspace, the latest first; archived ones with `archived=true`", request: { params: WsParam, query: z.object({ archived: z.enum(["true", "false"]).optional() }) }, responses: { 200: jsonRes(CycleList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/cycles", tags, summary: "Make a cycle or an event by hand; its phases default to the schedule's template", request: { params: WsParam, body: jsonBody(CreateCycleBody) }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const importSheet = createRoute({ method: "post", path: "/workspaces/{ws}/cycles/import", tags, summary: "Make a cycle from a pasted sprint sheet (CSV or TSV): its goals per area, and its key dates as points", request: { params: WsParam, body: jsonBody(ImportCycleBody) }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const getSchedule = createRoute({ method: "get", path: "/workspaces/{ws}/plan-schedule", tags, summary: "How the workspace's cycles repeat (null without a schedule), and the next three cycles", request: { params: WsParam }, responses: { 200: jsonRes(PlanScheduleView), ...errorResponses } });
const putSchedule = createRoute({ method: "put", path: "/workspaces/{ws}/plan-schedule", tags, summary: "Set how cycles repeat; the current cycle stays, cycles that have not started take the new dates", request: { params: WsParam, body: jsonBody(PlanScheduleBody) }, responses: { 200: jsonRes(PlanScheduleView), ...errorResponses } });
const previewSchedule = createRoute({ method: "post", path: "/workspaces/{ws}/plan-schedule/preview", tags, summary: "The next three cycles a schedule would make, without saving it", request: { params: WsParam, body: jsonBody(PreviewScheduleBody) }, responses: { 200: jsonRes(CyclePreviewList), ...errorResponses } });
const undoRollover = createRoute({ method: "post", path: "/cycles/{id}/rollover/undo", tags, summary: "Put back the open tasks that rolled over from this cycle and were not moved since", request: { params: IdParam }, responses: { 200: jsonRes(UndoRolloverResult), ...errorResponses } });
const get = createRoute({ method: "get", path: "/cycles/{id}", tags, summary: "One cycle with its goals and progress", request: { params: IdParam }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/cycles/{id}", tags, summary: "Change a cycle's name, dates, phases or brief; save its phases as the template; archive it", request: { params: IdParam, body: jsonBody(UpdateCycleBody) }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const addGoal = createRoute({ method: "post", path: "/cycles/{id}/goals", tags, summary: "Add a goal of an area", request: { params: IdParam, body: jsonBody(GoalBody) }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const orderGoals = createRoute({ method: "post", path: "/cycles/{id}/goals/order", tags, summary: "Put the cycle's goals in this order", request: { params: IdParam, body: jsonBody(ReorderBody) }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const updateGoal = createRoute({ method: "patch", path: "/cycle-goals/{id}", tags, summary: "Change a goal", request: { params: IdParam, body: jsonBody(GoalBody) }, responses: { 200: jsonRes(CycleDto), ...errorResponses } });
const removeGoal = createRoute({ method: "delete", path: "/cycle-goals/{id}", tags, summary: "Remove a goal; its tasks stay in the cycle", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerCycleRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	async function open(c: Context<AppEnv>, id: string, need: "view" | "edit" = "view"): Promise<{ row: CycleRow; scope: WorkspaceScope }> {
		const [row] = await db.select().from(cycle).where(eq(cycle.id, id));
		if (!row) throw notFound("cycle_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("cycle_not_found");
			throw err;
		});
		return { row, scope };
	}
	const dto = async (row: CycleRow) => (await cycleDtos(db, [row]))[0]!;
	const fresh = async (id: string) => dto((await db.select().from(cycle).where(eq(cycle.id, id)))[0]!);

	/** People named in a goal must be able to open the workspace. */
	async function checkPeople(workspaceId: string, ids: (string | null | undefined)[]): Promise<void> {
		for (const id of new Set(ids.filter((v): v is string => !!v))) {
			if (!(await workspaceAccess(db, id, workspaceId))) throw new RequestError(400, "not_a_member", "Everyone on a goal must be in the workspace.");
		}
	}

	async function insertGoal(cycleId: string, workspaceId: string, body: z.infer<typeof GoalBody>) {
		if (!body.area || !body.title) throw new RequestError(400, "invalid_request", "A goal needs an area and a title.");
		await checkPeople(workspaceId, [body.driverId, ...(body.contributorIds ?? []), ...(body.informedIds ?? [])]);
		const [last] = await db.select({ n: max(cycleGoal.position) }).from(cycleGoal).where(eq(cycleGoal.cycleId, cycleId));
		await db.insert(cycleGoal).values({ cycleId, area: body.area, title: body.title, driverId: body.driverId ?? null, contributorIds: body.contributorIds ?? [], informedIds: body.informedIds ?? [], effort: body.effort ?? null, impact: body.impact ?? null, position: (last?.n ?? -1) + 1 });
	}

	/** The number the next scheduled cycle gets: the schedule's, or one after the highest so far. */
	async function nextNumber(workspaceId: string): Promise<number> {
		const [schedule] = await db.select({ n: planSchedule.nextNumber }).from(planSchedule).where(eq(planSchedule.workspaceId, workspaceId));
		if (schedule) return schedule.n;
		const [last] = await db.select({ n: max(cycle.number) }).from(cycle).where(eq(cycle.workspaceId, workspaceId));
		return (last?.n ?? 0) + 1;
	}

	/** The schedule and the next three cycles: the ones it made (from the current one), or what it would make. */
	async function scheduleView(workspaceId: string): Promise<z.infer<typeof PlanScheduleView>> {
		const [row] = await db.select().from(planSchedule).where(eq(planSchedule.workspaceId, workspaceId));
		if (!row) return { schedule: null, preview: [] };
		const today = todayUtc();
		const made = await db
			.select({ name: cycle.name, startsOn: cycle.startsOn, endsOn: cycle.endsOn })
			.from(cycle)
			.where(and(eq(cycle.workspaceId, workspaceId), eq(cycle.scheduled, true), isNull(cycle.archivedAt), sql`${cycle.endsOn} >= ${today}`))
			.orderBy(asc(cycle.startsOn))
			.limit(3);
		return { schedule: scheduleDto(row), preview: made.length ? made : preview(ruleOf(row), row.nameStyle, row.nextNumber, today) };
	}

	/** Makes the schedule's cycles and rolls over; tells the page when that changed anything. */
	async function keepUp(workspaceId: string): Promise<void> {
		if (await ensureCycles(db, workspaceId)) deps.broker.publish(`ws:${workspaceId}`, "plan.changed", {});
	}

	v1.openapi(getSchedule, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await scheduleView(scope.workspace.id), 200);
	});

	v1.openapi(putSchedule, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await saveSchedule(db, scope.workspace.id, c.req.valid("json"), scope.auth.user.id);
		await ensureCycles(db, scope.workspace.id);
		deps.broker.publish(`ws:${scope.workspace.id}`, "plan.changed", {});
		return c.json(await scheduleView(scope.workspace.id), 200);
	});

	v1.openapi(previewSchedule, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const body = c.req.valid("json");
		return c.json({ cycles: preview(body.rule, body.nameStyle, await nextNumber(scope.workspace.id), todayUtc()), summary: describe(body.rule) }, 200);
	});

	v1.openapi(undoRollover, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		const moved = await undoRolloverOf(db, row.id);
		deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.id });
		return c.json({ moved }, 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const archived = c.req.valid("query").archived === "true";
		if (!archived) await keepUp(scope.workspace.id);
		const rows = await db
			.select()
			.from(cycle)
			.where(and(eq(cycle.workspaceId, scope.workspace.id), archived ? isNotNull(cycle.archivedAt) : isNull(cycle.archivedAt)))
			.orderBy(sql`${cycle.startsOn} desc`);
		return c.json({ cycles: await cycleDtos(db, rows) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const [schedule] = body.phases ? [] : await db.select({ template: planSchedule.phaseTemplate }).from(planSchedule).where(eq(planSchedule.workspaceId, scope.workspace.id));
		const phases = body.phases ?? (schedule && body.kind === "cycle" ? applyTemplate(schedule.template, body) : []);
		const [row] = await db
			.insert(cycle)
			.values({ workspaceId: scope.workspace.id, kind: body.kind, name: body.name, startsOn: body.startsOn, endsOn: body.endsOn, phases, briefDocId: body.briefDocId ?? null, createdBy: scope.auth.user.id })
			.returning();
		await cycleWritten(db, row!, scope.auth.user.id);
		deps.broker.publish(`ws:${scope.workspace.id}`, "plan.changed", { cycleId: row!.id });
		return c.json(await dto(row!), 200);
	});

	v1.openapi(importSheet, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		if (body.endsOn < body.startsOn) throw new RequestError(400, "invalid_request", "A cycle ends on or after it starts.");
		const sheet = parseSprintSheet(body.text);
		if (!sheet.goals.length) throw new RequestError(400, "nothing_to_import", "No goals found: the first row names the columns (area, goal, driver…), and each row after it is a goal.");
		// Names in the sheet are the org's people, by name or email; anyone else is left out of the goal.
		const people = await db.select({ id: user.id, name: user.name, email: user.email }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(eq(orgMember.orgId, scope.org.id));
		const find = (text: string | null) => (text ? people.find((p) => p.name.toLowerCase() === text.toLowerCase() || p.email.toLowerCase() === text.toLowerCase())?.id ?? null : null);
		const known = (list: string[]) => list.map(find).filter((id): id is string => !!id);
		const [row] = await db.insert(cycle).values({ workspaceId: scope.workspace.id, kind: body.kind, name: body.name, startsOn: body.startsOn, endsOn: body.endsOn, phases: sheet.points, createdBy: scope.auth.user.id }).returning();
		await db.insert(cycleGoal).values(sheet.goals.map((goal, position) => ({ cycleId: row!.id, area: goal.area, title: goal.title, driverId: find(goal.driver), contributorIds: known(goal.contributors), informedIds: known(goal.informed), effort: goal.effort, impact: goal.impact, position })));
		await cycleWritten(db, row!, scope.auth.user.id);
		deps.broker.publish(`ws:${scope.workspace.id}`, "plan.changed", { cycleId: row!.id });
		return c.json(await dto(row!), 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await open(c, c.req.valid("param").id);
		return c.json(await dto(row), 200);
	});

	v1.openapi(update, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const startsOn = body.startsOn ?? row.startsOn;
		const endsOn = body.endsOn ?? row.endsOn;
		if (endsOn < startsOn) throw new RequestError(400, "invalid_request", "A cycle ends on or after it starts.");
		const phases = body.phases ?? row.phases;
		for (const p of phases) {
			if (p.kind === "phase" && p.to && p.to < p.from) throw new RequestError(400, "invalid_request", `"${p.name}" ends before it starts.`);
		}
		if (body.saveAsTemplate) {
			const saved = await db.update(planSchedule).set({ phaseTemplate: toTemplate(phases, { startsOn, endsOn }), updatedAt: new Date() }).where(eq(planSchedule.workspaceId, row.workspaceId)).returning({ id: planSchedule.workspaceId });
			if (!saved.length) throw new RequestError(400, "no_schedule", "Set a schedule in Cycle settings first.");
		}
		const [next] = await db
			.update(cycle)
			.set({ name: body.name, startsOn: body.startsOn, endsOn: body.endsOn, phases: body.phases, briefDocId: body.briefDocId, ...(body.archived === undefined ? {} : { archivedAt: body.archived ? new Date() : null }) })
			.where(eq(cycle.id, row.id))
			.returning();
		await cycleWritten(db, next!, scope.auth.user.id);
		deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.id });
		return c.json(await dto(next!), 200);
	});

	v1.openapi(addGoal, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		await insertGoal(row.id, row.workspaceId, c.req.valid("json"));
		await cycleWritten(db, row, scope.auth.user.id);
		deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.id });
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(orderGoals, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		const ids = c.req.valid("json").ids;
		const goals = await db.select({ id: cycleGoal.id }).from(cycleGoal).where(eq(cycleGoal.cycleId, row.id)).orderBy(asc(cycleGoal.position));
		const mine = new Set(goals.map((goal) => goal.id));
		if (ids.some((id) => !mine.has(id))) throw new RequestError(400, "invalid_request", "Those are not this cycle's goals.");
		// Goals left out keep their order after the ones named.
		const order = [...ids, ...goals.map((goal) => goal.id).filter((id) => !ids.includes(id))];
		for (const [position, id] of order.entries()) await db.update(cycleGoal).set({ position }).where(eq(cycleGoal.id, id));
		deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.id });
		return c.json(await fresh(row.id), 200);
	});

	async function openGoal(c: Context<AppEnv>, id: string) {
		const [goal] = await db.select().from(cycleGoal).where(eq(cycleGoal.id, id));
		if (!goal) throw notFound("goal_not_found");
		const opened = await open(c, goal.cycleId, "edit").catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("goal_not_found");
			throw err;
		});
		return { goal, ...opened };
	}

	v1.openapi(updateGoal, async (c) => {
		const { goal, row, scope } = await openGoal(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		await checkPeople(row.workspaceId, [body.driverId, ...(body.contributorIds ?? []), ...(body.informedIds ?? [])]);
		await db.update(cycleGoal).set(body).where(eq(cycleGoal.id, goal.id));
		await cycleWritten(db, row, scope.auth.user.id);
		deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.id });
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(removeGoal, async (c) => {
		const { goal, row } = await openGoal(c, c.req.valid("param").id);
		await db.update(task).set({ cycleGoalId: null }).where(eq(task.cycleGoalId, goal.id));
		await db.delete(cycleGoal).where(eq(cycleGoal.id, goal.id));
		await linksGone(db, row.workspaceId, `cycle-goal:${goal.id}`);
		await unindex(db, row.workspaceId, `cycle-goal:${goal.id}`);
		deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.id });
		return c.json({ ok: true as const }, 200);
	});
}
