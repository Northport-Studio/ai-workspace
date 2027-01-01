/**
 * Reading the inbox (plan W, W27). A thread is visible to a person who has a copy (`inbox_entry`), to everyone who
 * can see its project when its audience is `project`, and to every org member when it is `org`. Anything else
 * answers 404 like a missing thread, across orgs too.
 */
import { notFound, type OrgRole } from "@yard/shared";
import type { InboxEntry, InboxList, InboxMessage, InboxQuery, InboxRun, InboxThread } from "@yard/shared/contract";
import { parseFilter } from "@yard/shared/item";
import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { ApiKeyAuth } from "../api-keys.ts";
import type { Db } from "../../db/client.ts";
import { container, inboxEntry, inboxMessage, inboxThread, item, machine, project, run } from "../../db/schema/index.ts";
import { findMembership } from "../scope.ts";
import { roleThroughKey } from "../api-keys.ts";
import { workspaceAccess } from "../workspace-scope.ts";

export type ThreadRow = typeof inboxThread.$inferSelect;
export type EntryRow = typeof inboxEntry.$inferSelect;
export type MessageRow = typeof inboxMessage.$inferSelect;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export const entryDto = (e: EntryRow): InboxEntry => ({ readAt: iso(e.readAt), archivedAt: iso(e.archivedAt), folderId: e.folderId, snoozedUntil: iso(e.snoozedUntil), snoozeCondition: e.snoozeCondition ?? null, reason: e.reason });

export const threadDto = (t: ThreadRow, entry: EntryRow | null): InboxThread => ({
	id: t.id,
	orgId: t.orgId,
	projectId: t.projectId,
	source: t.source,
	sourceRef: t.sourceRef,
	subject: t.subject,
	preview: t.preview,
	status: t.status,
	ownerId: t.ownerId,
	aboutItemId: t.aboutItemId,
	replyDueAt: iso(t.replyDueAt),
	audience: t.audience,
	offers: t.offers,
	links: t.links,
	labels: t.labels,
	conversationId: t.conversationId,
	lastActivityAt: t.lastActivityAt.toISOString(),
	settledAt: iso(t.settledAt),
	createdAt: t.createdAt.toISOString(),
	entry: entry ? entryDto(entry) : null,
});

export const messageDto = (m: MessageRow): InboxMessage => ({
	id: m.id,
	threadId: m.threadId,
	kind: m.kind,
	fromAddr: m.fromAddr,
	fromName: m.fromName,
	toAddrs: m.toAddrs,
	ccAddrs: m.ccAddrs,
	subject: m.subject,
	messageId: m.messageId,
	inReplyTo: m.inReplyTo,
	bodyText: m.bodyText,
	bodyHtml: m.bodyHtmlSanitized,
	attachments: m.attachments,
	event: m.event ?? null,
	scheduledSendAt: iso(m.scheduledSendAt),
	sentAt: iso(m.sentAt),
	authorId: m.authorId,
	createdAt: m.createdAt.toISOString(),
});

export interface InboxCaller {
	userId: string;
	key?: ApiKeyAuth;
}

/** The thread and the caller's copy, if they may see it; else 404 `thread_not_found`. */
export async function visibleThread(db: Db, caller: InboxCaller, threadId: string): Promise<{ thread: ThreadRow; entry: EntryRow | null; orgRole: OrgRole; canEditProject: boolean }> {
	const [row] = await db.select({ thread: inboxThread, entry: inboxEntry }).from(inboxThread).leftJoin(inboxEntry, and(eq(inboxEntry.threadId, inboxThread.id), eq(inboxEntry.userId, caller.userId))).where(eq(inboxThread.id, threadId));
	if (!row) throw notFound("thread_not_found");
	const m = await findMembership(db, caller.userId, row.thread.orgId);
	const orgRole = m && roleThroughKey(caller.key, m.org.id, m.role);
	if (!orgRole) throw notFound("thread_not_found");
	const access = row.thread.projectId ? await workspaceAccess(db, caller.userId, row.thread.projectId, caller.key) : null;
	const entry = row.entry && !row.entry.deletedAt ? row.entry : null;
	const sees = !!entry || row.thread.audience === "org" || (row.thread.audience === "project" && !!access);
	if (!sees) throw notFound("thread_not_found");
	return { thread: row.thread, entry, orgRole, canEditProject: !!access && access.role !== "viewer" };
}

