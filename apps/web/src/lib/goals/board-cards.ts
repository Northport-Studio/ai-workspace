/**
 * What a goal's board shows: each card as the API gives it, in the words and buttons of its card, and what dropping a card
 * on another column does. Pure and tested on its own: the drag and the buttons read the same table.
 */
import type { components } from "@yard/shared/client";
import type { BoardCardAction, BoardCardItem, IconName, StatusTone } from "@yard/shared/ui";
import type { GoalDto } from "#lib/state/goals.svelte.ts";

export type GoalBoardDto = components["schemas"]["GoalBoard"];
export type GoalBoardCardDto = components["schemas"]["GoalBoardCard"];
export type GoalProjectCardDto = components["schemas"]["GoalProjectCard"];
export type BoardColumnId = keyof GoalBoardDto["columns"];

/** The columns: their name, the shorter one of the phone's switch, and the status icon by the name. */
export const BOARD_COLUMNS: { id: BoardColumnId; title: string; short: string; icon: IconName; tone: StatusTone }[] = [
	{ id: "forYou", title: "For you", short: "For you", icon: "alert", tone: "warn" },
	{ id: "nextUp", title: "Next up", short: "Next", icon: "clock", tone: "neutral" },
	{ id: "working", title: "Working", short: "Working", icon: "loader", tone: "ok" },
	{ id: "done", title: "Done", short: "Done", icon: "check-circle", tone: "ok" },
];

/** Working while the goal is held (paused, stalled): what is in it waits. */
export const PAUSED_COLUMN = { title: "Paused", short: "Paused", icon: "pause" as IconName, tone: "neutral" as StatusTone };

export type BoardActionId = "approve-plan" | "edit-plan" | "not-now" | "bring-back" | "merge" | "see-report" | "send-back" | "open" | "connect" | "yes" | "no" | "talk" | "keep" | "undo" | "apply" | "reject" | "answer" | "set-secret";

export interface ProjectExtras {
	/** Its latest screenshot. */
	picture?: string | null;
	/** It wrote a report.md. */
	report?: boolean;
	/** "atlas, Claude working". */
	working?: string | null;
	/** Its base branch, for "Into …". */
	into?: string | null;
	/** Its plan's open criteria. */
	plan?: string[];
	/** The agent at work on it: `claude`. */
	agent?: string | null;
	/** "Oct 30": when it was merged or closed. */
	at?: string | null;
	/** The goal is held: what works waits. */
	held?: boolean;
}

const act = (id: BoardActionId, label: string, quiet = false): BoardCardAction => ({ id, label, ...(quiet ? { quiet } : {}) });
const firstLine = (text: string): string => text.split("\n").find((line) => line.trim())?.trim() ?? "";

function planList(card: GoalProjectCardDto, extras: ProjectExtras): BoardCardItem["list"] {
	const total = card.criteria.total;
	const lines = extras.plan?.length ? extras.plan.slice(0, 4) : total ? [`${total} criteria to meet`] : [];
	return lines.length ? { lines } : undefined;
}

/** A project's card, by its column and why it is there. */
export function projectCard(card: GoalProjectCardDto, column: BoardColumnId, extras: ProjectExtras = {}): BoardCardItem {
	const base = { id: card.id, title: card.title, openable: true, movable: true, report: !!extras.report, picture: extras.picture ?? undefined };
	const kind = card.research ? { label: "Research", icon: "search" as const } : { label: "Project", icon: "layers" as const };
	if (card.reason === "no_account")
		return { ...base, label: "No account", icon: "alert", tone: "warn", body: card.blockedReason ?? "Nobody has an agent account available for this project.", actions: [act("connect", "Connect an account"), act("approve-plan", "Try again"), act("not-now", "Not now", true)] };
	if (card.reason === "plan")
		return { ...base, label: card.research ? "Research plan" : "Plan", icon: "note", body: "Read the plan before it starts.", list: planList(card, extras), actions: [act("approve-plan", "Approve plan"), act("edit-plan", "Edit"), act("not-now", "Later")] };
	if (card.reason === "ready")
		return { ...base, label: "Review", icon: "eye", mono: extras.into ? `Into ${extras.into}` : undefined, actions: [act("merge", "Approve"), act("see-report", "See report"), act("send-back", "Send back")] };
	if (column === "nextUp")
		return { ...base, ...kind, body: card.deferred ? "Put off until someone brings it back" : card.approvedBy ? `Approved by ${card.approvedBy.name}, waits for room` : undefined, actions: card.deferred ? [act("bring-back", "Bring back")] : [] };
	if (column === "done") return { ...base, label: card.status === "done" ? "Merged" : "Closed", icon: "check-circle", body: extras.at ?? undefined, movable: false, actions: [] };
	if (card.agentState === "awaiting_input" || card.agentState === "error")
		return { ...base, label: "Asks for help", icon: "alert", tone: "warn", body: card.agentState === "error" ? "Its last turn failed." : "Its agent waits for an answer.", actions: [act("open", "Open")] };
	const step = card.criteria.total ? `${card.criteria.done} of ${card.criteria.total} met` : null;
	if (extras.held) return { ...base, ...kind, body: step ? `Paused at ${step}` : "Paused", actions: [] };
	return { ...base, ...kind, agent: extras.agent ?? undefined, body: [extras.working, step].filter(Boolean).join(", ") || undefined, actions: [] };
}

