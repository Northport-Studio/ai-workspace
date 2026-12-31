/**
 * The sidebar's counts (plan F38): per app and view, for one scope (a project key or `all`), only over projects the
 * caller can open. The empty view `""` is the app's own count (the rail's badge). Apps that are not built yet count 0.
 *
 * Live: `watchCounts` follows the broker and, at most once a second per project and app, sends `counts` on the
 * org's channel with the counts that are the same for everyone who can see the project (open items, active,
 * backlog, running runs, Studio's new and review). Counts of one person (My items, the inbox) are not sent: the web reads them again when
 * its own events arrive.
 */
import type { OrgRole } from "@yard/shared";
import type { Counts } from "@yard/shared/contract";
import { parseTopic } from "@yard/shared/realtime";
import { and, count, eq, gte, inArray, lte, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { entity, entityComponent, feedbackEntry, inboxEntry, inboxThread, item, project, run } from "../db/schema/index.ts";
import type { Broker } from "../ws/broker.ts";
import { publishOrg } from "./realtime.ts";
import { visibleProjects } from "./object-search.ts";

/** Every place the rail can show (`apps/web/src/lib/shell/places.ts`); the ones without a counter here count 0. */
export const COUNTED_PLACES = ["home", "inbox", "items", "chat", "docs", "files", "runs", "automations", "apps", "code", "photos", "prototypes", "canvas", "feedback", "studio"] as const;

export interface CountsCaller {
	orgId: string;
	userId: string;
	orgRole: OrgRole;
}

type Counter = (db: Db, caller: CountsCaller, projectIds: string[], scoped: boolean) => Promise<Record<string, number>>;

const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);

const OPEN_ITEM = (projectIds: string[]): SQL => and(inArray(item.projectId, projectIds), isNull(item.deletedAt), ne(item.derivedStatus, "done"))!;

/**
 * Open items, and the sidebar's views of Items (`places.ts`), each with its view's own filter: Backlog in a project is
 * the Cycles page's backlog (`milestone:none is:open`, `BACKLOG_QUERY`), across all projects the list's `status:planned`.
 */
const items: Counter = async (db, caller, ids, scoped) => {
	if (!ids.length) return { "": 0, mine: 0, active: 0, backlog: 0 };
	const of = (extra?: SQL) => n(db.select({ n: count() }).from(item).where(and(OPEN_ITEM(ids), extra)));
	const [all, mine, active, backlog] = await Promise.all([
		of(),
		of(eq(item.assigneeUserId, caller.userId)),
		of(inArray(item.derivedStatus, ["needs_you", "agents_working", "queued"])),
		of(scoped ? isNull(item.milestoneId) : eq(item.derivedStatus, "planned")),
	]);
	return { "": all, mine, active, backlog };
};

/** The caller's unread inbox threads: org-wide ones always, a project's only when it is in scope. */
const inbox: Counter = async (db, caller, ids, scoped) => {
	const projectRule = scoped ? (ids.length ? inArray(inboxThread.projectId, ids) : eq(inboxThread.id, "")) : or(isNull(inboxThread.projectId), ids.length ? inArray(inboxThread.projectId, ids) : undefined);
	const unread = await n(
		db
			.select({ n: count() })
			.from(inboxEntry)
			.innerJoin(inboxThread, eq(inboxThread.id, inboxEntry.threadId))
			.where(and(eq(inboxEntry.userId, caller.userId), eq(inboxThread.orgId, caller.orgId), isNull(inboxEntry.readAt), isNull(inboxEntry.archivedAt), isNull(inboxEntry.deletedAt), or(isNull(inboxEntry.snoozedUntil), lte(inboxEntry.snoozedUntil, new Date()))!, projectRule)),
	);
	return { "": unread };
};

