import { RequestError } from "@yard/shared";
import type { CreateTaskBody, CycleDto, CycleGoalDto, Milestone, TaskDto, UpdateTaskBody } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { and, eq, inArray, max, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { container, containerRepo, crewRule, cycle, cycleGoal, task, user, workspace, workspaceAgent, workspaceRepo, workspaceRunner } from "../db/schema/index.ts";
import type { z } from "zod";
import { workspaceAccess } from "./workspace-scope.ts";
import { entityChanged, entityRemoved } from "./entities/systems.ts";
import { syncLinks } from "./links.ts";
import { follow, noteActivity } from "./subscriptions.ts";
import { allocateItemNumber, itemFollows } from "./items/index.ts";
import type { Broker } from "../ws/broker.ts";
import { normalizeTaskAgent } from "@yard/shared/normalize";
import { readStored } from "./normalized.ts";

export type CycleRow = typeof cycle.$inferSelect;
export type GoalRow = typeof cycleGoal.$inferSelect;
export type TaskRow = typeof task.$inferSelect;

export const taskRef = (number: number): string => `T-${number}`;

async function people(db: Db, ids: (string | null | undefined)[]): Promise<Map<string, { id: string; name: string }>> {
	const wanted = [...new Set(ids.filter((id): id is string => !!id))];
	if (!wanted.length) return new Map();
	const rows = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted));
	return new Map(rows.map((row) => [row.id, row]));
}

/** Done and all (but dropped) tasks, per cycle and per goal. */
async function counts(db: Db, cycleIds: string[]): Promise<{ byCycle: Map<string, { done: number; all: number }>; byGoal: Map<string, { done: number; all: number }> }> {
	const byCycle = new Map<string, { done: number; all: number }>();
	const byGoal = new Map<string, { done: number; all: number }>();
	if (!cycleIds.length) return { byCycle, byGoal };
	const rows = await db
		.select({ cycleId: task.cycleId, goalId: task.cycleGoalId, status: task.status, n: sql<number>`count(*)::int` })
		.from(task)
		.where(and(inArray(task.cycleId, cycleIds), sql`${task.status} <> 'dropped'`))
		.groupBy(task.cycleId, task.cycleGoalId, task.status);
	for (const row of rows) {
		for (const [map, key] of [[byCycle, row.cycleId], [byGoal, row.goalId]] as const) {
			if (!key) continue;
			const entry = map.get(key) ?? { done: 0, all: 0 };
			entry.all += row.n;
			if (row.status === "done") entry.done += row.n;
			map.set(key, entry);
		}
	}
	return { byCycle, byGoal };
}

export async function cycleDtos(db: Db, rows: CycleRow[]): Promise<CycleDto[]> {
	if (!rows.length) return [];
	const goals = await db.select().from(cycleGoal).where(inArray(cycleGoal.cycleId, rows.map((row) => row.id))).orderBy(cycleGoal.position);
	const who = await people(db, goals.flatMap((goal) => [goal.driverId, ...goal.contributorIds, ...goal.informedIds]));
	const { byCycle, byGoal } = await counts(db, rows.map((row) => row.id));
	const person = (id: string) => who.get(id) ?? { id, name: "Someone" };
	const goalDto = (goal: GoalRow): CycleGoalDto => ({
		id: goal.id,
		cycleId: goal.cycleId,
		area: goal.area,
		title: goal.title,
		driver: goal.driverId ? person(goal.driverId) : null,
		contributors: goal.contributorIds.map(person),
		informed: goal.informedIds.map(person),
		effort: goal.effort,
		impact: goal.impact,
		position: goal.position,
		...(byGoal.get(goal.id) ?? { done: 0, all: 0 }),
	});
	return rows.map((row) => ({
		id: row.id,
		workspaceId: row.workspaceId,
		kind: row.kind,
		name: row.name,
		startsOn: row.startsOn,
		endsOn: row.endsOn,
		milestones: row.milestones,
		briefDocId: row.briefDocId,
		goals: goals.filter((goal) => goal.cycleId === row.id).map(goalDto),
		...(byCycle.get(row.id) ?? { done: 0, all: 0 }),
		archivedAt: row.archivedAt?.toISOString() ?? null,
		createdAt: row.createdAt.toISOString(),
	}));
}

