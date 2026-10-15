/*
 * What the "Close project" confirm says: two short sentences, and one more line only when it matters
 * (the agent is at work, work is not on GitHub yet, or branches are there). Plain logic, so it can be tested.
 */
import type { components } from "@yard/shared/client";
import { agentAtWork } from "./progress.ts";

type ContainerDto = components["schemas"]["Container"];

export const CLOSE_BODY = "It moves to Done on the Projects page, where its spec, its context and what it made stay readable and it can be reopened. Its worktrees and its box are removed until then.";

/** The worktrees whose changes are not on GitHub yet: uncommitted, or committed and not pushed (and not merged). */
export function unpushedRepos(container: Pick<ContainerDto, "repos">): ContainerDto["repos"] {
	return container.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved && (repo.dirty > 0 || (repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged")));
}

/** The body of the confirm before `container` is closed. Without the row (not loaded) it is the two sentences alone. */
export function closeBody(container: ContainerDto | null): string {
	if (!container) return CLOSE_BODY;
	const lines = [CLOSE_BODY];
	if (agentAtWork(container) || container.agentState === "awaiting_input") lines.push("The agent is still working on it: closing stops the agent.");
	const unpushed = unpushedRepos(container);
	if (unpushed.length > 0) lines.push(`${unpushed.map((repo) => repo.slug).join(", ")} ${unpushed.length === 1 ? "has" : "have"} work that is not on GitHub yet: it goes with the worktree.`);
	else if (container.repos.some((repo) => repo.mode === "worktree" && (repo.pushed || repo.pr))) lines.push("Pushed branches and pull requests stay on GitHub.");
	return lines.join("\n");
}
