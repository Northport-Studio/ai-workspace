import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { CreateTaskBody, Ok, TaskDto, TaskList, TaskStatus, UpdateTaskBody } from "@yard/shared/contract";
import { and, asc, eq, isNull, max, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { container, cycle, cycleGoal, task } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { nextTaskNumber, taskDtos, taskRemoved, taskWritten, type TaskRow } from "../lib/plan.ts";
import { requireWorkspace, workspaceAccess, type WorkspaceScope } from "../lib/workspace-scope.ts";

const tags = ["plan"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const list = createRoute({
	method: "get",
	path: "/workspaces/{ws}/tasks",
	tags,
	summary: "Tasks of a workspace: of one cycle (`cycle`), the backlog (`backlog=true`, no cycle), of one person (`assignee`) or with a status",
	request: { params: WsParam, query: z.object({ cycle: z.string().optional(), backlog: z.enum(["true", "false"]).optional(), assignee: z.string().optional(), status: TaskStatus.optional() }) },
	responses: { 200: jsonRes(TaskList), ...errorResponses },
});
const create = createRoute({ method: "post", path: "/workspaces/{ws}/tasks", tags, summary: "Make a task; it gets the workspace's next number (T-42)", request: { params: WsParam, body: jsonBody(CreateTaskBody) }, responses: { 200: jsonRes(TaskDto), ...errorResponses } });
const byNumber = createRoute({ method: "get", path: "/workspaces/{ws}/tasks/{number}", tags, summary: "A task by its number (T-42 is 42)", request: { params: z.object({ ws: z.string(), number: z.coerce.number().int() }) }, responses: { 200: jsonRes(TaskDto), ...errorResponses } });
const get = createRoute({ method: "get", path: "/tasks/{id}", tags, summary: "One task, with the project doing it and its pull requests", request: { params: IdParam }, responses: { 200: jsonRes(TaskDto), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/tasks/{id}", tags, summary: "Change a task: assign it, move it to a week, a status or a cycle, or link the project started from it", request: { params: IdParam, body: jsonBody(UpdateTaskBody) }, responses: { 200: jsonRes(TaskDto), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/tasks/{id}", tags, summary: "Delete a task", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

type Fields = z.infer<typeof UpdateTaskBody>;

export function registerTaskRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	async function open(c: Context<AppEnv>, id: string, need: "view" | "edit" = "view"): Promise<{ row: TaskRow; scope: WorkspaceScope }> {
		const [row] = await db.select().from(task).where(eq(task.id, id));
		if (!row) throw notFound("task_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("task_not_found");
			throw err;
		});
		return { row, scope };
	}
	const dto = async (row: TaskRow) => (await taskDtos(db, [row]))[0]!;

	/** Everything a task points at belongs to its workspace; the assignee can open it. */
	async function check(workspaceId: string, body: Fields, current?: TaskRow): Promise<void> {
		const bad = (message: string) => new RequestError(400, "invalid_request", message);
		if (body.assigneeId && !(await workspaceAccess(db, body.assigneeId, workspaceId))) throw new RequestError(400, "not_a_member", "The assignee must be in the workspace.");
		if (body.cycleId) {
			const [row] = await db.select({ ws: cycle.workspaceId }).from(cycle).where(eq(cycle.id, body.cycleId));
			if (row?.ws !== workspaceId) throw bad("No such cycle in this workspace.");
		}
		if (body.cycleGoalId) {
			const cycleId = body.cycleId !== undefined ? body.cycleId : current?.cycleId;
			const [row] = await db.select({ cycleId: cycleGoal.cycleId }).from(cycleGoal).where(eq(cycleGoal.id, body.cycleGoalId));
			if (!row || row.cycleId !== cycleId) throw bad("The goal must be one of the task's cycle.");
		}
		if (body.containerId) {
			const [row] = await db.select({ ws: container.workspaceId }).from(container).where(eq(container.id, body.containerId));
			if (row?.ws !== workspaceId) throw bad("No such project in this workspace.");
		}
	}

	const changed = (workspaceId: string, row: TaskRow) => deps.broker.publish(`ws:${workspaceId}`, "plan.changed", { cycleId: row.cycleId ?? undefined, taskId: row.id });

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const q = c.req.valid("query");
		const where: SQL[] = [eq(task.workspaceId, scope.workspace.id)];
		if (q.cycle) where.push(eq(task.cycleId, q.cycle));
		if (q.backlog === "true") where.push(isNull(task.cycleId));
		if (q.assignee) where.push(eq(task.assigneeId, q.assignee));
		if (q.status) where.push(eq(task.status, q.status));
		const rows = await db.select().from(task).where(and(...where)).orderBy(asc(task.position), asc(task.number)).limit(2000);
		return c.json({ tasks: await taskDtos(db, rows) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		await check(scope.workspace.id, body);
		const [last] = await db.select({ n: max(task.position) }).from(task).where(eq(task.workspaceId, scope.workspace.id));
		let row: TaskRow | undefined;
		// Two tasks made at once can want the same number: the unique index refuses one, which tries the next.
		for (let attempt = 0; !row; attempt++) {
			try {
				[row] = await db
					.insert(task)
					.values({
						workspaceId: scope.workspace.id,
						number: await nextTaskNumber(db, scope.workspace.id),
						title: body.title,
						body: body.body ?? null,
						status: body.status ?? "todo",
						assigneeId: body.assigneeId ?? null,
						cycleId: body.cycleId ?? null,
						cycleGoalId: body.cycleGoalId ?? null,
						area: body.area ?? null,
						plannedOn: body.plannedOn ?? null,
						dueOn: body.dueOn ?? null,
						effort: body.effort ?? null,
						impact: body.impact ?? null,
						position: (last?.n ?? -1) + 1,
						createdBy: scope.auth.user.id,
						doneAt: body.status === "done" ? new Date() : null,
					})
					.returning();
			} catch (err) {
				if (attempt >= 4 || !String(err).includes("task_ws_number_unique")) throw err;
			}
		}
		await taskWritten(db, row, scope.auth.user.id);
		changed(scope.workspace.id, row);
		return c.json(await dto(row), 200);
	});

	v1.openapi(byNumber, async (c) => {
		const { ws, number } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const [row] = await db.select().from(task).where(and(eq(task.workspaceId, scope.workspace.id), eq(task.number, number)));
		if (!row) throw notFound("task_not_found");
		return c.json(await dto(row), 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await open(c, c.req.valid("param").id);
		return c.json(await dto(row), 200);
	});

	v1.openapi(update, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		await check(row.workspaceId, body, row);
		// Leaving a cycle leaves its goal too.
		const movesCycle = body.cycleId !== undefined && body.cycleId !== row.cycleId;
		const leavesGoal = movesCycle && body.cycleGoalId === undefined;
		const doneAt = body.status === undefined || body.status === row.status ? {} : { doneAt: body.status === "done" ? new Date() : null };
		const [next] = await db
			.update(task)
			// Moved by a person: it no longer counts as rolled over (undo leaves it where it is).
			.set({ ...body, ...(leavesGoal ? { cycleGoalId: null } : {}), ...(movesCycle ? { rolledFromCycleId: null } : {}), ...doneAt })
			.where(eq(task.id, row.id))
			.returning();
		await taskWritten(db, next!, scope.auth.user.id);
		changed(row.workspaceId, next!);
		if (row.cycleId && row.cycleId !== next!.cycleId) changed(row.workspaceId, row);
		return c.json(await dto(next!), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		await db.delete(task).where(eq(task.id, row.id));
		await taskRemoved(db, row);
		changed(row.workspaceId, row);
		return c.json({ ok: true as const }, 200);
	});
}
