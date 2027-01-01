/**
 * The run card under an agent's answer in Ask (W19): the run the message reports (`ConversationMessageDto.run`, the
 * answer's turn or the task run it started) as `TurnRunCard` props, linking to the run's page, with the research the
 * run read or cited as chips linking to each doc.
 */
import type { ConversationMessageDto, RunStatus } from "@yard/shared/contract";
import type { TurnRunResearch, TurnRunStatus } from "@yard/shared/ui";
import { agentMarkFor } from "@yard/shared/ui/objects/agent-mark.ts";
import { DEPTH_LABEL, researchHref } from "#lib/research/research.ts";

export const RUN_CARD_STATUS: Record<RunStatus, TurnRunStatus> = {
	queued: "waiting",
	moved: "waiting",
	running: "running",
	succeeded: "done",
	warning: "done",
	failed: "failed",
	cancelled: "failed",
};

export interface AskRunPlace {
	/** The org's slug. */
	org: string;
	/** The scope links are made in: a project key or `all`. */
	scope: string;
	projectId: string | null;
	keyOf: (projectId: string) => string | null;
}

export interface AskRunCard {
	agent: ReturnType<typeof agentMarkFor>;
	title: string;
	status: TurnRunStatus;
	sub: string;
	href: string;
	research: TurnRunResearch[];
}

/** A task answer is posted before its run is indexed: a run event this long after an answer with none reads again. */
const RUN_PENDING_MS = 15 * 60_000;

/**
 * A run event concerns the conversation: it is the run an answer shows (its status or research changed), or an
 * answer from the last minutes has no run yet (a task's run starting).
 */
export function runConcerns(messages: readonly Pick<ConversationMessageDto, "byAgent" | "run" | "createdAt">[], runId: string, now = Date.now()): boolean {
	return messages.some((m) => m.byAgent && (m.run ? m.run.id === runId : now - Date.parse(m.createdAt) < RUN_PENDING_MS));
}

/** The card for a message's run; null when it reports none. */
export function askRunCard(message: Pick<ConversationMessageDto, "run" | "agent">, at: AskRunPlace): AskRunCard | null {
	const run = message.run;
	if (!run) return null;
	const n = run.research.length;
	return {
		agent: agentMarkFor(message.agent?.provider ?? "claude"),
		title: run.title || `Run #${run.number}`,
		status: RUN_CARD_STATUS[run.status],
		sub: [`Run #${run.number}`, n ? `${n} research doc${n === 1 ? "" : "s"} used` : ""].filter(Boolean).join(" · "),
		href: `/${at.org}/${at.scope}/runs/${encodeURIComponent(run.id)}`,
		research: run.research.map((r) => ({ id: r.id, title: r.title, href: researchHref(r, at), label: `${DEPTH_LABEL[r.layer]} · v${r.version}` })),
	};
}
