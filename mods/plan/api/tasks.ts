import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { CreateTaskBody, Ok, TaskDto, TaskList, TaskStatus, UpdateTaskBody } from "@yard/shared/contract";
import { and, asc, eq, isNull, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "@yard/api/app.ts";
import { task } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { createTask, taskDtos, taskRemoved, type TaskRow, updateTask } from "@yard/api/lib/plan.ts";
import { requireWorkspace, type WorkspaceScope } from "@yard/api/lib/workspace-scope.ts";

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


export default function registerTaskRoutes(v1: App, deps: AppDeps): void {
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
		const row = await createTask(db, scope.workspace.id, scope.auth.user.id, body);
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
		const next = await updateTask(db, row, scope.auth.user.id, body);
		changed(row.workspaceId, next);
		if (row.cycleId && row.cycleId !== next.cycleId) changed(row.workspaceId, row);
		return c.json(await dto(next), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		await db.delete(task).where(eq(task.id, row.id));
		await taskRemoved(db, row);
		changed(row.workspaceId, row);
		return c.json({ ok: true as const }, 200);
	});
}
