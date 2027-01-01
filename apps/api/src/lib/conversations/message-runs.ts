/**
 * The run an agent's message reports, for its run card (Ask, W19): its `run_id` when set; else an answer names its chat turn (`agentTurnId`), so
 * its run is the `chat_turn` run of that turn; a channel message handed to an agent as a task (`taskItemId`,
 * `agentTurnId` `task_<item>`) reports the first agent run of that item from when it was handed over. With each run,
 * the research its turns read or cited in the box (`research show` / `research cite` write `research_use` rows whose
 * `run_id` is the turn), only the docs the viewer may open.
 */
import type { ConversationMessageRun, ConversationRunResearch } from "@yard/shared/contract";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { research, researchUse, run } from "../../db/schema/index.ts";
import { researchAccess } from "../research/library.ts";
import type { MessageRow } from "../conversations.ts";

type RunRow = typeof run.$inferSelect;

/** The turn id of a `chat_turn` run (`<chat>:<turn>`). */
const turnOf = (sourceId: string) => sourceId.slice(sourceId.indexOf(":") + 1);

/** A task message's run may be indexed a little before the message (Start work runs first). */
const TASK_SLACK_MS = 60_000;

export async function messageRuns(db: Db, rows: MessageRow[], viewer: string): Promise<Map<string, ConversationMessageRun>> {
	const out = new Map<string, ConversationMessageRun>();
	const agentRows = rows.filter((row) => row.agentTurnId && !row.deletedAt);
	if (!agentRows.length) return out;
	const found = new Map<string, RunRow>();

	// A message that names its run (`run_id`) shows that one.
	const named = agentRows.filter((row) => row.runId);
	if (named.length) {
		const runs = await db.select().from(run).where(inArray(run.id, [...new Set(named.map((row) => row.runId!))]));
		for (const row of named) {
			const r = runs.find((x) => x.id === row.runId);
			if (r) found.set(row.id, r);
		}
	}

	const turnRows = agentRows.filter((row) => !row.taskItemId && !found.has(row.id));
	const turnIds = [...new Set(turnRows.map((row) => row.agentTurnId!))];
	if (turnIds.length) {
		const runs = await db
			.select()
			.from(run)
			.where(and(eq(run.sourceTable, "chat_turn"), inArray(sql<string>`substr(${run.sourceId}, strpos(${run.sourceId}, ':') + 1)`, turnIds)));
		const byTurn = new Map(runs.map((r) => [turnOf(r.sourceId), r]));
		for (const row of turnRows) {
			const r = byTurn.get(row.agentTurnId!);
			if (r) found.set(row.id, r);
		}
	}

	const taskRows = agentRows.filter((row) => row.taskItemId && !found.has(row.id));
	if (taskRows.length) {
		const since = new Date(Math.min(...taskRows.map((row) => row.createdAt.getTime())) - TASK_SLACK_MS);
		const runs = await db
			.select()
			.from(run)
			.where(and(eq(run.sourceTable, "chat_turn"), inArray(run.itemId, [...new Set(taskRows.map((row) => row.taskItemId!))]), gte(run.createdAt, since)))
			.orderBy(asc(run.createdAt));
		for (const row of taskRows) {
			const from = row.createdAt.getTime() - TASK_SLACK_MS;
			const r = runs.find((x) => x.itemId === row.taskItemId && x.createdAt.getTime() >= from);
			if (r) found.set(row.id, r);
		}
	}
	if (!found.size) return out;

	const usedBy = await researchOfTurns(db, [...new Set([...found.values()].map((r) => turnOf(r.sourceId)))], viewer);
	for (const [messageId, r] of found) out.set(messageId, { id: r.id, number: r.number, title: r.title, status: r.status, research: usedBy.get(turnOf(r.sourceId)) ?? [] });
	return out;
}

/** Each turn's research uses, newest version per doc, in the order first used; only what the viewer may open. */
async function researchOfTurns(db: Db, turnIds: string[], viewer: string): Promise<Map<string, ConversationRunResearch[]>> {
	const out = new Map<string, ConversationRunResearch[]>();
	if (!turnIds.length || !viewer) return out;
	const uses = await db
		.select({ turn: researchUse.runId, version: researchUse.version, row: research })
		.from(researchUse)
		.innerJoin(research, eq(research.id, researchUse.researchId))
		.where(inArray(researchUse.runId, turnIds))
		.orderBy(asc(researchUse.at));
	const allowed = new Map<string, boolean>();
	for (const use of uses) {
		if (!allowed.has(use.row.id)) allowed.set(use.row.id, !!(await researchAccess(db, { userId: viewer }, use.row)));
		if (!allowed.get(use.row.id)) continue;
		const list = out.get(use.turn!) ?? [];
		const had = list.find((r) => r.id === use.row.id);
		if (had) had.version = Math.max(had.version, use.version);
		else list.push({ id: use.row.id, title: use.row.title, layer: use.row.layer, version: use.version, docId: use.row.docId, homeProjectId: use.row.homeProjectId });
		out.set(use.turn!, list);
	}
	return out;
}
