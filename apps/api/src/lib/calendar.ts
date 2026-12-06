import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { calendarEntry, cycle, entityLink, searchDocument, task, user } from "../db/schema/index.ts";
import { linksGone, registerLinkGuard, syncLinks, visibleKeys } from "./links.ts";
import { taskRef } from "./plan.ts";
import { indexEntry, unindex } from "./search.ts";

export type EntryRow = typeof calendarEntry.$inferSelect;
export const entryKey = (id: string): string => `calendar-entry:${id}`;

/** Whether a person may see an entry: its owner always, anyone else in the workspace only once it is shared. */
export const canSeeEntry = (row: EntryRow, userId: string): boolean => row.ownerId === userId || row.visibility === "workspace";

export async function entryDtos(db: Db, rows: EntryRow[], viewer: string): Promise<CalendarEntryDto[]> {
	const ids = [...new Set(rows.map((row) => row.ownerId))];
	const names = new Map((ids.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids)) : []).map((u) => [u.id, u.name]));
	return rows.map((row) => ({
		id: row.id,
		workspaceId: row.workspaceId,
		owner: { id: row.ownerId, name: names.get(row.ownerId) ?? "Someone" },
		title: row.title,
		notes: row.notes,
		startsAt: row.startsAt.toISOString(),
		endsAt: row.endsAt.toISOString(),
		allDay: row.allDay,
		visibility: row.visibility,
		mine: row.ownerId === viewer,
		createdAt: row.createdAt.toISOString(),
	}));
}

/**
 * An entry's links (its title and notes' mentions) and its search entry. A private entry's search entry is its
 * owner's only; its links are guarded, so the backlink on a doc or task shows only to people who may see the entry.
 */
export async function entryWritten(db: Db, row: EntryRow): Promise<void> {
	const key = entryKey(row.id);
	const text = `${row.title}\n\n${row.notes ?? ""}`;
	const targets = referencesOfMarkdown(text).map((ref) => ({ key: entityKey(ref) }));
	await syncLinks(db, { workspaceId: row.workspaceId, originKey: key, fromKey: key, targets, userId: row.ownerId });
	const [owner] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.ownerId));
	await indexEntry(db, { workspaceId: row.workspaceId, key, kind: "calendar-entry", title: row.title, body: row.notes ?? "", by: owner?.name ?? null, updatedAt: new Date(), visibleTo: row.visibility === "private" ? [row.ownerId] : null });
}

export async function entryRemoved(db: Db, row: EntryRow): Promise<void> {
	await linksGone(db, row.workspaceId, entryKey(row.id));
	await unindex(db, row.workspaceId, entryKey(row.id));
}

/** Calendar entries are private to their owner until shared: links and backlinks show them only to who may see them. */
export function registerCalendarGuard(): void {
	registerLinkGuard(["calendar-entry"], async (db, { userId, keys }) => {
		const ids = keys.map((key) => key.slice("calendar-entry:".length));
		if (!ids.length) return new Set();
		const rows = await db.select().from(calendarEntry).where(inArray(calendarEntry.id, ids));
		return new Set(rows.filter((row) => canSeeEntry(row, userId)).map((row) => entryKey(row.id)));
	});
}

/** The entries a person sees between two days (`to` included): theirs, and shared ones. */
export async function entriesBetween(db: Db, input: { workspaceId: string; userId: string; from: string; to: string; scope: "all" | "mine" | "workspace" }): Promise<EntryRow[]> {
	const start = new Date(`${input.from}T00:00:00Z`);
	const end = new Date(new Date(`${input.to}T00:00:00Z`).getTime() + 86_400_000);
	const who = input.scope === "mine" ? eq(calendarEntry.ownerId, input.userId) : input.scope === "workspace" ? eq(calendarEntry.visibility, "workspace") : or(eq(calendarEntry.ownerId, input.userId), eq(calendarEntry.visibility, "workspace"));
	// Overlapping the range: starts before its end, ends on or after its start.
	return db
		.select()
		.from(calendarEntry)
		.where(and(eq(calendarEntry.workspaceId, input.workspaceId), who, lt(calendarEntry.startsAt, end), gte(calendarEntry.endsAt, start)))
		.orderBy(calendarEntry.startsAt);
}

/**
 * What the calendar shows without storing it, between two days: key dates of cycles and events (not with `mine`),
 * the due dates of tasks assigned to the person (not with `workspace`), and the days that docs and messages the
 * person may open mention (`[[date:…]]`).
 */
export async function computedDates(db: Db, input: { workspaceId: string; userId: string; from: string; to: string; scope: "all" | "mine" | "workspace" }): Promise<CalendarDate[]> {
	const { workspaceId, userId, from, to, scope } = input;
	const dates: CalendarDate[] = [];
	if (scope !== "mine") {
		const cycles = await db
			.select()
			.from(cycle)
			.where(and(eq(cycle.workspaceId, workspaceId), isNull(cycle.archivedAt), lte(cycle.startsOn, to), gte(cycle.endsOn, from)));
		for (const row of cycles) {
			for (const p of row.phases) {
				if (p.from < from || p.from > to) continue;
				dates.push({ on: p.from, kind: p.kind, label: p.kind === "phase" ? `${p.name} starts` : p.name, at: p.at ?? null, ref: `cycle:${row.id}`, detail: row.name });
			}
		}
	}
	if (scope !== "workspace") {
		const due = await db
			.select()
			.from(task)
			.where(and(eq(task.workspaceId, workspaceId), eq(task.assigneeId, userId), isNotNull(task.dueOn), gte(task.dueOn, from), lte(task.dueOn, to)));
		for (const row of due) dates.push({ on: row.dueOn!, kind: "due", label: row.title, ref: `task:${row.id}`, detail: taskRef(row.number) });
	}
	const mentions = await db
		.select({ toKey: entityLink.toKey, fromKey: entityLink.fromKey, title: searchDocument.title })
		.from(entityLink)
		.leftJoin(searchDocument, and(eq(searchDocument.workspaceId, entityLink.workspaceId), eq(searchDocument.entityKey, entityLink.fromKey)))
		.where(and(eq(entityLink.workspaceId, workspaceId), gte(entityLink.toKey, `date:${from}`), lte(entityLink.toKey, `date:${to}`), sql`${entityLink.fromKey} not like 'calendar-entry:%'`));
	const visible = await visibleKeys(db, workspaceId, userId, mentions.map((row) => row.fromKey));
	const seen = new Set<string>();
	for (const row of mentions) {
		const on = row.toKey.slice("date:".length);
		if (!visible.has(row.fromKey) || seen.has(`${on} ${row.fromKey}`) || !/^\d{4}-\d{2}-\d{2}$/.test(on)) continue;
		seen.add(`${on} ${row.fromKey}`);
		dates.push({ on, kind: "mention", label: row.title ?? row.fromKey.split(":")[0]!, ref: row.fromKey, detail: row.fromKey.split(":")[0]! });
	}
	return dates.sort((a, b) => a.on.localeCompare(b.on) || a.kind.localeCompare(b.kind));
}
