// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { compareUrl, doneBar, projectState } from "./done-bar.ts";
import { firstStep, gitStep, GIT_STEPS } from "./git-ladder.ts";

type Container = components["schemas"]["Container"];
type Repo = components["schemas"]["ContainerRepo"];

const repo = (patch: Partial<Repo> = {}): Repo => ({
	repoId: "r1",
	linkId: "crp_1",
	repoSlug: "atlas",
	deployOrder: null,
	followsId: null,
	part: null,
	autoRebase: true,
	slug: "atlas",
	fullName: "northport/atlas",
	mode: "worktree",
	branch: "ctr/x",
	base: "origin/main",
	additions: 0,
	deletions: 0,
	commits: 0,
	dirty: 0,
	pushed: false,
	unpushed: 0,
	aheadBase: 0,
	behindBase: 0,
	upstreamBehind: 0,
	operation: null,
	conflicted: [],
	worktreeRemoved: false,
	pr: null,
	...patch,
});
const project = (repos: Repo[], mergeQueue: Container["mergeQueue"] = null) => ({ repos, mergeQueue, status: "done", criteria: { done: 0, total: 0, open: [], acceptedAt: null } }) as unknown as Container;
const pr = (state: "open" | "closed" | "merged", mergeable: "mergeable" | "conflicting" | "unknown" = "mergeable") => ({ number: 7, url: "https://github.com/northport/atlas/pull/7", state, mergeable, draft: false });

/** The road as the bar shows it: `Push branch*` is the primary button, `(Open PRs)` is disabled with a reason, `[…]` its dropdown. */
/** Spec criteria with `open` of `total` still unticked. */
const open = (count: number, total = 10) => ({ done: total - count, total });
const road = (container: Container, openCriteria = 0) => {
	const bar = doneBar(container, open(openCriteria));
	return `${bar.kind}: ${bar.actions.map((action) => (action.pending ? `${action.label}…*` : action.reason ? `(${action.label})` : action.primary ? `${action.label}*` : action.label) + (action.more ? ` [${action.more.map((item) => item.label).join(", ")}]` : "")).join(" | ")}`;
};

/** One worktree at each step of the ladder, in the ladder's order. */
const AT: Record<string, Repo> = {
	operation: repo({ commits: 2, pushed: true, dirty: 1, operation: "merge", conflicted: ["config.txt"], pr: pr("open", "conflicting") }),
	commit: repo({ commits: 2, pushed: true, dirty: 3, pr: pr("open") }),
	push: repo({ commits: 3, pushed: true, unpushed: 1, pr: pr("open") }),
	conflict: repo({ commits: 2, pushed: true, pr: pr("open", "conflicting") }),
	checking: repo({ commits: 2, pushed: true, pr: pr("open", "unknown") }),
	"open-pr": repo({ commits: 2, pushed: true }),
	merge: repo({ commits: 2, pushed: true, pr: pr("open") }),
	merged: repo({ commits: 2, pushed: true, pr: pr("merged"), worktreeRemoved: true }),
	none: repo(),
};

describe("the git ladder", () => {
	test("each worktree is at exactly the step its state says", () => {
		for (const step of GIT_STEPS) expect(gitStep(AT[step]!)).toBe(step);
	});

	test("over several worktrees the earliest step wins, whatever the order", () => {
		for (let i = 0; i < GIT_STEPS.length; i++) {
			for (let j = i; j < GIT_STEPS.length; j++) {
				const a = { ...AT[GIT_STEPS[i]!]!, slug: "a" };
				const b = { ...AT[GIT_STEPS[j]!]!, slug: "b" };
				expect(firstStep([a, b]).step).toBe(GIT_STEPS[i]!);
				expect(firstStep([b, a]).step).toBe(GIT_STEPS[i]!);
			}
		}
	});

	test("a checkout that was removed when the project was done is not asked for commits", () => {
		expect(gitStep(repo({ commits: 2, pushed: true, dirty: 4, pr: pr("merged"), worktreeRemoved: true }))).toBe("merged");
	});
});

