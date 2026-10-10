/*
 * How far a project is and what its agent is doing, in the words the sidebar, the toolbar and the canvas card use.
 * Plain logic, so it can be tested on its own.
 */
import { summarizeProgress, type ProgressSummary } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { openCriteriaCount } from "@yard/shared/ui/app/container-status.ts";
import { stepText } from "./working-steps.ts";

type ContainerDto = components["schemas"]["Container"];

/**
 * What the agent is doing right now, as one line: the step it is on, else the task of its plan it works at,
 * else nothing. The spec page, the toolbar and the canvas block show this line; the sidebar row shows `workingCaption()`.
 */
export function activityLine(container: ContainerDto): string | null {
	if (container.agentState !== "running") return null;
	if (container.activity?.text) return container.activity.text;
	const file = fileProgress(container);
	if (file?.current) return file.current.text || null;
	const plan = container.plan ?? [];
	const at = plan.find((step) => step.status === "in_progress");
	return (at && stepText(at)) || null;
}

/**
 * The agent is at work on the project: a turn of its own runs, or work it left running in the box still does.
 * Neither reads as stopped, and nothing is merged or closed meanwhile.
 */
export function agentAtWork(container: ContainerDto): boolean {
	return container.agentState === "running" || container.agentState === "background";
}

/** "12 min", "1 h 05 min": how long background work has run. */
function ranFor(startedAt: string, now: number): string {
	const minutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
	if (minutes < 1) return "<1 min";
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/**
 * The work the agent left running in the box, in a few words: "In background: bun run e2e · 12 min", and "+1 more"
 * for the others (the oldest is named). Null while nothing runs in the background.
 */
export function backgroundCaption(container: ContainerDto, now = Date.now()): string | null {
	if (container.agentState !== "background") return null;
	const running = (container.background ?? []).filter((p) => p.state === "running");
	const first = running[0];
	if (!first) return "In background";
	const command = first.command.length > 60 ? `${first.command.slice(0, 59)}…` : first.command;
	return `In background: ${command}, ${ranFor(first.startedAt, now)}${running.length > 1 ? `, +${running.length - 1} more` : ""}`;
}

/** What the agent is doing, in the words the toolbar and the canvas block use. Null when it is idle. */
export function agentLine(container: ContainerDto): string | null {
	if (container.agentState === "background") return backgroundCaption(container);
	if (container.agentState !== "running") return null;
	const live = activityLine(container);
	if (container.status === "creating") return live ?? (container.flow === "direct" ? "Setting up" : "Agent writing spec.md");
	if (container.status === "done") return live ? `${live}, was done` : "Agent working, was done";
	// Between tools, the progress file says where the work is.
	const file = container.status === "ready" && !container.activity?.text ? fileProgress(container) : null;
	if (file) return `Agent running, step ${Math.min(file.total, file.done + 1)}/${file.total}${file.current ? `: ${file.current.text}` : ""}`;
	if (live) return live;
	if (container.status !== "ready") return "Agent running";
	const plan = container.plan;
	if (plan.length === 0) return "Agent running";
	const current = plan.findIndex((step) => step.status !== "completed");
	return `Agent running, step ${Math.min(plan.length, (current < 0 ? plan.length - 1 : current) + 1)}/${plan.length}`;
}

/** What the status label needs of a project's criteria (`containerStatusInfo`): N/M · K OPEN until they are ticked or accepted. */
export function statusCriteria(container: ContainerDto): { done: number; total: number; accepted: boolean } {
	return { done: container.criteria.done, total: container.criteria.total, accepted: !!container.criteria.acceptedAt };
}

/** Criteria a done project still has open that nobody accepted: what holds its merge back. 0 otherwise. */
export function openCriteria(container: ContainerDto): number {
	return container.status === "done" ? openCriteriaCount(statusCriteria(container)) : 0;
}

/** How far a project's work is, for its row in the sidebar. */
export interface ContainerProgress {
	done: number;
	total: number;
	/** Whole percent done, 0–100. */
	percent: number;
	/** What is counted: the agent's progress file, else its CLI's task list, else (without either) the criteria ticked in the spec. */
	source: "file" | "plan" | "criteria";
	/** The task the agent is on, while it works (or the step it is stuck on, when it is blocked). */
	current: string | null;
	/** From a progress file with phases: the phase the work is in, of how many. */
	phase: { current: number; total: number; title: string } | null;
	/** The progress file says the agent is blocked (`state: blocked`, or a step marked `[!]`). */
	blocked: boolean;
}

/** The project's progress file, summed up; null without one, or with no steps in it. */
function fileProgress(container: ContainerDto): ProgressSummary | null {
	if (!container.progress) return null;
	const summary = summarizeProgress(container.progress);
	return summary.total > 0 ? summary : null;
}

/**
 * Progress of a project that is being worked on (or is done): the steps of the agent's progress file
 * (`.yard/progress.md`, across all its phases), else its CLI's task list as completed/total, else the spec's
 * acceptance criteria. A done project counts its criteria whenever the spec has any: the list only drives progress
 * while the work is under way, so a later chat turn cannot make a finished project look unfinished. Its progress file
 * still counts while the agent is at it again, or when the file says it is blocked.
 * Null when there is nothing to count yet.
 */
export function containerProgress(container: ContainerDto): ContainerProgress | null {
	if (container.status !== "ready" && container.status !== "done") return null;
	const byCriteria = container.status === "done" && container.criteria.total > 0;
	const working = container.agentState === "running";
	// On a done project the file still counts while a follow-up turn works through it, or when it says it is stuck.
	const summary = fileProgress(container);
	const file = summary && (!byCriteria || working || summary.blocked) ? summary : null;
	if (file) {
		const stuck = file.blocked ? container.progress!.phases.flatMap((phase) => phase.steps).find((step) => step.status === "blocked") : undefined;
		const current = working ? (file.current?.text ?? null) : file.blocked ? (stuck?.text ?? container.progress!.lastAction ?? file.current?.text ?? null) : null;
		return { done: file.done, total: file.total, percent: Math.round((file.done / file.total) * 100), source: "file", current: current || null, phase: file.phase, blocked: file.blocked };
	}
	const plan = container.plan ?? [];
	if (plan.length > 0 && !byCriteria) {
		const done = plan.filter((step) => step.status === "completed").length;
		const at = plan.find((step) => step.status === "in_progress") ?? plan.find((step) => step.status !== "completed");
		return { done, total: plan.length, percent: Math.round((done / plan.length) * 100), source: "plan", current: working && at ? stepText(at) || null : null, phase: null, blocked: false };
	}
	const { done, total } = container.criteria;
	if (total > 0) return { done: Math.min(done, total), total, percent: Math.round((Math.min(done, total) / total) * 100), source: "criteria", current: null, phase: null, blocked: false };
	return null;
}
