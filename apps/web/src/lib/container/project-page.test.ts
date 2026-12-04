// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { contextCount, criteriaCount, criteriaRows, criteriaSummary, criteriaVerdict, criteriaWindow, filterCriteria, groupCriteria, openToList, gitLadder, linkedItemsOf, linkedLine, moreLine, projectsLinkedTo, planRows, planSteps, planWindow, projectStage, specOutline, startedLine, startSentence, stepsDone, worktreeLine, worktreesCount } from "./project-page.ts";

type Repo = components["schemas"]["ContainerRepo"];

const repo = (over: Partial<Repo> = {}): Repo => ({ repoId: "repo_1", slug: "atlas", fullName: "northport/atlas", mode: "worktree", branch: "ctr/bulk-select", base: "origin/main", additions: 0, deletions: 0, commits: 0, dirty: 0, pushed: false, unpushed: 0, aheadBase: 0, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [], worktreeRemoved: false, pr: null, ...over }) as Repo;

const SPEC = `# Add bulk select to the asset library

People select a batch of assets, then **delete** them or move them to a folder.
Reuse the bulk bar.

## Acceptance criteria

- [x] Shift-click selects a range of assets
- [ ] Delete asks once and offers Undo — Open: waiting for the design
- [ ] Works with [[block:blk_1]](Design rules)

\`\`\`md
- [ ] an example, not a criterion
\`\`\`
`;

describe("the Spec section's summary", () => {
	test("the title, the goal and every criterion, as they read", () => {
		const outline = specOutline(SPEC);
		expect(outline.title).toBe("Add bulk select to the asset library");
		expect(outline.goal).toBe("People select a batch of assets, then delete them or move them to a folder. Reuse the bulk bar.");
		expect(outline.criteria).toEqual([
			{ text: "Shift-click selects a range of assets", done: true, priority: "must", area: null, tags: [] },
			{ text: "Delete asks once and offers Undo", done: false, priority: "must", area: null, tags: [] },
			{ text: "Works with Design rules", done: false, priority: "must", area: null, tags: [] },
		]);
		expect(specOutline("")).toEqual({ title: "", goal: "", criteria: [] });
	});

	test("what is left out is counted before Open the spec", () => {
		expect(moreLine({ criteria: 5, shown: 2, steps: 4 })).toBe("3 more criteria and a plan in 4 steps.");
		expect(moreLine({ criteria: 3, shown: 2, steps: 0 })).toBe("1 more criterion.");
		expect(moreLine({ criteria: 2, shown: 2, steps: 1 })).toBe("A plan in 1 step.");
		expect(moreLine({ criteria: 0, shown: 0, steps: 0 })).toBe("");
		expect(criteriaCount(0, 5)).toBe("0 of 5 criteria");
		expect(criteriaCount(0, 0)).toBe("");
		expect(planSteps({ progress: null, plan: [{ text: "a", status: "pending" }] } as never)).toBe(1);
		expect(planSteps({ progress: { phases: [{ steps: [{}, {}] }, { steps: [{}] }] }, plan: [] } as never)).toBe(3);
	});
});