describe("the bar under a finished project's spec", () => {
	test("always has exactly one next step, every disabled button says why, and Close project only at the end", () => {
		const cases = [
			project([]),
			project([repo({ mode: "readonly" })]),
			project([repo()]),
			project([repo({ dirty: 3 })]),
			project([repo({ commits: 2 })]),
			project([repo({ commits: 2, pushed: true })]),
			project([repo({ commits: 2, pushed: true, unpushed: 1 })]),
			project([repo({ commits: 2, pushed: true, pr: pr("open") })]),
			project([repo({ commits: 3, pushed: true, unpushed: 1, pr: pr("open") })]),
			project([repo({ commits: 2, pushed: true, pr: pr("merged"), worktreeRemoved: true })]),
			project([repo({ commits: 0, pr: pr("closed") })]),
			project([repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "design-system", commits: 1 })]),
			...Object.values(AT).map((one) => project([one])),
			...Object.values(AT).map((one) => project([one, repo({ slug: "design-system", commits: 1, dirty: 2 })])),
			...Object.values(AT).map((one) => project([one, repo({ slug: "design-system", commits: 2, pushed: true, pr: pr("open", "conflicting") })])),
		];
		for (const container of cases) {
			// With criteria open, the one primary is never Close project.
			const held = doneBar(container, open(1));
			expect(held.actions.filter((action) => action.primary).length).toBe(1);
			expect(held.actions.some((action) => action.id === "close")).toBe(false);
			const bar = doneBar(container);
			expect(bar.actions.filter((action) => action.primary).length).toBe(1);
			// The next step can be pressed, except while GitHub is still deciding: then it waits and says so.
			expect(bar.actions.some((action) => action.primary && action.reason && !action.pending)).toBe(false);
			expect(bar.actions.every((action) => !action.pending || !!action.reason)).toBe(true);
			// Close project is on the bar only at the end of the road, and then it is the next step.
			const closes = bar.actions.filter((action) => action.id === "close");
			expect(closes.length).toBe(["no-repo", "no-commits", "merged"].includes(bar.kind) ? 1 : 0);
			expect(closes.every((action) => action.primary && !action.reason)).toBe(true);
			expect(new Set(bar.actions.map((action) => action.id)).size).toBe(bar.actions.length);
			expect(bar.text.length).toBeGreaterThan(20);
		}
	});

	test("says plainly when there is nothing to push, and offers the files instead", () => {
		expect(road(project([]))).toBe("no-repo: Take files into the workspace… | Close project*");
		expect(doneBar(project([])).text).toBe("No repository is attached, so there is nothing to push. What was made is in this project's files.");
		// A repository that is only read counts as none: nothing can be pushed from it.
		expect(road(project([repo({ mode: "readonly" })]))).toBe("no-repo: Take files into the workspace… | Close project*");
		expect(road(project([repo()]))).toBe("no-commits: Take files into the workspace… | Close project*");
		expect(doneBar(project([repo()])).text).toContain("Nothing was committed in atlas");
		expect(road(project([repo({ dirty: 3 })]))).toBe("uncommitted: Review changes* | Take files into the workspace…");
		expect(road(project([repo({ commits: 0, pr: pr("closed") })]))).toBe("no-commits: Take files into the workspace… | Close project*");
	});

	test("offers to create the pull request on GitHub by hand, one entry per branch it could be opened from", () => {
		expect(compareUrl(repo({ branch: "ctr/bulk-select", base: "origin/release/2.0" }))).toBe("https://github.com/northport/atlas/compare/release/2.0...ctr/bulk-select?expand=1");
		const bar = doneBar(project([repo({ commits: 2, pushed: true }), repo({ slug: "design-system", fullName: "northport/design-system", commits: 1, pushed: true }), repo({ slug: "docs", commits: 1 })]), open(0));
		expect(bar.actions.find((action) => action.id === "prs")?.more).toEqual([
			{ id: "compare:atlas", label: "Create PR on GitHub: atlas" },
			{ id: "compare:design-system", label: "Create PR on GitHub: design-system" },
			{ id: "queue", label: "Queue for merge" },
		]);
	});

	test("walks push → pull requests → merge → close", () => {
		expect(road(project([repo({ commits: 2 })]))).toBe("push: Push branch* [Queue for merge] | (Open PRs)");
		expect(road(project([repo({ commits: 2, pushed: true })]))).toBe("open-prs: (Push branch) | Open PRs* [Create PR on GitHub, Queue for merge]");
		expect(road(project([repo({ commits: 2, pushed: true, pr: pr("open") })]))).toBe("review: (Push branch) | Merge PRs and finish* [Merge PRs only, Queue for merge]");
		expect(road(project([repo({ commits: 2, pushed: true, pr: pr("merged"), worktreeRemoved: true })]))).toBe("merged: View merged PRs | Close project*");
		// One repository merged, another with commits still to push: the road goes on for that one.
		expect(road(project([repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "design-system", commits: 1 })]))).toBe("push: Push branch* [Queue for merge] | (Open PRs)");
	});

	test("step 1: a merge left half done comes before everything", () => {
		const bar = doneBar(project([AT.operation!]));
		expect(road(project([AT.operation!]))).toBe("operation: Finish or abort…* | (Merge PRs)");
		expect(bar.head).toBe("A merge is half done");
		expect(bar.text).toContain("atlas is in the middle of a merge with 1 file in conflict");
		expect(bar.actions[0]).toMatchObject({ id: "finish", repo: "atlas" });
	});

	test("step 2: uncommitted files come first, even with a pull request open", () => {
		// The case from the Todo: a PR is open and files are uncommitted. "Merge PRs" is not the next step.
		const container = project([AT.commit!]);
		const bar = doneBar(container);
		expect(road(container)).toBe("uncommitted: Review changes* | (Merge PRs)");
		expect(bar.head).toBe("Uncommitted changes");
		expect(bar.text).toStartWith("atlas: 3 files.");
		expect(bar.actions.find((action) => action.primary)).toMatchObject({ id: "git", label: "Review changes", repo: "atlas" });
		expect(bar.actions.find((action) => action.id === "merge")!.reason).toBe("Merge PRs: commit or discard the changed files first.");
		// Nowhere does it claim that everything is on GitHub.
		expect(JSON.stringify(bar)).not.toContain("already on GitHub");
		// One file, and a second worktree with changes of its own.
		expect(doneBar(project([repo({ dirty: 1, commits: 1 }), repo({ slug: "design-system", dirty: 2 })])).text).toStartWith("atlas: 1 file, and 1 more worktree.");
		// Unpushed commits wait behind the commit as well.
		expect(road(project([repo({ commits: 3, pushed: true, unpushed: 1, dirty: 2, pr: pr("open") })]))).toBe("uncommitted: Review changes* | (Push branch) | (Merge PRs)");
	});

	test("step 3: commits that are not pushed come before merging", () => {
		// New commits after the pull request was opened: merging now would leave them out.
		expect(road(project([AT.push!]))).toBe("push: Push branch* [Queue for merge] | (Merge PRs)");
		expect(doneBar(project([AT.push!])).text).toContain("atlas #7 does not have them yet");
	});

	test("step 4: a pull request that conflicts is resolved, not merged", () => {
		const bar = doneBar(project([AT.conflict!]));
		expect(road(project([AT.conflict!]))).toBe("conflict: Resolve conflicts* [Queue for merge] | (Merge PRs)");
		expect(bar.text).toBe("atlas #7 conflicts with main, so GitHub cannot merge it. Resolve the conflicts, push, then merge.");
		expect(bar.actions.find((action) => action.id === "merge")!.reason).toBe("Merge PRs: atlas #7 conflicts with main.");
		expect(bar.actions[0]).toMatchObject({ id: "resolve", repo: "atlas" });
		// One conflicting pull request holds back the merge of the others.
		expect(road(project([AT.merge!, { ...AT.conflict!, slug: "design-system" }]))).toBe("conflict: Resolve conflicts* [Queue for merge] | (Merge PRs)");
	});

	test("step 5: while GitHub has not decided, the merge waits and says so", () => {
		const bar = doneBar(project([AT.checking!]));
		expect(road(project([AT.checking!]))).toBe("checking: Checking merge status……*");
		expect(bar.actions[0]).toMatchObject({ id: "merge", pending: true, primary: true });
		expect(bar.actions[0]!.reason).toContain("checks again by itself");
	});

	test("steps 6 to 8: open pull requests, merge them, close", () => {
		expect(doneBar(project([AT["open-pr"]!])).kind).toBe("open-prs");
		expect(doneBar(project([AT.merge!])).kind).toBe("review");
		expect(doneBar(project([AT.merged!])).kind).toBe("merged");
		// Pushed without a pull request beside one that is open: opening comes before merging.
		expect(road(project([AT.merge!, { ...AT["open-pr"]!, slug: "design-system" }]))).toBe("open-prs: (Push branch) | Open PRs* [Create PR on GitHub, Queue for merge]");
	});

	test("unfinished plan steps: Continue working is primary, merging stays but is not", () => {
		const bar = doneBar(project([AT.merge!]), null, 2);
		expect(bar.actions[0]).toMatchObject({ id: "continue", primary: true });
		expect(bar.actions.find((a) => a.id === "merge-close")?.primary).toBeUndefined();
		expect(bar.head).toBe("2 steps are not done");
		expect(doneBar(project([AT.merge!]), null, 0).actions[0]).not.toMatchObject({ id: "continue" });
	});

	test("in the merge queue: the bar says where the queue is, and offers Remove (and Retry once it failed)", () => {
		const open = [AT.conflict!];
		expect(road(project(open, { state: "queued", position: 2, error: null, paused: false }))).toBe("queued: Queued……* | Pause queue | Remove from queue");
		expect(doneBar(project(open, { state: "queued", position: 2, error: null, paused: false })).head).toBe("Queued for merge, 2nd");
		expect(doneBar(project(open, { state: "resolving", position: 1, error: null, paused: false })).head).toBe("Merge queue: resolving conflicts in atlas");
		expect(doneBar(project(open, { state: "checks", position: 1, error: null, paused: false })).head).toBe("Merge queue: waiting for CI");
		const failed = doneBar(project(open, { state: "failed", position: 0, error: "CI failed in atlas: build.", paused: false }));
		expect(road(project(open, { state: "failed", position: 0, error: "CI failed in atlas: build.", paused: false }))).toBe("queue-failed: Retry* | Remove from queue");
		expect([failed.head, failed.text]).toEqual(["Merge queue failed", "CI failed in atlas: build."]);
	});

	test("with the merge queue paused: the bar says so and offers Resume; a failed item still offers Retry", () => {
		const open = [AT.conflict!];
		expect(road(project(open, { state: "resolving", position: 1, error: null, paused: true }))).toBe("queued: Resume queue* | Remove from queue");
		expect(doneBar(project(open, { state: "queued", position: 3, error: null, paused: true })).head).toBe("Merge queue paused, 3rd");
		expect(road(project(open, { state: "failed", position: 0, error: "CI failed.", paused: true }))).toBe("queue-failed: Retry* | Remove from queue");
	});

	test("skipped criteria are not open: a project whose unticked criteria are all skipped merges as a fully ticked one", () => {
		const ready = project([AT.merge!]);
		expect(doneBar(ready, { done: 8, total: 10, skipped: 2 })).toEqual(doneBar(ready));
		expect(doneBar(ready, { done: 8, total: 10, skipped: 1 }).kind).toBe("criteria-open");
	});

	test("open criteria hold the merge back until someone continues or accepts; push and open PRs stay", () => {
		const ready = project([AT.merge!]);
		const held = doneBar(ready, open(1));
		expect(road(ready, 1)).toBe("criteria-open: Review criteria* [Continue working, Accept as is] | (Push branch) | (Merge PRs and finish)");
		// The next step is to see them: the one button leads to the criteria, not to closing the project.
		expect(held.actions.filter((action) => action.primary).map((action) => action.id)).toEqual(["criteria"]);
		// Both ways on are offered beside it, so they need no detour through the Plan tab or the "…".
		expect(held.actions[0]!.more!.map((item) => item.id)).toEqual(["continue", "accept"]);
		expect(held.actions.find((action) => action.id === "merge-close")!.reason).toBe("Merge PRs: 1 criterion is still open: continue working or accept it first.");
		expect(held.text).toContain("atlas #7 can be merged, but 1 criterion is still open");
		expect(doneBar(ready, open(3)).actions.find((action) => action.id === "merge-close")!.reason).toContain("3 criteria are still open");
		// Accepted (or all ticked): the same bar as for a fully ticked project.
		expect(doneBar(ready, open(0))).toEqual(doneBar(ready));
		expect(road(ready, 0)).toBe("review: (Push branch) | Merge PRs and finish* [Merge PRs only, Queue for merge]");
		// Pushing and opening pull requests are still the next step: a draft PR is still useful.
		expect(road(project([repo({ commits: 2 })]), 1)).toBe("push: Push branch* | (Open PRs)");
		expect(road(project([repo({ commits: 2, pushed: true })]), 1)).toBe("open-prs: (Push branch) | Open PRs* [Create PR on GitHub]");
	});

	test("with criteria open no head reads Done: it says how many are ticked and open instead", () => {
		const projects = [project([]), project([repo()]), project([repo({ commits: 2 })]), project([repo({ commits: 2, pushed: true })]), project([repo({ pr: pr("closed") })])];
		const kinds = projects.map((p) => doneBar(p).kind);
		expect(kinds).toEqual(["no-repo", "no-commits", "push", "open-prs", "no-commits"]);
		// Nothing open (none, all ticked, or accepted): the heads are unchanged.
		for (const p of projects) {
			expect(doneBar(p).head).toBe("Done");
			expect(doneBar(p, open(0)).head).toBe("Done");
			expect(doneBar(p, { ...open(1), accepted: true }).head).toBe("Done");
		}
		for (const p of projects) expect(doneBar(p, open(1, 11)).head).toBe("10 of 11 met, 1 open");
		for (const p of projects) expect(doneBar(p, open(3)).head).toBe("7 of 10 met, 3 open");
		// Every rung of the ladder, queued ones included: never "Done" while something is open.
		for (const step of Object.keys(AT)) expect(doneBar(project([AT[step]!]), open(1)).head).not.toBe("Done");
		// The heads that were not "Done" stay as they are.
		expect(doneBar(project([AT.conflict!]), open(1)).head).toBe("PR conflicts");
		expect(doneBar(project([AT.push!]), open(1)).head).toBe("Commits to push");
	});
});

