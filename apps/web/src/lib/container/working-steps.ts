/*
 * What a project's sidebar row lists while its agent works: the working step (the step of its progress file, else
 * the task of its plan in progress, or the spec draft) and the steps the agent took in it. Plain logic, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { summarizeProgress } from "@yard/shared";
import { activityText } from "@yard/shared/chat";

type ContainerDto = components["schemas"]["Container"];
type PlanStep = ContainerDto["plan"][number];

/** A step's words. The agent's task list calls them `content`; the API has also sent them as `text`. */
export const stepText = (step: PlanStep): string => ((step as { text?: string }).text ?? (step as { content?: string }).content ?? "").trim();

export interface WorkingSteps {
	/** The working step: the progress file's step, else the plan's task, "writing spec.md" / "setting up" while the project is created, else the live line. */
	caption: string | null;
	/** Steps finished in the working step, oldest first. */
	steps: string[];
	/** The step in progress; null when it is the caption or already listed as finished. */
	live: string | null;
}

/** The working step and its steps while the agent runs; all empty otherwise. */
export function workingSteps(container: ContainerDto): WorkingSteps {
	if (container.agentState !== "running") return { caption: null, steps: [], live: null };
	const plan = container.plan ?? [];
	const at = container.status === "ready" || container.status === "done" ? (plan.find((step) => step.status === "in_progress") ?? plan.find((step) => step.status !== "completed")) : undefined;
	const file = container.progress && (container.status === "ready" || container.status === "done") ? summarizeProgress(container.progress).current?.text : undefined;
	const text = container.activity?.text || null;
	const caption = file || (at && stepText(at)) || (container.status === "creating" ? (container.flow === "direct" ? "setting up" : "writing spec.md") : text);
	const steps = container.activity?.steps ?? [];
	// The live line stays on the last step begun after it ends ("Reading a.ts" beside "✓ Read a.ts"): not twice.
	const finished = steps.length > 0 && activityText({ label: steps.at(-1)!, done: false }) === text;
	return { caption, steps, live: text && text !== caption && !finished ? text : null };
}