describe("the Worktrees section", () => {
	test("a worktree says its branch, its changes, its pull request, and the one thing that needs a look", () => {
		expect(worktreeLine(repo())).toEqual({ sub: "ctr/bulk-select", subMono: true, changes: "No changes yet", state: null, pr: null });
		expect(worktreeLine(repo({ additions: 12, deletions: 3, dirty: 2 }))).toMatchObject({ changes: "+12 −3", state: { label: "2 files not committed", tone: "warn" } });
		expect(worktreeLine(repo({ commits: 2 })).state).toEqual({ label: "2 commits not pushed", tone: "warn" });
		expect(worktreeLine(repo({ commits: 2, pushed: true, unpushed: 1 })).state).toEqual({ label: "1 commit not pushed", tone: "warn" });
		expect(worktreeLine(repo({ commits: 2, pushed: true })).state).toBeNull();
		expect(worktreeLine(repo({ conflicted: ["a.ts"], dirty: 1 })).state).toEqual({ label: "1 file in conflict", tone: "danger" });
		expect(worktreeLine(repo({ operation: "merge", conflicted: ["a.ts"] })).state).toEqual({ label: "A merge is half done", tone: "warn" });
		const open = { number: 12, url: "https://github.com/northport/atlas/pull/12", state: "open" as const, mergeable: "conflicting" as const, draft: false };
		expect(worktreeLine(repo({ commits: 1, pushed: true, pr: open }))).toMatchObject({ state: { label: "Conflicts with main", tone: "danger" }, pr: { number: 12, label: "Open", tone: "info" } });
		expect(worktreeLine(repo({ pr: { ...open, draft: true, mergeable: "mergeable" } })).pr?.label).toBe("Draft");
		expect(worktreeLine(repo({ commits: 1, pushed: false, pr: { ...open, state: "merged" } }))).toMatchObject({ state: null, pr: { label: "Merged", tone: "ok" } });
	});

	test("a read-only checkout says so, and a finished project's worktree that it was removed", () => {
		expect(worktreeLine(repo({ mode: "readonly", branch: "main" }))).toEqual({ sub: "Read-only, on main", subMono: false, changes: "", state: null, pr: null });
		expect(worktreeLine(repo({ worktreeRemoved: true, additions: 4, deletions: 1, dirty: 3 }))).toMatchObject({ sub: "ctr/bulk-select, worktree removed", changes: "+4 −1", state: null });
	});

	test("the heading counts what can be written to", () => {
		expect(worktreesCount([])).toBe("No repository");
		expect(worktreesCount([repo({ mode: "readonly" })])).toBe("None writable");
		expect(worktreesCount([repo()])).toBe("1 writable");
		expect(worktreesCount([repo(), repo({ mode: "readonly" })])).toBe("1 of 2 writable");
	});
});

describe("the Context section", () => {
	test("the heading counts what is linked", () => {
		expect(contextCount(3)).toBe("3 linked");
		expect(contextCount(0)).toBe("Nothing linked");
	});
});

describe("where the project is", () => {
	const pr = (state: "open" | "merged" | "closed") => ({ number: 12, url: "https://github.com/northport/atlas/pull/12", state, mergeable: "mergeable" as const, draft: false });
	const at = (status: string, agentState: string, repos: Repo[] = []) => projectStage({ status, agentState, repos } as Parameters<typeof projectStage>[0]);

	test("a spec that is written or reviewed is at Spec", () => {
		expect(at("creating", "running")).toBe(0);
		expect(at("draft", "idle", [repo()])).toBe(0);
	});

	test("started work is at Work, whatever the agent does, and a done project the agent is at again too", () => {
		expect(at("ready", "running", [repo()])).toBe(1);
		expect(at("ready", "error", [repo({ commits: 2 })])).toBe(1);
		expect(at("ready", "awaiting_input")).toBe(1);
		expect(at("done", "running", [repo({ commits: 2, pushed: true, pr: pr("open") })])).toBe(1);
		expect(at("done", "background", [repo({ commits: 2 })])).toBe(1);
	});

	test("done with something to commit, push, open or merge is at Review", () => {
		expect(at("done", "idle", [repo({ dirty: 3 })])).toBe(2);
		expect(at("done", "idle", [repo({ commits: 2 })])).toBe(2);
		expect(at("done", "idle", [repo({ commits: 2, pushed: true })])).toBe(2);
		expect(at("done", "idle", [repo({ commits: 2, pushed: true, pr: pr("open") })])).toBe(2);
		// One of two pull requests is merged: the other still waits.
		expect(at("done", "idle", [repo({ commits: 1, pushed: true, pr: pr("merged") }), repo({ slug: "api", commits: 1, pushed: true, pr: pr("open") })])).toBe(2);
		// New commits after a merge are pushed and opened again.
		expect(at("done", "idle", [repo({ commits: 1, pushed: true, pr: pr("closed") })])).toBe(2);
	});

	test("every pull request merged is at Merged; a read-only checkout does not count", () => {
		expect(at("done", "idle", [repo({ commits: 2, pushed: true, pr: pr("merged") })])).toBe(3);
		expect(at("done", "idle", [repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "docs", mode: "readonly" })])).toBe(3);
		expect(at("done", "idle", [repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "api" })])).toBe(3);
	});

	test("done with nothing to push stays at Work", () => {
		expect(at("done", "idle")).toBe(1);
		expect(at("done", "idle", [repo()])).toBe(1);
		expect(at("done", "idle", [repo({ mode: "readonly", commits: 3 })])).toBe(1);
	});
});

