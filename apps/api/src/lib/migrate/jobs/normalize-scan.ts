/**
 * DM3 scan: finds, per project, the stored JSON values each shared normaliser cannot read. It never rewrites them:
 * each one is copied, as it is, into `legacy_archive` (reason `unreadable`, `table_name` the shape such as
 * `container.plan`, `row_id` the row) so nothing is lost when the item merge (DM11) leaves that part of the item
 * empty, and a person can see and fix it later (`yard migrate check` lists them). The job then finishes: one odd row
 * must not hold a whole project's upgrade back (the old gate "0 before DM11" stopped the merge for good). `item-merge`
 * runs for projects whose scan is done.
 */
import { normalizeChatMeta, normalizeCommentAnchor, normalizeContainerPlan, normalizeCrew, normalizeCrewOverride, normalizeLinks, normalizeNeeds, normalizeProgress, normalizeReview, normalizeTaskAgent, tryNormalize } from "@yard/shared/normalize";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { chat, chatMessage, commentThread, container, crewRule, crewRuleOverride, legacyArchive, project, task } from "../../../db/schema/index.ts";
import type { MigrationJob } from "../registry.ts";

const BATCH = 500;

export type ScanCounts = Record<string, number>;
/** One value no reader takes: its shape (`<table>.<column>`), its row and the value as stored. */
export interface Unreadable {
	shape: string;
	rowId: string;
	value: unknown;
}

/** The unreadable values in one project, in scan order. */
export async function scanUnreadable(db: Db, projectId: string): Promise<Unreadable[]> {
	const out: Unreadable[] = [];
	const check = (shape: string, rowId: string, value: unknown, ok: boolean) => {
		if (!ok) out.push({ shape, rowId, value });
	};

	const containers = await db.select({ id: container.id, plan: container.plan, progress: container.progress, links: container.links, linkedItems: container.linkedItems, needs: container.needs, review: container.review }).from(container).where(eq(container.workspaceId, projectId));
	for (const c of containers) {
		check("container.plan", c.id, c.plan, tryNormalize(normalizeContainerPlan, c.plan).ok);
		check("container.progress", c.id, c.progress, tryNormalize(normalizeProgress, c.progress).ok);
		check("container.links", c.id, { links: c.links, linkedItems: c.linkedItems }, tryNormalize(normalizeLinks, { links: c.links, linkedItems: c.linkedItems }).ok);
		check("container.needs", c.id, c.needs, tryNormalize(normalizeNeeds, c.needs).ok);
		check("container.review", c.id, c.review, tryNormalize(normalizeReview, c.review).ok);
	}
	for (const t of await db.select({ id: task.id, agent: task.agent }).from(task).where(eq(task.workspaceId, projectId))) check("task.agent", t.id, t.agent, tryNormalize(normalizeTaskAgent, t.agent).ok);
	for (const r of await db.select({ id: commentThread.id, anchor: commentThread.anchor }).from(commentThread).where(eq(commentThread.workspaceId, projectId))) check("comment_thread.anchor", r.id, r.anchor, tryNormalize(normalizeCommentAnchor, r.anchor).ok);
	for (const r of await db.select({ id: crewRule.id, agentIds: crewRule.agentIds, mode: crewRule.mode }).from(crewRule).where(eq(crewRule.workspaceId, projectId))) check("crew_rule.agent_ids", r.id, r.agentIds, tryNormalize((x) => normalizeCrew(x, r.mode), r.agentIds).ok);
	const ids = containers.map((c) => c.id);
	for (let i = 0; i < ids.length; i += BATCH) {
		const rows = await db.select({ containerId: crewRuleOverride.containerId, ruleId: crewRuleOverride.ruleId, agentIds: crewRuleOverride.agentIds, mode: crewRuleOverride.mode }).from(crewRuleOverride).where(inArray(crewRuleOverride.containerId, ids.slice(i, i + BATCH)));
		for (const r of rows) check("crew_rule_override.agent_ids", `${r.containerId}:${r.ruleId}`, r.agentIds, tryNormalize((x) => normalizeCrewOverride(x, r.mode), r.agentIds).ok);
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
		for (const r of rows) check("chat_message.meta", r.id, r.meta, tryNormalize(normalizeChatMeta, r.meta).ok);
		if (rows.length < BATCH) break;
		after = rows[rows.length - 1]!.id;
	}
	return out;
}

/** The counts of unreadable values in one project, by shape; only shapes with failures are listed. */
export async function scanProject(db: Db, projectId: string): Promise<ScanCounts> {
	const counts: ScanCounts = {};
	for (const u of await scanUnreadable(db, projectId)) counts[u.shape] = (counts[u.shape] ?? 0) + 1;
	return counts;
}

/** Copies each unreadable value into `legacy_archive`, once (keyed by shape and row). Returns how many there are. */
export async function keepUnreadable(db: Db, projectId: string): Promise<number> {
	const found = await scanUnreadable(db, projectId);
	if (!found.length) return 0;
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	for (let i = 0; i < found.length; i += 200) {
		await db
			.insert(legacyArchive)
			.values(found.slice(i, i + 200).map((u) => ({ orgId: p?.orgId ?? null, projectId, tableName: u.shape, rowId: u.rowId, reason: "unreadable" as const, exportPath: null, data: { value: u.value ?? null } })))
			.onConflictDoNothing();
	}
	return found.length;
}

export const normalizeScanJob: MigrationJob = {
	name: "normalize-scan",
	scope: "project",
	async scopes({ db }) {
		const rows = await db.select({ id: project.id }).from(project);
		return rows.map((r) => r.id);
	},
	async run({ deps, scopeId, progress }) {
		await keepUnreadable(deps.db, scopeId!);
		await progress(1, 1);
	},
};
