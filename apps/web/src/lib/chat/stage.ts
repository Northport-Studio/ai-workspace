/**
 * What an agent's turn is doing, in a few words, at every moment from the message being sent to the first answer: so a
 * chat, an item and an automation never look idle while one is on its way. Pure.
 */
import { activityText } from "@yard/shared/chat";
import type { ChatActivity } from "@yard/shared/contract";

export interface StageInput {
	/** The turn under way, as the chat's controller has it. */
	live: { text: string; activity: readonly ChatActivity[]; queuedPosition?: number | null; queuedReason?: "concurrency" | "load" | null } | null;
	/** Messages waiting for a turn. */
	queue: readonly { held?: boolean }[];
	running: boolean;
}

/** What a turn made shows under its answer: each card is moved after the next agent message of its chat, or stays last. */
export function cardsLast<M extends { role: string; attached?: unknown }>(messages: readonly M[]): M[] {
	const out: M[] = [];
	let cards: M[] = [];
	for (const m of messages) {
		if (m.attached) {
			cards.push(m);
			continue;
		}
		out.push(m);
		if (m.role !== "agent") continue;
		out.push(...cards);
		cards = [];
	}
	return [...out, ...cards];
}

/** The step a chat is at; null when nothing is on its way. */
export function turnStage({ live, queue, running }: StageInput): string | null {
	if (live?.queuedReason === "load") return "Waiting until the computer is less busy";
	if (live?.queuedPosition) return live.queuedPosition === 1 ? "Next in line on the computer" : `Waiting on the computer, ${live.queuedPosition - 1} ahead`;
	const step = live?.activity.findLast((a) => !a.parent);
	if (step) return activityText(step);
	if (live) return live.text ? "Writing" : "Thinking";
	if (running) return "Starting";
	if (!queue.length) return null;
	return queue.every((q) => q.held) ? "Waiting until the account has usage again" : "Sending it to the computer";
}

export interface BoxStageInput {
	/** Start work was pressed and has not answered. */
	starting: boolean;
	/** The item's status (`queued`, `agents_working`…). */
	status: string;
	/** Its box: absent while it is being made. */
	box: { status: string; repos: readonly { repoSlug: string }[] } | null;
	hasBox: boolean;
	/** What its chat is at, once there is one. */
	turn: string | null;
}

/** Where an item's agent is on the way from Start to its first words. */
export function startStage({ starting, status, box, hasBox, turn }: BoxStageInput): string {
	if (starting) return "Asking the computer to start";
	if (status === "queued" && !turn) return "Queued: it starts when an agent is free";
	if (!hasBox) return "Making its folder on the computer";
	if (!box) return "Opening its folder";
	if (box.status === "creating") return box.repos.length ? `Checking out ${box.repos.map((r) => r.repoSlug).join(", ")}` : "Setting up its folder";
	return turn ?? "Starting the agent";
}