describe("the project page's lines", () => {
	test("how it started names only what is known", () => {
		expect(startedLine({ by: "Henrik", blocks: 2, place: "the canvas Dev", when: "3h ago" })).toBe("Started by Henrik from 2 blocks in the canvas Dev, 3h ago.");
		expect(startedLine({ by: "Henrik", blocks: 1, when: "3h ago" })).toBe("Started by Henrik from 1 block, 3h ago.");
		expect(startedLine({ by: null, blocks: 0, place: "the docs", when: "yesterday" })).toBe("Started in the docs, yesterday.");
		expect(startedLine({ when: "yesterday" })).toBe("Started, yesterday.");
		expect(startedLine({})).toBe("");
	});

	test("the spec's foot names the repositories the agent gets a branch of", () => {
		expect(startSentence([repo()])).toBe("Nothing is built until you start. The agent then works in its own branch of atlas.");
		expect(startSentence([repo(), repo({ slug: "api" }), repo({ slug: "docs", mode: "readonly" })])).toContain("its own branch of atlas and api.");
		expect(startSentence([repo({ mode: "readonly" })])).toContain("works in the project's own files.");
	});

	test("the spec's foot says what is already on the branch, and that starting carries on from it", () => {
		const slug = "hairprofessional-tool";
		expect(startSentence([repo({ slug })])).toBe(`Nothing is built until you start. The agent then works in its own branch of ${slug}.`);
		expect(startSentence([repo({ slug, commits: 2 })])).toBe(`2 commits are already on the branch of ${slug}. Starting carries on from them.`);
		expect(startSentence([repo({ slug, commits: 1 })])).toBe(`1 commit is already on the branch of ${slug}. Starting carries on from it.`);
		expect(startSentence([repo({ slug, dirty: 3 })])).toBe(`3 changed files are already in the branch of ${slug}, not committed yet. Starting carries on from them.`);
		expect(startSentence([repo({ slug, commits: 1, dirty: 3 })])).toBe(`1 commit and 3 changed files are already on the branch of ${slug}. Starting carries on from them.`);
		// Only the repositories with work are named; "branches" when there are several.
		expect(startSentence([repo({ commits: 2 }), repo({ slug: "api", commits: 1 }), repo({ slug: "web" }), repo({ slug: "docs", mode: "readonly", commits: 4 })])).toBe("3 commits are already on the branches of atlas and api. Starting carries on from them.");
		// A removed checkout's changed files are gone; its commits are not.
		expect(startSentence([repo({ dirty: 3, worktreeRemoved: true })])).toBe("Nothing is built until you start. The agent then works in its own branch of atlas.");
		expect(startSentence([repo({ commits: 1, dirty: 3, worktreeRemoved: true })])).toBe("1 commit is already on the branch of atlas. Starting carries on from it.");
		// Read-only repositories never count.
		expect(startSentence([repo({ mode: "readonly", commits: 2, dirty: 1 })])).toBe("Nothing is built until you start. The agent then works in the project's own files.");
		for (const over of [{ commits: 2 }, { dirty: 3 }, { commits: 1, dirty: 3 }]) expect(startSentence([repo(over)])).not.toContain("Nothing is built");
	});

	test("the plan's steps come from the progress file, else the to-do list, and fold around the step being worked on", () => {
		const plan = Array.from({ length: 9 }, (_, i) => ({ text: `Step ${i + 1}`, status: i < 4 ? "completed" : i === 4 ? "in_progress" : "pending" })) as Parameters<typeof planRows>[0]["plan"];
		const rows = planRows({ progress: null, plan });
		expect(rows.map((row) => row.state)).toEqual(["done", "done", "done", "done", "current", "later", "later", "later", "later"]);
		// The step in progress, the two done before it and the two that come next, filled up with what was done earlier.
		expect(planWindow(rows).rows.map((row) => row.text)).toEqual(["Step 2", "Step 3", "Step 4", "Step 5", "Step 6", "Step 7"]);
		expect(planWindow(rows).more).toBe(3);
		// Steps worked on at once, far apart in the plan, are all in view.
		const apart = Array.from({ length: 12 }, (_, i) => ({ text: `Step ${i + 1}`, state: i < 5 ? ("done" as const) : [5, 6, 9].includes(i) ? ("current" as const) : ("later" as const) }));
		expect(planWindow(apart).rows.map((row) => row.text)).toEqual(["Step 4", "Step 5", "Step 6", "Step 7", "Step 8", "Step 9", "Step 10"]);
		expect(planWindow(apart).more).toBe(5);
		const late = rows.map((row, i) => ({ ...row, state: i < 8 ? ("done" as const) : ("current" as const) }));
		expect(planWindow(late).rows.map((row) => row.text)).toEqual(["Step 4", "Step 5", "Step 6", "Step 7", "Step 8", "Step 9"]);
		expect(planWindow(rows.slice(0, 5))).toMatchObject({ more: 0 });
		const filed = planRows({ plan, progress: { state: null, currentPhase: 1, updated: null, lastAction: null, phases: [{ title: null, steps: [{ n: 1, text: "Read", status: "done", note: null, commit: null }, { n: 2, text: "Ask", status: "blocked", note: null, commit: null }] }] } });
		expect(filed).toEqual([{ text: "Read", state: "done" }, { text: "Ask", state: "blocked" }]);
		expect(stepsDone(4, 9)).toBe("4 of 9 steps");
		expect(stepsDone(1, 3, "tasks")).toBe("1 of 3 tasks");
		expect(stepsDone(0, 0)).toBe("");
	});
});