/** How far back a failed run still puts the rail's red dot on Runs. */
export const FAILED_RUNS_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Runs going now, and the ones that failed in the last day (the rail's red dot on Runs). */
const runs: Counter = async (db, caller, ids) => {
	if (!ids.length) return { "": 0, running: 0, failed: 0 };
	const of = (extra: SQL) => n(db.select({ n: count() }).from(run).where(and(eq(run.orgId, caller.orgId), inArray(run.projectId, ids), extra)));
	const since = new Date(Date.now() - FAILED_RUNS_WINDOW_MS);
	const [running, failed] = await Promise.all([of(inArray(run.status, ["queued", "running"])), of(and(eq(run.status, "failed"), gte(run.createdAt, since))!)]);
	return { "": running, running, failed };
};

/** Feedback nobody looked at yet (new, in the inbox): the rail's Feedback badge. A project's id is its workspace's. */
const feedback: Counter = async (db, caller, ids) => {
	if (!ids.length) return { "": 0, new: 0 };
	const fresh = await n(db.select({ n: count() }).from(feedbackEntry).where(and(eq(feedbackEntry.orgId, caller.orgId), inArray(feedbackEntry.workspaceId, ids), eq(feedbackEntry.status, "new"), isNull(feedbackEntry.archivedAt))));
	return { "": fresh, new: fresh };
};

/**
 * Studio (the mod's nav row, badge `Status.state:new`): work flagged as worth showing that nobody looked at
 * (`studio.showcase` in state `new`), and videos whose outputs changed (`studio.video` in `needs review`).
 */
const studio: Counter = async (db, caller, ids) => {
	if (!ids.length) return { "": 0, new: 0, review: 0 };
	const inState = (kind: string, state: string) =>
		n(
			db
				.select({ n: count() })
				.from(entity)
				.innerJoin(entityComponent, and(eq(entityComponent.entityId, entity.id), eq(entityComponent.type, "Status")))
				.where(and(eq(entity.orgId, caller.orgId), inArray(entity.workspaceId, ids), eq(entity.kind, kind), isNull(entity.deletedAt), sql`${entityComponent.data}->>'state' = ${state}`)),
		);
	const [fresh, review] = await Promise.all([inState("studio.showcase", "new"), inState("studio.video", "needs review")]);
	return { "": fresh + review, new: fresh, review };
};

const COUNTERS: Partial<Record<(typeof COUNTED_PLACES)[number], Counter>> = { items, inbox, runs, feedback, studio };

/** The projects a scope covers for this caller: one (null when the caller cannot open it), or all they can. */
export async function scopeProjects(db: Db, caller: CountsCaller, scope: string): Promise<string[] | null> {
	const visible = await visibleProjects(db, caller);
	if (scope === "all") return [...visible.keys()];
	const found = [...visible].find(([, p]) => p.key === scope);
	return found ? [found[0]] : null;
}

/** The counts of one app, or of every place, at a scope. Null: the scope is not a project the caller can open. */
export async function countsFor(db: Db, caller: CountsCaller, scope: string, app?: string): Promise<Counts | null> {
	const ids = await scopeProjects(db, caller, scope);
	if (!ids) return null;
	const places = app ? COUNTED_PLACES.filter((p) => p === app) : COUNTED_PLACES;
	const out: Counts = {};
	// An app nobody registered yet (a mod's, a typo) still answers: nothing to count.
	if (app && !places.length) out[app] = { "": 0 };
	for (const place of places) {
		const counter = COUNTERS[place];
		out[place] = counter ? await counter(db, caller, ids, scope !== "all") : { "": 0 };
	}
	return out;
}

/** Counts that are the same for everyone who can see the project: what the `counts` event carries. */
type LiveApp = "items" | "runs" | "studio";

async function sharedCounts(db: Db, projectId: string, app: LiveApp, orgId: string): Promise<Record<string, number>> {
	// No caller: only views that do not depend on who asks.
	const caller = { orgId, userId: "", orgRole: "member" as OrgRole };
	const all = await COUNTERS[app]!(db, caller, [projectId], true);
	const { mine: _mine, ...shared } = all;
	return shared;
}

/** At most one `counts` send a second for each project and app. */
export const COUNTS_EVERY_MS = 1000;

/**
 * Follows the broker: an item or run event of a project schedules one `counts` send for it a second later (more
 * events meanwhile join it). Returns the stop.
 */
export function watchCounts(db: Db, broker: Broker, every = COUNTS_EVERY_MS): () => void {
	const due = new Map<string, ReturnType<typeof setTimeout>>();
	const send = async (projectId: string, app: LiveApp) => {
		const [p] = await db.select({ orgId: project.orgId, key: project.key }).from(project).where(eq(project.id, projectId));
		if (!p?.key) return;
		const counts = await sharedCounts(db, projectId, app, p.orgId);
		for (const [view, value] of Object.entries(counts)) publishOrg(broker, p.orgId, "counts", { orgId: p.orgId, scope: p.key, app, view, n: value });
	};
	const note = (projectId: string, app: LiveApp) => {
		const key = `${projectId}|${app}`;
		if (due.has(key)) return;
		const timer = setTimeout(() => {
			due.delete(key);
			void send(projectId, app).catch((err) => console.error(JSON.stringify({ tag: "counts_send_failed", projectId, app, error: err instanceof Error ? err.message : String(err) })));
		}, every);
		(timer as { unref?: () => void }).unref?.();
		due.set(key, timer);
	};
	const untap = broker.tap((channel, name, payload) => {
		// A Studio entity of a project changed (`core.realtime` tells `ws:<project>`): its badge may have moved.
		if (name === "entity.changed" && channel.startsWith("ws:")) {
			if (String((payload as { kind?: string } | null)?.kind ?? "").startsWith("studio.")) note(channel.slice(3), "studio");
			return;
		}
		const topic = parseTopic(channel);
		if (!topic) return;
		if (topic.kind === "project" && name.startsWith("item.")) note(topic.id, "items");
		else if (topic.kind === "org" && (name === "run.started" || name === "run.ended")) {
			const projectId = (payload as { projectId?: string | null }).projectId;
			if (projectId) note(projectId, "runs");
		}
	});
	return () => {
		untap();
		for (const timer of due.values()) clearTimeout(timer);
		due.clear();
	};
}
