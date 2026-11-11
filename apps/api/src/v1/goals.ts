import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { CreateGoalBody, Goal, GoalApps, GoalBoard, GoalBudgetBody, GoalList, GoalStageFeedbackBody, MoveGoalProjectBody, Ok, UpdateGoalBody } from "@yard/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { goalApps } from "../lib/goals/goal-apps.ts";
import type { GoalRow } from "../lib/goals/goals.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireLive, requireWorkspace, type WorkspaceScope } from "../lib/workspace-scope.ts";

const tags = ["goals"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const ChangeParam = z.object({ id: z.string(), change: z.string() });
const StageParam = z.object({ id: z.string(), stage: z.coerce.number().int().min(1).max(100) });
const ProjectParam = z.object({ id: z.string(), project: z.string() });
const RunResult = z.object({ containerId: z.string(), slug: z.string() }).meta({ id: "GoalStageRun" });

const create = createRoute({
	method: "post",
	path: "/workspaces/{ws}/goals",
	tags,
	summary: "Set a goal: makes goal.md on the board, the goal's agent chat, and sends the sentence as its first message",
	description: "Needs edit rights and a live runner. The goal's state follows its chat's turns and arrives as `goals.changed` on the workspace channel.",
	request: { params: WsParam, body: jsonBody(CreateGoalBody) },
	responses: { 200: jsonRes(Goal), ...errorResponses },
});
const list = createRoute({ method: "get", path: "/workspaces/{ws}/goals", tags, summary: "The workspace's open goals, newest first (without goal.md's counts)", request: { params: WsParam }, responses: { 200: jsonRes(GoalList), ...errorResponses } });
const get = createRoute({ method: "get", path: "/goals/{id}", tags, summary: "A goal with its changes, agent time and cost, and goal.md's decisions counted", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/goals/{id}", tags, summary: "Rename a goal, or change how much it decides on its own, what it always asks, its review cap, how many projects run at once, its context and the board's doc side", request: { params: IdParam, body: jsonBody(UpdateGoalBody) }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const pause = createRoute({ method: "post", path: "/goals/{id}/pause", tags, summary: "Pause a goal: its projects stop after the step they are on, its apps keep running", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const resume = createRoute({ method: "post", path: "/goals/{id}/resume", tags, summary: "Resume a paused goal where it stopped", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const budget = createRoute({
	method: "put",
	path: "/goals/{id}/budget",
	tags,
	summary: "Set, raise or clear what a goal's agents may spend in all (null: no limit)",
	description:
		"Spend is the agent cost of the goal's chat and its projects' chats (`usage.costUsd`). When it reaches the budget the goal pauses with `pausedReason: budget`: nothing new starts and its projects stop after the step they are on. A budget at or below the spend answers 409 `goal_budget_below_spend`. A goal paused by its budget resumes once the budget is above its spend; one a person paused stays paused. Resume answers 409 `goal_budget_reached` while the spend is at the budget.",
	request: { params: IdParam, body: jsonBody(GoalBudgetBody) },
	responses: { 200: jsonRes(Goal), ...errorResponses },
});
const close = createRoute({ method: "post", path: "/goals/{id}/close", tags, summary: "Close a goal: it is paused and leaves the sidebar; its projects and goal.md stay", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/goals/{id}", tags, summary: "Delete a goal: it is paused, and its canvas block, goal.md, its chat and the goal go; its projects stay", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const undo = createRoute({ method: "post", path: "/goals/{id}/changes/{change}/undo", tags, summary: "Take back a section the goal's agent added to goal.md from a chat message; a plan of stages from before answers 410", request: { params: ChangeParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const merge = createRoute({ method: "post", path: "/goals/{id}/stages/{stage}/merge", tags, deprecated: true, summary: "Refuses with 410 `goal_stages_removed`: a goal has no stages or design rounds", request: { params: StageParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const retry = createRoute({ method: "post", path: "/goals/{id}/retry", tags, summary: "Try again: a goal stopped after iterations that changed nothing (or a failed turn) carries on, its stalls counted afresh", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const decideAll = createRoute({ method: "post", path: "/goals/{id}/decide-all", tags, summary: "Ask the goal's agent to decide every open decision itself, writing each down as assumed with its reason", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });

const keep = createRoute({ method: "post", path: "/goals/{id}/design/keep", tags, deprecated: true, summary: "Refuses with 410 `goal_stages_removed`: a goal has no stages or design rounds", request: { params: IdParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const appsOf = createRoute({ method: "get", path: "/goals/{id}/apps", tags, summary: "The goal's Apps tab: the apps of its repositories, the app changes its agents proposed (each a diff against the config that applies now) and the secrets that need a value; no secret value is included", request: { params: IdParam }, responses: { 200: jsonRes(GoalApps), ...errorResponses } });
const run = createRoute({ method: "post", path: "/goals/{id}/stages/{stage}/run", tags, deprecated: true, summary: "Refuses with 410 `goal_stages_removed`: a goal has no stages or design rounds", request: { params: StageParam }, responses: { 200: jsonRes(RunResult), ...errorResponses } });
const feedback = createRoute({ method: "post", path: "/goals/{id}/stages/{stage}/feedback", tags, deprecated: true, summary: "Refuses with 410 `goal_stages_removed`: a goal has no stages or design rounds", request: { params: StageParam, body: jsonBody(GoalStageFeedbackBody) }, responses: { 200: jsonRes(Goal), ...errorResponses } });
const rollback = createRoute({ method: "post", path: "/goals/{id}/stages/{stage}/rollback", tags, deprecated: true, summary: "Refuses with 410 `goal_stages_removed`: a goal has no stages or design rounds", request: { params: StageParam }, responses: { 200: jsonRes(Goal), ...errorResponses } });

const board = createRoute({ method: "get", path: "/goals/{id}/board", tags, summary: "The goal's board: its projects, decisions, doc edits and app changes by column, with the review cap and how many run", request: { params: IdParam }, responses: { 200: jsonRes(GoalBoard), ...errorResponses } });
const approve = createRoute({ method: "post", path: "/goals/{id}/projects/{project}/approve", tags, summary: "Approve plan: Start work on the caller's account (when no account is available the card says so); with no room for it, it waits in Next up", request: { params: ProjectParam }, responses: { 200: jsonRes(GoalBoard), ...errorResponses } });
const notNow = createRoute({ method: "post", path: "/goals/{id}/projects/{project}/not-now", tags, summary: "Not now: the card goes back to Next up, unstarted, until someone moves it", request: { params: ProjectParam }, responses: { 200: jsonRes(GoalBoard), ...errorResponses } });
const move = createRoute({ method: "put", path: "/goals/{id}/projects/{project}/position", tags, summary: "Move a card within its column, or to another with the same result as that column's button: Working approves, Next up is Not now, Done queues a ready project for merge, For you brings back a card put off", request: { params: ProjectParam, body: jsonBody(MoveGoalProjectBody) }, responses: { 200: jsonRes(GoalBoard), ...errorResponses } });

/** What the routes of stages and design rounds, which the old page still names, answer. */
const stagesRemoved = () => new RequestError(410, "goal_stages_removed", "A goal has no stages or design rounds any more: it is a list of projects on its board.");

export const DECIDE_ALL_MESSAGE =
	"Decide all for me: decide every open row of goal.md yourself. Write each one as `assumed`, with your reason in its Why column, and do not ask me about them. Limits and what you always ask about stay as they are.";

/** The caller's access to a goal, through its workspace: a goal of a workspace they may not open is not found. */
export async function requireGoal(c: Context<AppEnv>, goalId: string, need: "view" | "edit" = "view"): Promise<{ goal: GoalRow; scope: WorkspaceScope }> {
	const row = await c.get("deps").chats.goals.row(goalId);
	const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
		throw err instanceof RequestError && err.status === 404 ? notFound("goal_not_found") : err;
	});
	return { goal: row, scope };
}

/** Goals: set one, follow it, steer it, pause and resume it. Changing one takes edit rights on its workspace. */
export function registerGoalRoutes(v1: App, deps: AppDeps): void {
	const { chats, links, limiter } = deps;

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		return c.json(await chats.goals.create(scope.workspace, runnerId, scope.auth.user, c.req.valid("json")), 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ goals: await chats.goals.list(scope.workspace.id), closedDocIds: await chats.goals.closedDocIds(scope.workspace.id) }, 200);
	});

	v1.openapi(get, async (c) => {
		const { goal } = await requireGoal(c, c.req.valid("param").id);
		return c.json(await chats.goals.describe(goal), 200);
	});

	v1.openapi(update, async (c) => {
		const { goal } = await requireGoal(c, c.req.valid("param").id, "edit");
		return c.json(await chats.goals.update(goal, c.req.valid("json")), 200);
	});

	v1.openapi(pause, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		return c.json(await chats.goals.pause(goal, scope.auth.user), 200);
	});

	v1.openapi(resume, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		return c.json(await chats.goals.resume(goal, scope.auth.user), 200);
	});

	v1.openapi(budget, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		if (goal.closedAt) throw new RequestError(409, "goal_closed", "The goal is closed.");
		return c.json(await chats.goals.setBudget(goal, c.req.valid("json").budgetCents, scope.auth.user), 200);
	});

	v1.openapi(close, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		return c.json(await chats.goals.close(goal, scope.auth.user), 200);
	});

	v1.openapi(remove, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		await chats.goals.delete(goal, scope.auth.user);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(undo, async (c) => {
		const { id, change } = c.req.valid("param");
		const { goal } = await requireGoal(c, id, "edit");
		return c.json(await chats.goals.undo(goal, change), 200);
	});

	v1.openapi(keep, async (c) => {
		await requireGoal(c, c.req.valid("param").id, "edit");
		throw stagesRemoved();
	});

	v1.openapi(appsOf, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id);
		return c.json(await goalApps(deps, chats.goals, goal, scope.workspace), 200);
	});

	v1.openapi(run, async (c) => {
		await requireGoal(c, c.req.valid("param").id, "edit");
		throw stagesRemoved();
	});

	v1.openapi(feedback, async (c) => {
		await requireGoal(c, c.req.valid("param").id, "edit");
		throw stagesRemoved();
	});

	v1.openapi(rollback, async (c) => {
		await requireGoal(c, c.req.valid("param").id, "edit");
		throw stagesRemoved();
	});

	v1.openapi(merge, async (c) => {
		await requireGoal(c, c.req.valid("param").id, "edit");
		throw stagesRemoved();
	});

	v1.openapi(board, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id);
		return c.json(await chats.goals.board(goal, scope.workspace), 200);
	});

	v1.openapi(approve, async (c) => {
		const { id, project } = c.req.valid("param");
		const { goal, scope } = await requireGoal(c, id, "edit");
		const ctr = await chats.goals.project(goal, project);
		requireLive(scope, (runner) => links.isOnline(runner));
		await limiter.hit(`container:${scope.auth.user.id}`, LIMITS.containerCreate);
		await chats.goals.approve(goal, ctr, scope.auth.user);
		return c.json(await chats.goals.board(goal, scope.workspace), 200);
	});

	v1.openapi(notNow, async (c) => {
		const { id, project } = c.req.valid("param");
		const { goal, scope } = await requireGoal(c, id, "edit");
		await chats.goals.notNow(goal, await chats.goals.project(goal, project));
		return c.json(await chats.goals.board(goal, scope.workspace), 200);
	});

	v1.openapi(move, async (c) => {
		const { id, project } = c.req.valid("param");
		const { goal, scope } = await requireGoal(c, id, "edit");
		await chats.goals.move(goal, scope.workspace, await chats.goals.project(goal, project), scope.auth.user, c.req.valid("json"));
		return c.json(await chats.goals.board(goal, scope.workspace), 200);
	});

	v1.openapi(retry, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		requireLive(scope, (runner) => links.isOnline(runner));
		return c.json(await chats.goals.retry(goal), 200);
	});

	v1.openapi(decideAll, async (c) => {
		const { goal, scope } = await requireGoal(c, c.req.valid("param").id, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		await chats.goals.tell(goal, scope.auth.user, DECIDE_ALL_MESSAGE);
		return c.json(await chats.goals.get(goal.id), 200);
	});
}