describe("the Git card's steps", () => {
	const open = { number: 12, url: "https://github.com/northport/atlas/pull/12", state: "open" as const, mergeable: "mergeable" as const, draft: false };
	const states = (repos: Repo[], active = true) => gitLadder(repos, active).map((step) => `${step.id}:${step.state}`);

	test("no worktree, no steps", () => {
		expect(gitLadder([], true)).toEqual([]);
		expect(gitLadder([repo({ mode: "readonly" })], true)).toEqual([]);
	});

	test("the first step that is not done is the current one", () => {
		expect(states([repo({ commits: 3 })])).toEqual(["push:current", "pr:later", "merge:later"]);
		expect(gitLadder([repo({ commits: 3 })], true)[0]).toMatchObject({ title: "Push the branch", sub: "3 commits not pushed yet" });
		expect(states([repo({ commits: 3, pushed: true })])).toEqual(["push:done", "pr:current", "merge:later"]);
		expect(gitLadder([repo({ commits: 3, pushed: true })], true)[1]!.sub).toBe("Into main, once the branch is pushed");
		expect(states([repo({ commits: 3, pushed: true, pr: open })])).toEqual(["push:done", "pr:done", "merge:current"]);
		expect(states([repo({ commits: 3, pushed: true, pr: { ...open, state: "merged" } })])).toEqual(["push:done", "pr:done", "merge:done"]);
	});

	test("uncommitted files come first, and while the agent works every step waits", () => {
		expect(states([repo({ dirty: 2, commits: 1 })])).toEqual(["commit:current", "push:later", "pr:later", "merge:later"]);
		expect(states([repo({ commits: 3 })], false)).toEqual(["push:later", "pr:later", "merge:later"]);
		// New commits on a branch whose pull request is open: push is the step again.
		expect(states([repo({ commits: 3, pushed: true, unpushed: 1, pr: open })])).toEqual(["push:current", "pr:later", "merge:later"]);
	});
});

