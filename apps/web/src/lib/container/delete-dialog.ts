/*
 * What the "Delete project" confirm shows of the work that goes with the project: how far its plan is, what the agent
 * is on (or did last), the criteria ticked, and what is not on GitHub yet. Read from the project's row, which the
 * realtime feed keeps current, so the confirm follows the work while it stays open. Plain logic, so it can be tested.
 */
import type { components } from "@yard/shared/client";
import { unpushedRepos } from "./close-dialog.ts";
import { activityLine, agentAtWork, planCurrent, planLine, planWaits, projectPlan, type ProjectPlan } from "./progress.ts";

type ContainerDto = components["schemas"]["Container"];

export interface DeleteSummary {
	/** The plan and its count ("5/12 steps done, 1 in progress"); null without a progress file or task list. */
	plan: (ProjectPlan & { line: string; warn: boolean }) | null;
	/** What the work is at, as one line: "Now: …" while the agent works, "Needs input: …", else "Last: …". */
	now: string | null;
	/** When `now` is the progress file's last action: when the file was updated. */
	updated: string | null;
	/** "3 of 5 acceptance criteria ticked"; null when the spec has none. */
	criteria: string | null;
	/** What is lost on top of the files: the agent stops, work not on GitHub goes. */
	warnings: string[];
}

/** The summary under the "Delete project" confirm. Null when there is nothing to show (no plan, criteria or loose work). */
export function deleteSummary(container: ContainerDto | null): DeleteSummary | null {
	if (!container) return null;
	const found = projectPlan(container);
	const warn = planWaits(container, found);
	const plan = found ? { ...found, line: planLine(found), warn } : null;

	let now: string | null = null;
	let updated: string | null = null;
	const stuck = found?.steps.find((step) => step.status === "blocked")?.text;
	if (container.agentState === "running") {
		const current = activityLine(container) ?? (found ? planCurrent(found) : null);
		if (current) now = `Now: ${current}`;
	} else if (container.agentState === "awaiting_input" || stuck) {
		const asked = stuck ?? container.progress?.lastAction;
		if (asked) now = `Needs input: ${asked}`;
	}
	if (!now && container.progress?.lastAction) {
		now = `Last: ${container.progress.lastAction}`;
		updated = container.progress.updated;
	}

	const { done, total } = container.criteria;
	const criteria = total > 0 ? `${Math.min(done, total)} of ${total} acceptance ${total === 1 ? "criterion" : "criteria"} ticked` : null;

	const warnings: string[] = [];
	if (agentAtWork(container) || container.agentState === "awaiting_input") warnings.push("The agent is still working on it: deleting stops the agent.");
	const unpushed = unpushedRepos(container);
	if (unpushed.length > 0) warnings.push(`${unpushed.map((repo) => repo.slug).join(", ")} ${unpushed.length === 1 ? "has" : "have"} work that is not on GitHub yet: it is deleted with the project.`);

	if (!plan && !now && !criteria && warnings.length === 0) return null;
	return { plan, now, updated, criteria, warnings };
}