export async function taskDtos(db: Db, rows: TaskRow[]): Promise<TaskDto[]> {
	if (!rows.length) return [];
	const who = await people(db, rows.flatMap((row) => [row.assigneeId, row.createdBy]));
	const containerIds = [...new Set(rows.map((row) => row.containerId).filter((id): id is string => !!id))];
	const projects = containerIds.length ? await db.select({ id: container.id, slug: container.slug, title: container.title, status: container.status, agentState: container.agentState }).from(container).where(inArray(container.id, containerIds)) : [];
	const pulls = containerIds.length
		? await db.select({ containerId: containerRepo.containerId, number: containerRepo.prNumber, url: containerRepo.prUrl, state: containerRepo.prState }).from(containerRepo).where(and(inArray(containerRepo.containerId, containerIds), sql`${containerRepo.prNumber} is not null`))
		: [];
	const person = (id: string) => who.get(id) ?? { id, name: "Someone" };
	return rows.map((row) => {
		const project = projects.find((p) => p.id === row.containerId);
		return {
			id: row.id,
			number: row.number,
			ref: taskRef(row.number),
			title: row.title,
			body: row.body,
			status: row.status,
			assignee: row.assigneeId ? person(row.assigneeId) : null,
			cycleId: row.cycleId,
			cycleGoalId: row.cycleGoalId,
			area: row.area,
			plannedOn: row.plannedOn,
			dueOn: row.dueOn,
			effort: row.effort,
			impact: row.impact,
			project: project
				? { ...project, pulls: pulls.filter((pull) => pull.containerId === project.id && pull.number && pull.url && pull.state).map((pull) => ({ number: pull.number!, url: pull.url!, state: pull.state! })) }
				: null,
			agent: ((a) => (a === undefined ? (row.agent ?? null) : a))(readStored(normalizeTaskAgent, row.agent)),
			docId: row.docId,
			repoIds: row.repoIds,
			position: row.position,
			createdBy: person(row.createdBy),
			createdAt: row.createdAt.toISOString(),
			doneAt: row.doneAt?.toISOString() ?? null,
		};
	});
}

/**
 * The next task number of a workspace: the project's item counter (DM12), so tasks and items share one sequence. Two
 * at once: each takes its own number; a clash with an old row is refused by the unique index and retried.
 */
export async function nextTaskNumber(db: Db, workspaceId: string): Promise<number> {
	return allocateItemNumber(db, workspaceId);
}

/** A task's item (dual-write, DM12), its links (from its text, and `started_from` its project) and its search entry. */
export async function taskWritten(db: Db, row: TaskRow, userId: string | null, broker?: Pick<Broker, "publish">): Promise<void> {
	const key = `task:${row.id}`;
	// The item first: the object links below resolve `task:` to it.
	await itemFollows({ db, broker }, { taskId: row.id });
	const targets = [...referencesOfMarkdown(row.body ?? "").map((ref) => ({ key: entityKey(ref) })), ...(row.containerId ? [{ key: `project:${row.containerId}`, relation: "started_from" as const }] : [])];
	await syncLinks(db, { workspaceId: row.workspaceId, originKey: key, fromKey: key, targets, userId });
	const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.createdBy));
	// Found by its number too (`T-12`): its event carries the title search keeps.
	await entityChanged({ db }, { workspaceId: row.workspaceId, id: key, event: "component.set", search: { title: `${taskRef(row.number)} ${row.title}`, body: row.body ?? "", by: author?.name ?? null, updatedAt: new Date() } });
	await follow(db, { workspaceId: row.workspaceId, userId: row.createdBy, key, reason: "owner", seen: true });
	await noteActivity(db, { workspaceId: row.workspaceId, key, by: userId });
}

export async function taskRemoved(db: Db, row: TaskRow): Promise<void> {
	await entityRemoved({ db }, row.workspaceId, `task:${row.id}`);
}

