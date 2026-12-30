import { eq } from "drizzle-orm";
import type { AppDeps } from "../../deps.ts";
import { item } from "../../db/schema/item.ts";
import { reportRun, type RunStatus } from "./ingest.ts";

/** What the run index needs of a live chat turn (lib/chat/engine `LiveTurn`). */
export type TurnForRun = {
	turnId: string;
	userId: string;
	startedAt: number;
	chat: { id: string; workspaceId: string; containerId: string | null; itemId: string | null; title?: string | null };
	agent: { accountId?: string | null } | null;
	usage?: { inputTokens: number; outputTokens: number; costUsd: number | null };
	runnerId?: string | null;
};

/**
 * The agent run row of one chat turn (W40 source `chat_turn`): written when the turn starts and when it ends. The item
 * is the chat's own, or the one whose container the chat works in.
 */
export async function reportTurnRun(deps: Pick<AppDeps, "db" | "broker">, turn: TurnForRun, status: RunStatus): Promise<void> {
	const { chat } = turn;
	let itemId = chat.itemId;
	let title = chat.title ?? "";
	if (!itemId && chat.containerId) {
		const [it] = await deps.db.select({ id: item.id, title: item.title }).from(item).where(eq(item.containerId, chat.containerId)).limit(1);
		itemId = it?.id ?? null;
		title ||= it?.title ?? "";
	}
	const ended = status !== "running" && status !== "queued";
	await reportRun(deps, {
		sourceTable: "chat_turn",
		sourceId: `${chat.id}:${turn.turnId}`,
		kind: "agent",
		projectId: chat.workspaceId,
		status,
		itemId,
		title: title || "Agent turn",
		agentAccountId: turn.agent?.accountId ?? null,
		startedBy: turn.userId,
		startedAt: new Date(turn.startedAt),
		location: turn.runnerId ? "remote" : "local",
		...(ended && turn.usage ? { tokensIn: Math.round(turn.usage.inputTokens), tokensOut: Math.round(turn.usage.outputTokens), costCents: turn.usage.costUsd == null ? null : Math.round(turn.usage.costUsd * 100) } : {}),
	});
}
