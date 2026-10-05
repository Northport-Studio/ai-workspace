/*
 * What the bar under a finished project's spec says and offers. Plain logic,
 * decided from the project's worktrees alone, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { containerStatusInfo } from "@yard/shared/ui/app/container-status.ts";
import { baseName, fileCount, firstStep, gitStep, hasUnpushed, operationName } from "./git-ladder.ts";

type ContainerDto = components["schemas"]["Container"];
type ContainerRepoDto = components["schemas"]["ContainerRepo"];

/** One thing the bar under a finished project's spec offers. */
export interface DoneAction {
	id: "finish" | "git" | "push" | "resolve" | "prs" | "merge" | "merge-close" | "view-prs" | "take-files" | "close";
	label: string;
	/** The step that comes next: drawn as the bar's main button. */
	primary?: boolean;
	/** Variants of this step, offered in a dropdown beside its button. */
	more?: { id: DoneAction["id"]; label: string }[];
	/** Why it cannot be pressed right now; the bar says it in a line of its own. */
	reason?: string;
	/** It cannot be pressed because something is still being worked out; the bar checks again by itself. */
	pending?: boolean;
	/** The worktree it is about, for the steps that concern one (commit, resolve, finish). */
	repo?: string;
}

/** What the bar under a finished project's spec says and offers. */
export interface DoneBar {
	/**
	 * `no-repo`: no repository is attached. `no-commits`: its worktrees have nothing committed.
	 * Then the ladder of `git-ladder.ts`, the first step that applies to any worktree:
	 * `operation` → `uncommitted` → `push` → `conflict` → `checking` → `open-prs` → `review` → `merged`.
	 */
	kind: "no-repo" | "no-commits" | "operation" | "uncommitted" | "push" | "conflict" | "checking" | "open-prs" | "review" | "merged";
	head: string;
	/** What to do next, in a sentence. */
	text: string;
	actions: DoneAction[];
}

/** Where a project stands for the blocks it links: still going, or done with them. */
export interface ProjectState {
	state: "active" | "done";
	/** A short status for a menu row: "Working", "Draft", "PR #12 merged", "Closed". */
	label: string;
	/** Its worktrees' pull requests, in the order of its repositories. */
	prs: { url: string; number: number; state: "open" | "closed" | "merged" }[];
	closed: boolean;
}

/**
 * Whether a project is done with the blocks it links: it is closed, or it has at least one pull request from a
 * worktree and every one of them is merged or closed. Anything else (a draft, work in progress, one PR still open,
 * no PR yet) is active.
 */
export function projectState(container: ContainerDto): ProjectState {
	const prs = container.repos.flatMap((repo) => (repo.mode === "worktree" && repo.pr ? [{ url: repo.pr.url, number: repo.pr.number, state: repo.pr.state }] : []));
	const closed = !!container.closedAt;
	const finished = prs.length > 0 && prs.every((pr) => pr.state !== "open");
	if (closed || finished) return { state: "done", label: finished ? prsLabel(prs) : "Closed", prs, closed };
	const info = containerStatusInfo(container.status, { direct: container.flow === "direct", agentState: container.agentState });
	return { state: "active", label: info.label.charAt(0) + info.label.slice(1).toLowerCase(), prs, closed };
}

/** "PR #12 merged", "PR #12 closed", "2 PRs merged", "2 PRs merged or closed": for pull requests none of which is open. */
function prsLabel(prs: ProjectState["prs"]): string {
	const states = new Set(prs.map((pr) => pr.state));
	const how = states.size === 1 ? [...states][0]! : "merged or closed";
	return prs.length === 1 ? `PR #${prs[0]!.number} ${how}` : `${prs.length} PRs ${how}`;
}

const names = (repos: ContainerRepoDto[]) => repos.map((repo) => repo.slug).join(", ");
const prNames = (repos: ContainerRepoDto[]) => repos.map((repo) => `${repo.slug} #${repo.pr!.number}`).join(", ");
const ON_GITHUB = "Push changes: everything committed is already on GitHub.";

