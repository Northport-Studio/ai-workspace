/*
 * What the bar under a finished project's spec says and offers. Plain logic,
 * decided from the project's worktrees alone, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { containerStatusInfo } from "@yard/shared/ui/app/container-status.ts";
import { baseName, fileCount, firstStep, gitStep, hasUnpushed, operationName } from "./git-ladder.ts";
import { queueStatus } from "./merge-queue.ts";
import { criteriaLabel, criteriaRanked, holdingWords, openCriteriaCount, priorityLeft, type ContainerStatusCriteria } from "@yard/shared/ui/app/container-status.ts";

type ContainerDto = components["schemas"]["Container"];
type ContainerRepoDto = components["schemas"]["ContainerRepo"];

/** One thing the bar under a finished project's spec offers. */
export interface DoneAction {
	id: "continue" | "finish" | "git" | "push" | "resolve" | "resolve-manual" | "prs" | "merge" | "merge-close" | "view-prs" | "take-files" | "close" | "queue" | "queued" | "dequeue" | "queue-retry" | "queue-pause" | "queue-resume" | "criteria" | "accept" | "ready" | "unready" | `compare:${string}`;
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
	 * `criteria-open`: the pull requests could be merged, but spec criteria (must-haves, in a ranked spec) are still open and nobody accepted them.
	 * With every must-have met and shoulds or nice-to-haves open, the step's own kind, saying so ("Ready for review").
	 * In the merge queue: `queued` (any step it is at), or `queue-failed`.
	 */
	kind: "no-repo" | "no-commits" | "operation" | "uncommitted" | "push" | "conflict" | "checking" | "open-prs" | "review" | "criteria-open" | "merged" | "queued" | "queue-failed";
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
const ON_GITHUB = "Push branch: everything committed is already on GitHub.";

/**
 * The end of a project's flow, decided from its worktrees alone. There is always exactly one primary
 * action (the next step) and a disabled button always carries its reason. "Close project" is offered only at the
 * end of the road (`END_KINDS`: merged, or nothing to ship), as its primary step, and only once no criteria hold it:
 * before that the bar leads on, and the project menu still closes the project at any time. With pull requests open
 * the primary merges them and closes the project; merging alone is in its dropdown.
 *
 * The next step is the earliest rung any worktree is on: a merge left half done, then uncommitted files,
 * then commits to push, then a pull request that conflicts, and only then opening and merging pull
 * requests. Work that is not committed is never hidden behind "Merge PRs".
 *
 * `criteria`: the spec's criteria (`statusCriteria()` of `progress.ts`), or null. While some that hold the merge (every
 * open one, or the open must-haves of a spec that ranks them) are still unticked and nobody accepted them, the bar never says "Done": a head that would reads `10/11 · 1 open` instead. And merging is held back: the merge buttons wait with the reason, and the next step is the banner above the bar
 * (continue working, or accept as is), so the bar has no primary button of its own. Push and Open PRs stay.
 * At the end of the road (nothing to ship, or merged) open criteria come first too: "Review criteria" is the one
 * button instead of "Close project", which comes back once they are ticked or accepted.
 * "Queue for merge" is held back too, since the queue would merge.
 */
export function doneBar(container: ContainerDto, criteria: ContainerStatusCriteria | null = null, unfinished = 0): DoneBar {
	const openCriteria = openCriteriaCount(criteria);
	// In the merge queue, Yard takes the next steps by itself: the bar says where the queue is.
	const queued = queueStatus(container);
	if (queued && container.mergeQueue?.state === "failed") {
		return { kind: "queue-failed", head: queued.head, text: queued.text, actions: [{ id: "queue-retry", label: "Retry", primary: true }, { id: "dequeue", label: "Remove from queue" }] };
	}
	if (queued && container.mergeQueue?.paused) {
		return { kind: "queued", head: queued.head, text: queued.text, actions: [{ id: "queue-resume", label: queued.button, primary: true }, { id: "dequeue", label: "Remove from queue" }] };
	}
	if (queued) return { kind: "queued", head: queued.head, text: queued.text, actions: [{ id: "queued", label: queued.button, primary: true, pending: true }, { id: "queue-pause", label: "Pause queue" }, { id: "dequeue", label: "Remove from queue" }] };
	const bar = ladder(container, openCriteria, criteria);
	if (openCriteria > 0 && END_KINDS.has(bar.kind)) return withReady(container, criteriaFirst(bar, openCriteria, criteria!));
	if (openCriteria === 0) return withReady(container, unfinished > 0 ? finishFirst(bar, unfinished) : readyForReview(bar, criteria));
	return withReady(container, { ...bar, head: bar.head === "Done" ? criteriaLabel(criteria!) : bar.head, actions: bar.actions.map(({ more, ...action }) => {
		const kept = more?.filter((option) => option.id !== "queue");
		return kept?.length ? { ...action, more: kept } : action;
	}) });
}

/**
 * "Ready to merge" beside the bar's steps while the work is not merged: the person is happy with it, and it leaves the
 * active lists for the Ready to merge list, queued for merge with the others there. Marked, "Back to review" undoes it.
 */
function withReady(container: ContainerDto, bar: DoneBar): DoneBar {
	if (bar.kind === "merged" || bar.kind === "no-repo" || bar.kind === "no-commits") return bar;
	const ready: DoneAction = container.readyToMergeAt ? { id: "unready", label: "Back to review" } : { id: "ready", label: "Ready to merge" };
	return { ...bar, head: container.readyToMergeAt && bar.head === "Done" ? "Ready to merge" : bar.head, actions: [...bar.actions, ready] };
}

/**
 * A spec that ranks its criteria, with every must-have met: open shoulds and nice-to-haves do not hold it up, and the
 * pull request lists them. With every should met too, it is ready for review.
 */
function readyForReview(bar: DoneBar, criteria: ContainerStatusCriteria | null): DoneBar {
	const p = criteria?.priorities;
	if (!criteria || criteria.accepted || !p || !criteriaRanked(criteria)) return bar;
	const end = END_KINDS.has(bar.kind);
	if (!end && bar.kind !== "open-prs" && bar.kind !== "review" && !(bar.kind === "push" && bar.head === "Done")) return bar;
	const should = priorityLeft(p.should);
	const nice = priorityLeft(p.nice);
	if (should + nice === 0) return bar;
	const niceWords = `${nice} ${nice === 1 ? "nice-to-have is" : "nice-to-haves are"} open`;
	// Nothing left to ship: the end step stays as it is, and says what is still open.
	if (end && should === 0) return { ...bar, text: `Every must-have and should is met; ${niceWords}. ${bar.text}` };
	if (should === 0) return { ...bar, head: bar.kind === "review" ? bar.head : "Ready for review", text: `Every must-have and should is met; ${niceWords}. ${bar.text}` };
	const shouldWords = nice ? `${should} ${should === 1 ? "should" : "shoulds"} and ${nice} ${nice === 1 ? "nice-to-have" : "nice-to-haves"} are open` : `${should} ${should === 1 ? "should is" : "shoulds are"} open`;
	if (end) return { ...bar, text: `Every must-have is met; ${shouldWords}. ${bar.text}` };
	return { ...bar, text: `Every must-have is met; ${shouldWords}. They do not hold up merging; the pull request lists them. ${bar.text}` };
}

/** What holds the merge, and the two ways on from it: the agent works on them, or the project is accepted as it is. */
const REVIEW_CRITERIA: DoneAction = { id: "criteria", label: "Review criteria", primary: true, more: [{ id: "continue", label: "Continue working" }, { id: "accept", label: "Accept as is" }] };

/** The end of the road: nothing left to push or merge. Only here is "Close project" offered on the bar. */
const END_KINDS = new Set<DoneBar["kind"]>(["no-repo", "no-commits", "merged"]);

/**
 * An end step with criteria still holding: the next step is to see them (continue working, or accept as is), not to
 * close the project. The step's other actions stay; "Close project" comes back once they are ticked or accepted.
 */
function criteriaFirst(bar: DoneBar, openCriteria: number, criteria: ContainerStatusCriteria): DoneBar {
	const ranked = criteriaRanked(criteria);
	const count = ranked ? `${holdingWords(openCriteria, criteria)} ${openCriteria === 1 ? "is" : "are"} still open` : `${openCriteria} ${openCriteria === 1 ? "criterion is" : "criteria are"} still open`;
	return {
		kind: "criteria-open",
		head: criteriaLabel(criteria),
		text: `${count.charAt(0).toUpperCase()}${count.slice(1)} in the spec. Continue working on ${openCriteria === 1 ? "it" : "them"}, or accept the project as it is, before closing it. ${bar.kind === "merged" ? "The branches are merged." : bar.text}`,
		actions: [{ ...REVIEW_CRITERIA }, ...bar.actions.filter((action) => action.id !== "close")],
	};
}

/**
 * The agent stopped with plan steps not done (and no open spec criteria to gate on): finishing the work is the primary
 * action, and merging stays available beside it, as a secondary button.
 */
function finishFirst(bar: DoneBar, unfinished: number): DoneBar {
	if (bar.kind !== "review" && bar.kind !== "open-prs") return bar;
	const steps = `${unfinished} ${unfinished === 1 ? "step is" : "steps are"} not done`;
	const actions = bar.actions.map(({ primary: _primary, ...action }) => action);
	return {
		...bar,
		head: `${steps.charAt(0).toUpperCase()}${steps.slice(1)}`,
		text: `The agent stopped before the plan was finished. Continue working to finish it; ${bar.text.charAt(0).toLowerCase()}${bar.text.slice(1)}`,
		actions: [{ id: "continue", label: "Continue working", primary: true }, ...actions],
	};
}

/** "Queue for merge": offered beside the step that comes next, whenever the queue could take the project from there. */
const QUEUE = { id: "queue" as const, label: "Queue for merge" };

/** Whether a pull request could be opened from this worktree's branch: pushed, with commits, and none open or merged yet. */
const canOpenFrom = (repo: ContainerRepoDto) => repo.mode === "worktree" && repo.pushed && repo.commits > 0 && repo.pr?.state !== "open" && repo.pr?.state !== "merged";

/** GitHub's page for creating a pull request from a worktree's branch into its base, to fill in by hand. */
export function compareUrl(repo: Pick<ContainerRepoDto, "fullName" | "branch" | "base">): string {
	return `https://github.com/${repo.fullName}/compare/${encodeURI(baseName(repo.base))}...${encodeURI(repo.branch)}?expand=1`;
}

/**
 * "Create PR on GitHub": beside "Open PRs", one per worktree a pull request could be opened from (`compare:<slug>`),
 * for opening it on GitHub by hand (title, reviewers, a draft) instead of letting Yard open it.
 */
function compareOptions(worktrees: ContainerRepoDto[]): { id: `compare:${string}`; label: string }[] {
	const ready = worktrees.filter(canOpenFrom);
	return ready.map((repo) => ({ id: `compare:${repo.slug}` as const, label: ready.length === 1 ? "Create PR on GitHub" : `Create PR on GitHub: ${repo.slug}` }));
}

function ladder(container: ContainerDto, openCriteria: number, criteria: ContainerStatusCriteria | null = null): DoneBar {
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
		...(pr.canPush ? [{ id: "push" as const, label: "Push branch", reason: `Push branch: ${why}` }] : []),
		...(open.length > 0 ? [{ id: "merge" as const, label: "Merge PRs", reason: `Merge PRs: ${why}` }] : pr.canOpen ? [{ id: "prs" as const, label: "Open PRs", reason: `Open PRs: ${why}` }] : []),
	];

