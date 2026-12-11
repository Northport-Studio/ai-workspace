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
 * The steps being worked on as one line: the step itself, or for several at once (an agent that handed work to
 * others) all of them, "Stored width, Journeys, Docs". How many there are is in the count beside it. Null for none.
 */
export function workingLine(texts: string[]): string | null {
	const named = texts.map((text) => text.trim()).filter(Boolean);
	return named.length > 0 ? named.join(", ") : null;
}

/**
 * The working step while the agent runs: the progress file's steps in progress (else its first one not done), else
 * the plan's task, the setup step (else "writing spec.md" / "setting up") while the project is created (the setup step even before an agent runs), else the live line without the
 * `cd <dir> &&` of a command. A live line that is only a `cd` gives way to the newest finished step that says more,
 * else "working". Null while the agent does not run and nothing is set up.
 */
export function workingCaption(container: ContainerDto): string | null {
	// Its files are being removed in the background: nothing else it says holds any more.
	if (container.deletingAt) return "Deleting…";
	if (container.status === "creating" && container.setup) return container.setup;
	if (container.agentState !== "running") return null;
	const started = container.status === "ready" || container.status === "done";
	const plan = container.plan ?? [];
	const next = plan.find((step) => step.status !== "completed");
	const at = started ? (workingLine(plan.filter((step) => step.status === "in_progress").map(stepText)) ?? (next && stepText(next))) : undefined;
	const summary = container.progress && started ? summarizeProgress(container.progress) : null;
	const file = summary ? (workingLine(summary.working.map((step) => step.text)) ?? summary.current?.text) : undefined;
	return file || at || (container.status === "creating" ? (container.flow === "direct" ? "Setting up" : "Writing spec.md") : activityCaption(container.activity));
}

/** The agent's live line as a row says it; when it says nothing (a bare `cd`), the newest finished step that does. */
function activityCaption(activity: ContainerDto["activity"]): string | null {
	if (!activity?.text) return null;
	for (const line of [activity.text, ...[...(activity.steps ?? [])].reverse()]) {
		const text = rowActivityText(line);
		if (text) return text;
	}
	return "Working";
}