describe("the Criteria card", () => {
	const criteria = {
		open: [
			{ text: "Delete asks once and offers Undo", reason: "waiting for the design", blocked: null },
			{ text: "Works with  design rules", reason: null, blocked: { repo: "atlas", branch: "origin/main", baseSha: "a1b2c3d", count: 3 } },
		],
		ticks: [{ text: "Shift-click selects a range of assets", tickedAt: "2026-10-01T10:00:00Z", commits: { atlas: "3f2a1c9e0b7d" } }],
	} as unknown as Parameters<typeof criteriaRows>[1];

	test("every criterion of the spec in its order, with its reason or its tick", () => {
		const rows = criteriaRows(specOutline(SPEC).criteria, criteria);
		expect(rows.map((row) => row.state)).toEqual(["met", "open", "blocked"]);
		expect(rows[0]!.tick).toEqual({ at: "2026-10-01T10:00:00Z", commits: { atlas: "3f2a1c9e0b7d" } });
		expect(rows[1]!.reason).toBe("waiting for the design");
		expect(rows[2]!.reason).toBe("Also fails on main");
	});

	test("before the spec is read, what the project reports", () => {
		const rows = criteriaRows([], criteria);
		expect(rows.map((row) => [row.text, row.state])).toEqual([
			["Shift-click selects a range of assets", "met"],
			["Delete asks once and offers Undo", "open"],
			["Works with  design rules", "blocked"],
		]);
	});

	test("folded, the open ones first, filled up with met ones, in the spec's order", () => {
		const rows = ["met", "met", "open", "met", "open", "met"].map((state, i) => ({ text: `c${i}`, state, reason: null, tick: null }) as ReturnType<typeof criteriaRows>[number]);
		expect(criteriaWindow(rows, 6)).toEqual({ rows, more: 0 });
		const folded = criteriaWindow(rows, 3);
		expect(folded.rows.map((row) => row.text)).toEqual(["c0", "c2", "c4"]);
		expect(folded.more).toBe(3);
	});
});

describe("criteria by priority, area and tag", () => {
	const RANKED = `# Bulk

## Acceptance criteria

### Behaviour
- [x] Shift-click selects a range (must) #e2e #keyboard
- [ ] Select all covers every match (must) #e2e
  - Open: in progress
- [ ] Delete offers undo
### Small screens
- [ ] The layout holds at 320 px wide (nice) #phone
- [x] The bulk bar wraps (should) #phone
`;
	const rows = criteriaRows(specOutline(RANKED).criteria, { open: [{ text: "Select all covers every match", reason: "in progress", blocked: null }], ticks: [] } as unknown as Parameters<typeof criteriaRows>[1]);

	test("the outline reads each criterion's area, priority and tags, without the marks", () => {
		expect(specOutline(RANKED).criteria[1]).toEqual({ text: "Select all covers every match", done: false, priority: "must", area: "Behaviour", tags: ["e2e"] });
		expect(rows[1]).toMatchObject({ state: "open", reason: "in progress", priority: "must", area: "Behaviour" });
		expect(rows[2]!.priority).toBe("should");
	});

	test("counts each priority, area and tag", () => {
		const summary = criteriaSummary(rows, true);
		expect(summary.ranked).toBe(true);
		expect(summary.priorities).toEqual({ must: { done: 1, total: 2, skipped: 0 }, should: { done: 1, total: 2, skipped: 0 }, nice: { done: 0, total: 1, skipped: 0 } });
		expect(summary.areas).toEqual([
			{ name: "Behaviour", done: 1, total: 3, skipped: 0, mustOpen: 1 },
			{ name: "Small screens", done: 1, total: 2, skipped: 0, mustOpen: 0 },
		]);
		expect(summary.tags).toEqual([
			{ tag: "e2e", open: 1, total: 2 },
			{ tag: "keyboard", open: 0, total: 1 },
			{ tag: "phone", open: 1, total: 2 },
		]);
	});

	test("the verdict: open must-haves hold the merge; then the shoulds; then the nice-to-haves are only listed", () => {
		expect(criteriaVerdict(criteriaSummary(rows, true))).toEqual({ tone: "warn", head: "1 must-have is open.", text: "Merging waits for them; shoulds and nice-to-haves don't." });
		expect(openToList(rows)).toMatchObject({ label: "Open must-haves", rows: [{ text: "Select all covers every match" }] });
		const nice = rows.map((row) => (row.priority === "nice" ? row : { ...row, state: "met" as const }));
		const verdict = criteriaVerdict(criteriaSummary(nice, true), nice);
		expect(verdict).toEqual({ tone: "ok", head: "Every must-have and should is met.", text: "1 nice-to-have is open: The layout holds at 320 px wide. They don't hold up the pull request; it lists them." });
		expect(openToList(nice)).toMatchObject({ label: "Still open", rows: [{ priority: "nice" }] });
	});

	test("a spec without marks or areas: one area, every criterion a must-have, no verdict", () => {
		const summary = criteriaSummary(criteriaRows(specOutline(SPEC).criteria, { open: [], ticks: [] } as unknown as Parameters<typeof criteriaRows>[1]), true);
		expect(summary.ranked).toBe(false);
		expect(summary.areas).toEqual([{ name: null, done: 1, total: 3, skipped: 0, mustOpen: 2 }]);
		expect(criteriaVerdict(summary)).toBeNull();
	});

	test("the Plan tab narrows by state, priority, tag chips and #tag search", () => {
		const f = (patch: Partial<Parameters<typeof filterCriteria>[1]>) => filterCriteria(rows, { state: "all", priority: "all", tags: [], query: "", ...patch }).map((row) => row.text);
		expect(f({ state: "open", priority: "must" })).toEqual(["Select all covers every match"]);
		expect(f({ tags: ["phone"] })).toEqual(["The layout holds at 320 px wide", "The bulk bar wraps"]);
		expect(f({ query: "#key" })).toEqual(["Shift-click selects a range"]);
		expect(f({ query: "undo" })).toEqual(["Delete offers undo"]);
		expect(f({ state: "needs" })).toEqual([]);
	});

	test("groups by area in the spec's order, by priority, or by state; counts are the whole group's", () => {
		const open = filterCriteria(rows, { state: "open", priority: "all", tags: [], query: "" });
		expect(groupCriteria(open, rows, "area").map((g) => [g.label, g.rows.length, `${g.done}/${g.total}`, g.mustOpen])).toEqual([
			["Behaviour", 2, "1/3", 1],
			["Small screens", 1, "1/2", 0],
		]);
		expect(groupCriteria(rows, rows, "priority").map((g) => g.label)).toEqual(["Must", "Should", "Nice to have"]);
		expect(groupCriteria(rows, rows, "none").map((g) => g.label)).toEqual(["Open", "Met"]);
		const plainRows = criteriaRows(specOutline(SPEC).criteria, { open: [], ticks: [] } as unknown as Parameters<typeof criteriaRows>[1]);
		expect(groupCriteria(plainRows, plainRows, "area").map((g) => [g.label, g.total])).toEqual([["All criteria", 3]]);
	});

	test("before the spec is read, the breakdown the project reports", () => {
		const breakdown = { marked: true, priorities: { must: { done: 7, total: 9, skipped: 0 }, should: { done: 4, total: 7, skipped: 0 }, nice: { done: 0, total: 2, skipped: 0 } }, areas: [{ name: "API", done: 2, total: 3, skipped: 0, mustOpen: 1 }], tags: [] };
		const summary = criteriaSummary([], false, { done: 11, total: 18, breakdown });
		expect(summary).toMatchObject({ ranked: true, priorities: breakdown.priorities, areas: breakdown.areas });
		expect(criteriaSummary([], false, { done: 2, total: 3 })).toMatchObject({ ranked: false, priorities: { must: { done: 2, total: 3, skipped: 0 } } });
	});
});

