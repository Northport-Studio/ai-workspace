/**
 * What a goal's page says, from the goal as the API gives it: the five steps of its strip, its state in words, the next
 * bar's line and actions, its tabs and their counts. Pure: the page and the canvas block both read it.
 */
import type { StatusTone } from "@yard/shared/ui";
import type { GoalDto, GoalStageDto } from "#lib/state/goals.svelte.ts";

export const GOAL_STEPS = ["Goal", "Decisions", "Design", "Build in stages", "Goal met"] as const;
const PHASE_STEP: Record<GoalDto["phase"], number> = { goal: 0, decisions: 1, design: 2, build: 3, met: 4 };

export const GOAL_TABS = ["overview", "decisions", "design", "stages", "apps", "activity"] as const;
export type GoalTab = (typeof GOAL_TABS)[number];
export const GOAL_TAB_LABEL: Record<GoalTab, string> = { overview: "Overview", decisions: "Decisions", design: "Design", stages: "Stages", apps: "Apps", activity: "Activity" };

export const goalStep = (goal: Pick<GoalDto, "phase">): number => PHASE_STEP[goal.phase];

export const goalHref = (base: string, goalId: string, tab?: GoalTab): string => `${base}/g/${encodeURIComponent(goalId)}${tab ? `?tab=${tab}` : ""}`;

/** The tab a goal opens on: where its work is now. */
export function defaultTab(goal: Pick<GoalDto, "phase" | "state">): GoalTab {
	if (goal.state === "paused") return "overview";
	return goal.phase === "decisions" ? "decisions" : goal.phase === "design" ? "design" : goal.phase === "build" ? "stages" : "overview";
}

/** The stage being built (or paused), else null. */
export const runningStage = (goal: Pick<GoalDto, "stages">): GoalStageDto | null => goal.stages.find((s) => s.state === "building" || s.state === "paused") ?? null;

/** The live stages: those not rolled back. */
export const liveStages = (goal: Pick<GoalDto, "stages">): GoalStageDto[] => goal.stages.filter((s) => s.state !== "rolled-back");

/** "stage 2 of 7": the stage being built (or the last done), of the live ones. */
export function stageOf(goal: Pick<GoalDto, "stages">): { n: number; of: number } | null {
	const stages = liveStages(goal);
	if (!stages.length) return null;
	const running = runningStage(goal);
	const n = running ? stages.indexOf(running) + 1 : stages.filter((s) => s.state === "done").length;
	return { n: Math.max(1, n), of: stages.length };
}

/** The goal's state in a word, with its tone and icon: "Deciding", "Designing", "Building stage 2", "Paused". */
export function goalState(goal: GoalDto): { label: string; tone: StatusTone; icon?: "pause" | "loader" | "alert" | "check-circle" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral", icon: "pause" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger" };
	if (goal.phase === "met" || goal.state === "done") return { label: "Goal met", tone: "ok" };
	const waiting = goal.needsYou;
	if (goal.phase === "decisions") return { label: "Deciding", tone: waiting ? "warn" : "info" };
	if (goal.phase === "design") return { label: "Designing", tone: waiting ? "warn" : "info" };
	if (goal.phase === "build") {
		const at = stageOf(goal);
		return { label: at ? `Building stage ${at.n}` : "Planning stages", tone: waiting ? "warn" : "info", icon: waiting ? undefined : "loader" };
	}
	return { label: "Setting the goal", tone: "info" };
}

/** The chat column's pill: what the goal's agent waits for, or that it works. */
export function chatPill(goal: GoalDto): { label: string; tone: "warn" | "info" | "neutral" | "danger" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral" };
	if (goal.state === "error") return { label: goal.waitingFor === "stuck" ? `Stuck after ${goal.stalls} tries` : "Stopped", tone: "danger" };
	if (goal.readyToMerge !== null) return { label: "Ready to merge", tone: "warn" };
	const first = goal.waiting[0];
	if (first?.kind === "question") return { label: "Needs your answer", tone: "warn" };
	if (first?.kind === "apps" || first?.kind === "secret") return { label: "Needs your OK", tone: "warn" };
	if (first?.kind === "design") return { label: "Needs review", tone: "warn" };
	return { label: "Working", tone: "info" };
}

export type NextAction = "decide-all" | "open-screens" | "keep-design" | "review-apps" | "resume" | "run-stage" | "merge" | "open-project" | "retry";

/** "Iteration 7": the head line's count of the steps the goal was taken on; null before the first. */
export const iterationLabel = (goal: Pick<GoalDto, "iteration">): string | null => (goal.iteration ? `Iteration ${goal.iteration.index}` : null);

