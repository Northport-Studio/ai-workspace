/**
 * What a goal's page says, from the goal as the API gives it: its tabs, its state in words, the line over its board and
 * its chat's pill. Pure: the page, the sidebar and the canvas block read it.
 */
import type { IconName, StatusTone } from "@yard/shared/ui";
import type { GoalDto } from "#lib/state/goals.svelte.ts";

export type { GoalDto };

export const GOAL_TABS = ["board", "doc", "settings"] as const;
export type GoalTab = (typeof GOAL_TABS)[number];
/** The views are named for what they show: the board, goal.md, and how the goal runs (its settings). */
export const GOAL_TAB_LABEL: Record<GoalTab, string> = { board: "Board", doc: "Goal doc", settings: "How it runs" };
export const GOAL_TAB_ICON: Record<GoalTab, IconName> = { board: "table", doc: "file-text", settings: "sliders" };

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

// ── The header: where the goal stands, its facts, Pause or Resume, and the bands under it ──

type GoalLine = Pick<GoalDto, "state" | "waitingFor" | "closedAt" | "projects" | "waiting" | "openQuestion" | "createdAt" | "pausedAt" | "updatedAt" | "iteration" | "iterations" | "usage" | "statement" | "budgetCents" | "pausedReason">;

const MINUTE = 60_000;
/** A goal waiting on a person with nothing moving for this long is stalled. */
export const STALL_AFTER = 10 * MINUTE;