/** Projects of the org the caller can see (for `project` audience threads). */
async function visibleProjects(db: Db, caller: InboxCaller, orgId: string): Promise<string[]> {
	const rows = await db.select({ id: project.id }).from(project).where(eq(project.orgId, orgId));
	const out: string[] = [];
	for (const r of rows) if (await workspaceAccess(db, caller.userId, r.id, caller.key)) out.push(r.id);
	return out;
}

function decode(cursor: string | undefined): { at: Date; id: string } | null {
	if (!cursor) return null;
	try {
		const [at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString()) as [string, string];
		return { at: new Date(at), id };
	} catch {
		return null;
	}
}
const encode = (t: ThreadRow) => Buffer.from(JSON.stringify([t.lastActivityAt.toISOString(), t.id])).toString("base64url");

const FIELDS = new Set(["source", "status", "project", "owner", "folder", "is"]);

/**
 * The caller's inbox in an org. Views: `inbox` (not archived, not snoozed), `unread`, `archived`, `snoozed`
 * (until a later time or a condition), `waiting-us`, `waiting-client`, `all`, `sent` (threads the caller wrote in).
 * Rows carry the latest run of the item they are about (`threadRuns`). A snooze whose time has passed
 * counts as woken: no job has to clear it first.
 */
export async function listInbox(db: Db, caller: InboxCaller, orgId: string, query: InboxQuery, now = new Date()): Promise<InboxList> {
	const projects = await visibleProjects(db, caller, orgId);
	const mine = and(eq(inboxEntry.userId, caller.userId), isNull(inboxEntry.deletedAt));
	const snoozed = or(gt(inboxEntry.snoozedUntil, now), and(isNotNull(inboxEntry.snoozeCondition), isNull(inboxEntry.snoozedUntil)));
	const awake = and(or(isNull(inboxEntry.snoozedUntil), lte(inboxEntry.snoozedUntil, now)), or(isNull(inboxEntry.snoozeCondition), isNotNull(inboxEntry.snoozedUntil)));
	// Shared threads without a copy show in `all` and the waiting views; the personal views need a copy.
	const shared = or(eq(inboxThread.audience, "org"), projects.length ? and(eq(inboxThread.audience, "project"), inArray(inboxThread.projectId, projects)) : sql`false`);
	const where: (SQL | undefined)[] = [eq(inboxThread.orgId, orgId)];
	switch (query.view) {
		case "inbox":
			where.push(isNotNull(inboxEntry.userId), isNull(inboxEntry.archivedAt), awake);
			break;
		case "unread":
			where.push(isNotNull(inboxEntry.userId), isNull(inboxEntry.readAt), isNull(inboxEntry.archivedAt), awake);
			break;
		case "archived":
			where.push(isNotNull(inboxEntry.archivedAt));
			break;
		case "snoozed":
			where.push(isNotNull(inboxEntry.userId), snoozed);
			break;
		case "waiting-us":
			where.push(or(isNotNull(inboxEntry.userId), shared), eq(inboxThread.status, "waiting_us"));
			break;
		case "waiting-client":
			where.push(or(isNotNull(inboxEntry.userId), shared), eq(inboxThread.status, "waiting_client"));
			break;
		case "all":
			where.push(or(isNotNull(inboxEntry.userId), shared));
			break;
		case "sent":
			// Threads the caller wrote in (a reply, a forward), that they still see.
			where.push(or(isNotNull(inboxEntry.userId), shared), sql`exists (select 1 from ${inboxMessage} where ${inboxMessage.threadId} = ${inboxThread.id} and ${inboxMessage.authorId} = ${caller.userId})`);
			break;
	}
	if (query.folder) where.push(eq(inboxEntry.folderId, query.folder));
	const invalid: string[] = [];
	const parsed = parseFilter(query.q ?? "");
	for (const tok of parsed.tokens) {
		if (!FIELDS.has(tok.field)) {
			invalid.push(`${tok.field}:${tok.values.join(",")}`);
			continue;
		}
		const vals = tok.values.map((v) => (v === "me" ? caller.userId : v));
		const col = tok.field === "source" ? inboxThread.source : tok.field === "status" ? inboxThread.status : tok.field === "project" ? inboxThread.projectId : tok.field === "owner" ? inboxThread.ownerId : tok.field === "folder" ? inboxEntry.folderId : null;
		let cond: SQL | undefined;
		if (col) cond = inArray(col as typeof inboxThread.source, vals as never[]);
		else if (tok.field === "is") cond = or(...vals.map((v) => (v === "unread" ? isNull(inboxEntry.readAt) : v === "read" ? isNotNull(inboxEntry.readAt) : v === "settled" ? isNotNull(inboxThread.settledAt) : sql`true`)));
		if (cond) where.push(tok.negate ? sql`not (${cond})` : cond);
	}
	if (parsed.text) where.push(or(ilike(inboxThread.subject, `%${parsed.text}%`), ilike(inboxThread.preview, `%${parsed.text}%`)));
	const cur = decode(query.cursor);
	if (cur) where.push(or(lt(inboxThread.lastActivityAt, cur.at), and(eq(inboxThread.lastActivityAt, cur.at), lt(inboxThread.id, cur.id))));
	const rows = await db
		.select({ thread: inboxThread, entry: inboxEntry })
		.from(inboxThread)
		.leftJoin(inboxEntry, and(eq(inboxEntry.threadId, inboxThread.id), mine))
		.where(and(...where))
		.orderBy(desc(inboxThread.lastActivityAt), desc(inboxThread.id))
		.limit(query.limit + 1);
	const page = rows.slice(0, query.limit);
	const [unread] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(inboxEntry)
		.innerJoin(inboxThread, eq(inboxThread.id, inboxEntry.threadId))
		.where(and(eq(inboxThread.orgId, orgId), mine, isNull(inboxEntry.readAt), isNull(inboxEntry.archivedAt), awake));
	const runs = await threadRuns(db, page.map((r) => r.thread.aboutItemId).filter((id): id is string => !!id));
	return { threads: page.map((r) => ({ ...threadDto(r.thread, r.entry), run: (r.thread.aboutItemId && runs.get(r.thread.aboutItemId)) || null })), unread: unread?.n ?? 0, nextCursor: rows.length > query.limit ? encode(page.at(-1)!.thread) : null, invalid };
}