describe("Close project at the end of the road", () => {
	const ENDS: Record<string, Container> = {
		"no-repo": project([]),
		"no-commits": project([repo()]),
		merged: project([AT.merged!]),
		"closed-pr": project([repo({ commits: 0, pr: pr("closed") })]),
	};
	const QUEUES: Container["mergeQueue"][] = [
		{ state: "queued", position: 2, error: null, paused: false },
		{ state: "resolving", position: 1, error: null, paused: true },
		{ state: "failed", position: 0, error: "CI failed.", paused: false },
	];
	const hasClose = (bar: ReturnType<typeof doneBar>) => bar.actions.some((action) => action.id === "close");

	test("is offered only on end steps: never while something is left to commit, push, open, resolve, merge or queue", () => {
		for (const step of Object.keys(AT)) {
			const bar = doneBar(project([AT[step]!]));
			expect([step, hasClose(bar)]).toEqual([step, step === "merged" || step === "none"]);
		}
		for (const queue of QUEUES) expect(hasClose(doneBar(project([AT.conflict!], queue)))).toBe(false);
		for (const end of Object.values(ENDS)) expect(hasClose(doneBar(end))).toBe(true);
	});

	test("with criteria open, an end step leads to the criteria instead, and Close project is not on the bar", () => {
		expect(road(ENDS["no-repo"]!, 3)).toBe("criteria-open: Review criteria* [Continue working, Accept as is] | Take files into the workspace…");
		expect(road(ENDS["no-commits"]!, 1)).toBe("criteria-open: Review criteria* [Continue working, Accept as is] | Take files into the workspace…");
		expect(road(ENDS.merged!, 1)).toBe("criteria-open: Review criteria* [Continue working, Accept as is] | View merged PRs");
		expect(road(ENDS["closed-pr"]!, 1)).toBe("criteria-open: Review criteria* [Continue working, Accept as is] | Take files into the workspace…");
		const bar = doneBar(ENDS["no-repo"]!, open(3));
		expect(bar.head).toBe("7 of 10 met, 3 open");
		expect(bar.text).toBe("3 criteria are still open in the spec. Continue working on them, or accept the project as it is, before closing it. No repository is attached, so there is nothing to push. What was made is in this project's files.");
		expect(doneBar(ENDS.merged!, open(1)).text).toBe("1 criterion is still open in the spec. Continue working on it, or accept the project as it is, before closing it. The branches are merged.");
		for (const end of Object.values(ENDS)) {
			const held = doneBar(end, open(2));
			expect(hasClose(held)).toBe(false);
			expect(held.actions.filter((action) => action.primary).map((action) => action.id)).toEqual(["criteria"]);
		// Both ways on are offered beside it, so they need no detour through the Plan tab or the "…".
		expect(held.actions[0]!.more!.map((item) => item.id)).toEqual(["continue", "accept"]);
		}
	});

	test("once the criteria are ticked or accepted, Close project is the next step again", () => {
		for (const end of Object.values(ENDS)) {
			for (const criteria of [open(0), { ...open(2), accepted: true }]) {
				const bar = doneBar(end, criteria);
				expect(bar).toEqual(doneBar(end));
				expect(bar.actions.filter((action) => action.primary).map((action) => action.id)).toEqual(["close"]);
			}
		}
	});

	test("in a ranked spec, open shoulds and nice-to-haves do not hold it: Close project stays, and the text names them", () => {
		const count = (done: number, total: number) => ({ done, total, skipped: 0 });
		const ranked = (must: [number, number], should: [number, number], nice: [number, number]) => ({ done: must[0] + should[0] + nice[0], total: must[1] + should[1] + nice[1], priorities: { must: count(...must), should: count(...should), nice: count(...nice) } });
		for (const end of Object.values(ENDS)) {
			const shoulds = doneBar(end, ranked([3, 3], [0, 2], [0, 0]));
			expect(shoulds.actions.filter((action) => action.primary).map((action) => action.id)).toEqual(["close"]);
			expect(shoulds.text).toStartWith("Every must-have is met; 2 shoulds are open. ");
			const nice = doneBar(end, ranked([3, 3], [2, 2], [0, 1]));
			expect(nice.actions.filter((action) => action.primary).map((action) => action.id)).toEqual(["close"]);
			expect(nice.text).toStartWith("Every must-have and should is met; 1 nice-to-have is open. ");
			expect(nice.head).toBe(doneBar(end).head);
			// An open must-have holds it, with the ranked words.
			const must = doneBar(end, ranked([2, 3], [0, 2], [0, 0]));
			expect(must.kind).toBe("criteria-open");
			expect(must.text).toStartWith("1 must-have is still open in the spec.");
			expect(hasClose(must)).toBe(false);
		}
	});
});

