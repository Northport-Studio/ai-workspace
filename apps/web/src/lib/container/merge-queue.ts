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
export function queueCaption(container: Pick<ContainerDto, "mergeQueue">): { label: string; tone: MergeQueueTone } | null {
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

/**
 * The state word of a project's sidebar row while it is in the merge queue ("Queued #2", "Merging", "Merge failed"), in
 * place of where its branches stand ("Ready to merge"), which the queue is now acting on. It spins while the queue
 * works on it. Null when the project is not in the queue.
 */
export function queueRowStatus(container: Pick<ContainerDto, "mergeQueue">): { label: string; tone: "neutral" | "info" | "warn" | "danger"; spin: boolean; title: string } | null {
	const caption = queueCaption(container);
	if (!caption) return null;
	const place = container.mergeQueue!;
	const waiting = place.state === "queued" || place.state === "failed" || place.paused;
	const tone = caption.tone === "red" ? "danger" : caption.tone === "amber" ? "warn" : waiting ? "neutral" : "info";
	return { label: caption.label, tone, spin: !waiting, title: place.state === "failed" && place.error ? `Merge failed: ${place.error}` : `Merge queue: ${caption.label}` };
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

/** One project on the merge queue's list: its place (null for a failed one), its caption, and the queue's pause. */
export interface QueueEntry<C extends Pick<ContainerDto, "id" | "slug" | "title" | "mergeQueue">> {
	container: C;
	/** 1 for the project being worked on or next; null once its merge failed. */
	position: number | null;
	failed: boolean;
	caption: { label: string; tone: MergeQueueTone } | null;
	paused: boolean;
}

/**
 * The projects in the merge queue as the queue will take them: the active ones by their place (1 is the one being
 * worked on or next), then the failed ones by title. Finished and removed ones are left out.
 */
export function queueEntries<C extends Pick<ContainerDto, "id" | "slug" | "title" | "mergeQueue">>(containers: C[]): QueueEntry<C>[] {
	const entries = containers
		.filter((container) => container.mergeQueue && container.mergeQueue.state !== "merged" && container.mergeQueue.state !== "removed")
		.map((container) => {
			const place = container.mergeQueue!;
			const failed = place.state === "failed";
			return { container, position: failed ? null : place.position, failed, caption: queueCaption(container), paused: place.paused };
		});
	return entries.sort((a, b) => {
		if (a.failed !== b.failed) return a.failed ? 1 : -1;
		if (!a.failed) return (a.position ?? 0) - (b.position ?? 0) || a.container.id.localeCompare(b.container.id);
		return a.container.title.localeCompare(b.container.title) || a.container.id.localeCompare(b.container.id);
	});
}

const FOLD_KEY = "yard:merge-queue-folded";

/** Whether this viewer folded the merge queue on the Projects page; unfolded unless they did. Storage may be off. */
export function queueFolded(): boolean {
	try {
		return globalThis.localStorage?.getItem(FOLD_KEY) === "1";
	} catch {
		return false;
	}
}

/** Remembers this viewer's fold of the merge queue, when the browser lets the page store it. */
export function rememberQueueFold(folded: boolean): void {
	try {
		if (folded) globalThis.localStorage?.setItem(FOLD_KEY, "1");
		else globalThis.localStorage?.removeItem(FOLD_KEY);
	} catch {
		// Storage is off (a private window, blocked site data): the fold lasts this page only.
	}
}
