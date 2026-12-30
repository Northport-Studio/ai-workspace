/**
 * `yard task …` in a box: an agent reads the tasks it works on, moves them on and comments on them. A project's box
 * sees the tasks started from the project or linked to it; the workspace's box sees every task of the workspace.
 * Comments go in the task's one comment thread (an `entity` anchor), as the turn's agent, or the person in a terminal.
 */
import { AGENT_CATALOG, CreateTaskBody } from "@yard/shared/contract";
import { canEditWorkspace, planHref, RequestError, type WorkspaceRole } from "@yard/shared";
import { taskNumber, type BoxCliOp, type BoxTask, type BoxTaskList } from "@yard/shared/protocol";
import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { resolveContext } from "@yard/shared/entity";
import { commentThread, crewRule, cycle, entityLink, org, repo, task, user, workspace, workspaceAgent, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { workspaceHost } from "./chat/context-host.ts";
import { isAgentComment } from "./comments-box.ts";
import { addComment, announceThread, threadDto, type CommentActor } from "./comments.ts";
import { createTask, taskRef, taskWritten, type TaskRow } from "./plan.ts";

type TaskOp = Extract<BoxCliOp, { op: `task.${string}` }>;
export const isTaskOp = (request: BoxCliOp): request is TaskOp => request.op.startsWith("task.");

interface Caller {
	workspace: { id: string; slug: string; orgId: string };
	role: WorkspaceRole;
	userId: string;
	kind: "turn" | "terminal";
	ref: string;
	/** The box's project (its slug); null in the workspace's box. */
	container: string | null;
}

export async function taskBoxOp(deps: AppDeps, caller: Caller, request: TaskOp): Promise<unknown> {
	const { db, containers, chats } = deps;
	const ctr = caller.container ? await containers.bySlug(caller.workspace.id, caller.container) : null;
	if (caller.container && (!ctr || ctr.closedAt || ctr.deletedAt)) throw new RequestError(404, "project_not_found", `There is no open project ${caller.container} in this workspace.`);
	const [orgRow] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, caller.workspace.orgId));
	const base = deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "");
	const urlOf = (row: TaskRow) => `${base}${planHref(orgRow?.slug ?? "", caller.workspace.slug, { task: row.id })}`;

	/** The project's tasks: started from it, or linked to it either way. */
	const inScope = async () => {
		if (!ctr) return eq(task.workspaceId, caller.workspace.id);
		const project = `project:${ctr.id}`;
		const linked = await db
			.select({ from: entityLink.fromKey, to: entityLink.toKey })
			.from(entityLink)
			.where(and(eq(entityLink.workspaceId, caller.workspace.id), or(and(eq(entityLink.fromKey, project), sql`${entityLink.toKey} like 'task:%'`), and(eq(entityLink.toKey, project), sql`${entityLink.fromKey} like 'task:%'`))));
		const ids = linked.map((link) => (link.from === project ? link.to : link.from).slice("task:".length));
		return and(eq(task.workspaceId, caller.workspace.id), ids.length ? or(eq(task.containerId, ctr.id), inArray(task.id, ids)) : eq(task.containerId, ctr.id));
	};
	const scopeName = ctr ? `project ${ctr.slug}` : "the workspace";

	const one = async (ref: string): Promise<TaskRow> => {
		const number = taskNumber(ref);
		const [row] = await db.select().from(task).where(and(await inScope(), eq(task.number, number)));
		if (!row) throw new RequestError(404, "task_not_found", `${taskRef(number)} is not one of ${scopeName}'s tasks (yard task list shows them).`);
		return row;
	};

	const names = async (rows: TaskRow[]) => {
		const people = [...new Set(rows.map((row) => row.assigneeId).filter((id): id is string => !!id))];
		const cycles = [...new Set(rows.map((row) => row.cycleId).filter((id): id is string => !!id))];
		const who = people.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people)) : [];
		const when = cycles.length ? await db.select({ id: cycle.id, name: cycle.name }).from(cycle).where(inArray(cycle.id, cycles)) : [];
		return (row: TaskRow) => ({ ref: taskRef(row.number), title: row.title, status: row.status, assignee: who.find((p) => p.id === row.assigneeId)?.name ?? null, cycle: when.find((c) => c.id === row.cycleId)?.name ?? null, plannedOn: row.plannedOn, dueOn: row.dueOn, url: urlOf(row) });
	};

	const threadOf = async (row: TaskRow) => {
		const [found] = await db
			.select()
			.from(commentThread)
			.where(and(eq(commentThread.workspaceId, row.workspaceId), sql`${commentThread.anchor}->>'kind' = 'entity'`, sql`${commentThread.anchor}->>'ref' = ${`task:${row.id}`}`))
			.orderBy(asc(commentThread.createdAt))
			.limit(1);
		return found ?? null;
	};

	/** What is attached to the task, resolved the way a turn given the task resolves it: each thing with its files. */
	const attachedOf = async (row: TaskRow): Promise<NonNullable<BoxTask["attached"]>> => {
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, caller.workspace.id));
		const repos = await db.select({ repoId: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, caller.workspace.id));
		const host = workspaceHost(deps, { runnerId: ws?.runnerId ?? "", userId: caller.userId, workspaceId: caller.workspace.id }, { home: null, docSheets: [null], repos });
		const plan = await resolveContext([{ kind: "task", id: row.id }], host);
		return plan.items
			.filter((item) => item.depth > 0)
			.map((item) => ({
				kind: item.kind,
				title: item.title,
				files: item.files.filter((f) => !f.generated).map((f) => ({ path: f.path, ...(f.root === "repo" && f.repo ? { repo: f.repo } : {}), ...(f.lines ? { lines: f.lines } : {}) })),
			}));
	};

	const show = async (row: TaskRow): Promise<BoxTask> => {
		const thread = await threadOf(row);
		const dto = thread ? await threadDto(deps, thread) : null;
		const comments = (dto?.comments ?? []).filter((c) => !c.deleted).map((c) => ({ author: c.author?.name ?? "Someone who left", agent: isAgentComment(c.author?.id), text: c.body, at: c.createdAt }));
		return { ...(await names([row]))(row), body: row.body, comments, attached: await attachedOf(row) };
	};

	const actor = (): CommentActor => {
		const turn = caller.kind === "turn" ? chats.turnOf(caller.ref) : null;
		if (turn?.agent) return { agent: { id: turn.agent.agentId ?? null, name: turn.agent.agentName ?? AGENT_CATALOG.find((a) => a.provider === turn.agent!.provider)?.name ?? "The agent" } };
		return { userId: caller.userId };
	};
	const write = () => {
		if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its tasks.");
	};
	const comment = async (row: TaskRow, text: string) => {
		const thread = (await threadOf(row)) ?? (await db.insert(commentThread).values({ workspaceId: row.workspaceId, containerId: null, anchor: { kind: "entity", ref: `task:${row.id}`, label: `${taskRef(row.number)} ${row.title}`.slice(0, 200) }, createdBy: caller.userId }).returning())[0]!;
		const next = await addComment(deps, thread, actor(), text);
		await announceThread(deps, next);
	};

	switch (request.op) {
		case "task.list": {
			const rows = await db
				.select()
				.from(task)
				.where(and(await inScope(), request.all ? undefined : and(ne(task.status, "done"), ne(task.status, "dropped"))))
				.orderBy(asc(task.number))
				.limit(500);
			const named = await names(rows);
			return { scope: scopeName, tasks: rows.map(named) } satisfies BoxTaskList;
		}
		case "task.show":
			return show(await one(request.task));
		case "task.update": {
			write();
			const row = await one(request.task);
			let next = row;
			if (request.status && request.status !== row.status) {
				[next] = (await db
					.update(task)
					.set({ status: request.status, doneAt: request.status === "done" ? new Date() : null })
					.where(eq(task.id, row.id))
					.returning()) as [TaskRow];
				await taskWritten(db, next, caller.userId, deps.broker);
			}
			if (request.note) await comment(next, request.note);
			deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.cycleId ?? undefined, taskId: row.id });
			return show(next);
		}
		case "task.comment": {
			write();
			const row = await one(request.task);
			await comment(row, request.text);
			return show(row);
		}
		case "task.add": {
			write();
			if (request.agent && request.rule) throw new RequestError(400, "invalid_request", "An agent or a rule, not both.");
			const byName = <T extends { id: string; name: string }>(rows: T[], name: string, what: string): T => {
				const hit = rows.find((r) => r.id === name) ?? rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
				if (!hit) throw new RequestError(404, `${what}_not_found`, `There is no ${what} "${name}" in this workspace (${rows.map((r) => r.name).join(", ") || "none"}).`);
				return hit;
			};
			const agentId = request.agent ? byName(await db.select({ id: workspaceAgent.id, name: workspaceAgent.name }).from(workspaceAgent).where(eq(workspaceAgent.workspaceId, caller.workspace.id)), request.agent, "agent").id : undefined;
			const ruleId = request.rule ? byName(await db.select({ id: crewRule.id, name: crewRule.name }).from(crewRule).where(eq(crewRule.workspaceId, caller.workspace.id)), request.rule, "rule").id : undefined;
			const handed = agentId || ruleId ? { ...(agentId ? { agentId } : {}), ...(ruleId ? { ruleId } : {}), ...(request.whenFree ? { whenFree: true } : {}) } : undefined;
			const row = await createTask(db, caller.workspace.id, caller.userId, CreateTaskBody.parse({ title: request.title, body: request.body, agent: handed }), deps.broker);
			deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.cycleId ?? undefined, taskId: row.id });
			return show(row);
		}
	}
}
