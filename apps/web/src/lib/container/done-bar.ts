/*
 * What the bar under a finished project's spec says and offers. Plain logic,
 * decided from the project's worktrees alone, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";

type ContainerDto = components["schemas"]["Container"];
type ContainerRepoDto = components["schemas"]["ContainerRepo"];

/** One thing the bar under a finished project's spec offers. */
export interface DoneAction {
	id: "push" | "prs" | "merge" | "merge-close" | "view-prs" | "git" | "take-files" | "close";
	label: string;
	/** The step that comes next: drawn as the bar's main button. */
	primary?: boolean;
	/** Variants of this step, offered in a dropdown beside its button. */
	more?: { id: DoneAction["id"]; label: string }[];
	/** Why it cannot be pressed right now; the bar says it in a line of its own. */
	reason?: string;
}

/** What the bar under a finished project's spec says and offers. */
export interface DoneBar {
	/**
	 * `no-repo`: no repository is attached. `no-commits`: its worktrees have nothing committed.
	 * `uncommitted`: changed files that were never committed. Then the pull-request road:
	 * `push` → `open-prs` → `review` → `merged`.
	 */
	kind: "no-repo" | "no-commits" | "uncommitted" | "push" | "open-prs" | "review" | "merged";
	head: string;
	/** What to do next, in a sentence. */
	text: string;
	actions: DoneAction[];
}

const names = (repos: ContainerRepoDto[]) => repos.map((repo) => repo.slug).join(", ");

/**
 * The end of a project's flow, decided from its worktrees alone. There is always exactly one primary
 * action (the next step), a disabled button always carries its reason, and "Close project" is always
 * offered: it becomes the primary step when nothing is left to push or merge. With pull requests open the
 * primary merges them and closes the project; merging alone is in its dropdown.
 */
export function doneBar(container: ContainerDto): DoneBar {
	const pr = prStage(container);
	const worktrees = pr.worktrees;
	const close: DoneAction = { id: "close", label: "Close project" };
	const take: DoneAction = { id: "take-files", label: "Take files into the workspace…" };

	if (worktrees.length === 0) {
		return { kind: "no-repo", head: "Done", text: "No repository is attached, so there is nothing to push. What was made is in this project's files.", actions: [take, { ...close, primary: true }] };
	}
	const withWork = worktrees.filter((repo) => repo.commits > 0 || repo.pr);
	if (withWork.length === 0) {
		const dirty = worktrees.filter((repo) => repo.dirty > 0 && !repo.worktreeRemoved);
		if (dirty.length > 0) {
			return {
				kind: "uncommitted",
				head: "Done",
				text: `${names(dirty)} ${dirty.length === 1 ? "has" : "have"} changed files that are not committed yet. Commit them in the Git tab to push them and open a pull request.`,
				actions: [{ id: "git", label: "Review and commit →", primary: true }, take, close],
			};
		}
		return { kind: "no-commits", head: "Done", text: `Nothing was committed in ${names(worktrees)}, so there is nothing to push. What was made is in this project's files.`, actions: [take, { ...close, primary: true }] };
	}

	if (pr.stage === "merged") {
		return { kind: "merged", head: "Merged", text: "The branches are merged. Close the project to archive it; it can be reopened later.", actions: [{ id: "view-prs", label: "View merged PRs" }, { ...close, primary: true }] };
	}
	if (pr.stage === "open") {
		const open = worktrees.filter((repo) => repo.pr?.state === "open");
		return {
			kind: "review",
			head: "PRs open",
			text: `${open.map((repo) => `${repo.slug} #${repo.pr!.number}`).join(", ")} · waiting for review. Merge when it is approved.`,
			actions: [pr.canPush ? { id: "push", label: "Push changes" } : { id: "push", label: "Push changes", reason: "Push changes: everything committed is already on GitHub." }, { id: "merge-close", label: "Merge PRs & close project", primary: true, more: [{ id: "merge", label: "Merge PRs only" }] }, close],
		};
	}
	if (pr.canPush) {
		const unpushed = worktrees.filter((repo) => repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged");
		return {
			kind: "push",
			head: "Done",
			text: `${names(unpushed)} ${unpushed.length === 1 ? "has" : "have"} commits that are not on GitHub yet. Push them, then open pull requests.`,
			actions: [
				{ id: "push", label: "Push changes", primary: !pr.canOpen },
				pr.canOpen ? { id: "prs", label: "Open PRs →", primary: true } : { id: "prs", label: "Open PRs →", reason: "Open PRs: push first, a pull request is opened from the branch on GitHub." },
				close,
			],
		};
	}
	if (!pr.canOpen) {
		// A pull request that was closed without merging, and nothing new since.
		return { kind: "no-commits", head: "Done", text: "The pull request was closed without merging and there is nothing new to push. What was made is in this project's files.", actions: [take, { ...close, primary: true }] };
	}
	return {
		kind: "open-prs",
		head: "Done",
		text: "The branches are on GitHub. Open pull requests to get them reviewed.",
		actions: [{ id: "push", label: "Push changes", reason: "Push changes: everything committed is already on GitHub." }, { id: "prs", label: "Open PRs →", primary: true }, close],
	};
}

/** The pull-request stage of a finished container, from its worktrees. */
export function prStage(container: ContainerDto): { stage: "none" | "open" | "merged"; worktrees: ContainerRepoDto[]; canPush: boolean; canOpen: boolean; canMerge: boolean } {
	const worktrees = container.repos.filter((repo) => repo.mode === "worktree");
	const withWork = worktrees.filter((repo) => repo.commits > 0 || repo.pr);
	const open = worktrees.filter((repo) => repo.pr?.state === "open");
	const merged = worktrees.filter((repo) => repo.pr?.state === "merged");
	const canPush = worktrees.some((repo) => repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged");
	const canOpen = worktrees.some((repo) => repo.pushed && repo.commits > 0 && repo.pr?.state !== "open" && repo.pr?.state !== "merged");
	const stage = withWork.length > 0 && merged.length === withWork.length ? "merged" : open.length > 0 && !canOpen ? "open" : "none";
	return { stage, worktrees, canPush, canOpen, canMerge: open.length > 0 };
}