/** How far along: the progress file's steps, else the agent's plan (as the Items list's `progressOf`). */
function progressOf(c: Pick<typeof container.$inferSelect, "progress" | "plan">): number | null {
	const steps = c.progress?.phases.flatMap((phase) => phase.steps) ?? [];
	if (steps.length) return Math.round((100 * steps.filter((s) => s.status === "done").length) / steps.length);
	if (c.plan.length) return Math.round((100 * c.plan.filter((t) => t.status === "completed").length) / c.plan.length);
	return null;
}

/** "Running tests · 3 of 5": what the agent does now, and the plan's step in progress. */
function stepOf(c: Pick<typeof container.$inferSelect, "progress" | "plan">): string | null {
	const doing = c.progress?.lastAction?.replace(/\.$/, "") ?? null;
	const at = c.plan.findIndex((t) => t.status === "in_progress");
	return [doing, at >= 0 ? `${at + 1} of ${c.plan.length}` : null].filter(Boolean).join(" · ") || null;
}

/**
 * The latest run of each item (wave 18), with where it ran, how far its box is along while it runs, and the diff
 * the box made. Items without a run are left out. The caller already sees the threads, so it sees what they are about.
 */
export async function threadRuns(db: Db, itemIds: string[]): Promise<Map<string, InboxRun>> {
	const out = new Map<string, InboxRun>();
	if (itemIds.length === 0) return out;
	const rows = await db
		.selectDistinctOn([run.itemId], { itemId: run.itemId, id: run.id, number: run.number, status: run.status, machine: machine.name, boxId: container.id, progress: container.progress, plan: container.plan, additions: container.additions, deletions: container.deletions, files: container.filesChanged })
		.from(run)
		.innerJoin(item, eq(item.id, run.itemId))
		.leftJoin(machine, eq(machine.id, run.machineId))
		.leftJoin(container, eq(container.id, item.containerId))
		.where(inArray(run.itemId, [...new Set(itemIds)]))
		.orderBy(run.itemId, desc(run.number));
	for (const r of rows) {
		if (!r.itemId) continue;
		const box = r.boxId ? { progress: r.progress, plan: r.plan ?? [], additions: r.additions ?? 0, deletions: r.deletions ?? 0, files: r.files ?? 0 } : null;
		const live = r.status === "running" || r.status === "queued";
		out.set(r.itemId, { id: r.id, number: r.number, status: r.status, machine: r.machine ?? null, progress: box && live ? progressOf(box) : null, step: box && live ? stepOf(box) : null, additions: box?.additions ?? 0, deletions: box?.deletions ?? 0, files: box?.files ?? 0 });
	}
	return out;
}

export async function threadMessages(db: Db, threadId: string): Promise<InboxMessage[]> {
	const rows = await db.select().from(inboxMessage).where(eq(inboxMessage.threadId, threadId)).orderBy(asc(inboxMessage.createdAt), asc(inboxMessage.id));
	return rows.map(messageDto);
}