/** A cycle's search entry: its name, key dates and goals; and who follows it (its maker), and that it changed (by `userId`). */
export async function cycleWritten(db: Db, row: CycleRow, userId: string | null = null): Promise<void> {
	await follow(db, { workspaceId: row.workspaceId, userId: row.createdBy, key: `cycle:${row.id}`, reason: "owner", seen: true });
	await noteActivity(db, { workspaceId: row.workspaceId, key: `cycle:${row.id}`, by: userId });
	const goals = await db.select().from(cycleGoal).where(eq(cycleGoal.cycleId, row.id));
	const body = [`${row.startsOn} – ${row.endsOn}`, ...row.milestones.map((m) => `${m.label} ${m.on}`), ...goals.map((goal) => `${goal.area}: ${goal.title}`)].join("\n");
	const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.createdBy));
	const by = author?.name ?? null;
	await entityChanged({ db }, { workspaceId: row.workspaceId, id: `cycle:${row.id}`, event: "component.set", search: { title: row.name, body, by, updatedAt: new Date() } });
	for (const goal of goals) await entityChanged({ db }, { workspaceId: row.workspaceId, id: `cycle-goal:${goal.id}`, event: "component.set", search: { title: goal.title, body: `${goal.area} · ${row.name}`, by, updatedAt: new Date() } });
}

// ── Importing a sprint sheet ────────────────────────────────────────────

export interface SheetGoal {
	area: string;
	title: string;
	driver: string | null;
	contributors: string[];
	informed: string[];
	effort: number | null;
	impact: number | null;
}

/** Splits one CSV or TSV line, with quoted fields. */
export function splitLine(line: string, sep: string): string[] {
	const out: string[] = [];
	let field = "";
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]!;
		if (quoted) {
			if (ch === '"' && line[i + 1] === '"') (field += '"'), i++;
			else if (ch === '"') quoted = false;
			else field += ch;
		} else if (ch === '"' && field === "") quoted = true;
		else if (ch === sep) out.push(field.trim()), (field = "");
		else field += ch;
	}
	out.push(field.trim());
	return out;
}

const COLUMN: Record<string, keyof SheetGoal> = { area: "area", team: "area", goal: "title", title: "title", driver: "driver", owner: "driver", contributors: "contributors", informed: "informed", effort: "effort", impact: "impact" };
const score = (text: string | undefined): number | null => {
	const n = Number.parseInt(text ?? "", 10);
	return n >= 1 && n <= 5 ? n : null;
};
const names = (text: string | undefined): string[] => (text ?? "").split(/[,;/]/).map((s) => s.trim()).filter(Boolean);

/**
 * Reads a pasted sprint sheet: a header row, then one goal per row. Columns are matched by name (area/team,
 * goal/title, driver/owner, contributors, informed, effort, impact); a column whose header is a key date's label
 * (COB, Onward, Code freeze, End…) gives that date from its first `YYYY-MM-DD` value.
 */
