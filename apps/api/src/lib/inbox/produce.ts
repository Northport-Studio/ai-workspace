/**
 * Inbox producers (plan W, W28): one function per source, each a `deliver` with the thread's source, subject key and
 * recipients. They replace the old notification list: `notify` (lib/notify.ts) still writes its row for the toasts and
 * the email switches, and hands the same thing to `fromNotification` here, so every agent question, error and done,
 * monitor and conflict lands in the Inbox; `settleSubject` settles both. Failures are logged and never fail the
 * action that caused them.
 */
import { and, eq, isNull } from "drizzle-orm";
import { inboxThread } from "../../db/schema/inbox.ts";
import { project } from "../../db/schema/project.ts";
import { deliver, settle, type Delivery, type InboxDeps, type Recipient } from "./deliver.ts";
import type { ThreadRow } from "./query.ts";

type Base = { projectId: string | null; title: string; body: string; href: string; subjectKey?: string | null; aboutItemId?: string | null; labels?: string[]; said?: string | null };

/** What an agent's notice is about: its item, the agent (`claude`) and what it said in full. */
export interface NotificationAbout {
	itemId: string | null;
	agent: string | null;
	said?: string | null;
}

async function orgOf(deps: InboxDeps, projectId: string | null): Promise<string | null> {
	if (!projectId) return null;
	const [p] = await deps.db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	return p?.orgId ?? null;
}

async function produce(deps: InboxDeps, source: ThreadRow["source"], b: Base, recipients: Recipient[], extra: Partial<Delivery> = {}): Promise<ThreadRow | null> {
	try {
		const orgId = extra.orgId ?? (await orgOf(deps, b.projectId));
		if (!orgId || !recipients.length) return null;
		const { thread } = await deliver(deps, {
			orgId,
			projectId: b.projectId,
			source,
			sourceRef: b.href,
			subject: b.title,
			preview: b.body,
			recipients,
			subjectKey: b.subjectKey ?? null,
			aboutItemId: b.aboutItemId ?? null,
			message: { kind: "event", bodyText: b.said?.trim() || b.body, event: { source, href: b.href } },
			...extra,
			labels: [...(b.labels ?? []), ...(extra.labels ?? [])],
		});
		return thread;
	} catch (err) {
		console.error(JSON.stringify({ tag: "inbox_produce_failed", source, error: String(err instanceof Error ? err.message : err) }));
		return null;
	}
}

const to = (userIds: string[], reason: Recipient["reason"] = "recipient"): Recipient[] => [...new Set(userIds)].map((userId) => ({ userId, reason }));

/** An agent asks for an answer, a plan approval or a review (`needs_input`). */
export const agentNeedsInput = (deps: InboxDeps, userId: string, b: Base) => produce(deps, "agent", b, to([userId], "owner"), { status: "waiting_us" });
/** An agent finished. Work on an item waits for its person's review; anything else is only told. */
export const agentDone = (deps: InboxDeps, userId: string, b: Base) => produce(deps, "agent", b, to([userId], "owner"), { status: b.aboutItemId ? "waiting_us" : "done" });
/** An agent stopped on an error. */
export const agentError = (deps: InboxDeps, userId: string, b: Base) => produce(deps, "agent", b, to([userId], "owner"), { labels: ["error"] });
/** Someone @-mentioned these people. */
export const mention = (deps: InboxDeps, userIds: string[], b: Base) => produce(deps, "mention", b, to(userIds, "mentioned"));
/** A comment on something these people follow or own. */
export const comment = (deps: InboxDeps, userIds: string[], b: Base) => produce(deps, "comment", b, to(userIds, "subscribed"));
/** A review was requested (GitHub webhook). */
export const reviewRequested = (deps: InboxDeps, userIds: string[], b: Base) => produce(deps, "review", b, to(userIds, "assigned"), { status: "waiting_us" });
/** Tests or CI failed, or passed again (settles the failure thread by its key). */
export const ciResult = (deps: InboxDeps, userIds: string[], b: Base & { passed: boolean }) =>
	b.passed && b.subjectKey ? settleKey(deps, b.projectId, b.subjectKey).then(() => null) : produce(deps, "ci", b, to(userIds, "owner"), { labels: ["failed"] });
/** An automation's "post to inbox" step. */
export const automationPost = (deps: InboxDeps, userIds: string[], b: Base, orgId?: string) => produce(deps, "automation", b, to(userIds, "rule"), orgId ? { orgId } : {});
/** An agent proposes something (a project, a task, a change) to confirm or decline. */
export const proposal = (deps: InboxDeps, userIds: string[], b: Base, offers: Delivery["offers"] = []) => produce(deps, "proposal", b, to(userIds, "owner"), { offers, status: "waiting_us" });
/** A sync or merge conflict that needs a person. */
export const conflict = (deps: InboxDeps, userIds: string[], b: Base) => produce(deps, "conflict", b, to(userIds, "owner"), { status: "waiting_us" });
/** Something changed on a thing these people follow. */
export const follow = (deps: InboxDeps, userIds: string[], b: Base) => produce(deps, "follow", b, to(userIds, "subscribed"));
/** A monitor or system notice. */
export const systemNotice = (deps: InboxDeps, userIds: string[], b: Base) => produce(deps, "system", b, to(userIds));

/** What `notify` hands over: its kind picks the producer. */
export function fromNotification(deps: InboxDeps, input: { userId: string; workspaceId: string | null; kind: "needs_input" | "done" | "error" | "monitor"; title: string; body: string; href: string; subject?: string; about?: NotificationAbout }): Promise<ThreadRow | null> {
	const b: Base = { projectId: input.workspaceId, title: input.title, body: input.body, href: input.href, subjectKey: input.subject ?? null, aboutItemId: input.about?.itemId ?? null, labels: input.about?.agent ? [`agent:${input.about.agent}`] : [], said: input.about?.said };
	switch (input.kind) {
		case "needs_input":
			return agentNeedsInput(deps, input.userId, b);
		case "done":
			return agentDone(deps, input.userId, b);
		case "error":
			return agentError(deps, input.userId, b);
		case "monitor":
			return systemNotice(deps, [input.userId], b);
	}
}

async function settleKey(deps: InboxDeps, projectId: string | null, subjectKey: string): Promise<number> {
	const orgId = await orgOf(deps, projectId);
	return orgId ? settle(deps, orgId, subjectKey) : 0;
}

/** The thing a subject asked for was done: the Inbox threads with that key are settled in every org that has one. */
export async function settleSubject(deps: InboxDeps, subjectKey: string, orgId?: string | null): Promise<number> {
	try {
		if (orgId) return await settle(deps, orgId, subjectKey);
		const orgs = await deps.db.selectDistinct({ orgId: inboxThread.orgId }).from(inboxThread).where(and(eq(inboxThread.subjectKey, subjectKey), isNull(inboxThread.settledAt)));
		let n = 0;
		for (const o of orgs) n += await settle(deps, o.orgId, subjectKey);
		return n;
	} catch (err) {
		console.error(JSON.stringify({ tag: "inbox_settle_failed", subjectKey, error: String(err instanceof Error ? err.message : err) }));
		return 0;
	}
}
