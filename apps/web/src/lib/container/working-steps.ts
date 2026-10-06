/*
 * The one line a project's sidebar row shows while its agent works: the working step (the step of its progress file,
 * else the task of its plan in progress, or the spec draft), else what the agent is doing. Plain logic, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { summarizeProgress } from "@yard/shared";
import { rowActivityText } from "@yard/shared/chat";

type ContainerDto = components["schemas"]["Container"];
type PlanStep = ContainerDto["plan"][number];

/** A step's words. The agent's task list calls them `content`; the API has also sent them as `text`. */
export const stepText = (step: PlanStep): string => ((step as { text?: string }).text ?? (step as { content?: string }).content ?? "").trim();

/**
 * The working step while the agent runs: the progress file's step, else the plan's task, "writing spec.md" / "setting up"
 * while the project is created, else the live line without the `cd <dir> &&` of a command. A live line that is only a
 * `cd` gives way to the newest finished step that says more, else "working". Null while the agent does not run.
 */
export function workingCaption(container: ContainerDto): string | null {
	if (container.agentState !== "running") return null;
	const plan = container.plan ?? [];
	const at = container.status === "ready" || container.status === "done" ? (plan.find((step) => step.status === "in_progress") ?? plan.find((step) => step.status !== "completed")) : undefined;
	const file = container.progress && (container.status === "ready" || container.status === "done") ? summarizeProgress(container.progress).current?.text : undefined;
	return file || (at && stepText(at)) || (container.status === "creating" ? (container.flow === "direct" ? "setting up" : "writing spec.md") : activityCaption(container.activity));
}

/** The agent's live line as a row says it; when it says nothing (a bare `cd`), the newest finished step that does. */
function activityCaption(activity: ContainerDto["activity"]): string | null {
	if (!activity?.text) return null;
	for (const line of [activity.text, ...[...(activity.steps ?? [])].reverse()]) {
		const text = rowActivityText(line);
		if (text) return text;
	}
	return "working";
}
