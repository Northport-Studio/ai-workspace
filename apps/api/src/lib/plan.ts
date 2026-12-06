import type { CycleDto, CycleGoalDto, Phase, TaskDto } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { and, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { container, containerRepo, cycle, cycleGoal, task, user } from "../db/schema/index.ts";
import { linksGone, syncLinks } from "./links.ts";
import { indexEntry, unindex } from "./search.ts";
import { follow, noteActivity } from "./subscriptions.ts";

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

type CycleRef = { id: string; name: string; number: number | null };
async function cycleRefs(db: Db, ids: (string | null)[]): Promise<Map<string, CycleRef>> {
	const wanted = [...new Set(ids.filter((id): id is string => !!id))];
	if (!wanted.length) return new Map();
	const rows = await db.select({ id: cycle.id, name: cycle.name, number: cycle.number }).from(cycle).where(inArray(cycle.id, wanted));
	return new Map(rows.map((row) => [row.id, row]));
}

/** Per cycle: the tasks that rolled over into it and are still there, by the cycle they came from (the largest group). */
async function rolledIn(db: Db, cycleIds: string[]): Promise<Map<string, { count: number; from: CycleRef }>> {
	const out = new Map<string, { count: number; from: CycleRef }>();
	if (!cycleIds.length) return out;
	const rows = await db
		.select({ cycleId: task.cycleId, fromId: task.rolledFromCycleId, n: sql<number>`count(*)::int` })
		.from(task)
		.where(and(inArray(task.cycleId, cycleIds), isNotNull(task.rolledFromCycleId)))
		.groupBy(task.cycleId, task.rolledFromCycleId);
	const refs = await cycleRefs(db, rows.map((row) => row.fromId));
	for (const row of rows) {
		const from = row.fromId ? refs.get(row.fromId) : undefined;
		if (!row.cycleId || !from || (out.get(row.cycleId)?.count ?? 0) >= row.n) continue;
		out.set(row.cycleId, { count: row.n, from });
	}
	return out;
}

export async function cycleDtos(db: Db, rows: CycleRow[]): Promise<CycleDto[]> {
	if (!rows.length) return [];
	const goals = await db.select().from(cycleGoal).where(inArray(cycleGoal.cycleId, rows.map((row) => row.id))).orderBy(cycleGoal.position);
	const who = await people(db, goals.flatMap((goal) => [goal.driverId, ...goal.contributorIds, ...goal.informedIds]));
	const { byCycle, byGoal } = await counts(db, rows.map((row) => row.id));
	const rolled = await rolledIn(db, rows.map((row) => row.id));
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
		number: row.number,
		scheduled: row.scheduled,
		startsOn: row.startsOn,
		endsOn: row.endsOn,
		phases: row.phases,
		rolledOverAt: row.rolledOverAt?.toISOString() ?? null,
		rolledIn: rolled.get(row.id) ?? null,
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
	const froms = await cycleRefs(db, rows.map((row) => row.rolledFromCycleId));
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
			rolledFrom: (row.rolledFromCycleId && froms.get(row.rolledFromCycleId)) || null,
			rolledCount: row.rolledCount,
			project: project
				? { ...project, pulls: pulls.filter((pull) => pull.containerId === project.id && pull.number && pull.url && pull.state).map((pull) => ({ number: pull.number!, url: pull.url!, state: pull.state! })) }
				: null,
			position: row.position,
			createdBy: person(row.createdBy),
			createdAt: row.createdAt.toISOString(),
			doneAt: row.doneAt?.toISOString() ?? null,
		};
	});
}

/** The next task number of a workspace. Two at once: the unique index refuses one, and it is retried. */
export async function nextTaskNumber(db: Db, workspaceId: string): Promise<number> {
	const [row] = await db.select({ n: max(task.number) }).from(task).where(eq(task.workspaceId, workspaceId));
	return (row?.n ?? 0) + 1;
}

/** A task's links (from its text, and `started_from` its project) and its search entry. */
export async function taskWritten(db: Db, row: TaskRow, userId: string | null): Promise<void> {
	const key = `task:${row.id}`;
	const targets = [...referencesOfMarkdown(row.body ?? "").map((ref) => ({ key: entityKey(ref) })), ...(row.containerId ? [{ key: `project:${row.containerId}`, relation: "started_from" as const }] : [])];
	await syncLinks(db, { workspaceId: row.workspaceId, originKey: key, fromKey: key, targets, userId });
	const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.createdBy));
	await indexEntry(db, { workspaceId: row.workspaceId, key, kind: "task", title: `${taskRef(row.number)} ${row.title}`, body: row.body ?? "", by: author?.name ?? null, updatedAt: new Date() });
	await follow(db, { workspaceId: row.workspaceId, userId: row.createdBy, key, reason: "owner", seen: true });
	await noteActivity(db, { workspaceId: row.workspaceId, key, by: userId });
}

export async function taskRemoved(db: Db, row: TaskRow): Promise<void> {
	await linksGone(db, row.workspaceId, `task:${row.id}`);
	await unindex(db, row.workspaceId, `task:${row.id}`);
}

/** A cycle's search entry: its name, phases and goals; and who follows it (its maker), and that it changed (by `userId`). */
export async function cycleWritten(db: Db, row: CycleRow, userId: string | null = null): Promise<void> {
	await follow(db, { workspaceId: row.workspaceId, userId: row.createdBy, key: `cycle:${row.id}`, reason: "owner", seen: true });
	await noteActivity(db, { workspaceId: row.workspaceId, key: `cycle:${row.id}`, by: userId });
	const goals = await db.select().from(cycleGoal).where(eq(cycleGoal.cycleId, row.id));
	const body = [`${row.startsOn} – ${row.endsOn}`, ...row.phases.map((p) => `${p.name} ${p.from}${p.to ? ` – ${p.to}` : ""}`), ...goals.map((goal) => `${goal.area}: ${goal.title}`)].join("\n");
	const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.createdBy));
	await indexEntry(db, { workspaceId: row.workspaceId, key: `cycle:${row.id}`, kind: "cycle", title: row.name, body, by: author?.name ?? null, updatedAt: new Date() });
	for (const goal of goals) await indexEntry(db, { workspaceId: row.workspaceId, key: `cycle-goal:${goal.id}`, kind: "cycle-goal", title: goal.title, body: `${goal.area} · ${row.name}`, by: author?.name ?? null, updatedAt: new Date() });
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
function splitLine(line: string, sep: string): string[] {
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
 * goal/title, driver/owner, contributors, informed, effort, impact); any other column (a key date: Code freeze,
 * Demo…) becomes a point of the cycle on its first `YYYY-MM-DD` value.
 */
export function parseSprintSheet(text: string): { goals: SheetGoal[]; points: Phase[] } {
	const lines = text.split(/\r?\n/).filter((line) => line.trim());
	if (!lines.length) return { goals: [], points: [] };
	const sep = lines[0]!.includes("\t") ? "\t" : ",";
	const header = splitLine(lines[0]!, sep);
	const rows = lines.slice(1).map((line) => splitLine(line, sep));
	const goals: SheetGoal[] = [];
	const points: Phase[] = [];
	header.forEach((name, column) => {
		if (COLUMN[name.toLowerCase()]) return;
		const on = rows.map((row) => row[column] ?? "").find((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
		if (on && name) points.push({ id: `s${points.length + 1}`, kind: "point", name: name.slice(0, 60), from: on });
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
	return { goals, points };
}
