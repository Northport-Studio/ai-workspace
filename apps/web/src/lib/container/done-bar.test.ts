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
/** Spec criteria with `open` of `total` still unticked. */
const open = (count: number, total = 10) => ({ done: total - count, total });
/** The bar's kind and the id of its one next step. */
const next = (bar: ReturnType<typeof doneBar>) => [bar.kind, bar.actions.filter((action) => action.primary).map((action) => action.id)];
const hasClose = (bar: ReturnType<typeof doneBar>) => bar.actions.some((action) => action.id === "close");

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
			project([repo({ commits: 0, pr: pr("closed") })]),
			project([repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "design-system", commits: 1 })]),
			...Object.values(AT).map((one) => project([one])),
			...Object.values(AT).map((one) => project([one, repo({ slug: "design-system", commits: 1, dirty: 2 })])),
			...Object.values(AT).map((one) => project([one, repo({ slug: "design-system", commits: 2, pushed: true, pr: pr("open", "conflicting") })])),
		];
		for (const container of cases) {
			const held = doneBar(container, open(1));
			expect(held.actions.filter((action) => action.primary).length).toBe(1);
			expect(hasClose(held)).toBe(false);
			const bar = doneBar(container);
			expect(bar.actions.filter((action) => action.primary).length).toBe(1);
			expect(bar.actions.some((action) => action.primary && action.reason && !action.pending)).toBe(false);
			expect(bar.actions.every((action) => !action.pending || !!action.reason)).toBe(true);
			const closes = bar.actions.filter((action) => action.id === "close");
			expect(closes.length).toBe(["no-repo", "no-commits", "merged"].includes(bar.kind) ? 1 : 0);
			expect(closes.every((action) => action.primary && !action.reason)).toBe(true);
			expect(new Set(bar.actions.map((action) => action.id)).size).toBe(bar.actions.length);
		}
	});

	test("walks the ladder in order: finish, commit, push, resolve, wait, open, merge, close", () => {
		expect(next(doneBar(project([AT.operation!])))).toEqual(["operation", ["finish"]]);
		expect(next(doneBar(project([AT.commit!])))).toEqual(["uncommitted", ["git"]]);
		expect(next(doneBar(project([AT.push!])))).toEqual(["push", ["push"]]);
		expect(next(doneBar(project([AT.conflict!])))).toEqual(["conflict", ["resolve"]]);
		expect(next(doneBar(project([AT.checking!])))).toEqual(["checking", ["merge"]]);
		expect(doneBar(project([AT.checking!])).actions[0]).toMatchObject({ pending: true });
		expect(next(doneBar(project([AT["open-pr"]!])))).toEqual(["open-prs", ["prs"]]);
		expect(next(doneBar(project([AT.merge!])))).toEqual(["review", ["merge-close"]]);
		expect(next(doneBar(project([AT.merged!])))).toEqual(["merged", ["close"]]);
		expect(next(doneBar(project([])))).toEqual(["no-repo", ["close"]]);
		expect(next(doneBar(project([repo({ mode: "readonly" })])))).toEqual(["no-repo", ["close"]]);
		// Uncommitted files hold the merge back even with a pull request open, and the merge says why.
		expect(doneBar(project([AT.commit!])).actions.find((action) => action.id === "merge")!.reason).toBeTruthy();
		// One conflicting pull request holds back the merge of the others; one merged repo does not end the road for another.
		expect(next(doneBar(project([AT.merge!, { ...AT.conflict!, slug: "design-system" }])))).toEqual(["conflict", ["resolve"]]);
		expect(next(doneBar(project([repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "design-system", commits: 1 })])))).toEqual(["push", ["push"]]);
	});

	test("offers to create the pull request on GitHub by hand, one entry per branch it could be opened from", () => {
		expect(compareUrl(repo({ branch: "ctr/bulk-select", base: "origin/release/2.0" }))).toBe("https://github.com/northport/atlas/compare/release/2.0...ctr/bulk-select?expand=1");
		const bar = doneBar(project([repo({ commits: 2, pushed: true }), repo({ slug: "design-system", fullName: "northport/design-system", commits: 1, pushed: true }), repo({ slug: "docs", commits: 1 })]), open(0));
		expect(bar.actions.find((action) => action.id === "prs")?.more?.map((item) => item.id)).toEqual(["compare:atlas", "compare:design-system", "queue"]);
	});

	test("unfinished plan steps: Continue working is primary, merging stays but is not", () => {
		const bar = doneBar(project([AT.merge!]), null, 2);
		expect(bar.actions[0]).toMatchObject({ id: "continue", primary: true });
		expect(bar.actions.find((a) => a.id === "merge-close")?.primary).toBeUndefined();
		expect(doneBar(project([AT.merge!]), null, 0).actions[0]).not.toMatchObject({ id: "continue" });
	});

	test("in the merge queue: waiting, paused or failed, with Remove always offered", () => {
		const ids = (queue: Container["mergeQueue"]) => {
			const bar = doneBar(project([AT.conflict!], queue));
			return [bar.kind, bar.actions.map((action) => (action.primary ? `${action.id}*` : action.id))];
		};
		expect(ids({ state: "queued", position: 2, error: null, paused: false })).toEqual(["queued", ["queued*", "queue-pause", "dequeue"]]);
		expect(ids({ state: "resolving", position: 1, error: null, paused: true })).toEqual(["queued", ["queue-resume*", "dequeue"]]);
		expect(ids({ state: "failed", position: 0, error: "CI failed.", paused: false })).toEqual(["queue-failed", ["queue-retry*", "dequeue"]]);
		expect(ids({ state: "failed", position: 0, error: "CI failed.", paused: true })).toEqual(["queue-failed", ["queue-retry*", "dequeue"]]);
	});

	test("skipped criteria are not open; accepted or ticked criteria give the same bar as none", () => {
		const ready = project([AT.merge!]);
		expect(doneBar(ready, { done: 8, total: 10, skipped: 2 })).toEqual(doneBar(ready));
		expect(doneBar(ready, { done: 8, total: 10, skipped: 1 }).kind).toBe("criteria-open");
		expect(doneBar(ready, open(0))).toEqual(doneBar(ready));
	});

	test("open criteria hold the merge back until someone continues or accepts; push and open PRs stay", () => {
		const held = doneBar(project([AT.merge!]), open(1));
		expect(next(held)).toEqual(["criteria-open", ["criteria"]]);
		expect(held.actions[0]!.more!.map((item) => item.id)).toEqual(["continue", "accept"]);
		expect(held.actions.find((action) => action.id === "merge-close")!.reason).toBeTruthy();
		expect(next(doneBar(project([repo({ commits: 2 })]), open(1)))).toEqual(["push", ["push"]]);
		expect(next(doneBar(project([repo({ commits: 2, pushed: true })]), open(1)))).toEqual(["open-prs", ["prs"]]);
	});

	test("with criteria open no head reads Done", () => {
		for (const step of Object.keys(AT)) expect(doneBar(project([AT[step]!]), open(1)).head).not.toBe("Done");
		for (const p of [project([]), project([repo()])]) {
			expect(doneBar(p).head).toBe("Done");
			expect(doneBar(p, { ...open(1), accepted: true }).head).toBe("Done");
		}
	});
});

