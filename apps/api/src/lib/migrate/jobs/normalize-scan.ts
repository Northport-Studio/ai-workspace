/**
 * DM3 scan (dry run): counts, per project, the stored JSON values each shared normaliser cannot read. It writes
 * nothing but its own row. A project with any unreadable value fails the job with the counts by shape (no values in
 * the message), and `item-merge` (DM11) only runs for projects whose scan is done: the gate "0 before DM11". Fix or
 * archive the rows, `resetFailed`, and the scan runs again.
 */
import { normalizeChatMeta, normalizeCommentAnchor, normalizeContainerPlan, normalizeCrew, normalizeCrewOverride, normalizeLinks, normalizeNeeds, normalizeProgress, normalizeReview, normalizeTaskAgent, tryNormalize } from "@yard/shared/normalize";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { chat, chatMessage, commentThread, container, crewRule, crewRuleOverride, project, task } from "../../../db/schema/index.ts";
import type { MigrationJob } from "../registry.ts";

const BATCH = 500;

export type ScanCounts = Record<string, number>;

/** The counts of unreadable values in one project, by `<table>.<column>`; only shapes with failures are listed. */
export async function scanProject(db: Db, projectId: string): Promise<ScanCounts> {
	const counts: ScanCounts = {};
	const check = (shape: string, ok: boolean) => {
		if (!ok) counts[shape] = (counts[shape] ?? 0) + 1;
	};

	const containers = await db.select({ id: container.id, plan: container.plan, progress: container.progress, links: container.links, linkedItems: container.linkedItems, needs: container.needs, review: container.review }).from(container).where(eq(container.workspaceId, projectId));
	for (const c of containers) {
		check("container.plan", tryNormalize(normalizeContainerPlan, c.plan).ok);
		check("container.progress", tryNormalize(normalizeProgress, c.progress).ok);
		check("container.links", tryNormalize(normalizeLinks, { links: c.links, linkedItems: c.linkedItems }).ok);
		check("container.needs", tryNormalize(normalizeNeeds, c.needs).ok);
		check("container.review", tryNormalize(normalizeReview, c.review).ok);
	}
	for (const t of await db.select({ agent: task.agent }).from(task).where(eq(task.workspaceId, projectId))) check("task.agent", tryNormalize(normalizeTaskAgent, t.agent).ok);
	for (const r of await db.select({ anchor: commentThread.anchor }).from(commentThread).where(eq(commentThread.workspaceId, projectId))) check("comment_thread.anchor", tryNormalize(normalizeCommentAnchor, r.anchor).ok);
	for (const r of await db.select({ agentIds: crewRule.agentIds, mode: crewRule.mode }).from(crewRule).where(eq(crewRule.workspaceId, projectId))) check("crew_rule.agent_ids", tryNormalize((x) => normalizeCrew(x, r.mode), r.agentIds).ok);
	const ids = containers.map((c) => c.id);
	for (let i = 0; i < ids.length; i += BATCH) {
		const rows = await db.select({ agentIds: crewRuleOverride.agentIds, mode: crewRuleOverride.mode }).from(crewRuleOverride).where(inArray(crewRuleOverride.containerId, ids.slice(i, i + BATCH)));
		for (const r of rows) check("crew_rule_override.agent_ids", tryNormalize((x) => normalizeCrewOverride(x, r.mode), r.agentIds).ok);
	}
	// Messages can be many: read them in id order, a batch at a time.
	let after = "";
	for (;;) {
		const rows = await db
			.select({ id: chatMessage.id, meta: chatMessage.meta })
			.from(chatMessage)
			.innerJoin(chat, eq(chat.id, chatMessage.chatId))
			.where(and(eq(chat.workspaceId, projectId), gt(chatMessage.id, after)))
			.orderBy(asc(chatMessage.id))
			.limit(BATCH);
		for (const r of rows) check("chat_message.meta", tryNormalize(normalizeChatMeta, r.meta).ok);
		if (rows.length < BATCH) break;
		after = rows[rows.length - 1]!.id;
	}
	return counts;
}

export const normalizeScanJob: MigrationJob = {
	name: "normalize-scan",
	scope: "project",
	async scopes({ db }) {
		const rows = await db.select({ id: project.id }).from(project);
		return rows.map((r) => r.id);
	},
	async run({ deps, scopeId, progress }) {
		const counts = await scanProject(deps.db, scopeId!);
		const bad = Object.entries(counts);
		await progress(1, 1);
		if (bad.length > 0) throw new Error(`unreadable values: ${bad.map(([shape, n]) => `${shape}=${n}`).join(", ")}`);
	},
};