/**
 * The end of a project's flow, decided from its worktrees alone. There is always exactly one primary
 * action (the next step), a disabled button always carries its reason, and "Close project" is always
 * offered: it becomes the primary step when nothing is left to push or merge. With pull requests open the
 * primary merges them and closes the project; merging alone is in its dropdown.
 *
 * The next step is the earliest rung any worktree is on: a merge left half done, then uncommitted files,
 * then commits to push, then a pull request that conflicts, and only then opening and merging pull
 * requests. Work that is not committed is never hidden behind "Merge PRs".
 */
export function doneBar(container: ContainerDto): DoneBar {
	const pr = prStage(container);
	const worktrees = pr.worktrees;
	const close: DoneAction = { id: "close", label: "Close project" };
	const take: DoneAction = { id: "take-files", label: "Take files into the workspace…" };

	if (worktrees.length === 0) {
		return { kind: "no-repo", head: "Done", text: "No repository is attached, so there is nothing to push. What was made is in this project's files.", actions: [take, { ...close, primary: true }] };
	}
	const { step, at } = firstStep(worktrees);
	const withWork = worktrees.filter((repo) => repo.commits > 0 || repo.pr);
	const open = worktrees.filter((repo) => repo.pr?.state === "open");
	/** The steps further down the road, as buttons that wait: each says what has to happen first. */
	const later = (why: string): DoneAction[] => [
		...(pr.canPush ? [{ id: "push" as const, label: "Push changes", reason: `Push changes: ${why}` }] : []),
		...(open.length > 0 ? [{ id: "merge" as const, label: "Merge PRs", reason: `Merge PRs: ${why}` }] : pr.canOpen ? [{ id: "prs" as const, label: "Open PRs →", reason: `Open PRs: ${why}` }] : []),
	];

	if (step === "operation") {
		const repo = at[0]!;
		const what = operationName(repo.operation);
		return {
			kind: "operation",
			head: `A ${what} is half done`,
			text: `${repo.slug} is in the middle of a ${what}${repo.conflicted.length ? ` with ${fileCount(repo.conflicted.length)} in conflict` : ""}. Finish it with the agent or abort it; nothing else can be done in that worktree until then.`,
			actions: [{ id: "finish", label: "Finish or abort…", primary: true, repo: repo.slug }, ...later(`the ${what} in ${repo.slug} has to be finished or aborted first.`), close],
		};
	}
	if (step === "commit") {
		const repo = at[0]!;
		const more = at.length > 1 ? `, and ${at.length - 1} more ${at.length === 2 ? "worktree" : "worktrees"}` : "";
		return {
			kind: "uncommitted",
			head: "Uncommitted changes",
			text: `${repo.slug} · ${fileCount(repo.dirty)}${more}. ${withWork.length > 0 ? "They are not part of what was pushed: commit them (or discard them) in the Git tab before pushing or merging." : "Commit them in the Git tab to push them and open a pull request."}`,
			actions: [{ id: "git", label: "Review and commit →", primary: true, repo: repo.slug }, ...(withWork.length > 0 ? later("commit or discard the changed files first.") : [take]), close],
		};
	}
	if (withWork.length === 0) {
		return { kind: "no-commits", head: "Done", text: `Nothing was committed in ${names(worktrees)}, so there is nothing to push. What was made is in this project's files.`, actions: [take, { ...close, primary: true }] };
	}
	if (step === "push") {
		const unpushed = worktrees.filter(hasUnpushed);
		const text = `${names(unpushed)} ${unpushed.length === 1 ? "has" : "have"} commits that are not on GitHub yet.`;
		if (open.length > 0) {
			return {
				kind: "push",
				head: "Commits to push",
				text: `${text} Push them: ${prNames(open)} ${open.length === 1 ? "does" : "do"} not have them yet.`,
				actions: [{ id: "push", label: "Push changes", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: push the new commits first, or they are left out of the merge." }, close],
			};
		}
		return {
			kind: "push",
			head: "Done",
			text: `${text} Push them, then open pull requests.`,
			actions: [
				{ id: "push", label: "Push changes", primary: !pr.canOpen },
				pr.canOpen ? { id: "prs", label: "Open PRs →", primary: true } : { id: "prs", label: "Open PRs →", reason: "Open PRs: push first, a pull request is opened from the branch on GitHub." },
				close,
			],
		};
	}
	if (step === "conflict") {
		const repo = at[0]!;
		const where = `${prNames(at)} ${at.length === 1 ? "conflicts" : "conflict"} with ${[...new Set(at.map((r) => baseName(r.base)))].join(", ")}`;
		return {
			kind: "conflict",
			head: "PR conflicts",
			text: `${where}, so GitHub cannot merge ${at.length === 1 ? "it" : "them"}. Resolve the conflicts, push, then merge.`,
			actions: [{ id: "resolve", label: "Resolve conflicts", primary: true, repo: repo.slug }, { id: "merge", label: "Merge PRs", reason: `Merge PRs: ${where}.` }, close],
		};
	}
	if (step === "checking") {
		return {
			kind: "checking",
			head: "PRs open",
			text: `GitHub is still working out whether ${prNames(at)} can be merged.`,
			actions: [{ id: "merge", label: "Checking merge status…", primary: true, pending: true, reason: "Merge PRs: waiting for GitHub. This checks again by itself." }, close],
		};
	}
	if (step === "open-pr") {
		return {
			kind: "open-prs",
			head: "Done",
			text: "The branches are on GitHub. Open pull requests to get them reviewed.",
			actions: [{ id: "push", label: "Push changes", reason: ON_GITHUB }, { id: "prs", label: "Open PRs →", primary: true }, close],
		};
	}
	if (step === "merge") {
		return {
			kind: "review",
			head: "PRs open",
			text: `${prNames(open)} · waiting for review. Merge when it is approved.`,
			actions: [{ id: "push", label: "Push changes", reason: ON_GITHUB }, { id: "merge-close", label: "Merge PRs & close project", primary: true, more: [{ id: "merge", label: "Merge PRs only" }] }, close],
		};
	}
	if (step === "merged" && pr.stage === "merged") {
		return { kind: "merged", head: "Merged", text: "The branches are merged. Close the project to archive it; it can be reopened later.", actions: [{ id: "view-prs", label: "View merged PRs" }, { ...close, primary: true }] };
	}
	// A pull request that was closed without merging, and nothing new since.
	return { kind: "no-commits", head: "Done", text: "The pull request was closed without merging and there is nothing new to push. What was made is in this project's files.", actions: [take, { ...close, primary: true }] };
}

/** The pull-request stage of a finished container, from its worktrees. */
export function prStage(container: ContainerDto): { stage: "none" | "open" | "merged"; worktrees: ContainerRepoDto[]; canPush: boolean; canOpen: boolean; canMerge: boolean } {
	const worktrees = container.repos.filter((repo) => repo.mode === "worktree");
	const withWork = worktrees.filter((repo) => repo.commits > 0 || repo.pr);
	const open = worktrees.filter((repo) => repo.pr?.state === "open");
	const merged = worktrees.filter((repo) => repo.pr?.state === "merged");
	const canPush = worktrees.some(hasUnpushed);
	const canOpen = worktrees.some((repo) => repo.pushed && repo.commits > 0 && repo.pr?.state !== "open" && repo.pr?.state !== "merged");
	const stage = withWork.length > 0 && merged.length === withWork.length ? "merged" : open.length > 0 && !canOpen ? "open" : "none";
	return { stage, worktrees, canPush, canOpen, canMerge: open.length > 0 && worktrees.every((repo) => gitStep(repo) === "merge" || gitStep(repo) === "merged" || gitStep(repo) === "none") };
}