export function parseSprintSheet(text: string): { goals: SheetGoal[]; milestones: Milestone[] } {
	const lines = text.split(/\r?\n/).filter((line) => line.trim());
	if (!lines.length) return { goals: [], milestones: [] };
	const sep = lines[0]!.includes("\t") ? "\t" : ",";
	const header = splitLine(lines[0]!, sep);
	const rows = lines.slice(1).map((line) => splitLine(line, sep));
	const goals: SheetGoal[] = [];
	const milestones: Milestone[] = [];
	header.forEach((name, column) => {
		if (COLUMN[name.toLowerCase()]) return;
		const on = rows.map((row) => row[column] ?? "").find((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
		if (on && name) milestones.push({ label: name, on });
	});
	let area = "";
	for (const row of rows) {
		const get = (key: keyof SheetGoal) => {
			const column = header.findIndex((name) => COLUMN[name.toLowerCase()] === key);
			return column < 0 ? undefined : row[column];
		};
		area = get("area") || area;
		const title = get("title");
		if (!title || !area) continue;
		goals.push({ area, title, driver: get("driver") || null, contributors: names(get("contributors")), informed: names(get("informed")), effort: score(get("effort")), impact: score(get("impact")) });
	}
	return { goals, milestones };
}

type TaskFields = z.infer<typeof UpdateTaskBody>;

/** Everything a task points at belongs to its workspace; the assignee can open it; its agent or rule is the workspace's. */
export async function checkTaskFields(db: Db, workspaceId: string, body: TaskFields, current?: TaskRow): Promise<void> {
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
	if (body.agent?.agentId) {
		const [row] = await db.select({ ws: workspaceAgent.workspaceId }).from(workspaceAgent).where(eq(workspaceAgent.id, body.agent.agentId));
		if (row?.ws !== workspaceId) throw bad("No such agent in this workspace.");
	}
	if (body.agent?.ruleId) {
		const [row] = await db.select({ ws: crewRule.workspaceId }).from(crewRule).where(eq(crewRule.id, body.agent.ruleId));
		if (row?.ws !== workspaceId) throw bad("No such crew rule in this workspace.");
	}
	// The description doc is linked once: another doc would orphan the text people wrote in the first.
	if (body.docId && current?.docId && body.docId !== current.docId) throw new RequestError(409, "doc_linked", "This task's description already has its doc.");
	if (body.agent?.runnerId) {
		const runnerId = body.agent.runnerId;
		const [own] = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.id, workspaceId), eq(workspace.runnerId, runnerId)));
		const [added] = own ? [own] : await db.select({ id: workspaceRunner.workspaceId }).from(workspaceRunner).where(and(eq(workspaceRunner.workspaceId, workspaceId), eq(workspaceRunner.runnerId, runnerId)));
		if (!added) throw bad("No such machine in this workspace.");
	}
	if (body.repoIds?.length) {
		const known = await db.select({ id: workspaceRepo.repoId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), inArray(workspaceRepo.repoId, body.repoIds)));
		if (new Set(known.map((row) => row.id)).size !== new Set(body.repoIds).size) throw bad("No such repository in this workspace.");
	}
}

/** Make a task: the workspace's next number, last in order. Checked first; its links and search entry written after. */
export async function createTask(db: Db, workspaceId: string, userId: string, body: z.infer<typeof CreateTaskBody>, broker?: Pick<Broker, "publish">): Promise<TaskRow> {
	await checkTaskFields(db, workspaceId, body);
	const [last] = await db.select({ n: max(task.position) }).from(task).where(eq(task.workspaceId, workspaceId));
	let row: TaskRow | undefined;
	// Two tasks made at once can want the same number: the unique index refuses one, which tries the next.
	for (let attempt = 0; !row; attempt++) {
		try {
			[row] = await db
				.insert(task)
				.values({
					workspaceId,
					number: await nextTaskNumber(db, workspaceId),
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
					agent: body.agent ?? null,
					docId: body.docId ?? null,
					repoIds: body.repoIds ?? [],
					position: (last?.n ?? -1) + 1,
					createdBy: userId,
					doneAt: body.status === "done" ? new Date() : null,
				})
				.returning();
		} catch (err) {
			if (attempt >= 4 || !String(err).includes("task_ws_number_unique")) throw err;
		}
	}
	// With a broker the item's events go out on the project topic (`item.created`, `item.moved`).
	await taskWritten(db, row, userId, broker);
	return row;
}

/** Change a task. Leaving a cycle leaves its goal too; `doneAt` follows the status. */
export async function updateTask(db: Db, row: TaskRow, userId: string, given: TaskFields, broker?: Pick<Broker, "publish">): Promise<TaskRow> {
	// Its first project starts it, as "Start now" does: a Todo task is In progress from then (the start box links it so).
	const body = given.containerId && !row.containerId && given.status === undefined && row.status === "todo" ? { ...given, status: "doing" as const } : given;
	await checkTaskFields(db, row.workspaceId, body, row);
	const leavesGoal = body.cycleId !== undefined && body.cycleId !== row.cycleId && body.cycleGoalId === undefined;
	const doneAt = body.status === undefined || body.status === row.status ? {} : { doneAt: body.status === "done" ? new Date() : null };
	const [next] = await db
		.update(task)
		.set({ ...body, ...(leavesGoal ? { cycleGoalId: null } : {}), ...doneAt })
		.where(eq(task.id, row.id))
		.returning();
	await taskWritten(db, next!, userId, broker);
	return next!;
}