describe("projectState", () => {
	const at = (patch: Partial<Container>, repos: Repo[] = []) => ({ status: "ready", agentState: "running", flow: "spec", closedAt: null, ...patch, repos }) as Container;
	const numbered = (number: number, state: "open" | "closed" | "merged") => ({ ...pr(state), number, url: `https://github.com/northport/atlas/pull/${number}` });

	test("an open project without pull requests is active, with its status", () => {
		expect(projectState(at({}))).toEqual({ state: "active", label: "Working", prs: [], closed: false });
		expect(projectState(at({ status: "draft", agentState: "idle" }))).toMatchObject({ state: "active", label: "Draft" });
		// Done by its agent, but nothing merged: still active for the blocks it links.
		expect(projectState(at({ status: "done", agentState: "idle" }))).toMatchObject({ state: "active", label: "Done" });
	});

	test("done once every worktree pull request is merged or closed", () => {
		expect(projectState(at({ status: "done" }, [repo({ pr: numbered(12, "merged") })]))).toEqual({ state: "done", label: "PR #12 merged", prs: [{ url: "https://github.com/northport/atlas/pull/12", number: 12, state: "merged" }], closed: false });
		expect(projectState(at({}, [repo({ pr: numbered(12, "merged") }), repo({ slug: "web", pr: numbered(3, "closed") })]))).toMatchObject({ state: "done", label: "2 PRs merged or closed" });
		expect(projectState(at({}, [repo({ pr: numbered(12, "merged") }), repo({ slug: "web", pr: numbered(3, "open") })]))).toMatchObject({ state: "active", label: "Working" });
		// A read-only checkout has no pull request of its own to wait for.
		expect(projectState(at({}, [repo({ pr: numbered(12, "merged") }), repo({ slug: "docs", mode: "readonly" })]))).toMatchObject({ state: "done" });
	});

	test("a closed project is done, with or without pull requests", () => {
		expect(projectState(at({ closedAt: "2026-10-05T10:00:00.000Z" }))).toEqual({ state: "done", label: "Closed", prs: [], closed: true });
		expect(projectState(at({ closedAt: "2026-10-05T10:00:00.000Z" }, [repo({ pr: numbered(4, "open") })]))).toMatchObject({ state: "done", label: "Closed", closed: true, prs: [{ number: 4, state: "open" }] });
	});
});

