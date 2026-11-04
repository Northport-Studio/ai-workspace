/**
 * What a goal's page says, from the goal as the API gives it: its tabs, its state in words, the line over its board and
 * its chat's pill. Pure: the page, the sidebar and the canvas block read it.
 */
import type { StatusTone } from "@yard/shared/ui";
import type { GoalDto } from "#lib/state/goals.svelte.ts";

export type { GoalDto };

export const GOAL_TABS = ["board", "doc", "settings"] as const;
export type GoalTab = (typeof GOAL_TABS)[number];
export const GOAL_TAB_LABEL: Record<GoalTab, string> = { board: "Board", doc: "Doc", settings: "Settings" };

export const goalHref = (base: string, goalId: string, tab?: GoalTab): string => `${base}/g/${encodeURIComponent(goalId)}${tab && tab !== "board" ? `?tab=${tab}` : ""}`;

/** The goal's state in a word, with its tone and icon. */
export function goalState(goal: Pick<GoalDto, "state" | "needsYou" | "waitingFor" | "projects">): { label: string; tone: StatusTone; icon?: "pause" | "loader" | "alert" | "check-circle" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral", icon: "pause" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger" };
	if (goal.waitingFor === "met" || goal.state === "done") return { label: "Goal met", tone: "ok" };
	if (goal.needsYou) return { label: "Needs you", tone: "warn" };
	if (goal.projects.running) return { label: `${goal.projects.running} at work`, tone: "info", icon: "loader" };
	return { label: "Working", tone: "info", icon: "loader" };
}

/** The chat's pill: what the goal's agent waits for, or that it works. */
export function chatPill(goal: GoalDto): { label: string; tone: "warn" | "info" | "neutral" | "danger" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral" };
	if (goal.state === "error") return { label: goal.waitingFor === "stuck" ? `Stuck after ${goal.stalls} tries` : "Stopped", tone: "danger" };
	const first = goal.waiting[0];
	if (first?.kind === "question") return { label: "Needs your answer", tone: "warn" };
	if (first?.kind === "apps" || first?.kind === "secret") return { label: "Needs your OK", tone: "warn" };
	if (first) return { label: "Needs review", tone: "warn" };
	return { label: "Working", tone: "info" };
}

/** "Iteration 7": the count of the steps the goal was taken on; null before the first. */
export const iterationLabel = (goal: Pick<GoalDto, "iteration">): string | null => (goal.iteration ? `Iteration ${goal.iteration.index}` : null);

export type GoalNoticeAction = "retry" | "decide-all";

/** The line over the board when the goal is held up by more than a card: stopped, stuck, or decisions to make. */
export function goalNotice(goal: Pick<GoalDto, "state" | "waitingFor" | "stalls" | "decisions">): { tone: "warn" | "red"; text: string; action?: { id: GoalNoticeAction; label: string } } | null {
	if (goal.waitingFor === "stuck") return { tone: "red", text: `Stuck after ${goal.stalls} tries: the last iterations changed nothing. Steer it below, or try again.`, action: { id: "retry", label: "Try again" } };
	if (goal.state === "error") return { tone: "red", text: "The goal agent's last turn failed. Its chat says why.", action: { id: "retry", label: "Try again" } };
	const open = goal.decisions?.open ?? 0;
	if (open > 1) return { tone: "warn", text: `${open} open decisions. The agent can decide them and write each one down as assumed.`, action: { id: "decide-all", label: "Decide all for me" } };
	return null;
}

/** "Set by Henrik Schwebcke, 6 days ago · hearth · 31 h of agent time, $48". */
export function setByLine(goal: GoalDto, ago: (iso: string) => string, time: (ms: number) => string, cost: (usd: number) => string): string {
	const who = goal.createdBy ? `Set by ${goal.createdBy.name}, ${ago(goal.createdAt)}` : `Set ${ago(goal.createdAt)}`;
	const repos = goal.repos.map((r) => r.slug).join(", ");
	return [who, repos || null, `${time(goal.usage.agentMs)} of agent time, ${cost(goal.usage.costUsd)}`].filter(Boolean).join(" · ");
}

/** The other goals at work, in a line: "Cut support tickets by half". */
export function alsoRunning(goals: Pick<GoalDto, "id" | "title" | "state">[], current: string): string[] {
	return goals.filter((g) => g.id !== current && (g.state === "running" || g.state === "waiting")).map((g) => g.title);
}

/** Why an iteration started, in a few words. */
export const ITERATION_REASON: Record<NonNullable<GoalDto["iteration"]>["reason"], string> = {
	first: "The goal was set",
	continue: "Carried on",
	answered: "You answered",
	note: "A note from the chat",
	"design-kept": "The design was kept",
	"design-timeout": "Design kept after a day",
	"stage-start": "A stage started",
	"stage-finished": "A stage was queued for merge",
	"stage-merged": "A stage was merged",
	"stage-stuck": "A stage's project stopped",
	"project-finished": "A project finished",
	"project-stuck": "A project got stuck",
	"apps-applied": "App changes were settled",
	resumed: "Resumed",
	verify: "Checking the goal is met",
	retry: "Tried again",
};

/** How an iteration ended, in a word. */
export const ITERATION_OUTCOME: Record<NonNullable<NonNullable<GoalDto["iteration"]>["outcome"]>, string> = { progress: "moved it on", waiting: "waits for you", "no-change": "changed nothing", error: "failed" };

/** "31 h", "45 min": a goal's agent time. */
export function agentTime(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes} min`;
	const hours = ms / 3_600_000;
	return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
}

/** "$48", "$3.20": a goal's cost, as it is stored (US dollars). */
export function goalCost(usd: number): string {
	return usd >= 100 ? `$${Math.round(usd)}` : `$${usd.toFixed(usd < 10 ? 2 : 0)}`;
}
