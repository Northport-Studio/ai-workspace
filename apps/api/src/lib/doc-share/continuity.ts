/**
 * DM26: the document ids a project's rows hold keep naming a document that exists. Doc ids are not renamed by the
 * move to layout v2 (the runner keeps them in `.yard/docs.json`), so share links (`/d/<token>`, by token and doc id)
 * resolve as before. What can go stale is a reference to a canvas by its old address:
 *
 * - `ctr:<ws>:<slug>` where the container was renamed since: re-pointed at its current slug, found through the
 *   `container_slug` alias (to the container, or to the item that took it over and its container);
 * - `sheet:<ws>:<id>` where the sheet is gone or dead (kind `canvas`): re-pointed at the project's own document,
 *   `ws:<ws>`, as the docs merge does for a tab it merged (`lib/docs-merge.ts`);
 * - `chat_queue.sheet_id` naming such a sheet: cleared (the message reads its context from the project's document).
 *
 * Each old value is kept as a `legacy_archive` mark (table `<table>.<column>`, reason `leftover`) before it is
 * rewritten, so nothing is lost. Ids that do not parse and doc shares are left as they are: a share's `sheet_id` is
 * only where it was made from (the token and `doc_id` are what open it).
 */
import { docIds, parseDocId } from "@yard/shared/canvas";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { canvasSheet, chat, chatQueue, container, cronMonitor, item, legacyArchive, monitorEnvironment, project } from "../../db/schema/index.ts";
import { resolveAlias } from "../aliases.ts";

export interface ContinuityReport {
	/** Doc ids re-pointed, by `<table>.doc_id`. */
	repointed: Record<string, number>;
	/** `chat_queue.sheet_id` values cleared. */
	queueCleared: number;
	/** Doc ids that name nothing this project has and could not be re-pointed (left as they are). */
	unresolved: string[];
}

/** What a stale doc id of `projectId` should be now; the same id when it is current, null when nothing is found. */
export async function currentDocId(db: Db, at: { id: string; orgId: string }, docId: string, liveSheets: Set<string>): Promise<string | null> {
	const parsed = parseDocId(docId);
	if (!parsed || parsed.workspaceId !== at.id) return docId;
	if (parsed.sheet) return liveSheets.has(parsed.sheet) ? docId : docIds.workspace(at.id);
	if (!parsed.container) return docId;
	const [now] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, at.id), eq(container.slug, parsed.container), isNull(container.deletedAt))).limit(1);
	if (now) return docId;
	const target = await resolveAlias(db, at.orgId, "container_slug", parsed.container, at.id);
	const containerId = target?.kind === "container" ? target.id : target?.kind === "item" ? ((await db.select({ id: item.containerId }).from(item).where(eq(item.id, target.id)))[0]?.id ?? null) : null;
	if (!containerId) return null;
	const [c] = await db.select({ slug: container.slug }).from(container).where(and(eq(container.id, containerId), eq(container.workspaceId, at.id), isNull(container.deletedAt)));
	return c ? docIds.container(at.id, c.slug) : null;
}

async function keep(db: Db, at: { id: string; orgId: string }, table: string, rowId: string, value: unknown): Promise<void> {
	await db.insert(legacyArchive).values({ orgId: at.orgId, projectId: at.id, tableName: table, rowId, reason: "leftover", data: { value } }).onConflictDoNothing();
}

export async function repairDocIds(db: Db, projectId: string): Promise<ContinuityReport> {
	const report: ContinuityReport = { repointed: {}, queueCleared: 0, unresolved: [] };
	const [p] = await db.select({ id: project.id, orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) return report;
	const liveSheets = new Set((await db.select({ id: canvasSheet.id, kind: canvasSheet.kind }).from(canvasSheet).where(eq(canvasSheet.workspaceId, p.id))).filter((s) => s.kind !== "canvas").map((s) => s.id));

	for (const [name, table] of [
		["cron_monitor", cronMonitor],
		["monitor_environment", monitorEnvironment],
	] as const) {
		const rows = await db.select({ id: table.id, docId: table.docId }).from(table).where(and(eq(table.workspaceId, p.id), isNotNull(table.docId)));
		for (const r of rows) {
			const next = await currentDocId(db, p, r.docId!, liveSheets);
			if (next === r.docId) continue;
			if (next === null) {
				report.unresolved.push(r.docId!);
				continue;
			}
			await keep(db, p, `${name}.doc_id`, r.id, r.docId);
			await db.update(table).set({ docId: next }).where(and(eq(table.id, r.id), eq(table.docId, r.docId!)));
			report.repointed[`${name}.doc_id`] = (report.repointed[`${name}.doc_id`] ?? 0) + 1;
		}
	}

	const queued = await db.select({ id: chatQueue.id, sheetId: chatQueue.sheetId }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(and(eq(chat.workspaceId, p.id), isNotNull(chatQueue.sheetId)));
	const stale = queued.filter((q) => !liveSheets.has(q.sheetId!));
	for (const q of stale) await keep(db, p, "chat_queue.sheet_id", q.id, q.sheetId);
	if (stale.length) await db.update(chatQueue).set({ sheetId: null }).where(inArray(chatQueue.id, stale.map((q) => q.id)));
	report.queueCleared = stale.length;
	return report;
}