/** "7 h 12 min", "42 min", "3 d 4 h": a span of time, to the minute. */
export function span(ms: number): string {
	const minutes = Math.max(0, Math.floor(ms / MINUTE));
	if (minutes < 60) return `${minutes} min`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
	return hours % 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${Math.floor(hours / 24)} d`;
}

/** When the goal last moved on: the end of its latest iteration that made progress, else its latest iteration's start. */
export function lastProgressAt(goal: Pick<GoalDto, "iteration" | "iterations" | "createdAt">): string {
	const moved = [...goal.iterations].reverse().find((it) => it.outcome === "progress");
	return moved?.endedAt ?? moved?.startedAt ?? goal.iteration?.startedAt ?? goal.createdAt;
}

const isMet = (goal: Pick<GoalDto, "state" | "waitingFor">) => goal.waitingFor === "met" || goal.state === "done";
const firstLine = (text: string) => text.split("\n").find((line) => line.trim())?.trim() ?? "";

/** Waits on a person's answer with nothing at work, for a while: its projects wait too, and nothing is spent. */
export function isStalled(goal: Pick<GoalDto, "state" | "waitingFor" | "closedAt" | "projects" | "iteration" | "iterations" | "createdAt">, now: number): boolean {
	if (goal.closedAt || goal.state !== "waiting" || goal.projects.running > 0) return false;
	if (goal.waitingFor !== "question" && goal.waitingFor !== "stage-question" && goal.waitingFor !== "always-ask") return false;
	return now - Date.parse(lastProgressAt(goal)) >= STALL_AFTER;
}

/** Where the goal stands, beside its name: "3 of 9 done", Stalled, Paused, Done. */
export function goalProgress(goal: GoalLine, now: number): { label: string; tone: StatusTone; icon: IconName } {
	if (goal.closedAt) return { label: "Closed", tone: "neutral", icon: "check-circle" };
	if (isMet(goal)) return { label: "Done", tone: "ok", icon: "check-circle" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger", icon: "x-circle" };
	if (isBudgetPaused(goal)) return { label: "Budget reached", tone: "warn", icon: "pause" };
	if (goal.state === "paused") return { label: "Paused", tone: "neutral", icon: "pause" };
	if (isStalled(goal, now)) return { label: "Stalled", tone: "warn", icon: "alert" };
	const { done, total } = goal.projects;
	return { label: total ? `${done} of ${total} done` : "Working", tone: "ok", icon: "loader" };
}

/** The facts under the name: how long it ran, what it spent, when it last moved on, and when it is done. */
export function goalFacts(goal: GoalLine, now: number): { key: string; label: string; value: string }[] {
	const met = isMet(goal) || !!goal.closedAt;
	const running = !met && goal.state !== "paused" && goal.state !== "error" && !isStalled(goal, now);
	const last = Date.parse(lastProgressAt(goal));
	const end = running ? now : goal.state === "paused" && goal.pausedAt ? Date.parse(goal.pausedAt) : met ? Date.parse(goal.updatedAt) : last;
	const statement = firstLine(goal.statement);
	return [
		{ key: "ran", label: running ? "Running for" : "Ran for", value: span(end - Date.parse(goal.createdAt)) },
		{ key: "spent", label: "Spent", value: goal.budgetCents == null ? goalCost(goal.usage.costUsd) : `${goalCost(goal.usage.costUsd)} of ${budgetLabel(goal.budgetCents)}` },
		{ key: "progress", label: "Last progress", value: now - last < MINUTE ? "just now" : `${span(now - last)} ago` },
		...(statement ? [{ key: "done-when", label: "Done when", value: statement }] : []),
	];
}

export interface GoalControl {
	id: "pause" | "resume";
	label: string;
	/** Off, with the reason in plain words beside the button and the longer one for a screen reader. */
	off?: { short: string; why: string };
}

/**
 * The header's one button, for any open goal: Resume while it is paused (off, and why, while the runner is offline),
 * else Pause: while it works, while it waits on your answer (stalled: pausing keeps it from carrying on once you answer),
 * and once it is met but still open. A closed goal has none.
 */
export function goalControl(goal: GoalLine, _now: number, online: boolean): GoalControl | null {
	if (goal.closedAt) return null;
	if (isBudgetPaused(goal)) return { id: "resume", label: "Resume", off: { short: "Raise to resume", why: "Resume is off until the budget is raised." } };
	if (goal.state === "paused") return online ? { id: "resume", label: "Resume" } : { id: "resume", label: "Resume", off: { short: "Runner offline", why: "Resume is off until the runner is back online." } };
	return { id: "pause", label: "Pause" };
}

/** The band over the board of a stalled goal: since when, what it waits on, and that nothing is spent meanwhile. */
export function stallText(goal: GoalLine, now: number): { lead: string; text: string } | null {
	if (!isStalled(goal, now)) return null;
	const question = (goal.openQuestion?.trim() || goal.waiting.find((item) => item.kind === "question")?.title || "").replace(/[?.]\s*$/, "");
	return {
		lead: `No progress for ${span(now - Date.parse(lastProgressAt(goal)))}.`,
		text: `The goal waits on your answer${question ? ` to “${question}?”,` : ","} and its projects are paused until you answer it under For you; nothing is spent.`,
	};
}

/** The band of a met goal: Done when holds, and what shipped, in how long, for how much. */
export function metText(goal: GoalLine): { lead: string; text: string } | null {
	if (goal.closedAt || !isMet(goal)) return null;
	const statement = firstLine(goal.statement).replace(/\.$/, "");
	const merged = goal.projects.done;
	const took = span(Date.parse(goal.updatedAt) - Date.parse(goal.createdAt));
	return { lead: statement ? `Done: ${statement}.` : "Done.", text: `${merged} ${merged === 1 ? "project" : "projects"} merged in ${took} for ${goalCost(goal.usage.costUsd)}.` };
}

// ── Its budget: what its agents may spend in all ──

/** Paused because its spend reached its budget (not by a person). */
export const isBudgetPaused = (goal: Pick<GoalDto, "state" | "pausedReason" | "closedAt">): boolean => !goal.closedAt && goal.state === "paused" && goal.pausedReason === "budget";

/** "$50", "$12.50": a budget in US cents. */
export const budgetLabel = (cents: number): string => (cents % 100 ? `$${(cents / 100).toFixed(2)}` : `$${cents / 100}`);

/** What Raise offers: the budget and about 60% more, on a round $10 ($50 → $80), and always above what was spent. */
export function suggestedBudget(budgetCents: number, spentUsd: number): number {
	const base = Math.max(budgetCents, Math.ceil(spentUsd * 100));
	return Math.ceil(Math.max(base * 1.6, base + 1_000) / 1_000) * 1_000;
}

/** The budget as typed ("80", "$80", "12.50"): cents, or null when it is empty or not an amount of at least $1. */
export function parseBudget(text: string): number | null {
	const clean = text.trim().replace(/^\$/, "").replace(/,/g, "");
	if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
	const cents = Math.round(Number(clean) * 100);
	return cents >= 100 ? cents : null;
}

/** Why a typed budget cannot be saved, in words; null when it can. */
export function budgetError(text: string, spentUsd: number): string | null {
	const cents = parseBudget(text);
	if (cents === null) return "Type an amount in dollars, $1 or more.";
	if (cents <= Math.round(spentUsd * 100)) return `It spent ${goalCost(spentUsd)} already: set more than that, or pause the goal.`;
	return null;
}

/** "Search and Presence", "Search, Presence and 2 more". */
function names(titles: string[]): string {
	if (titles.length <= 2) return titles.join(" and ");
	if (titles.length === 3) return `${titles[0]}, ${titles[1]} and ${titles[2]}`;
	return `${titles[0]}, ${titles[1]} and ${titles.length - 2} more`;
}

/**
 * The band of a goal its budget paused: what it spent of what, what is done and what waits, that nothing more is spent,
 * and the amount Raise offers. `waiting`: the titles of its projects not done yet (Next up and Working).
 */
export function budgetText(goal: GoalLine, waiting: string[]): { lead: string; text: string; raiseTo: number } | null {
	if (!isBudgetPaused(goal) || goal.budgetCents == null) return null;
	const { done, total } = goal.projects;
	const wait = waiting.length ? `; ${names(waiting)} ${waiting.length === 1 ? "waits" : "wait"}` : "";
	return { lead: `Budget reached: ${goalCost(goal.usage.costUsd)} of ${budgetLabel(goal.budgetCents)}.`, text: `${done} of ${total} done${wait}. Nothing more is spent.`, raiseTo: suggestedBudget(goal.budgetCents, goal.usage.costUsd) };
}
