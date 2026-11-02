import type { GoalDto } from "#lib/state/goals.svelte.ts";

/** What keeps a goal from its next iteration, in the words its sidebar row and canvas block use; null when nothing does. */
export function waitingWords(goal: Pick<GoalDto, "waitingFor" | "stalls">): string | null {
	switch (goal.waitingFor) {
		case "question":
			return "Needs your answer";
		case "apps":
			return "App changes to approve";
		case "merge":
			return "Ready to merge";
		case "stage-question":
			return "A project's agent asks something";
		case "review":
			return "Cards to review";
		case "always-ask":
			return "Needs your OK";
		case "stuck":
			return `Stuck after ${goal.stalls} tries`;
		case "paused":
			return "Paused";
		case "met":
			return "Goal met";
		default:
			return null;
	}
}

/** What the sidebar row and the canvas block say a goal is doing: what it waits for, else its iteration at work. */
export function goalStatus(goal: Pick<GoalDto, "state" | "needsYou" | "waitingFor" | "stalls" | "iteration">): { label: string; tone: "warning" | "info" | "neutral" | "success" | "danger" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral" };
	if (goal.waitingFor === "met" || goal.state === "done") return { label: "Goal met", tone: "success" };
	const words = waitingWords(goal);
	if (goal.waitingFor === "stuck") return { label: words!, tone: "danger" };
	if (words) return { label: words, tone: "warning" };
	if (goal.needsYou) return { label: "Needs you", tone: "warning" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger" };
	return { label: goal.iteration ? `Iteration ${goal.iteration.index}` : "Working", tone: "info" };
}