/** The card of anything on the board that is not a project. */
export function otherCard(card: Exclude<GoalBoardCardDto, GoalProjectCardDto>, goalDocId: string | null): BoardCardItem {
	if (card.kind === "decision") return { id: card.id, label: "Decision", icon: "alert", title: card.key, body: [card.value, card.why].filter(Boolean).join(", ") || undefined, actions: [act("yes", "Yes"), act("no", "No"), act("talk", "Talk it through")] };
	if (card.kind === "doc_edit") return { id: card.id, label: card.docId === goalDocId ? "Goal doc edit" : "Doc edit", icon: "file-text", title: firstLine(card.after) || "Takes this out", body: card.before ? `Was: ${firstLine(card.before)}` : undefined, movable: true, actions: [act("keep", "Keep"), act("undo", "Undo")] };
	return { id: card.id, label: "App change", icon: "globe", title: `${card.change === "add" ? "New app" : "Change"} ${card.name}`, body: card.why ?? `In ${card.repo}`, list: card.lines.length ? { heading: "What changes", lines: card.lines.slice(0, 4).map((line) => `${line.op} ${line.key}: ${line.text}`) } : undefined, movable: true, actions: [act("apply", "Apply"), act("reject", "Reject")] };
}

/** What waits for a person that is no card from the API: the agent's question, a secret without a value. */
export function waitingCards(goal: Pick<GoalDto, "waiting">): BoardCardItem[] {
	return goal.waiting.flatMap((item, index): BoardCardItem[] => {
		if (item.kind === "question") return [{ id: `waiting:question:${index}`, label: "Question", icon: "alert", title: item.title, body: item.detail, actions: [act("answer", "Answer")] }];
		if (item.kind === "secret") return [{ id: `waiting:secret:${item.name ?? index}`, label: "Secret", icon: "key", title: item.title, body: item.detail, actions: [act("set-secret", "Set it")] }];
		return [];
	});
}

/** The button a drop stands for: the same action with the same result. Null: this drop means nothing. */
export function dropAction(card: GoalBoardCardDto, from: BoardColumnId, to: BoardColumnId): BoardActionId | "move" | null {
	if (from === to) return card.kind === "project" ? "move" : null;
	if (card.kind === "project") {
		if (card.reason === "no_account" && to === "working") return "approve-plan";
		if (to === "working") return card.reason === "plan" || from === "nextUp" ? "approve-plan" : null;
		if (to === "nextUp") return from === "done" ? null : "not-now";
		if (to === "done") return card.reason === "ready" ? "merge" : null;
		return card.deferred ? "bring-back" : null;
	}
	if (to !== "done") return null;
	return card.kind === "doc_edit" ? "keep" : card.kind === "app" ? "apply" : null;
}

/** Why a drop means nothing, said to the person. */
export function dropRefusal(card: GoalBoardCardDto, to: BoardColumnId): string {
	if (card.kind !== "project") return "Use the buttons on this card.";
	if (to === "done") return "Only a project ready to merge can go to Done.";
	if (to === "working") return "Only a project with a plan to approve can start.";
	return "This card cannot go there.";
}

/** "4 of 8, then work pauses". */
export const reviewNote = (board: Pick<GoalBoardDto, "reviewCount" | "reviewCap">): string => `${board.reviewCount} of ${board.reviewCap}, then work pauses`;