describe("what a project is linked to", () => {
	const linked = [
		{ id: "c1", sourceDocId: "doc_a", linkedItems: [{ kind: "prototype" as const, id: "blk_p" }, { kind: "file" as const, id: "uploads/a.png" }] },
		{ id: "c2", sourceDocId: null, linkedItems: [{ kind: "doc" as const, id: "doc_a" }] },
		{ id: "c3", sourceDocId: null, linkedItems: [], closedAt: "2026-01-01T00:00:00Z" },
	];

	test("the source doc comes first and is not listed twice", () => {
		expect(linkedItemsOf(linked[0]!).map((item) => `${item.kind}:${item.id}`)).toEqual(["doc:doc_a", "prototype:blk_p", "file:uploads/a.png"]);
		expect(linkedItemsOf({ sourceDocId: "doc_a", linkedItems: [{ kind: "doc", id: "doc_a" }] })).toHaveLength(1);
		expect(linkedItemsOf({ sourceDocId: null })).toEqual([]);
	});

	test("an item lists the projects linked to it, as source or as context", () => {
		expect(projectsLinkedTo(linked, "doc", "doc_a").map((c) => c.id)).toEqual(["c1", "c2"]);
		expect(projectsLinkedTo(linked, "prototype", "blk_p").map((c) => c.id)).toEqual(["c1"]);
		expect(projectsLinkedTo(linked, "file", "none")).toEqual([]);
	});

	test("the count reads in words", () => {
		expect(linkedLine(linkedItemsOf(linked[0]!))).toBe("1 doc, 1 prototype, 1 file");
		expect(linkedLine([])).toBe("");
	});
});
