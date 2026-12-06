import type { PlanScheduleBody, PlanScheduleDto, ScheduleRule } from "@yard/shared/contract";
import { addDays, applyTemplate, cycleAt, cycleName, describe, toTemplate, type CycleSpan } from "@yard/shared/plan";
import { and, asc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { cycle, planSchedule, task } from "../db/schema/index.ts";
import type { CycleRow } from "./plan.ts";

/**
 * Cycles from a workspace's schedule: `ensureCycles` makes the current cycle and the next two, and moves the open
 * tasks of cycles that ended on (or to the Backlog). It is idempotent and runs under a per-workspace lock, from
 * the cycles list and from the hourly `PlanJobs`.
 */

export type ScheduleRow = typeof planSchedule.$inferSelect;
/** Tasks that are not finished. */
export const OPEN_STATUSES = ["todo", "doing", "review"] as const;
/** The current cycle and this many after it always exist. */
const AHEAD = 2;

export const todayUtc = (now = new Date()): string => now.toISOString().slice(0, 10);

export function ruleOf(row: ScheduleRow): ScheduleRule {
	return { cadence: row.cadence, every: row.every, weekday: row.weekday, monthDay: row.monthDay, nth: (row.nth as ScheduleRule["nth"]) ?? null, anchorOn: row.anchorOn };
}

export function scheduleDto(row: ScheduleRow): PlanScheduleDto {
	const rule = ruleOf(row);
	return { rule, nameStyle: row.nameStyle, unfinished: row.unfinished, phaseTemplate: row.phaseTemplate, nextNumber: row.nextNumber, summary: describe(rule), updatedAt: row.updatedAt.toISOString() };
}

const lock = (tx: Db, workspaceId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`plan-schedule:${workspaceId}`}))`);

/** The workspace's scheduled cycles that are not archived, in date order. */
const scheduledCycles = (tx: Db, workspaceId: string) =>
	tx
		.select()
		.from(cycle)
		.where(and(eq(cycle.workspaceId, workspaceId), eq(cycle.scheduled, true), isNull(cycle.archivedAt)))
		.orderBy(asc(cycle.startsOn));

/**
 * The span the schedule gives the cycle that contains `day`, cut so it does not overlap the scheduled cycles
 * around it (after a change of schedule, the first new cycle starts the day after the current one ends).
 */
function fit(rule: ScheduleRule, day: string, existing: CycleRow[]): CycleSpan {
	const span = cycleAt(rule, day);
	let { startsOn, endsOn } = span;
	for (const c of existing) {
		if (c.endsOn < day && c.endsOn >= startsOn) startsOn = addDays(c.endsOn, 1);
		if (c.startsOn > day && c.startsOn <= endsOn) endsOn = addDays(c.startsOn, -1);
	}
	return { startsOn, endsOn };
}

/** Makes the current cycle and the next two, then rolls over the cycles that ended. True when anything changed. */
export async function ensureCycles(db: Db, workspaceId: string, today = todayUtc()): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [schedule] = await tx.select().from(planSchedule).where(eq(planSchedule.workspaceId, workspaceId));
		if (!schedule) return false;
		await lock(tx, workspaceId);
		const rule = ruleOf(schedule);
		const existing = await scheduledCycles(tx, workspaceId);
		let number = schedule.nextNumber;
		let changed = false;
		let day = today;
		for (let i = 0; i <= AHEAD; i++) {
			let here = existing.find((c) => c.startsOn <= day && c.endsOn >= day);
			if (!here) {
				const span = fit(rule, day, existing);
				[here] = await tx
					.insert(cycle)
					.values({ workspaceId, kind: "cycle", scheduled: true, number, name: cycleName(schedule.nameStyle, number, span), ...span, phases: applyTemplate(schedule.phaseTemplate, span), createdBy: schedule.updatedBy })
					.returning();
				existing.push(here!);
				existing.sort((a, b) => a.startsOn.localeCompare(b.startsOn));
				number++;
				changed = true;
			}
			day = addDays(here!.endsOn, 1);
		}
		if (number !== schedule.nextNumber) await tx.update(planSchedule).set({ nextNumber: number }).where(eq(planSchedule.workspaceId, workspaceId));
		if (await rollOver(tx, schedule, existing, today)) changed = true;
		return changed;
	});
}

/** Applies "Unfinished tasks" to every scheduled cycle that ended and was not rolled over yet, oldest first. */
async function rollOver(tx: Db, schedule: ScheduleRow, cycles: CycleRow[], today: string): Promise<boolean> {
	const ended = cycles.filter((c) => c.endsOn < today && !c.rolledOverAt);
	for (const from of ended) {
		const open = and(eq(task.cycleId, from.id), inArray(task.status, [...OPEN_STATUSES]));
		if (schedule.unfinished === "roll") {
			const next = cycles.find((c) => c.startsOn > from.endsOn);
			if (next) {
				// Goals belong to a cycle, so a task leaves its goal behind.
				await tx
					.update(task)
					.set({ cycleId: next.id, cycleGoalId: null, rolledFromCycleId: from.id, rolledCount: sql`${task.rolledCount} + 1` })
					.where(open);
			}
		} else if (schedule.unfinished === "backlog") {
			await tx.update(task).set({ cycleId: null, cycleGoalId: null, rolledFromCycleId: null }).where(open);
		}
		await tx.update(cycle).set({ rolledOverAt: new Date() }).where(eq(cycle.id, from.id));
	}
	return ended.length > 0;
}

/**
 * Sets a workspace's schedule. A change applies from the next cycle on: the current cycle stays, and scheduled
 * cycles that have not started are given the new dates in order (their tasks, goals and phases go with them).
 */
export async function saveSchedule(db: Db, workspaceId: string, body: PlanScheduleBody, userId: string, today = todayUtc()): Promise<ScheduleRow> {
	return db.transaction(async (tx) => {
		await lock(tx, workspaceId);
		const [before] = await tx.select().from(planSchedule).where(eq(planSchedule.workspaceId, workspaceId));
		let nextNumber = body.nextNumber ?? before?.nextNumber;
		if (nextNumber === undefined) {
			const [last] = await tx.select({ n: max(cycle.number) }).from(cycle).where(eq(cycle.workspaceId, workspaceId));
			nextNumber = (last?.n ?? 0) + 1;
		}
		const values = {
			cadence: body.rule.cadence,
			every: body.rule.every,
			weekday: body.rule.weekday,
			monthDay: body.rule.monthDay,
			nth: body.rule.nth,
			anchorOn: body.rule.anchorOn,
			nameStyle: body.nameStyle,
			unfinished: body.unfinished,
			phaseTemplate: body.phaseTemplate,
			nextNumber,
			updatedBy: userId,
			updatedAt: new Date(),
		};
		const [row] = await tx
			.insert(planSchedule)
			.values({ workspaceId, ...values })
			.onConflictDoUpdate({ target: planSchedule.workspaceId, set: values })
			.returning();
		if (before) await redraw(tx, row!, today);
		return row!;
	});
}

/** Gives the scheduled cycles that have not started the new schedule's dates and names, in order. */
async function redraw(tx: Db, schedule: ScheduleRow, today: string): Promise<void> {
	const rule = ruleOf(schedule);
	const cycles = await scheduledCycles(tx, schedule.workspaceId);
	const started = cycles.filter((c) => c.startsOn <= today);
	const future = cycles.filter((c) => c.startsOn > today);
	let day = started.length ? addDays(started[started.length - 1]!.endsOn, 1) : addDays(today, 1);
	for (const row of future) {
		const span = fit(rule, day, started);
		const phases = applyTemplate(toTemplate(row.phases, row), span).map((p, i) => ({ ...p, id: row.phases[i]?.id ?? p.id }));
		const name = row.number === null ? row.name : cycleName(schedule.nameStyle, row.number, span);
		await tx.update(cycle).set({ ...span, name, phases }).where(eq(cycle.id, row.id));
		started.push({ ...row, ...span });
		day = addDays(span.endsOn, 1);
	}
}

/** Puts back the open tasks that rolled over from `fromId` and were not moved by a person since. Returns how many. */
export async function undoRollover(db: Db, fromId: string): Promise<number> {
	const moved = await db
		.update(task)
		.set({ cycleId: fromId, rolledFromCycleId: null, rolledCount: sql`greatest(${task.rolledCount} - 1, 0)` })
		.where(and(eq(task.rolledFromCycleId, fromId), inArray(task.status, [...OPEN_STATUSES])))
		.returning({ id: task.id });
	return moved.length;
}

/** Workspaces with a schedule, for the hourly job. */
export async function scheduledWorkspaces(db: Db): Promise<string[]> {
	const rows = await db.select({ id: planSchedule.workspaceId }).from(planSchedule);
	return rows.map((r) => r.id);
}