describe("a spec that ranks its criteria", () => {
	const count = (done: number, total: number) => ({ done, total, skipped: 0 });
	const ranked = (must: [number, number], should: [number, number], nice: [number, number]) => ({
		done: must[0] + should[0] + nice[0],
		total: must[1] + should[1] + nice[1],
		priorities: { must: count(...must), should: count(...should), nice: count(...nice) },
	});
	const merge = project([repo({ commits: 2, pushed: true, pr: pr("open") })]);
	const label = (bar: ReturnType<typeof doneBar>) => bar.actions.map((action) => (action.reason ? `(${action.label})` : action.primary ? `${action.label}*` : action.label)).join(" | ");

	test("open must-haves hold the merge, and the bar names them", () => {
		const bar = doneBar(merge, ranked([7, 9], [4, 7], [0, 2]));
		expect(bar.kind).toBe("criteria-open");
		expect(bar.head).toBe("Must-haves open");
		expect(bar.text).toContain("but 2 must-haves are still open in the spec");
		expect(label(bar)).toBe("Review criteria* | (Push branch) | (Merge PRs and finish)");
	});

	test("with every must-have met, open shoulds do not hold the merge", () => {
		const bar = doneBar(merge, ranked([9, 9], [5, 7], [0, 2]));
		expect(bar.kind).toBe("review");
		expect(bar.text).toStartWith("Every must-have is met; 2 shoulds and 2 nice-to-haves are open. They do not hold up merging");
		expect(label(bar)).toBe("(Push branch) | Merge PRs and finish*");
	});

	test("with every must and should met, it is ready for review", () => {
		const bar = doneBar(project([repo({ commits: 2, pushed: true })]), ranked([9, 9], [7, 7], [0, 2]));
		expect(bar).toMatchObject({ kind: "open-prs", head: "Ready for review" });
		expect(bar.text).toStartWith("Every must-have and should is met; 2 nice-to-haves are open.");
	});

	test("a spec without priorities holds the merge on every open criterion, as before", () => {
		const bar = doneBar(merge, { done: 9, total: 10, priorities: { must: count(9, 10), should: count(0, 0), nice: count(0, 0) } });
		expect(bar).toMatchObject({ kind: "criteria-open", head: "Criteria open" });
		expect(bar.text).toContain("1 criterion is still open");
	});
});
