import { type GoalBoardColumn, type GoalDecisions, goalConfidence, type GoalPhase, type GoalWakeReason } from "@yard/shared/contract";
import { decisionsInMarkdown } from "@yard/shared/doc";
import { cleanSlug } from "../naming.ts";

/** The areas goal.md starts with: the interview goes through them in this order. */
export const GOAL_SECTIONS = ["Product and scope", "Scale", "Data", "Hosting", "Security", "UI", "Testing", "Mobile", "Limits"] as const;

/** A goal's title from its sentence: the part before the first colon or full stop, at most 80 characters, cut at a word. */
export function goalTitle(statement: string): string {
	const line = (statement.trim().split("\n")[0] ?? "").replace(/\s+/g, " ").trim();
	const head = (line.split(/[:.!?](\s|$)/)[0] ?? line).trim() || "A goal";
	if (head.length <= 80) return head;
	const cut = head.slice(0, 79);
	const at = cut.lastIndexOf(" ");
	return `${(at > 40 ? cut.slice(0, at) : cut).replace(/[\s,;:-]+$/, "")}…`;
}

/** A goal's directory name under `goals/`: from its title, made unique with a number. */
export function goalSlug(title: string, taken: (slug: string) => boolean): string {
	const base = cleanSlug(title.toLowerCase(), 40) || "goal";
	if (!taken(base)) return base;
	for (let n = 2; n < 1000; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
	return `${base}-${Date.now().toString(36)}`;
}

/** goal.md as a new goal starts it: the sentence, then one section per area with an empty Decisions block. */
export function goalPage(statement: string): string {
	const quote = statement
		.trim()
		.split("\n")
		.map((line) => `> ${line}`.trimEnd())
		.join("\n");
	const sections = GOAL_SECTIONS.map((name) => `## ${name}\n\n\`\`\`decisions\n\`\`\``);
	return [quote, ...sections].join("\n\n");
}

/** What goal.md's Decisions blocks say, counted (see `GoalDecisions`). */
export function countDecisions(markdown: string): GoalDecisions {
	const blocks = decisionsInMarkdown(markdown);
	const sections = new Map<string, { section: string; total: number; decided: number; open: number; limits: number }>();
	const assumed: GoalDecisions["assumed"] = [];
	const openRows: GoalDecisions["openRows"] = [];
	const limitRows: GoalDecisions["limitRows"] = [];
	for (const block of blocks) {
		const counts = sections.get(block.section) ?? { section: block.section, total: 0, decided: 0, open: 0, limits: 0 };
		for (const row of block.rows) {
			const item = { section: block.section, ...row };
			counts.total++;
			if (row.state === "open") {
				counts.open++;
				openRows.push(item);
			} else if (row.state === "limit") {
				counts.limits++;
				limitRows.push(item);
			} else {
				counts.decided++;
				if (row.state === "assumed") assumed.push(item);
			}
		}
		sections.set(block.section, counts);
	}
	const all = [...sections.values()];
	const total = all.reduce((n, s) => n + s.total, 0);
	const decided = all.reduce((n, s) => n + s.decided, 0);
	const open = all.reduce((n, s) => n + s.open, 0);
	const limits = all.reduce((n, s) => n + s.limits, 0);
	const readiness = total - limits > 0 ? decided / (total - limits) : 0;
	return { total, decided, open, limits, readiness, confidence: goalConfidence(readiness), sections: all, assumed, openRows, limitRows };
}

/** Removes the `## heading` section (up to the next heading of the same or a higher level) from a Markdown page. */
export function removeSection(markdown: string, heading: string): { text: string; removed: boolean } {
	const lines = markdown.split("\n");
	const at = lines.findIndex((line) => /^#{1,6}\s/.test(line) && line.replace(/^#{1,6}\s+/, "").trim() === heading.trim());
	if (at < 0) return { text: markdown, removed: false };
	const level = lines[at]!.match(/^#+/)![0].length;
	let end = lines.length;
	let fence = false;
	for (let i = at + 1; i < lines.length; i++) {
		if (/^(```|~~~)/.test(lines[i]!)) fence = !fence;
		if (fence) continue;
		const m = lines[i]!.match(/^(#{1,6})\s/);
		if (m && m[1]!.length <= level) {
			end = i;
			break;
		}
	}
	const kept = [...lines.slice(0, at), ...lines.slice(end)];
	return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd(), removed: true };
}

/** "31 h of agent time", "45 min of agent time". */
export function agentTimeText(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes} min`;
	const hours = ms / 3_600_000;
	return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
}

// ---- the board and the goal driver's next step ---------------------------------------------------

/** Iterations in a row that may change nothing before the driver stops and the goal reads as an error. */
export const MAX_STALLS = 3;
/** A project at work whose agent is idle this long without having finished (stopped, not about to start) is stuck. */
export const PROJECT_IDLE_MS = 5 * 60_000;

/** A project of a goal as the board and the driver see it. */
export interface ProjectSnapshot {
	id: string;
	slug: string;
	title: string;
	status: "creating" | "draft" | "ready" | "done";
	agentState: "idle" | "running" | "awaiting_input" | "error" | "background";
	closed: boolean;
	/** No agent turn has run yet. */
	unstarted: boolean;
	/** Someone approved its plan. */
	approved: boolean;
	/** Not now: it stays in Next up until someone moves it. */
	deferred: boolean;
	/** Why it could not start; it is not tried again until someone acts. */
	blocked: string | null;
	/** It has a plan to approve. */
	hasPlan: boolean;
	/** Criteria of its spec left open (skipped and accepted ones not counted). */
	criteriaLeft: number;
	/** It has work that could be merged: commits, changes or a pull request in a worktree. */
	hasChanges: boolean;
	/** One per worktree; null when it has no pull request yet. */
	prs: ("open" | "closed" | "merged" | null)[];
	/** In the workspace's merge queue. */
	queued: boolean;
	/** When it last changed (ms). */
	idleSince: number;
	/** The goal's agent was told it finished (once per project). */
	toldFinished: boolean;
	/** When the goal's agent was last told it is stuck (ms). */
	toldStuckAt: number | null;
}

/** What the driver decides from. */
export interface GoalSnapshot {
	autonomy: "ask" | "autopilot";
	state: "running" | "waiting" | "paused" | "done" | "error";
	closed: boolean;
	/** The kinds of what it always asks about (`merge` holds a finished project for the person). */
	alwaysAsk: string[];
	/** goal.md's open rows; null when it cannot be read. */
	openDecisions: number | null;
	/** Questions in the goal's chat nobody answered. */
	questions: number;
	/** App changes that wait for the person. */
	appChanges: number;
	/** A turn of the goal's chat is running or queued. */
	chatBusy: boolean;
	projects: ProjectSnapshot[];
	reviewCap: number;
	concurrency: number;
	stalls: number;
	last: { reason: string; startedAt: number; ended: boolean } | null;
	now: number;
}

export type NextStep =
	| { kind: "wait"; for: "question" | "apps" | "merge" | "stage-question" | "paused" | "review" | "stuck" }
	| { kind: "wake"; reason: Extract<GoalWakeReason, "continue" | "project-finished" | "project-stuck" | "verify">; project?: string }
	| { kind: "start"; project: string }
	| { kind: "merge"; project: string }
	| { kind: "idle" };

const merged = (p: ProjectSnapshot) => p.prs.length > 0 && p.prs.every((pr) => pr === "merged");

/** The column a project's card is in, and why it is for the person to review. */
export function projectColumn(p: ProjectSnapshot, autonomy: GoalSnapshot["autonomy"]): { column: GoalBoardColumn; reason: "plan" | "ready" | "no_account" | null } {
	if (p.closed || merged(p)) return { column: "done", reason: null };
	if (p.deferred) return { column: "nextUp", reason: null };
	if (p.blocked) return { column: "forYou", reason: "no_account" };
	if (p.status === "done") {
		if (p.queued) return { column: "working", reason: null };
		return p.hasChanges ? { column: "forYou", reason: "ready" } : { column: "done", reason: null };
	}
	if (p.status === "ready" || (p.status === "creating" && !p.unstarted)) return { column: "working", reason: null };
	// A draft. Started once and stopped, approved and waiting its turn, or on autopilot: nobody is asked about its plan.
	if (p.approved || !p.unstarted || autonomy === "autopilot" || !p.hasPlan) return { column: "nextUp", reason: null };
	return { column: "forYou", reason: "plan" };
}

/** Projects with an agent at work: what `concurrency` limits. */
export const runningProjects = (g: Pick<GoalSnapshot, "projects">): ProjectSnapshot[] => g.projects.filter((p) => !p.closed && !p.deferred && (p.status === "ready" || (p.status === "creating" && !p.unstarted)));

/** Items that wait for a person's review: what `reviewCap` limits. A decisions count nobody can read counts for nothing. */
export function reviewCount(g: Pick<GoalSnapshot, "projects" | "autonomy" | "openDecisions">): number {
	const reason = (p: ProjectSnapshot) => projectColumn(p, g.autonomy).reason;
	return g.projects.filter((p) => reason(p) === "plan" || reason(p) === "ready").length + (g.openDecisions ?? 0);
}

/** A draft the driver may start now, by itself: approved (or on autopilot), never stopped by a person, not blocked. */
const startable = (p: ProjectSnapshot, autonomy: GoalSnapshot["autonomy"]) => !p.closed && !p.deferred && !p.blocked && p.status === "draft" && p.unstarted && p.agentState !== "error" && (p.approved || autonomy === "autopilot");

const finished = (p: ProjectSnapshot) => merged(p) || (p.status === "done" && p.agentState === "idle" && p.criteriaLeft === 0);

/** Its agent stopped with work left and asked nothing. A project just made is idle until its first turn, so idle alone takes a while. */
function stuck(p: ProjectSnapshot, now: number): boolean {
	if (p.agentState === "error") return true;
	if (p.agentState !== "idle") return false;
	if (p.status === "done") return p.criteriaLeft > 0;
	return p.status === "ready" && now - p.idleSince >= PROJECT_IDLE_MS;
}

/**
 * What moves a goal on now: first what needs no turn (a finished project queued on autopilot), then telling the goal's
 * agent what happened to a project, then starting approved projects up to `concurrency` and below `reviewCap`, then what
 * the goal waits for. The driver carries the step out; `idle` means nothing to do until something changes.
 */
export function nextStep(g: GoalSnapshot): NextStep {
	if (g.closed || g.state === "done") return { kind: "idle" };
	if (g.state === "paused") return { kind: "wait", for: "paused" };
	if (g.state === "error" && g.stalls >= MAX_STALLS) return { kind: "wait", for: "stuck" };

	const open = g.projects.filter((p) => !p.closed && !p.deferred);
	const toldStuck = (p: ProjectSnapshot) => p.toldStuckAt !== null && p.toldStuckAt >= p.idleSince;
	const autoMerge = g.autonomy === "autopilot" && !g.alwaysAsk.includes("merge");
	for (const p of open) if (autoMerge && !merged(p) && !p.queued && p.hasChanges && p.status === "done" && p.agentState === "idle" && p.criteriaLeft === 0 && !toldStuck(p)) return { kind: "merge", project: p.id };

	if (!g.chatBusy && !g.questions) {
		for (const p of open) if (finished(p) && !p.toldFinished) return { kind: "wake", reason: "project-finished", project: p.id };
		for (const p of open) if (stuck(p, g.now) && !merged(p) && !toldStuck(p)) return { kind: "wake", reason: "project-stuck", project: p.id };
	}

	const next = g.projects.filter((p) => startable(p, g.autonomy));
	const belowCap = g.openDecisions !== null && reviewCount(g) < g.reviewCap;
	if (next[0] && belowCap && runningProjects(g).length < g.concurrency) return { kind: "start", project: next[0].id };

	if (g.chatBusy) return { kind: "idle" };
	if (g.questions) return { kind: "wait", for: "question" };
	if (g.appChanges) return { kind: "wait", for: "apps" };
	if (runningProjects(g).length) return open.some((p) => p.agentState === "awaiting_input") ? { kind: "wait", for: "stage-question" } : { kind: "idle" };

	if (g.openDecisions === null) return { kind: "idle" };
	if (g.openDecisions > 0) return { kind: "wake", reason: "continue" };
	if (!g.projects.length) return { kind: "wake", reason: "continue" };

	const cards = g.projects.map((p) => projectColumn(p, g.autonomy));
	if (cards.some((c) => c.reason === "ready")) return { kind: "wait", for: "merge" };
	if (cards.some((c) => c.reason === "plan" || c.reason === "no_account") || next.length) return { kind: "wait", for: "review" };
	if (cards.some((c) => c.column === "working")) return { kind: "idle" };
	// Only a person brings these back.
	if (cards.some((c) => c.column === "nextUp")) return { kind: "wait", for: "review" };
	// Everything is done: one last check before the goal is met.
	if (g.last?.reason === "verify" && !g.last.ended) return { kind: "idle" };
	return { kind: "wake", reason: "verify" };
}

/** @deprecated What `Goal.phase` says for the old page, derived: nothing reads a goal's stored phase after the backfill. */
export const derivedPhase = (state: GoalSnapshot["state"], projects: number): GoalPhase => (state === "done" ? "met" : projects > 0 ? "build" : "decisions");

/** What a goal's state comes down to, for telling whether an iteration changed anything. */
export function goalFingerprint(parts: { decisions: { decided: number; open: number; total: number } | null; projects: { id: string; title: string; status: string; approved: boolean; deferred: boolean; position: number | null }[]; changes: number; health: string | null; healthText: string | null; repos: number; appChanges: number; state: string }): string {
	return JSON.stringify(parts);
}

/** Opens a message the goal driver sends its agent: the chat shows one system line for it instead of its text. */
export const GOAL_DRIVER_MARK = "<!-- yard:goal-driver -->";

/** The driver's message: the mark, the line the chat shows, then what the agent is told. */
export function driverMessage(line: string, body: string): string {
	return `${GOAL_DRIVER_MARK}\n${line.replace(/\s+/g, " ").trim()}\n\n${body.trim()}`;
}

/** The line a driver message shows in the chat. */
export function driverLine(text: string): string {
	return text.slice(GOAL_DRIVER_MARK.length).trim().split("\n")[0] ?? "";
}
