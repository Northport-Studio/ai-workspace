import { type GoalCriterion, type GoalDecisions, type GoalDiffLine, type GoalPlan, goalConfidence } from "@yard/shared/contract";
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

/** A plan's stages with their criteria as objects. */
export function normalizePlan(plan: GoalPlan): { title: string; criteria: GoalCriterion[] }[] {
	return plan.stages.map((stage) => ({ title: stage.title, criteria: stage.criteria.map((c) => (typeof c === "string" ? { text: c } : c)) }));
}

/**
 * What changed between two plans, as lines: a new stage (`+ Stage 2: Threads`), a stage renamed (`~`), criteria added
 * to or removed from a stage (`+`/`-`), a stage dropped (`-`). Stages are matched by their place in the plan.
 */
export function planDiff(before: { title: string; criteria: GoalCriterion[] }[], after: { title: string; criteria: GoalCriterion[] }[]): GoalDiffLine[] {
	const lines: GoalDiffLine[] = [];
	const n = Math.max(before.length, after.length);
	for (let i = 0; i < n; i++) {
		const was = before[i];
		const now = after[i];
		const name = (s: { title: string }) => `Stage ${i + 1}: ${s.title}`;
		if (!was && now) {
			lines.push({ op: "+", text: `${name(now)} (${now.criteria.length} criteria)` });
			continue;
		}
		if (was && !now) {
			lines.push({ op: "-", text: name(was) });
			continue;
		}
		if (!was || !now) continue;
		if (was.title !== now.title) lines.push({ op: "~", text: `${name(was)} is now “${now.title}”` });
		const had = new Set(was.criteria.map((c) => c.text));
		const has = new Set(now.criteria.map((c) => c.text));
		const added = now.criteria.filter((c) => !had.has(c.text));
		const removed = was.criteria.filter((c) => !has.has(c.text));
		if (added.length) lines.push({ op: "+", text: `${name(now)}: ${added.map((c) => c.text).join("; ")}` });
		if (removed.length) lines.push({ op: "-", text: `${name(now)}: ${removed.map((c) => c.text).join("; ")}` });
	}
	return lines.slice(0, 40).map((l) => ({ ...l, text: l.text.slice(0, 500) }));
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

// ---- the goal driver's next step ----------------------------------------------------------------

/** Iterations in a row that may change nothing before the driver stops and the goal reads as an error. */
export const MAX_STALLS = 3;
/** A stage's project idle this long without having finished (a stopped agent, not one about to start) is stuck. */
export const STAGE_IDLE_MS = 5 * 60_000;
/** On autopilot, a design round nobody commented on for this long counts as kept. */
export const DESIGN_TIMEOUT_MS = 24 * 3_600_000;

/** A stage as the driver sees it: its state, and its project's (agent state, criteria, the PR state of each worktree repository). */
export interface StageSnapshot {
	index: number;
	state: "planned" | "building" | "paused" | "done" | "rolled-back";
	project: {
		agentState: "idle" | "running" | "awaiting_input" | "error" | "background";
		/** Its agent finished the spec (the project's status is `done`). */
		done: boolean;
		/** Criteria of its spec left open (skipped and accepted ones not counted). */
		criteriaLeft: number;
		criteriaTotal: number;
		/** One per worktree repository; null when it has no pull request yet. */
		prs: ("open" | "closed" | "merged" | null)[];
		/** It is in the workspace's merge queue (queued, merging). */
		queued: boolean;
		/** When its agent's last turn ended, or it last changed (ms). */
		idleSince: number;
	} | null;
}

/** What the driver decides from: the goal, its chat, goal.md's counts, its stages, and its last iteration. */
export interface GoalSnapshot {
	autonomy: "ask" | "autopilot";
	phase: "goal" | "decisions" | "design" | "build" | "met";
	state: "running" | "waiting" | "paused" | "done" | "error";
	closed: boolean;
	/** The kinds of what it always asks about (`merge` holds a finished stage for the person). */
	alwaysAsk: string[];
	hasRepo: boolean;
	designRound: number;
	designKept: boolean;
	/** When the design round under review was made (ms); null when not known. */
	designRoundAt: number | null;
	/** goal.md's open rows; null when it cannot be read. */
	openDecisions: number | null;
	/** Questions in the goal's chat nobody answered. */
	questions: number;
	/** App changes that wait for the person. */
	appChanges: number;
	/** A turn of the goal's chat is running or queued. */
	chatBusy: boolean;
	stages: StageSnapshot[];
	/** Criteria of the live stages, and how many are met. */
	criteria: { met: number; total: number };
	stalls: number;
	last: { reason: string; startedAt: number; ended: boolean } | null;
	now: number;
}

export type NextStep =
	| { kind: "wait"; for: "question" | "apps" | "design" | "merge" | "stage-question" | "paused" | "always-ask" | "stuck" }
	| { kind: "wake"; reason: "continue" | "design-timeout" | "stage-stuck" | "verify"; index?: number }
	| { kind: "start-stage"; index: number }
	| { kind: "finish-stage"; index: number }
	| { kind: "checkpoint"; index: number }
	| { kind: "met" }
	| { kind: "idle" };

const live = (stages: StageSnapshot[]) => stages.filter((s) => s.state !== "rolled-back");

/**
 * What moves a goal on now. Steps that need no turn come first (a merged stage is checkpointed, a finished one is
 * merged or held for the person), then what the goal waits for, then a wake of its agent with the reason. The driver
 * carries the step out; `idle` means there is nothing to do until something changes.
 */
export function nextStep(g: GoalSnapshot): NextStep {
	if (g.closed || g.state === "done") return { kind: "idle" };
	if (g.state === "paused") return { kind: "wait", for: "paused" };
	if (g.state === "error" && g.stalls >= MAX_STALLS) return { kind: "wait", for: "stuck" };
	if (g.phase === "met") return { kind: "met" };

	const stages = live(g.stages);
	const building = stages.find((s) => s.state === "building");
	if (building?.project) {
		const p = building.project;
		const own = p.prs.length > 0 ? p.prs : [];
		if (own.length && own.every((pr) => pr === "merged")) return { kind: "checkpoint", index: building.index };
		if (p.agentState === "awaiting_input" || p.agentState === "error") return { kind: "wait", for: "stage-question" };
		const finished = p.agentState === "idle" && p.done && p.criteriaLeft === 0;
		if (finished) {
			if (p.queued) return { kind: "idle" };
			if (g.autonomy === "ask" || g.alwaysAsk.includes("merge")) return { kind: "wait", for: "merge" };
			return { kind: "finish-stage", index: building.index };
		}
		// Its agent stopped with criteria left and nothing asked (done with some unticked, or idle a while without
		// finishing; a project just made is idle until its first turn): the goal's agent looks into it, once per stop.
		const stopped = p.agentState === "idle" && (p.done ? p.criteriaLeft > 0 : g.now - p.idleSince >= STAGE_IDLE_MS);
		if (stopped && !g.chatBusy && !(g.last?.reason === "stage-stuck" && g.last.startedAt >= p.idleSince)) {
			if (g.questions) return { kind: "wait", for: "question" };
			return { kind: "wake", reason: "stage-stuck", index: building.index };
		}
	}

	if (g.chatBusy) return { kind: "idle" };
	if (g.questions) return { kind: "wait", for: "question" };
	if (g.appChanges) return { kind: "wait", for: "apps" };
	if (g.designRound > 0 && !g.designKept) {
		if (g.autonomy === "autopilot" && g.designRoundAt !== null && g.now - g.designRoundAt >= DESIGN_TIMEOUT_MS) return { kind: "wake", reason: "design-timeout" };
		return { kind: "wait", for: "design" };
	}
	// A stage at work (or paused by its project) is followed above; the goal's agent waits for it.
	if (building || stages.some((s) => s.state === "paused")) return { kind: "idle" };

	// The interview: the agent asks (Ask me) or decides (Autopilot) until nothing is open and a plan is written.
	if (g.phase === "goal" || g.phase === "decisions") {
		if (g.openDecisions === null) return { kind: "idle" };
		if (g.openDecisions > 0 || !stages.length) return { kind: "wake", reason: "continue" };
	}
	// The design: its first round is drawn before any stage.
	if (g.phase === "design" && g.designRound === 0) return { kind: "wake", reason: "continue" };
	if (!stages.length) return { kind: "wake", reason: "continue" };
	const next = stages.find((s) => s.state === "planned");
	if (next) {
		if (g.autonomy === "autopilot" && g.hasRepo && (g.designRound === 0 || g.designKept)) return { kind: "start-stage", index: next.index };
		return { kind: "wake", reason: "continue" };
	}
	// Every live stage is done: one last check before the goal is met.
	if (g.last?.reason === "verify" && !g.last.ended) return { kind: "idle" };
	return { kind: "wake", reason: "verify" };
}

/** What a goal's state comes down to, for telling whether an iteration changed anything. */
export function goalFingerprint(parts: { phase: string; designRound: number; designKept: boolean; decisions: { decided: number; open: number; total: number } | null; stages: { index: number; title: string; state: string; criteria: number }[]; changes: number; health: string | null; healthText: string | null; repos: number; appChanges: number }): string {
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