	if (step === "operation") {
		const repo = at[0]!;
		const what = operationName(repo.operation);
		return {
			kind: "operation",
			head: `A ${what} is half done`,
			text: `${repo.slug} is in the middle of a ${what}${repo.conflicted.length ? ` with ${fileCount(repo.conflicted.length)} in conflict` : ""}. Finish it with the agent or abort it; nothing else can be done in that worktree until then.`,
			actions: [{ id: "finish", label: "Finish or abort…", primary: true, repo: repo.slug }, ...later(`the ${what} in ${repo.slug} has to be finished or aborted first.`)],
		};
	}
	if (step === "commit") {
		const repo = at[0]!;
		const more = at.length > 1 ? `, and ${at.length - 1} more ${at.length === 2 ? "worktree" : "worktrees"}` : "";
		return {
			kind: "uncommitted",
			head: "Uncommitted changes",
			text: `${repo.slug}: ${fileCount(repo.dirty)}${more}. ${withWork.length > 0 ? "They are not part of what was pushed: commit them (or discard them) in the Changes tab before pushing or merging." : "Commit them in the Changes tab to push them and open a pull request."}`,
			actions: [{ id: "git", label: "Review changes", primary: true, repo: repo.slug }, ...(withWork.length > 0 ? later("commit or discard the changed files first.") : [take])],
		};
	}
	if (withWork.length === 0) {
		const where = `the ${names(worktrees)} ${worktrees.length === 1 ? "repo" : "repos"}`;
		return { kind: "no-commits", head: "Done", text: `Nothing was committed in ${where}, so there is nothing to push. What was made is in this project's files.`, actions: [take, { ...close, primary: true }] };
	}
	if (step === "push") {
		const unpushed = worktrees.filter(hasUnpushed);
		const text = `${names(unpushed)} ${unpushed.length === 1 ? "has" : "have"} commits that are not on GitHub yet.`;
		if (open.length > 0) {
			return {
				kind: "push",
				head: "Commits to push",
				text: `${text} Push them: ${prNames(open)} ${open.length === 1 ? "does" : "do"} not have them yet.`,
				actions: [{ id: "push", label: "Push branch", primary: true, more: [QUEUE] }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: push the new commits first, or they are left out of the merge." }],
			};
		}
		return {
			kind: "push",
			head: "Done",
			text: `${text} Push them, then open pull requests.`,
			actions: [
				{ id: "push", label: "Push branch", primary: !pr.canOpen, ...(pr.canOpen ? {} : { more: [QUEUE] }) },
				pr.canOpen ? { id: "prs", label: "Open PRs", primary: true, more: [...compareOptions(worktrees), QUEUE] } : { id: "prs", label: "Open PRs", reason: "Open PRs: push first, a pull request is opened from the branch on GitHub." },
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
			actions: [{ id: "resolve", label: "Resolve conflicts", primary: true, repo: repo.slug, more: [{ id: "resolve-manual", label: "Resolve manually" }, QUEUE] }, { id: "merge", label: "Merge PRs", reason: `Merge PRs: ${where}.` }],
		};
	}
	if (step === "checking") {
		return {
			kind: "checking",
			head: "PRs open",
			text: `GitHub is still working out whether ${prNames(at)} can be merged.`,
			actions: [{ id: "merge", label: "Checking merge status…", primary: true, pending: true, reason: "Merge PRs: waiting for GitHub. This checks again by itself." }],
		};
	}
	if (step === "open-pr") {
		return {
			kind: "open-prs",
			head: "Done",
			text: "The branches are on GitHub. Open pull requests to get them reviewed.",
			actions: [{ id: "push", label: "Push branch", reason: ON_GITHUB }, { id: "prs", label: "Open PRs", primary: true, more: [...compareOptions(worktrees), QUEUE] }],
		};
	}
	if (step === "merge" && openCriteria > 0) {
		const ranked = !!criteria && criteriaRanked(criteria);
		const count = ranked ? `${holdingWords(openCriteria, criteria!)} ${openCriteria === 1 ? "is" : "are"} still open` : `${openCriteria} ${openCriteria === 1 ? "criterion is" : "criteria are"} still open`;
		return {
			kind: "criteria-open",
			head: ranked ? "Must-haves open" : "Criteria open",
			text: `${prNames(open)} can be merged, but ${count} in the spec. Continue working on ${openCriteria === 1 ? "it" : "them"}, or accept the project as it is, before merging.`,
			actions: [
				{ ...REVIEW_CRITERIA },
				{ id: "push", label: "Push branch", reason: ON_GITHUB },
				{ id: "merge-close", label: "Merge PRs and finish", reason: `Merge PRs: ${count}: continue working or accept ${openCriteria === 1 ? "it" : "them"} first.` },
			],
		};
	}
	if (step === "merge") {
		return {
			kind: "review",
			head: "PRs open",
			text: `${prNames(open)}: waiting for review. Merge when it is approved.`,
			actions: [{ id: "push", label: "Push branch", reason: ON_GITHUB }, { id: "merge-close", label: "Merge PRs and finish", primary: true, more: [{ id: "merge", label: "Merge PRs only" }, QUEUE] }],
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
	const canOpen = worktrees.some(canOpenFrom);
	const stage = withWork.length > 0 && merged.length === withWork.length ? "merged" : open.length > 0 && !canOpen ? "open" : "none";
	return { stage, worktrees, canPush, canOpen, canMerge: open.length > 0 && worktrees.every((repo) => gitStep(repo) === "merge" || gitStep(repo) === "merged" || gitStep(repo) === "none") };
}
