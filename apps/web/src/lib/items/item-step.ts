/**
 * What an item asks for now, where its pull request flow (`pr.svelte.ts`) has nothing to say: work not started yet, a
 * plan that waits for a person, an agent that stopped on an error. While the agent works or asks something there is
 * no step: the turn and the question are in the conversation. Pure; `item-detail.svelte.ts` gives the buttons their work.
 */
import type { ItemSummary } from "@yard/shared/contract";
import type { NextStepAction } from "@yard/shared/ui";

/** The steps of the item itself, apart from the kinds of `doneBar`. */
export type OwnStepKind = "not-started" | "plan" | "error";

export interface OwnStep {
	kind: OwnStepKind;
	head: string;
	text: string;
	actions: NextStepAction[];
}

export interface StepInput {
	item: Pick<ItemSummary, "status" | "statusReason" | "agentState" | "deletedAt">;
	/** Its box, as far as the step needs it; null when it has none. */
	box: { unstarted?: boolean | null; closedAt?: string | null } | null;
	/** "Plan with Claude": what starting does, as the person has it set. */
	startLabel: string;
	/** An agent account can be used: without one Start would only fail. */
	canStart?: boolean;
	starting?: boolean;
}

/** `none`: nothing to press. `box`: the pull request flow says it. Otherwise the item's own step. */
export function itemStep({ item, box, startLabel, canStart = true, starting = false }: StepInput): OwnStep | "none" | "box" {
	if (item.deletedAt) return "none";
	if (box?.closedAt) return "box";
	if (isWorking(item) || item.status === "queued") return "none";
	if (item.status === "done") return box ? "box" : "none";
	const start: NextStepAction = { id: "start", label: startLabel, primary: true, loading: starting, ...(canStart ? {} : { reason: "Connect an agent account in Settings to start work." }) };
	const done: NextStepAction = { id: "mark-done", label: "Mark done" };
	switch (item.statusReason) {
		case "plan_approval":
			return { kind: "plan", head: "Plan to approve", text: "Read the plan; the agent builds it once you approve.", actions: [{ id: "plan", label: "Review the plan", primary: true }] };
		case "awaiting_input":
			return "none";
		case "error":
			return { kind: "error", head: "The agent stopped on an error", text: "Say below how to go on, or start it again.", actions: [{ ...start, label: "Start again" }, done] };
	}
	if (!box || box.unstarted) return { kind: "not-started", head: "Not started", text: "No agent works on this yet.", actions: [start, done] };
	return "box";
}

/** What a box without anything to push says: its work may be an automation instead. */
export const MADE_KINDS: ReadonlySet<string> = new Set(["no-repo", "no-commits"]);

/** The bar of an item whose agent wrote an automation: that is what was made. */
export const automationBar = <K>(bar: { kind: K }, made: { title: string; enabled: boolean }) => ({
	kind: bar.kind,
	head: made.enabled ? "Automation is on" : "Automation drafted",
	text: made.enabled ? `${made.title} runs by its triggers.` : `${made.title} is off: read it, then turn it on.`,
});

/** Opening it comes first, then the item's own end. */
export const automationActions = (actions: readonly NextStepAction[]): NextStepAction[] => [
	{ id: "open-automation", label: "Open the automation", primary: true },
	...actions.filter((a) => a.id !== "take-files").map((a) => ({ ...a, primary: false })),
];

/** An agent is at work on it now. */
export const isWorking = (item: Pick<ItemSummary, "agentState">): boolean => item.agentState === "running" || item.agentState === "background";