describe("Close project at the end of the road", () => {
	const ENDS: Container[] = [project([]), project([repo()]), project([AT.merged!]), project([repo({ commits: 0, pr: pr("closed") })])];
	const QUEUES: Container["mergeQueue"][] = [
		{ state: "queued", position: 2, error: null, paused: false },
		{ state: "resolving", position: 1, error: null, paused: true },
		{ state: "failed", position: 0, error: "CI failed.", paused: false },
	];
	const count = (done: number, total: number) => ({ done, total, skipped: 0 });
	const ranked = (must: [number, number], should: [number, number], nice: [number, number]) => ({ done: must[0] + should[0] + nice[0], total: must[1] + should[1] + nice[1], priorities: { must: count(...must), should: count(...should), nice: count(...nice) } });

	test("is offered only on end steps: never while something is left to commit, push, open, resolve, merge or queue", () => {
		for (const step of Object.keys(AT)) expect([step, hasClose(doneBar(project([AT[step]!])))]).toEqual([step, step === "merged" || step === "none"]);
		for (const queue of QUEUES) expect(hasClose(doneBar(project([AT.conflict!], queue)))).toBe(false);
		for (const end of ENDS) expect(hasClose(doneBar(end))).toBe(true);
	});

	test("criteria open lead to the criteria; ticked or accepted lead back to Close project", () => {
		for (const end of ENDS) {
			const held = doneBar(end, open(2));
			expect(hasClose(held)).toBe(false);
			expect(next(held)).toEqual(["criteria-open", ["criteria"]]);
			for (const criteria of [open(0), { ...open(2), accepted: true }]) expect(next(doneBar(end, criteria))[1]).toEqual(["close"]);
		}
	});

	test("in a ranked spec only open must-haves hold it", () => {
		for (const end of ENDS) {
			expect(next(doneBar(end, ranked([3, 3], [0, 2], [0, 0])))[1]).toEqual(["close"]);
			expect(next(doneBar(end, ranked([3, 3], [2, 2], [0, 1])))[1]).toEqual(["close"]);
			expect(next(doneBar(end, ranked([2, 3], [0, 2], [0, 0])))).toEqual(["criteria-open", ["criteria"]]);
		}
		const merge = project([AT.merge!]);
		expect(doneBar(merge, ranked([7, 9], [4, 7], [0, 2])).kind).toBe("criteria-open");
		expect(doneBar(merge, ranked([9, 9], [5, 7], [0, 2])).kind).toBe("review");
		expect(doneBar(merge, { done: 9, total: 10, priorities: { must: count(9, 10), should: count(0, 0), nice: count(0, 0) } }).kind).toBe("criteria-open");
	});
});

describe("projectState", () => {
	const at = (patch: Partial<Container>, repos: Repo[] = []) => ({ status: "ready", agentState: "running", flow: "spec", closedAt: null, ...patch, repos }) as Container;
	const numbered = (number: number, state: "open" | "closed" | "merged") => ({ ...pr(state), number, url: `https://github.com/northport/atlas/pull/${number}` });

	test("active until every worktree pull request is merged or closed, done once closed", () => {
		expect(projectState(at({ status: "done", agentState: "idle" })).state).toBe("active");
		expect(projectState(at({ status: "done" }, [repo({ pr: numbered(12, "merged") })]))).toMatchObject({ state: "done", prs: [{ url: "https://github.com/northport/atlas/pull/12", number: 12, state: "merged" }], closed: false });
		expect(projectState(at({}, [repo({ pr: numbered(12, "merged") }), repo({ slug: "web", pr: numbered(3, "closed") })])).state).toBe("done");
		expect(projectState(at({}, [repo({ pr: numbered(12, "merged") }), repo({ slug: "web", pr: numbered(3, "open") })])).state).toBe("active");
		// A read-only checkout has no pull request of its own to wait for.
		expect(projectState(at({}, [repo({ pr: numbered(12, "merged") }), repo({ slug: "docs", mode: "readonly" })])).state).toBe("done");
		expect(projectState(at({ closedAt: "2026-10-05T10:00:00.000Z" }, [repo({ pr: numbered(4, "open") })]))).toMatchObject({ state: "done", closed: true, prs: [{ number: 4, state: "open" }] });
	});
});