/** The next bar: what moves the goal on now, in one line, and the buttons for it. Null when nothing needs saying. */
export function nextBar(goal: GoalDto, now = Date.now()): { tone: "warn" | "info" | "neutral" | "ok"; label: string; text: string; actions: { id: NextAction; label: string; primary?: boolean }[]; aside?: string } | null {
	const running = runningStage(goal);
	if (goal.state === "paused") {
		const since = goal.pausedAt ? new Date(goal.pausedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
		const by = goal.pausedBy ? ` by ${goal.pausedBy.name}` : "";
		const where = running ? `, after stage ${running.index}${running.pausedAtStep !== null ? ` step ${running.pausedAtStep}` : ""}` : "";
		return { tone: "neutral", label: "Paused", text: `${since ? `Since ${since}` : "Paused"}${by}${where}. Its apps keep running; nothing is lost.`, actions: [{ id: "resume", label: "Resume", primary: true }] };
	}
	if (goal.phase === "met" || goal.state === "done") return { tone: "ok", label: "Goal met", text: "Every stage is done and its criteria are checked.", actions: [] };
	if (goal.waitingFor === "stuck")
		return { tone: "warn", label: `Stuck after ${goal.stalls} tries`, text: `The last ${goal.stalls} iterations changed nothing in goal.md, the plan or the stages. Write in the chat what should happen next, or try again.`, actions: [{ id: "retry", label: "Try again", primary: true }] };
	if (goal.state === "error") return { tone: "warn", label: "Stopped", text: "The goal agent's last turn failed. Its chat says why.", actions: [{ id: "retry", label: "Try again", primary: true }] };
	if (goal.readyToMerge !== null)
		return {
			tone: "warn",
			label: `Stage ${goal.readyToMerge} is ready to merge`,
			text: "Its project is done with every criterion ticked. Merge queues it: the merge queue pushes, opens its pull requests and merges them.",
			actions: [
				{ id: "open-project", label: "Open the project" },
				{ id: "merge", label: "Merge", primary: true },
			],
		};
	if (goal.waitingFor === "stage-question" && running)
		return { tone: "warn", label: `Stage ${running.index}'s agent asks something`, text: "Its project waits for an answer, or stopped with an error.", actions: [{ id: "open-project", label: "Open the project", primary: true }] };
	if (goal.appChanges > 0)
		return { tone: "warn", label: `${goal.appChanges} app change${goal.appChanges === 1 ? "" : "s"} to approve`, text: running ? `Stage ${running.index} waits until they are applied.` : "The goal's agent proposed them for its apps.", actions: [{ id: "review-apps", label: "Review" }] };
	if (goal.phase === "design" && goal.designRound > 0 && !goal.designKeptAt)
		return { tone: "warn", label: "Review the design", text: `Round ${goal.designRound} of the preview screens is ready to comment on.`, actions: [{ id: "open-screens", label: "Open the screens" }, { id: "keep-design", label: "Keep this design", primary: true }] };
	const open = goal.decisions?.open ?? 0;
	if (open > 0 && (goal.phase === "decisions" || goal.phase === "goal"))
		return { tone: "warn", label: `${open} open decision${open === 1 ? "" : "s"}`, text: liveStages(goal).length ? "The next stage is planned once these are answered." : "The plan is made once these are answered.", actions: [{ id: "decide-all", label: "Decide all for me" }] };
	if (running) {
		const steps = running.stepsTotal ? ` · step ${Math.min((running.stepsDone ?? 0) + 1, running.stepsTotal)} of ${running.stepsTotal}` : "";
		const done = goal.stages.filter((s) => s.state === "done");
		const last = done.at(-1);
		return { tone: "info", label: `Building stage ${running.index}`, text: `${running.currentStep ?? running.title}${steps}`, actions: [], aside: last ? `Run stage ${last.index} from ${last.tag ?? "main"} at any time` : undefined };
	}
	void now;
	return null;
}

/** What each tab counts: "41 of 58 · 3 open", "round 2", "2 of 7", "5 · 2 changed". */
export function tabCounts(goal: GoalDto, apps: number | null): Partial<Record<GoalTab, { text: string; warn?: string }>> {
	const d = goal.decisions;
	const at = stageOf(goal);
	return {
		...(d ? { decisions: { text: `${d.decided} of ${d.total - d.limits}`, ...(d.open ? { warn: `${d.open} open` } : {}) } } : {}),
		...(goal.designRound ? { design: { text: `round ${goal.designRound}` } } : {}),
		...(at ? { stages: { text: `${liveStages(goal).filter((s) => s.state === "done").length} of ${at.of}` } } : {}),
		...(apps !== null || goal.appChanges ? { apps: { text: apps !== null ? String(apps) : "", ...(goal.appChanges ? { warn: `${goal.appChanges} changed` } : {}) } } : {}),
	};
}

/** "Set by Henrik Schwebcke, 6 days ago · hearth · 31 h of agent time, $48". */
export function setByLine(goal: GoalDto, ago: (iso: string) => string, time: (ms: number) => string, cost: (usd: number) => string): string {
	const who = goal.createdBy ? `Set by ${goal.createdBy.name}, ${ago(goal.createdAt)}` : `Set ${ago(goal.createdAt)}`;
	const repos = goal.repos.map((r) => r.slug).join(", ");
	return [who, repos || null, `${time(goal.usage.agentMs)} of agent time, ${cost(goal.usage.costUsd)}`].filter(Boolean).join(" · ");
}

/** A stage's state in words, for its card: "Done", "Building", "Paused", "Waits for stage 2". */
export function stageState(stage: GoalStageDto, stages: GoalStageDto[]): { label: string; tone: StatusTone } {
	if (stage.state === "done") return { label: "Done", tone: "ok" };
	if (stage.state === "building") return { label: "Building", tone: "info" };
	if (stage.state === "paused") return { label: "Paused", tone: "neutral" };
	if (stage.state === "rolled-back") return { label: "Rolled back", tone: "neutral" };
	const before = stages.filter((s) => s.index < stage.index && s.state !== "done" && s.state !== "rolled-back").at(-1);
	return { label: before ? `Waits for stage ${before.index}` : "Planned", tone: "neutral" };
}
