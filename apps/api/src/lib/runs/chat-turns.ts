import { eq } from "drizzle-orm";
import type { AppDeps } from "../../deps.ts";
import { item } from "../../db/schema/item.ts";
import { reportRun, type RunStatus } from "./ingest.ts";
import { chatNames, UNNAMED_TURN } from "./query.ts";

/** What the run index needs of a live chat turn (lib/chat/engine `LiveTurn`). */
export type TurnForRun = {
	turnId: string;
	userId: string;
	startedAt: number;
	chat: { id: string; workspaceId: string; containerId: string | null; itemId: string | null };
	agent: { accountId?: string | null } | null;
	usage?: { inputTokens: number; outputTokens: number; costUsd: number | null };
	runnerId?: string | null;
};

/**
 * The agent run row of one chat turn (W40 source `chat_turn`): written when the turn starts and when it ends. The item
 * is the chat's own, or the one whose container the chat works in, and names the run; without one the chat does.
 */
export async function reportTurnRun(deps: Pick<AppDeps, "db" | "broker">, turn: TurnForRun, status: RunStatus): Promise<void> {
	const { chat } = turn;
	const about = chat.itemId ? eq(item.id, chat.itemId) : chat.containerId ? eq(item.containerId, chat.containerId) : null;
	const [it] = about ? await deps.db.select({ id: item.id, title: item.title }).from(item).where(about).limit(1) : [];
	const title = it?.title || (await chatNames(deps.db, [chat.id])).get(chat.id);
	const ended = status !== "running" && status !== "queued";
	await reportRun(deps, {
		sourceTable: "chat_turn",
		sourceId: `${chat.id}:${turn.turnId}`,
		kind: "agent",
		projectId: chat.workspaceId,
		status,
		itemId: it?.id ?? null,
		title: title || UNNAMED_TURN,
		agentAccountId: turn.agent?.accountId ?? null,
		startedBy: turn.userId,
		startedAt: new Date(turn.startedAt),
		machineId: turn.runnerId ?? null,
		location: turn.runnerId ? "remote" : "local",
		...(ended && turn.usage ? { tokensIn: Math.round(turn.usage.inputTokens), tokensOut: Math.round(turn.usage.outputTokens), costCents: turn.usage.costUsd == null ? null : Math.round(turn.usage.costUsd * 100) } : {}),
	});
}
