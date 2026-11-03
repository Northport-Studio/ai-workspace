/*
 * How a project's place in the merge queue reads: in its sidebar row (a few words) and in its Done bar (a head, a
 * sentence). Plain logic from the `Container` alone.
 */
import type { components } from "@yard/shared/client";

type ContainerDto = components["schemas"]["Container"];
export type MergeQueuePlace = NonNullable<ContainerDto["mergeQueue"]>;
export type MergeQueueDto = components["schemas"]["MergeQueue"];
export type MergeQueueTone = "accent" | "amber" | "red";

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
export function ordinal(n: number): string {
	const tens = n % 100;
	const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
	return `${n}${suffix}`;
}

/**
 * A project's place as the API's `placeOf` gives it on its `Container`, from the whole queue an action answered with.
 * Null when it holds no item there (skipped, or already finished).
 */
export function placeIn(queue: MergeQueueDto, containerId: string): MergeQueuePlace | null {
	const item = queue.items.find((entry) => entry.containerId === containerId && entry.state !== "merged" && entry.state !== "removed");
	if (!item) return null;
	const paused = !!queue.paused;
	if (item.state === "failed") return { state: "failed", position: 0, error: item.error, paused };
	return { state: item.state, position: item.position ?? 0, error: item.error, paused };
}

/** The worktrees the queue is merging the base into: those whose pull request conflicts, or with a merge half done. */
export function conflictedRepos(container: ContainerDto): string[] {
	return container.repos.filter((repo) => repo.mode === "worktree" && (repo.operation || (repo.pr?.state === "open" && repo.pr.mergeable === "conflicting"))).map((repo) => repo.slug);
}

/** The few words on the project's sidebar row, and their tone. Null when the project is not in the queue. */
export function queueCaption(container: ContainerDto): { label: string; tone: MergeQueueTone } | null {
	const place = container.mergeQueue;
	if (!place) return null;
	if (place.paused && place.state !== "failed" && place.state !== "merged" && place.state !== "removed") return { label: "Queue paused", tone: "amber" };
	switch (place.state) {
		case "queued":
			return { label: `Queued #${place.position}`, tone: "accent" };
		case "resolving":
			return { label: "Resolving conflicts", tone: "amber" };
		case "checks":
			return { label: "Waiting for CI", tone: "accent" };
		case "failed":
			return { label: "Merge failed", tone: "red" };
		case "merged":
		case "removed":
			return null;
		default:
			return { label: "Merging", tone: "accent" };
	}
}

/** What the Done bar says while the project is in the queue: a head, a sentence, and the label of its waiting button. */
export function queueStatus(container: ContainerDto): { head: string; text: string; button: string } | null {
	const place = container.mergeQueue;
	if (!place || place.state === "merged" || place.state === "removed") return null;
	const repos = conflictedRepos(container);
	const where = repos.length ? ` in ${repos.join(", ")}` : "";
	if (place.paused && place.state !== "failed") {
		return { head: `Merge queue paused, ${ordinal(place.position)}`, text: "The workspace's merge queue is paused: nothing is pushed or merged until someone resumes it. Merging by hand still works.", button: "Resume queue" };
	}
	switch (place.state) {
		case "queued":
			return {
				head: `Queued for merge, ${ordinal(place.position)}`,
				text: place.position === 1 ? "Next in the merge queue. Yard pushes, opens pull requests and merges them by itself." : `${place.position - 1} ${place.position === 2 ? "project is" : "projects are"} ahead of it in the merge queue. Yard merges them one at a time.`,
				button: "Queued…",
			};
		case "preparing":
			return { head: "Merge queue: preparing", text: "Pushing, opening pull requests and merging the base branch in where they conflict.", button: "Preparing…" };
		case "resolving":
			return { head: `Merge queue: resolving conflicts${where}`, text: "The agent is resolving the conflicts with the base branch. When it has committed the merge, Yard pushes it and merges.", button: "Resolving…" };
		case "waiting":
			return { head: "Merge queue: checking", text: "GitHub is working out whether the pull requests can be merged. This checks again by itself.", button: "Checking…" };
		case "checks":
			return { head: "Merge queue: waiting for CI", text: "The workspace waits for every CI check to pass before merging. A failing check stops this project and the queue goes on.", button: "Waiting for CI…" };
		case "merging":
			return { head: "Merge queue: merging", text: "Merging the pull requests on GitHub.", button: "Merging…" };
		case "failed":
			return { head: "Merge queue failed", text: place.error ?? "The merge queue could not merge this project.", button: "Retry" };
	}
}

const blockedByBase = (item: { reason?: string | null; blocked?: unknown }) => !!item.blocked || /blocked by (the )?base branch/i.test(item.reason ?? "");

/**
 * What keeps a Done project out of the queue, counted as the API's `openUnblocked` does: `holding` (from
 * `openCriteria`, 0 once accepted) less the must-haves blocked by the base branch. A spec without priorities reads every
 * criterion as a must-have.
 */
export function queueHolding(container: Pick<ContainerDto, "criteria">, holding: number): number {
	const blocked = container.criteria.open.filter((item) => (item.priority ?? "must") === "must" && blockedByBase(item)).length;
	return Math.max(0, holding - blocked);
}
